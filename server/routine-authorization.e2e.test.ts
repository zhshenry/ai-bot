import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { localFixtureClient } from "./testing/local-api.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const futureHour = String((new Date().getHours() + 6) % 24).padStart(2, "0");

test("chat rescheduling keeps the grant and a previously missed refresh is repaired after the original upgrade", async () => {
  let reviews = 0;
  const fixture = await launchRestartableServer({ scripted: true, generateText: async prompt => {
    if (!prompt.includes("manage_routine")) return "ok";
    reviews++;
    return JSON.stringify({ decision: "allow", reason: "Requested schedule change" });
  } });
  const { request, turn } = localFixtureClient(fixture.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Monitor", settings: { approvalMode: "ask" } }, 201);
    const thread = "/api/threads/" + bot.threadId;
    const plan = (args: unknown) => writeFileSync(fixture.planPath, JSON.stringify({ [bot.id]: {
      steps: [{ tool: "trigger", arguments: args }], reply: "Saved.",
    } }));
    const manual = async (text: string) => {
      await request("POST", "/api/bots/" + bot.id + "/messages", { text }, 202);
      const pending = async () => (await request("GET", thread + "/messages")).messages.find((m: any) => m.card?.routineRequest && !m.card.answered)?.card;
      await expect.poll(pending, { timeout: hostTimeout(20000) }).toBeTruthy();
      await request("POST", thread + "/respond", { requestId: (await pending()).requestId, behavior: "allow" });
      await expect.poll(async () => (await request("GET", "/api/bots")).bots.find((b: any) => b.id === bot.id).busy, { timeout: hostTimeout(20000) }).toBe(false);
    };
    const initial = futureHour + ":00", revised = futureHour + ":30", unverified = futureHour + ":45";
    const daily = (time: string) => ({ type: "daily", time });
    plan({ action: "create", when: "schedule", name: "Status", instructions: "Check the status page", schedule: daily(initial) });
    await manual("Create a daily status check at " + initial);
    const task = async () => (await request("GET", "/api/routines")).routines[0];
    const id = (await task()).id;
    const auth = async () => (await request("GET", "/api/routines/" + id + "/authorization")).authorized;
    expect(await auth()).toBe(true);
    const owners = join(fixture.dataDir, "owner-routines.json");
    const original = readFileSync(owners);
    await request("PATCH", "/api/bots/" + bot.id, { approvalMode: "auto" });
    plan({ action: "update", trigger_id: id, schedule: daily(revised) });
    await turn(bot, "Change the time to " + revised);
    expect(reviews).toBe(1);
    expect((await task()).schedule.time).toBe(revised);
    expect(await auth()).toBe(true);
    await fixture.stop();
    writeFileSync(owners, original);
    await fixture.start();
    expect(await auth()).toBe(true);
    expect((await request("GET", "/api/routines/upgrade")).tasks).toEqual([]);
    await request("PATCH", "/api/bots/" + bot.id, { approvalMode: "ask" });
    plan({ action: "update", trigger_id: id, instructions: "Check the service status page" });
    await manual("Change the instructions to check the service status page");
    expect((await task()).prompt).toBe("Check the service status page");
    expect(await auth()).toBe(true);
    await request("PATCH", "/api/bots/" + bot.id, { approvalMode: "auto" });
    await fixture.stop();
    writeFileSync(owners, original);
    await fixture.start();
    expect(await auth()).toBe(true);
    await fixture.stop();
    const file = join(fixture.dataDir, "routines.json");
    const saved = JSON.parse(readFileSync(file, "utf8"));
    const log = join(fixture.dataDir, "decisions");
    renameSync(log, log + ".offline");
    writeFileSync(owners, original);
    await fixture.start();
    expect(await auth()).toBe(false);
    await request("POST", "/api/routines/" + id + "/run", undefined, 409);
    expect((await request("GET", "/api/routines/upgrade")).tasks).toEqual([expect.objectContaining({ id, approval: true })]);
    expect((await task()).authorizationRequest.trigger).toBe("manual");
    if (existsSync(log)) renameSync(log, log + ".fresh");
    renameSync(log + ".offline", log);
    writeFileSync(fixture.planPath, JSON.stringify({ [bot.id]: { steps: [], reply: "Done" } }));
    await request("POST", "/api/routines/" + id + "/run", undefined, 201);
    expect(await auth()).toBe(true);
    expect((await task()).authorizationRequest).toBeUndefined();
    await fixture.stop();
    writeFileSync(owners, original);
    saved.routines.find((r: any) => r.id === id).prompt = "Unverified instructions";
    writeFileSync(file, JSON.stringify(saved));
    await fixture.start();
    expect(await auth()).toBe(false);
    await request("POST", "/api/routines/" + id + "/run", undefined, 409);
    plan({ action: "update", trigger_id: id, schedule: daily(unverified) });
    await turn(bot, "Change the time to " + unverified);
    expect((await task()).schedule.time).toBe(unverified);
    expect(await auth()).toBe(false);
    expect((await request("GET", "/api/routines/upgrade")).tasks).toEqual([expect.objectContaining({ id, approval: true })]);
    const path = "/api/routines/" + id + "/authorization";
    const { fingerprint, updatedAt } = await request("GET", path);
    await request("POST", path, { fingerprint, updatedAt });
    expect(await auth()).toBe(true);
    expect((await request("GET", "/api/routines/upgrade")).tasks).toEqual([]);
  } finally { await fixture.close(); }
}, hostTimeout(150000));

