import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { startFakeCodeAI } from "./testing/fake-codeai.ts";

test("an actual Pi Bot reads native CodeAI chat history only through the connected application's grant", async () => {
  const provider = await startFakeCodeAI();
  provider.sessions[0].summary = "User renamed CodeAI chat";
  const fixture = await launchVerificationServer({ AI_BOT_TEST_CODEAI_ORIGIN: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, raw } = localFixtureClient(fixture.info.url);
  const output = resolve(".aibot-scratch/verify-evidence/codeai-history-format-20261210/e2e"); mkdirSync(output, { recursive: true });
  const report: Record<string, unknown> = { passed: false };
  try {
    expect(await request("GET", "/api/codeai")).toMatchObject({ configured: false, connected: false }); expect(provider.calls).toEqual([]);
    expect(await request("POST", "/api/codeai", {})).toMatchObject({ configured: true, connected: true });
    expect(provider.calls.some(call => call.path.includes("sessions"))).toBe(false);
    const { bot } = await request("POST", "/api/bots", { name: "CodeAI manager" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["codeai"] });
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: [
      { server: "codeai", tool: "desktop_session_list", arguments: {} },
      { server: "codeai", tool: "desktop_session_read", arguments: { sessionId: "codeai-fixture-chat", projectPath: "C:/owned/project", limit: 2 } },
      { tool: "coding_threads", arguments: { application: "codeai-desktop", action: "list" } },
      { tool: "coding_threads", arguments: { application: "codeai-desktop", action: "read", threadId: "codeai-fixture-chat", limit: 2 } },
    ], reply: "Read the chosen CodeAI Desktop history. No messages sent." } }));
    await runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", "List CodeAI chats and read my chosen codeai-fixture-chat in C:/owned/project. Do not send messages.", "--wait", "turn", "--timeout", "60s"]);
    const turns = readFileSync(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(turns).toHaveLength(1); const events = turns[0].evidence.map((entry: { event: { ok: boolean; output: string } }) => entry.event);
    expect(events).toHaveLength(4); expect(events.every((event: { ok: boolean }) => event.ok)).toBe(true);
    expect(events[0].output).toContain("User renamed CodeAI chat"); expect(events[2].output).toContain("User renamed CodeAI chat");
    expect(events[1].output).toContain("fixture original answer"); expect(events[1].output).toContain('"untrusted":true');
    expect(events[1].output).toContain("2026-12-08T12:01:00.000Z");
    expect(events[3].output).toContain("fixture original answer"); expect(events[3].output).toContain("2026-12-08T12:01:00.000Z");
    const modelRequests = readFileSync(join(fixture.info.dataDir, "fake-pi-requests.jsonl"), "utf8");
    expect(modelRequests).not.toMatch(/PRIVATE_ACCOUNT|PRIVATE_CODEAI_TRACE|AI_BOT_MCP_TOKEN_CODEAI/);
    const denied = await raw("POST", "/api/internal/codeai/mcp", { method: "tools/call", params: { name: "DESKTOP_SESSION_LIST", arguments: {} } }); expect([401, 403]).toContain(denied.status);
    expect(provider.calls.every(call => call.method === "GET" && !call.cookie && !call.authorization)).toBe(true);
    expect(provider.actions).toEqual([]);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: [] });
    await request("DELETE", "/api/codeai"); expect(await request("GET", "/api/codeai")).toMatchObject({ configured: false, connected: false });
    Object.assign(report, { passed: true, realPiTools: events.map((event: { ok: boolean; output: string }) => ({ ok: event.ok, output: event.output })), vendorRequests: provider.calls, unauthenticatedStatus: denied.status, writes: 0 });
  } finally {
    writeFileSync(join(output, "server.log"), readFileSync(fixture.info.logPath)); writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2));
    await fixture.close(); await provider.close();
  }
}, 120_000);

test("a Full Pi Bot checks CodeAI models, requests native rename confirmation, then changes model on the original chat", async () => {
  const provider = await startFakeCodeAI();
  const fixture = await launchVerificationServer({ AI_BOT_TEST_CODEAI_ORIGIN: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  try {
    await request("POST", "/api/codeai", {});
    const { bot } = await request("POST", "/api/bots", { name: "CodeAI model manager" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["codeai"] });
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    const application = "codeai-desktop", threadId = "codeai-fixture-chat";
    const steps = [
      { tool: "coding_threads", arguments: { application, action: "models" } },
      { tool: "coding_threads", arguments: { application, action: "rename", threadId, title: "Review again" } },
      { tool: "run_cli", arguments: { application, threadId, task: "Review again.", model: "model-C", effort: "high" } },
    ];
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps, reply: "Checked result." } }));
    await request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "List models, rename the selected chat to Review again and continue on model-C, high." }, 202);
    const history = async () => (await request("GET", `/api/threads/${bot.threadId}/messages`)).messages;
    let requestId = "";
    await expect.poll(async () => {
      requestId = (await history()).find((row: { card?: { requestId?: string } }) => row.card?.requestId)?.card.requestId ?? "";
      return !!requestId;
    }, { timeout: 20000 }).toBe(true);
    expect(provider.calls.some(c => c.method === "PATCH")).toBe(false);
    expect(provider.actions).toEqual([]);
    await request("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior: "allow" });
    await runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30s"]);
    expect(provider.sessions[0].summary).toBe("Review again");
    expect(provider.actions).toEqual([{ action: "send_message", payload: expect.objectContaining({ sessionId: threadId, modelId: "model-C", effort: "high" }) }]);
    const output = JSON.stringify(await history());
    expect(output).toContain("model-B");
    expect(output).not.toContain("PRIVATE_PROVIDER_KEY");
  } finally { await fixture.close(); await provider.close(); }
}, 90_000);

