import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { formatQuestionAnswers } from "../../../shared/ask-question.ts";
import type { ProviderInstance, RuntimeEvent } from "../../contracts.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { createAcpDriver, type AcpSupport } from "./core.ts";
import { AcpForkSupportCache, forkAcpSession, supportsAcpSessionFork } from "./fork.ts";
import { backfillPermissionToolCall, rememberToolCall, type AcpTurn } from "./turn-state.ts";

describe("ACP session/fork capability probe, version cache, and RPC verification", () => {
  it("recognizes boolean true and non-null object sessionCapabilities.fork", () => {
    expect(supportsAcpSessionFork({ agentCapabilities: { sessionCapabilities: { fork: true } } })).toBe(true);
    expect(supportsAcpSessionFork({ agentCapabilities: { sessionCapabilities: { fork: {} } } })).toBe(true);
    expect(supportsAcpSessionFork({ agentCapabilities: { sessionCapabilities: { fork: { experimental: true } } } })).toBe(true);
    expect(supportsAcpSessionFork({ agentCapabilities: { sessionCapabilities: { fork: false } } })).toBe(false);
    expect(supportsAcpSessionFork({ agentCapabilities: { sessionCapabilities: { fork: null } } })).toBe(false);
    expect(supportsAcpSessionFork({ agentCapabilities: { sessionCapabilities: {} } })).toBe(false);
    expect(supportsAcpSessionFork(null)).toBe(false);
  });

  it("caches per (cliPath, cliVersion) so upgrading the CLI invalidates old capability entries", () => {
    const cache = new AcpForkSupportCache();
    expect(cache.get("/bin/grok", "2.0.0")).toBeUndefined();
    expect(cache.recordInitialize("/bin/grok", "2.0.0", { agentCapabilities: { sessionCapabilities: { fork: false } } })).toBe(false);
    expect(cache.get("/bin/grok", "2.0.0")).toBe(false);
    // Upgraded CLI version misses the old cache entry and records new capability.
    expect(cache.get("/bin/grok", "2.1.0")).toBeUndefined();
    expect(cache.recordInitialize("/bin/grok", "2.1.0", { agentCapabilities: { sessionCapabilities: { fork: {} } } })).toBe(true);
    expect(cache.get("/bin/grok", "2.1.0")).toBe(true);

    cache.deleteForCli("/bin/grok");
    expect(cache.get("/bin/grok", "2.1.0")).toBeUndefined();
  });

  it("invokes session/fork and rejects empty or unchanged sessionId", async () => {
    const rpc = vi.fn().mockResolvedValue({ sessionId: "sess-fork-2" });
    const forked = await forkAcpSession(rpc, { sessionId: "sess-1", cwd: "C:/work", mcpServers: [{ name: "m" }] });
    expect(forked).toEqual({ sessionId: "sess-fork-2", raw: { sessionId: "sess-fork-2" } });
    expect(rpc).toHaveBeenCalledWith("session/fork", { sessionId: "sess-1", cwd: "C:/work", mcpServers: [{ name: "m" }] }, undefined);

    await expect(forkAcpSession(vi.fn().mockResolvedValue({ sessionId: "sess-1" }), { sessionId: "sess-1", cwd: "C:/work" }))
      .rejects.toThrow("source sessionId");
    await expect(forkAcpSession(vi.fn().mockResolvedValue({ sessionId: "  " }), { sessionId: "sess-1", cwd: "C:/work" }))
      .rejects.toThrow("did not return a new sessionId");
    await expect(forkAcpSession(vi.fn(), { sessionId: "", cwd: "C:/work" })).rejects.toThrow("non-empty source sessionId");
    await expect(forkAcpSession(vi.fn(), { sessionId: "sess-1", cwd: "" })).rejects.toThrow("working directory");
  });
});

