import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import { launchRestartableServer } from "./testing/restartable-server.ts";

it("reads and exports former guest history without resuming it or passing it to the local Bot", async () => {
  const fixture = await launchRestartableServer({ scripted: true });
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${fixture.url}${path}`, { method, headers: { origin: fixture.url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  try {
    const created = await api("POST", "/api/bots", { name: "Historical Bot" });
    expect(created.status).toBe(201);
    const { id, threadId } = created.body.bot;
    const routine = await api("POST", "/api/routines", { name: "Former guest routine", prompt: "Do not resume", botId: id, runOn: "maus", enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } });
    expect(routine.status).toBe(201);
    await fixture.stop();
    const marker = "Guest-private-history-keep-out-of-new-bot-context";
    const db = new DatabaseSync(join(fixture.dataDir, "messages.db"));
    try {
      const message = { id: "legacy-guest-message", at: Date.now(), role: "user", kind: "text", text: marker };
      db.prepare("INSERT INTO messages (thread_id,id,at,role,kind,text,json) VALUES (?,?,?,?,?,?,?)").run(threadId, message.id, message.at, message.role, message.kind, marker, JSON.stringify(message));
      db.prepare("INSERT INTO thread_state (thread_id,active_leaf_id) VALUES (?,?) ON CONFLICT(thread_id) DO UPDATE SET active_leaf_id=excluded.active_leaf_id").run(threadId, message.id);
    } finally { db.close(); }
    const guest = "p_1234567890123456789012";
    writeFileSync(join(fixture.dataDir, "thread-starters.json"), JSON.stringify({ [threadId]: guest }));
    writeFileSync(join(fixture.dataDir, "lending-routines.json"), JSON.stringify({ version: 1, routines: {}, writers: { [routine.body.routine.id]: guest } }));
    await fixture.start();
    const bots = (await api("GET", "/api/bots")).body.bots;
    expect(bots.find((bot: any) => bot.id === id).threadId).not.toBe(threadId);
    const before = (await api("GET", `/api/threads/${threadId}/messages`)).body.messages;
    expect(before.map((message: any) => message.text)).toContain(marker);
    expect(await (await fetch(`${fixture.url}/api/threads/${threadId}/export`)).text()).toContain(marker);
    const backup = await api("POST", "/api/teams/export", { format: "backup" });
    expect(backup.status).toBe(200);
    expect(JSON.stringify(backup.body)).toContain(marker);
    expect(await api("POST", `/api/bots/${id}/messages`, { threadId, text: "Resume the former guest work" })).toMatchObject({ status: 409, body: { error: "历史聊天记录只读，请回到 Bot 的持续聊天。" } });
    expect((await api("GET", `/api/threads/${threadId}/messages`)).body.messages).toEqual(before);
    expect((await api("GET", "/api/routines")).body.routines.find((entry: any) => entry.id === routine.body.routine.id).enabled).toBe(false);
    expect((await api("POST", `/api/routines/${routine.body.routine.id}/run`)).status).toBe(410);
    writeFileSync(fixture.planPath, JSON.stringify({ [id]: { reply: "Local continuation only." } }));
    expect((await api("POST", `/api/bots/${id}/messages`, { text: "Continue local work" })).status).toBe(202);
    const localThread = bots.find((bot: any) => bot.id === id).threadId;
    await expect.poll(async () => (await api("GET", `/api/threads/${localThread}/messages`)).body.messages.some((message: any) => message.text === "Local continuation only."), { timeout: 15_000 }).toBe(true);
    const trace = join(fixture.dataDir, "pi-prompts.jsonl");
    expect(existsSync(trace)).toBe(true);
    expect(readFileSync(trace, "utf8")).not.toContain(marker);
  } finally { await fixture.close(); }
}, 90_000);