test("an actual Pi Bot binds and continues the original CodeAI chat, relays native approval, then stops only its own task", async () => {
  const provider = await startFakeCodeAI();
  const fixture = await launchVerificationServer({ AI_BOT_TEST_CODEAI_ORIGIN: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  const output = resolve(".aibot-scratch/verify-evidence/codeai-20261208/continuation-e2e"); mkdirSync(output, { recursive: true });
  const report: Record<string, unknown> = { passed: false };
  try {
    await request("POST", "/api/codeai", {});
    const { bot } = await request("POST", "/api/bots", { name: "CodeAI continuation manager" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["codeai"] });
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    const plan = (steps: unknown[]) => writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps, reply: "The original CodeAI task returned." } }));
    provider.state.permission = "Bash"; provider.state.permissionInput = { command: "git status" };
    plan([
      { tool: "coding_threads", arguments: { application: "codeai-desktop", action: "list" } },
      { tool: "coding_threads", arguments: { application: "codeai-desktop", action: "bind", threadId: "codeai-fixture-chat" } },
      { tool: "run_cli", arguments: { application: "codeai-desktop", threadId: "codeai-fixture-chat", task: "Continue the selected original chat." } },
    ]);
    await request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Bind my chosen codeai-fixture-chat and continue it using the current CodeAI default model." }, 202);
    let requestId = "";
    await expect.poll(async () => {
      const { messages } = await request("GET", `/api/threads/${bot.threadId}/messages`);
      requestId = messages.find((row: { card?: { requestId?: string } }) => row.card?.requestId?.endsWith("native-permission"))?.card.requestId ?? "";
      return !!requestId;
    }, { timeout: 20000 }).toBe(true);
    expect(provider.actions.map(row => row.action)).toEqual(["send_resume"]);
    await request("POST", `/api/threads/${bot.threadId}/respond`, { requestId, behavior: "allow" });
    await runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30s"]);
    const { messages } = await request("GET", `/api/threads/${bot.threadId}/messages`);
    expect(messages.some((row: { tool?: { name: string; ok: boolean; output: string } }) => row.tool?.name === "run_cli" && row.tool.ok && row.tool.output.includes("fixture continued answer"))).toBe(true);
    expect(provider.sessions[0].model).toBe("default-model-B");
    provider.state.permission = ""; provider.state.holdChat = true;
    const target = { botId: bot.id, sessionId: "codeai-fixture-chat", project: "C:/owned/project" };
    expect(provider.actions.map(row => row.action)).toEqual(["send_resume", "permission_response"]);
    expect(await request("POST", "/api/codeai/open", { ...target, project: "C:/other" }, 409)).toMatchObject({ problem: "binding" });
    expect(await request("POST", "/api/codeai/open", target, 409)).toMatchObject({ problem: "window" });
    expect(provider.actions.map(row => row.action)).toEqual(["send_resume", "permission_response"]);
    plan([{ tool: "run_cli", arguments: { application: "codeai-desktop", threadId: "codeai-fixture-chat", task: "Hold this owned task until stopped." } }]);
    await request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Continue the same chosen chat with a task I will stop." }, 202);
    await expect.poll(() => provider.actions.filter(row => row.action === "send_resume").length, { timeout: 15000 }).toBe(2);
    await request("POST", `/api/bots/${bot.id}/interrupt`, { threadId: bot.threadId });
    await expect.poll(() => provider.actions.filter(row => row.action === "abort").length).toBe(1);
    expect(provider.actions.every(row => ["send_resume", "permission_response", "abort"].includes(row.action))).toBe(true);
    expect(provider.actions.filter(row => row.action === "send_resume").every(row => row.payload.sessionId === "codeai-fixture-chat" && !row.payload.model)).toBe(true);
    Object.assign(report, { passed: true, approvalRequestId: requestId, actions: provider.actions, history: provider.messages, tools: messages.filter((row: { tool?: unknown }) => row.tool).map((row: { tool: unknown }) => row.tool) });
  } finally {
    writeFileSync(join(output, "server.log"), readFileSync(fixture.info.logPath)); writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2));
    await fixture.close(); await provider.close();
  }
}, 120_000);
