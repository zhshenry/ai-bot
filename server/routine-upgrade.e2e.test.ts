import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { hostTimeout } from "./testing/host-timeout.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

it("upgrades only prior local schedules, keeps newer progress and waits once for missing proof", async () => {
  const fixture = await launchRestartableServer({ scripted: true });
  const { request } = localFixtureClient(fixture.url);
  const marker = join(fixture.dataDir, "routine-upgrade.json");
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Monitor" }, 201);
    await request("PATCH", "/api/bots/" + bot.id, { approvalMode: "auto" });
    const schedule = { type: "cron", expression: "0 " + (new Date().getUTCHours() + 6) % 24 + " * * *", timeZone: "UTC" };
    const prompt = "巡检仓库，和状态文件 repo-watch-state.json 对比 last_commit_sha。用 computer_write_file 覆盖写入。";
    const create = async (name: string) => (await request("POST", "/api/routines", { name, prompt, botId: bot.id, schedule }, 201)).routine;
    const task = await create("Watch");
    const other = await create("Another");
    const path = "/api/routines/" + task.id;
    const { bot: author } = await request("POST", "/api/bots", { name: "Author", settings: { approvalMode: "ask" } }, 201);
    const approvedTime = String((new Date().getHours() + 6) % 24).padStart(2, "0") + ":30";
    writeFileSync(fixture.planPath, JSON.stringify({ [author.id]: { steps: [{ tool: "trigger", arguments: {
      action: "create", when: "schedule", name: "Approved", instructions: "Check daily", schedule: { type: "daily", time: approvedTime },
    } }], reply: "Saved." } }));
    await request("POST", "/api/bots/" + author.id + "/messages", { text: "Create a daily check" }, 202);
    const thread = "/api/threads/" + author.threadId;
    const pending = async () => (await request("GET", thread + "/messages")).messages.find((m: any) => m.card?.routineRequest && !m.card.answered)?.card;
    await expect.poll(pending, { timeout: hostTimeout(20000) }).toBeTruthy();
    await request("POST", thread + "/respond", { requestId: (await pending()).requestId, behavior: "allow" });
    await request("PATCH", "/api/bots/" + author.id, { approvalMode: "auto" });
    const approved = (await request("GET", "/api/routines")).routines.find((r: any) => r.name === "Approved");
    await request("POST", path + "/state", { action: "import", revision: null, state: '{"last_commit_sha":"new"}', alerts: "" });
    const saved = await request("GET", path + "/state");
    await fixture.stop();
    renameSync(marker, marker + ".fixture");
    writeFileSync(join(fixture.dataDir, "owner-routines.json"), JSON.stringify({ version: 1, routines: {} }));
    await fixture.start();
    const upgrade = async () => (await request("GET", "/api/routines/upgrade")).tasks;
    expect(await upgrade()).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: task.id, approval: true, progress: false }),
      expect.objectContaining({ id: other.id, approval: true, progress: true }),
    ]));
    expect((await request("GET", "/api/routines/" + approved.id + "/authorization")).authorized).toBe(true);
    await request("POST", "/api/routines/" + other.id + "/state?upgrade=0", { action: "import", revision: null, state: "{}", alerts: "" }, 409);
    await request("POST", path + "/run", {}, 409);
    expect((await request("GET", "/api/routines")).runs.filter((run: any) => run.routineId === task.id)).toHaveLength(0);
    const record = await request("GET", path + "/authorization");
    expect(record.effective).not.toContain("repo-watch-state.json");
    expect(record.effective).toContain("routine_state_update");
    await request("POST", path + "/authorization", record);
    const first = readFileSync(marker, "utf8");
    await create("New");
    await fixture.stop();
    await fixture.start();
    expect(readFileSync(marker, "utf8")).toBe(first);
    expect(await upgrade()).toHaveLength(3);
    expect(await upgrade()).toContainEqual(expect.objectContaining({ id: task.id, approval: false, progress: false }));
    expect(await request("GET", path + "/state")).toEqual(saved);
    const { run } = await request("POST", path + "/run", {}, 201);
    const latest = async () => (await request("GET", "/api/routines")).runs.find((item: any) => item.id === run.id);
    await expect.poll(async () => (await latest()).status, { timeout: hostTimeout(20000) }).toBe("completed");
    const lines = (await request("GET", "/api/threads/" + (await latest()).threadId + "/messages")).messages;
    const input = lines.find((line: any) => line.role === "user").text;
    expect(input).toContain("routine_state_read");
    expect(input).not.toContain("repo-watch-state.json");
    const second = "/api/routines/" + other.id;
    const proof = await request("GET", second + "/authorization");
    const edit = { updatedAt: proof.updatedAt, fingerprint: proof.fingerprint, prompt: proof.effective + " 只查公开提交。" };
    await request("PATCH", second + "/authorization", edit, 409);
    const imported = await request("POST", second + "/state?upgrade=" + other.updatedAt, { action: "import", revision: null, state: '{"cursor":7}', alerts: "" });
    await request("PATCH", second + "/authorization", { ...edit, updatedAt: 0 }, 409);
    await request("PATCH", second + "/authorization", { ...edit, prompt: " " }, 400);
    expect((await request("GET", second + "/authorization")).authorized).toBe(false);
    expect((await request("PATCH", second + "/authorization", edit)).authorized).toBe(true);
    const updated = (await request("GET", "/api/routines")).routines.find((row: any) => row.id === other.id);
    expect(updated).toMatchObject({ prompt: edit.prompt, schedule: other.schedule, enabled: other.enabled });
    expect(await request("GET", second + "/state")).toEqual(imported);
    await request("PATCH", second + "/authorization", edit, 409);
  } finally { await fixture.close(); }
}, hostTimeout(150000));
