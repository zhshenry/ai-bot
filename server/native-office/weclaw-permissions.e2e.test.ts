import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../../scripts/control-ai-bot.ts";
import { localFixtureClient } from "../testing/local-api.ts";
import { startFakeOfficeCli } from "../testing/fake-office-cli.ts";
import { createHistoryDatabase } from "../testing/weclaw-history.ts";
import { createWeclawMappingTable } from "../testing/weclaw-desktop.ts";

test("the real Pi and MCP keep saved history behind Bot permissions and require confirmation for Full and routine writes", async () => {
  const office = await startFakeOfficeCli();
  const fixture = await launchVerificationServer({ AI_BOT_TEST_OFFICE_ORIGIN: office.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  const base = resolve(".aibot-scratch/verify-evidence/weclaw-remaining-20261210"); mkdirSync(base, { recursive: true });
  const output = mkdtempSync(join(base, "actual-pi-")), report: Record<string, unknown> = { passed: false };
  try {
    const connection = await request("POST", "/api/native-office/weclaw/connect", {});
    expect(connection.connected).toBe(true);
    const mappingRoot = join(fixture.info.dataDir, ".local/share/weclaw"); mkdirSync(mappingRoot, { recursive: true });
    const mapping = new DatabaseSync(join(mappingRoot, "session-pro.db"));
    createWeclawMappingTable(mapping);
    mapping.prepare("INSERT INTO AgentSession (agent_id, session_id, directory, groupId) VALUES (?, ?, ?, ?)").run("fixture-agent", "ses_fixture", "C:/fixture", "default"); mapping.close();
    const folder = join(fixture.info.dataDir, ".local/share/weclaw/pro"); mkdirSync(folder, { recursive: true });
    const file = join(folder, "opencode.db"); createHistoryDatabase(file);
    const database = new DatabaseSync(file);
    database.prepare("INSERT INTO session VALUES (?, ?, ?, ?, ?)").run("ses_fixture", "Fixture", "C:/fixture", 1, 2);
    database.prepare("INSERT INTO message (id, session_id, role, time_created) VALUES (?, ?, ?, ?)").run("msg_saved", "ses_fixture", "user", 1);
    database.prepare("INSERT INTO part VALUES (?, ?, ?, ?)").run("part_saved", "msg_saved", "text", "PRIVATE_SAVED_FIXTURE_TEXT"); database.close();
    const { bot } = await request("POST", "/api/bots", { name: "WeClaw permissions fixture", settings: { approvalMode: "ask" } }, 201);
    expect(bot.approvalMode).toBe("ask");
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["weclaw"] });
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    const step = (tool: string, args: unknown, unavailable = false) => ({ server: "weclaw", tool, arguments: args, ...(unavailable ? { unavailable: true, expectError: true } : {}) });
    const read = { sessionId: "ses_fixture", source: "saved" };
    const plan = (steps: unknown[]) => ({ steps, reply: "Fixture result recorded; acceptance alone is not completion." });
    const planFile = join(fixture.info.dataDir, "room-plan.json");
    writeFileSync(planFile, JSON.stringify({ [bot.id]: { byPrompt: [
      { promptIncludes: "HISTORY_FIXTURE", plan: plan([step("weclaw_session_list", {}), step("weclaw_session_read", read)]) },
      { promptIncludes: "REVOKED_FIXTURE", plan: plan([step("weclaw_session_read", read, true)]) },
      { promptIncludes: "SCOPED_FIXTURE", plan: plan([step("weclaw_session_read", read, true)]) },
      { promptIncludes: "FULL_WRITE_FIXTURE", plan: plan([step("weclaw_session_send", { sessionId: "ses_fixture", text: "One confirmed owned task" })]) },
      { promptIncludes: "ROUTINE_WRITE_FIXTURE", plan: plan([{ ...step("weclaw_session_send", { sessionId: "ses_fixture", text: "Do not send without approval" }), expectError: true }]) },
      { promptIncludes: "ROUTINE_TRIGGER_FIXTURE", plan: plan([{ ...step("weclaw_session_send", { sessionId: "ses_fixture", text: "Do not fabricate interactive context" }), expectError: true }]) },
    ] } }));
    const run = (text: string) => runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", text, "--wait", "turn", "--timeout", "60s"]);
    await run("HISTORY_FIXTURE: List the online sessions, then read the saved history of ses_fixture.");
    const evidence = () => readFileSync(`${planFile}.evidence.jsonl`, "utf8").trim().split("\n").map(line => JSON.parse(line)).filter(turn => turn.botId === bot.id && turn.evidence.length);
    let turns = evidence();
    expect(turns[0].evidence.map((row: any) => row.event.ok)).toEqual([true, true]);
    expect(turns[0].evidence[1].event.output).toContain("PRIVATE_SAVED_FIXTURE_TEXT");
    expect(JSON.parse(turns[0].evidence[1].event.output)).toMatchObject({ source: "saved-db", sessionStatus: "unknown", freshness: "saved-history" });
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: [] });
    const before = office.native.calls.length;
    await run("REVOKED_FIXTURE: Attempt the saved read after this Bot's app permission was revoked.");
    turns = evidence(); expect(turns[1].evidence[0].event.ok).toBe(false); expect(turns[1].evidence[0].event.output).not.toContain("PRIVATE_SAVED_FIXTURE_TEXT");
    expect(office.native.calls).toHaveLength(before);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["weclaw"], toolScope: { deny: ["mcp:weclaw:WECLAW_SESSION_READ"] } });
    await run("SCOPED_FIXTURE: Attempt the saved read while this individual tool is denied.");
    turns = evidence(); expect(turns[2].evidence[0].event.ok).toBe(false); expect(turns[2].evidence[0].event.output).not.toContain("PRIVATE_SAVED_FIXTURE_TEXT");
    expect(office.native.calls).toHaveLength(before);
    await request("PATCH", `/api/bots/${bot.id}`, { toolScope: { deny: [] } });
    const posts = () => office.native.calls.filter(call => call.method === "POST");
    const permission = async (threadId: string) => {
      const { messages } = await request("GET", `/api/threads/${threadId}/messages?limit=100`);
      return messages.find((row: any) => row.card?.requestId && !row.card.answered)?.card;
    };
    await request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "FULL_WRITE_FIXTURE: Send this owned task only after confirmation." }, 202);
    await expect.poll(() => permission(bot.threadId), { timeout: 20_000 }).toBeTruthy();
    expect(posts()).toHaveLength(0);
    const full = await permission(bot.threadId);
    await request("POST", `/api/threads/${bot.threadId}/respond`, { requestId: full.requestId, behavior: "allow" });
    await runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "60s"]);
    expect(posts()).toHaveLength(1); expect(posts()[0]!.path).toBe("/v1/agents/fixture-agent/chat");
    const { routine } = await request("POST", "/api/routines", { name: "WeClaw confirmation fixture", prompt: "ROUTINE_WRITE_FIXTURE: This routine must still ask for confirmation.", botId: bot.id, timeoutMinutes: 5, enabled: false, schedule: { type: "cron", expression: "0 7 * * *", timeZone: "Asia/Shanghai" } }, 201);
    await request("POST", `/api/routines/${routine.id}/run`, {}, 201);
    const routineRun = async () => (await request("GET", "/api/routines")).runs.find((row: any) => row.routineId === routine.id);
    await expect.poll(async () => (await routineRun())?.status, { timeout: 20_000 }).toBe("waiting");
    const waiting = await routineRun();
    const scheduled = await permission(waiting.threadId); expect(scheduled).toBeTruthy(); expect(posts()).toHaveLength(1);
    await request("POST", `/api/threads/${waiting.threadId}/respond`, { requestId: scheduled.requestId, behavior: "deny" });
    await expect.poll(async () => ["completed", "failed", "succeeded"].includes((await routineRun())?.status), { timeout: 20_000 }).toBe(true);
    const deniedTurn = evidence().at(-1);
    expect(deniedTurn.threadId).toBe(waiting.threadId);
    expect(deniedTurn.evidence[0].event.ok).toBe(false);
    expect(deniedTurn.evidence[0].event.output).toContain("Permission denied or expired; the tool was not executed.");
    expect(posts()).toHaveLength(1);
    await request("PATCH", `/api/routines/${routine.id}`, { prompt: "ROUTINE_TRIGGER_FIXTURE: Confirmation must not turn an automatic trigger into interactive." });
    const { run: automatic } = await request("POST", `/api/routines/${routine.id}/run`, {}, 201);
    const automaticRun = async () => (await request("GET", "/api/routines")).runs.find((row: any) => row.id === automatic.id);
    await expect.poll(async () => (await automaticRun())?.status, { timeout: 20_000 }).toBe("waiting");
    const automaticThread = (await automaticRun()).threadId;
    const automaticCard = await permission(automaticThread);
    await request("POST", `/api/threads/${automaticThread}/respond`, { requestId: automaticCard.requestId, behavior: "allow" });
    await expect.poll(async () => (await automaticRun())?.status, { timeout: 20_000 }).toBe("failed");
    const automaticTurn = evidence().at(-1);
    expect(automaticTurn.evidence[0].event.ok).toBe(false);
    expect(automaticTurn.evidence[0].event.output).toContain("trigger-unsupported");
    expect(posts()).toHaveLength(1);
    Object.assign(report, { passed: true, savedRead: true, revokedDenied: true, individualScopeDenied: true, fullConfirmedOnce: true, routineDeniedWithoutDispatch: true, routineConfirmationCannotForgeInteractive: true, nativeCalls: office.native.calls, turns: evidence() });
  } finally {
    for (const name of ["room-plan.json.evidence.jsonl", "fake-pi-requests.jsonl"]) if (existsSync(join(fixture.info.dataDir, name))) writeFileSync(join(output, name), readFileSync(join(fixture.info.dataDir, name)));
    writeFileSync(join(output, "server.log"), readFileSync(fixture.info.logPath)); writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2));
    await fixture.close(); await office.close();
  }
}, 180_000);