test("explicit chat retry and manual run share a review, and only always persists after restart", async () => {
  const fixture = await launchRestartableServer({ scripted: true });
  const { request, turn } = localFixtureClient(fixture.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Owner", settings: { approvalMode: "auto" } }, 201);
    const { routine } = await request("POST", "/api/routines", { name: "每日签到", prompt: "Check status", botId: bot.id,
      schedule: { type: "daily", time: futureHour + ":30" } }, 201);
    const path = "/api/routines/" + routine.id;
    const state = () => request("GET", "/api/routines");
    const task = async () => (await state()).routines[0];
    const auth = () => request("GET", path + "/authorization");
    await fixture.stop();
    writeFileSync(join(fixture.dataDir, "owner-routines.json"), JSON.stringify({ version: 1, routines: {} }));
    await fixture.start();
    const plan = (steps: unknown[]) => writeFileSync(fixture.planPath, JSON.stringify({ [bot.id]: { steps, reply: "OK" } }));
    plan([{ tool: "trigger", arguments: { action: "retry", trigger_id: routine.id } }]);
    await request("POST", "/api/bots/" + bot.id + "/messages", { text: "不要重新执行每日签到" }, 202);
    await expect.poll(async () => (await request("GET", "/api/bots")).bots.find((b: any) => b.id === bot.id).busy, { timeout: hostTimeout(20000) }).toBe(false);
    expect((await task()).authorizationRequest).toBeUndefined();
    await turn(bot, "重新执行一次每日签到");
    const pending = (await task()).authorizationRequest;
    expect(pending).toMatchObject({ trigger: "manual", threadId: bot.threadId });
    expect((await state()).runs).toEqual([]);
    await request("POST", path + "/run", undefined, 409);
    expect((await task()).authorizationRequest.id).toBe(pending.id);
    plan([]);
    const { fingerprint, updatedAt } = await auth();
    const answer = (requestId: string, decision: string, status = 200) =>
      request("POST", path + "/authorization", { fingerprint, updatedAt, requestId, decision }, status);
    expect(await answer(pending.id, "once")).toMatchObject({ authorized: false, expired: false });
    await answer(pending.id, "always", 409);
    await expect.poll(async () => (await state()).runs[0]?.status, { timeout: hostTimeout(20000) }).toBe("completed");
    expect((await auth()).authorized).toBe(false);
    await request("POST", path + "/run", undefined, 409);
    const next = (await task()).authorizationRequest;
    expect(next.id).not.toBe(pending.id);
    await fixture.stop();
    await fixture.start();
    expect((await task()).authorizationRequest.id).toBe(next.id);
    expect(await answer(next.id, "always")).toMatchObject({ authorized: true, expired: false });
    expect((await state()).runs).toHaveLength(2);
    expect((await task()).authorizationRequest).toBeUndefined();
    await fixture.stop();
    await fixture.start();
    expect((await auth()).authorized).toBe(true);
  } finally { await fixture.close(); }
}, hostTimeout(150000));

