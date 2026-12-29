import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";

it("lets an independently created Pi Bot manage a durable Codex conversation across a server restart", async () => {
  const fixture = await nativeAppFixture("codex", dataDir => {
    const history = join(dataDir, "native-history.json");
    writeFileSync(history, JSON.stringify({ instructions: "original native persona", models: [{ id: "next-model", supportedReasoningEfforts: ["high"] }], threads: [{ id: "chosen-native-chat", cwd: dataDir, name: "Existing project", modelProvider: "fixture", model: "native-model", status: { type: "notLoaded" } }],
      turns: { "chosen-native-chat": [{ id: "seed", status: "completed", items: [{ type: "userMessage", content: [{ type: "text", text: "original blue orchid" }] }] }] } }));
    return { HOME: dataDir, USERPROFILE: dataDir, CODEX_HOME: join(dataDir, ".codex"), CODEX_SQLITE_HOME: join(dataDir, ".codex"),
      FAKE_CODEX_CONVERSATIONS: history, FAKE_CODEX_CALL_LOG: join(dataDir, "native-calls.jsonl") };
  });
  try {
    const { bot } = await fixture.request("POST", "/api/bots", { name: "Codex manager" }, 201);
    await fixture.request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" });
    const detail = (view: string) => fixture.request("GET", `/api/local-ai/sessions?application=codex&botId=${bot.id}&view=${view}`);
    const initial = await detail("live");
    expect(initial).toMatchObject({ canRead: true, canRun: true, partial: true, threads: [] });
    expect(initial.task).toBeUndefined();
    expect(initial.content).toBeUndefined();
    const preview = await detail("index&scope=" + initial.scope);
    expect(preview.threads).toMatchObject([{ id: "chosen-native-chat", title: "Existing project", state: "unknown" }]);
    expect(JSON.stringify(preview)).not.toContain("original blue orchid");
    const queries = readFileSync(join(fixture.dataDir, "native-calls.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(queries.filter(q => q.method.startsWith("thread/") || q.method.startsWith("turn/"))).toMatchObject([
      { method: "thread/list", params: { limit: 5, useStateDbOnly: true } },
    ]);
    fixture.plan(bot.id, { steps: [
      { tool: "codex_threads", arguments: { application: "codex", action: "list" } },
      { tool: "coding_threads", arguments: { application: "codex", action: "status", threadId: "chosen-native-chat" } },
      { tool: "codex_threads", arguments: { application: "codex", action: "read", threadId: "chosen-native-chat" } },
      { tool: "codex_threads", arguments: { application: "codex", action: "bind", threadId: "chosen-native-chat" } },
      { tool: "run_cli", arguments: { application: "codex", threadId: "chosen-native-chat", task: "first continuation" } },
    ], reply: "The chosen Codex project continued." });
    await fixture.turn(bot, "Read and bind my chosen project, then continue it.");
    const { messages } = await fixture.request("GET", `/api/threads/${bot.threadId}/messages`);
    expect(messages.some((message: any) => message.tool?.name === "codex_threads" && message.tool.ok)).toBe(true);
    const status = messages.find((message: any) => message.tool?.name === "coding_threads")?.tool;
    expect(status?.ok).toBe(true);
    expect(status?.output).toContain("latestTurn");
    expect(status?.output).toContain("saved-history");
    expect(status?.output).not.toContain("original blue orchid");
    expect(messages.some((message: any) => message.tool?.name === "run_cli" && message.tool.ok && message.tool.output?.includes("original blue orchid"))).toBe(true);
    expect(await detail("live")).toMatchObject({ task: "ready", content: "ready", scope: initial.scope });
    await fixture.stop(); await fixture.start();
    const reopened = await detail("live");
    expect(reopened.task).toBeUndefined();
    expect(reopened.content).toBeUndefined();
    expect(reopened.scope).not.toBe(initial.scope);
    fixture.plan(bot.id, { steps: [
      { tool: "codex_threads", arguments: { application: "codex", action: "bindings" } },
      { tool: "run_cli", arguments: { application: "codex", threadId: "chosen-native-chat", task: "second continuation", model: "next-model", effort: "high" } },
      { tool: "codex_threads", arguments: { application: "codex", action: "unbind", threadId: "chosen-native-chat" } },
    ], reply: "The same Codex project continued after restart." });
    await fixture.turn(bot, "Continue the same project after restart, then unbind it.");
    const native = JSON.parse(readFileSync(join(fixture.dataDir, "native-history.json"), "utf8"));
    expect(native.turns["chosen-native-chat"]).toHaveLength(3);
    expect(native.instructions).toBe("original native persona");
    expect(native.threads[0]).toMatchObject({ model: "next-model", modelProvider: "fixture" });
    writeFileSync(join(fixture.dataDir, "native-history.json"), JSON.stringify({ ...native, writerBusy: true }));
    fixture.plan(bot.id, { steps: [
      { tool: "run_cli", arguments: { application: "codex", threadId: "chosen-native-chat", task: "third continuation" }, expectError: true },
    ], reply: "The original conversation is occupied." });
    await fixture.turn(bot, "Continue the original project again.");
    const page = await fixture.request("GET", `/api/threads/${bot.threadId}/messages`);
    expect(page.messages.filter((m: any) => m.tool?.name === "run_cli").at(-1).tool).toMatchObject({
      ok: false, applicationReceipt: { status: "unsent", reason: "writerBusy", sessionId: "chosen-native-chat" },
    });
    const calls = readFileSync(join(fixture.dataDir, "native-calls.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(calls.filter(call => call.method === "turn/start").map(call => call.params.threadId)).toEqual(["chosen-native-chat", "chosen-native-chat"]);
    expect(calls.filter(call => call.method === "turn/start")[1].params).toMatchObject({ model: "next-model", effort: "high" });
    expect(calls.some(call => ["thread/start", "thread/inject_items"].includes(call.method))).toBe(false);
    writeFileSync(join(fixture.dataDir, "native-history.json"), JSON.stringify(native));
    fixture.plan(bot.id, { steps: [
      { tool: "codex_threads", arguments: { application: "codex", action: "bindings" } },
      { tool: "run_cli", arguments: { application: "codex", threadId: "chosen-native-chat", task: "retry after release" } },
    ], reply: "The original conversation continued." });
    await fixture.turn(bot, "The writer has released the project. Continue it now.");
    const history = JSON.parse(readFileSync(join(fixture.dataDir, "native-history.json"), "utf8"));
    expect(history.turns["chosen-native-chat"]).toHaveLength(4);
    const config = await fixture.request("GET", "/api/bots?messages=0");
    expect(config.bots.find((entry: any) => entry.id === bot.id).modelSelection.instanceId).toBe("pi-agent");
  } finally { await fixture.close(); }
}, 90_000);
