import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { createWorkBuddyHistoryFixture } from "./testing/fake-workbuddy-history.ts";

test("Pi manages original WorkBuddy chats through its connected private bridge and explicit native approvals", async () => {
  const fixture = await launchVerificationServer({ AI_BOT_TEST_WORKBUDDY_LOCAL: "1" }, undefined, undefined, undefined, undefined, { scripted: true });
  const profile = join(fixture.info.dataDir, "workbuddy-local-fixture"), native = createWorkBuddyHistoryFixture(profile);
  const source = fileURLToPath(new URL("./testing/fake-workbuddy-control.ts", import.meta.url));
  writeFileSync(join(profile, "control.mjs"), `import ${JSON.stringify(pathToFileURL(source).href)};`);
  const { request, raw } = localFixtureClient(fixture.info.url);
  const base = resolve(".aibot-scratch/verify-evidence/workbuddy-control-20261214"); mkdirSync(base, { recursive: true });
  const output = mkdtempSync(join(base, "pi-control-"));
  const report: Record<string, unknown> = { passed: false };
  const writes = () => existsSync(join(profile, "control-writes.jsonl")) ? readFileSync(join(profile, "control-writes.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line)) : [];
  try {
    await request("POST", "/api/workbuddy/desktop", {});
    await request("POST", "/api/workbuddy/desktop/control", { id: randomUUID() });
    await expect.poll(async () => { const status = await request("GET", "/api/workbuddy/desktop"); report.controlState = status; return status.control?.connected; }, { timeout: 20_000 }).toBe(true);
    const { bot } = await request("POST", "/api/bots", { name: "WorkBuddy Desktop manager" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["workbuddy-desktop"] });
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    const messages = async () => (await request("GET", `/api/threads/${bot.threadId}/messages?limit=200`)).messages as any[];
    const plan = (steps: unknown[]) => writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps, reply: "WorkBuddy fixture finished." } }));
    const call = async (args: Record<string, unknown>, options: { decision?: "allow" | "deny"; expectError?: boolean; beforeApproval?: () => void } = {}) => {
      const tool = args.task ? "run_cli" : "coding_threads";
      const expectError = options.expectError || options.decision === "deny";
      plan([{ tool, arguments: args, expectError }]);
      await request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Perform this selected fixture WorkBuddy action." }, 202);
      if (options.decision) {
        const pending = async () => (await messages()).find(row => row.card?.requestId && !row.card.answered)?.card;
        await expect.poll(pending, { timeout: 20_000 }).toBeTruthy(); options.beforeApproval?.();
        await request("POST", `/api/threads/${bot.threadId}/respond`, { requestId: (await pending()).requestId, behavior: options.decision });
      }
      expect(await runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30s"])).toMatchObject({ status: "settled" });
      const result = (await messages()).filter(row => row.tool?.name === tool).at(-1)?.tool;
      expect(result).toMatchObject({ ok: !expectError }); return result;
    };
    const application = "workbuddy-desktop", threadId = "native-chat";
    expect((await call({ application, action: "list" })).output).toContain(threadId);
    await call({ application, action: "bind", threadId });
    const continuation = await call({ application, threadId, task: "fixture-permission: analyse only" }, { decision: "allow", beforeApproval: () => expect(writes().filter(row => row.channel === "session:resolvePermission")).toHaveLength(0) });
    expect(continuation.output).toContain("Owned WorkBuddy answer"); expect(continuation.output).toContain(threadId);
    expect(writes().find(row => row.channel === "session:resolvePermission").args[2]).toBe("once");
    const status = JSON.parse((await call({ application, action: "status", threadId })).output);
    const renames = () => writes().filter(row => row.channel === "session:rename");
    await call({ application, action: "rename", threadId, sessionKey: status.sessionKey, title: "Denied title" }, { decision: "deny" }); expect(renames()).toHaveLength(0);
    await call({ application, action: "rename", threadId, sessionKey: status.sessionKey, title: "Approved title" }, { decision: "allow", beforeApproval: () => expect(renames()).toHaveLength(0) }); expect(renames()).toHaveLength(1);
    await call({ application, action: "delete", threadId, sessionKey: status.sessionKey }, { expectError: true });
    const created = JSON.parse((await call({ application, newConversation: true, projectPath: fixture.info.dataDir, task: "Create my fixture project chat" })).output);
    expect(created.createdConversation).toMatchObject({ scope: "native-desktop", persisted: true });
    expect(created.createdConversation.id).not.toBe(threadId);
    await call({ application, action: "read", threadId });
    writeFileSync(join(profile, "foreground.json"), JSON.stringify({ id: threadId, activity: 2 }));
    const active = JSON.parse((await call({ application, action: "status", threadId })).output);
    await call({ application, action: "interrupt", threadId, sessionKey: active.sessionKey, runtimeKey: active.runtimeKey }, { decision: "allow", beforeApproval: () => { expect(writes().filter(row => row.channel === "session:cancel")).toHaveLength(0); writeFileSync(join(profile, "foreground.json"), JSON.stringify({ id: threadId, activity: 3 })); } });
    expect(writes().filter(row => row.channel === "session:cancel")).toHaveLength(1);
    writeFileSync(join(profile, "foreground.json"), JSON.stringify({ id: threadId, activity: 4, turnId: "first-turn" }));
    const replaced = JSON.parse((await call({ application, action: "status", threadId })).output);
    await call({ application, action: "interrupt", threadId, sessionKey: replaced.sessionKey, runtimeKey: replaced.runtimeKey }, { decision: "allow", expectError: true, beforeApproval: () => writeFileSync(join(profile, "foreground.json"), JSON.stringify({ id: threadId, activity: 5, turnId: "replacement-turn" })) });
    expect(writes().filter(row => row.channel === "session:cancel")).toHaveLength(1); writeFileSync(join(profile, "foreground.json"), "{}");
    const latest = JSON.parse((await call({ application, action: "status", threadId })).output);
    await call({ application, action: "delete", threadId, sessionKey: latest.sessionKey }, { decision: "allow" });
    expect(writes().filter(row => row.channel === "session:delete")).toHaveLength(1);
    await request("PATCH", `/api/bots/${bot.id}`, { toolScope: { deny: ["native:coding_session_control"] } });
    const readOnly = JSON.parse((await call({ application, action: "status", threadId: created.createdConversation.id })).output);
    await call({ application, action: "rename", threadId: created.createdConversation.id, sessionKey: readOnly.sessionKey, title: "Blocked title" }, { expectError: true });
    expect(renames()).toHaveLength(1);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: [] });
    await call({ application, action: "status", threadId: created.createdConversation.id }, { expectError: true });
    const denied = await raw("POST", "/api/internal/workbuddy/mcp", { method: "tools/list" }); expect([401, 403]).toContain(denied.status);
    await request("DELETE", "/api/workbuddy/desktop/control", {});
    expect((await request("GET", "/api/workbuddy/desktop")).control.connected).toBe(false);
    expect(await request("GET", "/api/workbuddy")).toMatchObject({ configured: false });
    const model = readFileSync(join(fixture.info.dataDir, "fake-pi-requests.jsonl"), "utf8"); expect(model).not.toMatch(/PRIVATE_VENDOR_TOKEN|PRIVATE_NICKNAME|PRIVATE_REASONING/);
    Object.assign(report, { passed: true, writes: writes(), created: created.createdConversation, continuation, deniedPrivateStatus: denied.status, nativeHistoryExists: existsSync(native.history) });
  } finally {
    if (existsSync(join(profile, "control-process.log"))) writeFileSync(join(output, "control-process.log"), readFileSync(join(profile, "control-process.log")));
    writeFileSync(join(output, "server.log"), readFileSync(fixture.info.logPath));
    writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2));
    await fixture.close();
  }
}, 240_000);
