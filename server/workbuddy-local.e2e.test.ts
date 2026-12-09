import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { createWorkBuddyHistoryFixture } from "./testing/fake-workbuddy-history.ts";

test("an actual Pi Bot reads only the granted Desktop account without WorkBuddy check-in login", async () => {
  const fixture = await launchVerificationServer({ AI_BOT_TEST_WORKBUDDY_LOCAL: "1" }, undefined, undefined, undefined, undefined, { scripted: true });
  const native = createWorkBuddyHistoryFixture(join(fixture.info.dataDir, "workbuddy-local-fixture"));
  const { request, raw } = localFixtureClient(fixture.info.url);
  const output = resolve(".aibot-scratch/verify-evidence/workbuddy-sessions-20261209/e2e"); mkdirSync(output, { recursive: true });
  const report: Record<string, unknown> = { passed: false };
  try {
    expect(await request("GET", "/api/workbuddy")).toMatchObject({ configured: false, connected: false });
    expect(await request("POST", "/api/workbuddy/desktop", {})).toMatchObject({ configured: true, connected: true, account: "local-account" });
    const { bot } = await request("POST", "/api/bots", { name: "WorkBuddy local reader" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["workbuddy-desktop"] });
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: [
      { server: "workbuddy_desktop", tool: "desktop_session_list", arguments: {} },
      { server: "workbuddy_desktop", tool: "desktop_session_read", arguments: { sessionId: "native-chat", limit: 2 } },
    ], reply: "Read only the selected local WorkBuddy chat." } }));
    await runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", "List my WorkBuddy Desktop chats and read my chosen native-chat. Do not send messages or check in.", "--wait", "turn", "--timeout", "60s"]);
    const runs = readFileSync(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    const events = runs[0].evidence.map((row: { event: { ok: boolean; output: string } }) => row.event);
    expect(events).toHaveLength(2); expect(events.every((event: { ok: boolean }) => event.ok)).toBe(true);
    expect(events[0].output).not.toMatch(/other-account|deleted-chat|cloud-chat|automation/); expect(events[1].output).toContain("owned original answer");
    const model = readFileSync(join(fixture.info.dataDir, "fake-pi-requests.jsonl"), "utf8");
    expect(model).not.toMatch(/PRIVATE_VENDOR_TOKEN|PRIVATE_NICKNAME|PRIVATE_REASONING|PRIVATE_CAPABILITY/);
    const denied = await raw("POST", "/api/internal/workbuddy/mcp", { method: "tools/call", params: { name: "DESKTOP_SESSION_LIST", arguments: {} } }); expect([401, 403]).toContain(denied.status);
    expect(await request("GET", "/api/workbuddy")).toMatchObject({ configured: false });
    const servers = (await request("GET", "/api/mcp/servers")).servers; expect(servers.map((server: { name: string }) => server.name)).toContain("workbuddy-desktop");
    await request("DELETE", "/api/workbuddy/desktop"); expect(await request("GET", "/api/workbuddy/desktop")).toMatchObject({ configured: false });
    Object.assign(report, { passed: true, actualPiTools: events, privateNoTokenStatus: denied.status, checkinConnected: false, nativeHistoryUnchanged: readFileSync(native.history, "utf8").endsWith('{"type":"unfinished') });
  } finally {
    const errors = join(fixture.info.dataDir, "fake-pi-errors.jsonl");
    if (existsSync(errors)) report.modelErrors = readFileSync(errors, "utf8").trim().split("\n").map(line => JSON.parse(line));
    const requests = join(fixture.info.dataDir, "fake-pi-requests.jsonl");
    if (existsSync(requests)) report.offeredTools = readFileSync(requests, "utf8").trim().split("\n").map(line => JSON.parse(line).tools?.map((tool: { function: { name: string } }) => tool.function.name));
    writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2)); writeFileSync(join(output, "server.log"), readFileSync(fixture.info.logPath)); await fixture.close();
  }
}, 120000);