describe("ACP tool_call metadata caching and sparse permission backfill", () => {
  it("merges tool_call updates and backfills missing fields on permission requests without overwriting supplied fields", () => {
    const turn = { toolCalls: new Map() } as unknown as AcpTurn;
    rememberToolCall(turn, {
      toolCallId: "tc-1",
      title: "Run tests",
      kind: "execute",
      rawInput: { command: "pnpm test" },
      locations: [{ path: "server/index.ts" }],
    });
    rememberToolCall(turn, {
      toolCallId: "tc-1",
      rawInput: { cwd: "C:/work" },
    });

    expect(backfillPermissionToolCall(turn, { toolCallId: "tc-1" })).toEqual({
      toolCallId: "tc-1",
      title: "Run tests",
      kind: "execute",
      rawInput: { command: "pnpm test", cwd: "C:/work" },
      locations: [{ path: "server/index.ts" }],
    });

    // Preserves fields explicitly supplied by the permission request.
    expect(backfillPermissionToolCall(turn, { toolCallId: "tc-1", title: "Explicit title" })).toMatchObject({
      toolCallId: "tc-1",
      title: "Explicit title",
      kind: "execute",
      rawInput: { command: "pnpm test", cwd: "C:/work" },
    });
  });
});

describe("ACP core 0A.4 hooks (backfill, elicitation/create, decision exemption, vendor notifications)", () => {
  const dirs: string[] = [];
  const instances: ProviderInstance[] = [];

  afterEach(async () => {
    for (const instance of instances.splice(0)) await instance.dispose();
    for (const dir of dirs.splice(0)) removeTempDir(dir);
  });

  function writeFakeAcpScript(dir: string): string {
    const file = join(dir, "fake-acp-0a4.mjs");
    writeFileSync(file, `
import readline from "node:readline";
const rl = readline.createInterface({ input: process.stdin });
let initParams = null;
const pending = new Map();
let nextId = 100;
const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");
const callClient = (method, params) => new Promise((resolve) => {
  const id = nextId++;
  pending.set(id, resolve);
  send({ jsonrpc: "2.0", id, method, params });
});

rl.on("line", async (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.id !== undefined && !msg.method && pending.has(msg.id)) {
    const resolve = pending.get(msg.id);
    pending.delete(msg.id);
    resolve(msg);
    return;
  }
  if (msg.method === "initialize") {
    initParams = msg.params;
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        protocolVersion: 1,
        agentCapabilities: { sessionCapabilities: { fork: {} } },
      },
    });
    return;
  }
  if (msg.method === "session/new") {
    send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "acp-s1" } });
    return;
  }
  if (msg.method === "session/prompt") {
    const sessionId = msg.params.sessionId;
    // 1. Vendor notification outside session/update
    send({ jsonrpc: "2.0", method: "_x.ai/task_updated", params: { taskId: "bg-1", status: "running" } });
    // 2. tool_call followed by sparse session/request_permission carrying only toolCallId
    send({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        sessionId,
        update: {
          sessionUpdate: "tool_call",
          toolCallId: "tc-sparse",
          title: "Run unit tests",
          kind: "execute",
          rawInput: { command: "echo hi-from-cache" },
        },
      },
    });
    const permRes = await callClient("session/request_permission", {
      sessionId,
      toolCall: { toolCallId: "tc-sparse" },
      options: [{ optionId: "allow-1", kind: "allow_once", name: "Allow" }, { optionId: "deny-1", kind: "reject_once", name: "Deny" }],
    });
    // 3. Decision request that must NOT be auto-approved even when allowsAlone is true
    const decisionRes = await callClient("session/request_permission", {
      sessionId,
      toolCall: { toolCallId: "clarify-42", title: "Pick output format?" },
      options: [{ optionId: "opt-json", kind: "allow_once", name: "JSON" }, { optionId: "opt-md", kind: "allow_once", name: "Markdown" }],
    });
    // 4. Standard ACP elicitation/create form
    const elicitRes = await callClient("elicitation/create", {
      mode: "form",
      message: "Provide release tag",
      requestedSchema: {
        type: "object",
        required: ["tag"],
        properties: { tag: { type: "string", title: "Tag" } },
      },
    });
    send({
      jsonrpc: "2.0",
      method: "session/update",
      params: {
        sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: {
            type: "text",
            text: JSON.stringify({
              advertisedElicitation: initParams?.clientCapabilities?.elicitation ?? null,
              permRes: permRes.result,
              decisionRes: decisionRes.result,
              elicitRes: elicitRes.result,
            }),
          },
        },
      },
    });
    send({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
  }
});
`);
    return file;
  }

  it("handles sparse permission backfill, elicitation/create, decision exemption under allowsAlone, and vendor notifications", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aibot-acp-0a4-"));
    dirs.push(dir);
    const script = writeFakeAcpScript(dir);
    const vendorNotifications: unknown[] = [];

    const support: AcpSupport = {
      driverKind: "acp0a4Test",
      displayName: "ACP 0A4 Test",
      models: { default: "m1", options: [{ id: "m1", label: "M1" }] },
      defaultCli: process.execPath,
      nativeSource: "test.acp",
      loginNote: "never",
      spawnArgs: () => [script],
      pickAuthMethod: () => null,
      authFailure: "continue",
      isAuthenticated: () => true,
      elicitationForm: true,
      // Auto-approve everything EXCEPT clarify-* decisions, which core.ts must shield as questions.
      allowsAlone: (_id, _turn, toolCall) => toolCall.kind === "edit",
      isDecisionRequest: (toolCall) => String(toolCall.toolCallId ?? "").startsWith("clarify-"),
      vendorNotification: (msg) => {
        vendorNotifications.push(msg);
      },
    };

    const driver = createAcpDriver(support);
    const instance = await driver.create({
      instanceId: "acp-0a4",
      displayName: "ACP 0A4",
      environment: {},
      enabled: true,
      config: { cli: process.execPath, fullAuto: false },
    });
    instances.push(instance);

    const events: RuntimeEvent[] = [];
    const opened: Array<Extract<RuntimeEvent, { type: "request.opened" }>> = [];
    let completed!: () => void;
    const done = new Promise<void>((resolve) => { completed = resolve; });

    instance.adapter.onEvent((event) => {
      events.push(event);
      if (event.type === "request.opened" && event.requestId) {
        opened.push(event);
        if (event.requestType === "permission") {
          void instance.adapter.respondToRequest("t-1", event.requestId, { behavior: "allow" });
        } else if (event.questions && event.summary.includes("Pick output format")) {
          void instance.adapter.respondToRequest("t-1", event.requestId, {
            behavior: "answer",
            message: formatQuestionAnswers(event.questions, [["JSON"]]),
          });
        } else if (event.questions) {
          void instance.adapter.respondToRequest("t-1", event.requestId, {
            behavior: "answer",
            message: formatQuestionAnswers(event.questions, [["v1.1.0"]]),
          });
        }
      }
      if (event.type === "turn.completed") completed();
    });

    await instance.adapter.sendTurn({
      threadId: "t-1",
      cwd: dir,
      text: "run test flow",
      approvalMode: "full",
    });
    await done;

    // 1. Vendor notification reached hook.
    expect(vendorNotifications).toEqual([
      { jsonrpc: "2.0", method: "_x.ai/task_updated", params: { taskId: "bg-1", status: "running" } },
    ]);

    // 2. Sparse permission request was backfilled with cached command/title/kind.
    const permOpened = opened.find((e) => e.requestType === "permission")!;
    expect(permOpened).toBeDefined();
    expect(permOpened.tool).toBe("shell");
    expect(permOpened.summary).toBe("echo hi-from-cache");
    expect(permOpened.commandLine).toBe("echo hi-from-cache");

    // 3. Decision request & elicitation/create both surfaced as questions (never auto-approved).
    const questionCards = opened.filter((e) => e.requestType === "question");
    expect(questionCards).toHaveLength(2);
    expect(questionCards[0]!.summary).toBe("Pick output format?");
    expect(questionCards[0]!.choices).toEqual(["JSON", "Markdown"]);
    expect(questionCards[1]!.questions?.[0]?.header).toBe("Tag");

    // 4. Verify CLI received advertised elicitation capability and exact structured responses.
    const assistant = events.find((e) => e.type === "item.completed" && e.itemType === "assistant_text") as Extract<RuntimeEvent, { type: "item.completed"; itemType: "assistant_text" }>;
    const summary = JSON.parse(assistant.text);
    expect(summary.advertisedElicitation).toEqual({ form: {} });
    expect(summary.permRes).toEqual({ outcome: { outcome: "selected", optionId: "allow-1" } });
    expect(summary.decisionRes).toEqual({ outcome: { outcome: "selected", optionId: "opt-json" } });
    expect(summary.elicitRes).toEqual({ action: "accept", content: { tag: "v1.1.0" } });
  });
});