test("only confirming the current local task authorizes it, without editing it or granting any other task", async () => {
  const fixture = await launchRestartableServer({ scripted: true });
  const { request } = localFixtureClient(fixture.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Task owner", settings: { approvalMode: "ask" } }, 201);
    const schedule = { type: "daily", time: futureHour + ":30" };
    const { routine } = await request("POST", "/api/routines", { name: "Existing", prompt: "Check updates", botId: bot.id, schedule }, 201);
    const path = "/api/routines/" + routine.id + "/authorization";
    await fixture.stop();
    writeFileSync(join(fixture.dataDir, "owner-routines.json"), JSON.stringify({ version: 1, routines: {} }));
    await fixture.start();
    const prior = await request("GET", path);
    expect(prior.authorized).toBe(false);
    await request("POST", path, { confirm: true }, 409);
    await request("PATCH", "/api/routines/" + routine.id, { schedule: { ...schedule, time: futureHour + ":45" } });
    await request("POST", path, { fingerprint: prior.fingerprint, updatedAt: prior.updatedAt }, 409);
    const current = await request("GET", path);
    expect(current.authorized).toBe(false);
    expect(current.fingerprint).not.toBe(prior.fingerprint);
    const before = await request("GET", "/api/routines");
    await request("POST", path, { fingerprint: current.fingerprint, updatedAt: current.updatedAt });
    expect(await request("GET", "/api/routines")).toEqual(before);
    await fixture.stop();
    await fixture.start();
    expect((await request("GET", path)).authorized).toBe(true);
    writeFileSync(fixture.planPath, JSON.stringify({ [bot.id]: { steps: [{ tool: "trigger", arguments: {
      action: "create", when: "schedule", name: "Daily brief", instructions: "Check public updates", schedule,
      initial_state_json: JSON.stringify({ last_commit_sha: "abc", tags: ["v1"] }),
    } }, { tool: "propose_profile", arguments: { soul: "Always monitor this repository.", reason: "New schedule" } }], reply: "Saved." } }));
    await request("POST", "/api/bots/" + bot.id + "/messages", { text: "Create a daily brief at " + schedule.time }, 202);
    const thread = "/api/threads/" + bot.threadId;
    const pending = async () => (await request("GET", thread + "/messages")).messages.find((m: any) => m.card?.routineRequest && !m.card.answered)?.card;
    await expect.poll(pending, { timeout: hostTimeout(20000) }).toBeTruthy();
    expect((await request("GET", "/api/routines")).routines).toHaveLength(1);
    await request("POST", thread + "/respond", { requestId: (await pending()).requestId, behavior: "allow" });
    const created = (await request("GET", "/api/routines")).routines.find((r: any) => r.name === "Daily brief");
    expect((await request("GET", "/api/routines/" + created.id + "/authorization")).authorized).toBe(true);
    const role = async () => (await request("GET", thread + "/messages")).messages.find((m: any) => m.card?.profileRequest)?.card;
    await expect.poll(role, { timeout: hostTimeout(15000) }).toBeTruthy();
    expect((await role()).answered).toBeFalsy();
    await request("POST", thread + "/respond", { requestId: (await role()).requestId, behavior: "deny" });
    await fixture.stop();
    await fixture.start();
    expect((await request("GET", "/api/routines/" + created.id + "/state")).checkpoint.state).toEqual({ last_commit_sha: "abc", tags: ["v1"] });
    expect((await request("GET", "/api/routines/" + routine.id + "/state")).checkpoint).toBeNull();
  } finally { await fixture.close(); }
}, hostTimeout(150000));
