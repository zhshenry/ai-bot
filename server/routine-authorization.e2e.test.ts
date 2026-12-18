import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { localFixtureClient } from "./testing/local-api.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

test("only confirming the current local task authorizes it, without editing it or granting any other task", async () => {
  const fixture = await launchRestartableServer({ scripted: true });
  const { request } = localFixtureClient(fixture.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Task owner", settings: { approvalMode: "ask" } }, 201);
    const schedule = { type: "daily", time: "10:30" };
    const { routine } = await request("POST", "/api/routines", { name: "Existing", prompt: "Check updates", botId: bot.id, schedule }, 201);
    const path = "/api/routines/" + routine.id + "/authorization";
    await fixture.stop();
    writeFileSync(join(fixture.dataDir, "owner-routines.json"), JSON.stringify({ version: 1, routines: {} }));
    await fixture.start();
    const prior = await request("GET", path);
    expect(prior.authorized).toBe(false);
    await request("POST", path, { confirm: true }, 409);
    await request("PATCH", "/api/routines/" + routine.id, { schedule: { ...schedule, time: "12:00" } });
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
    await request("POST", "/api/bots/" + bot.id + "/messages", { text: "Create a daily brief at 10:30" }, 202);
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
