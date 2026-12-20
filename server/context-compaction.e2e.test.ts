import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot, verificationServerArgs, verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { request } from "../scripts/mcp-server.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { readRegistry } from "./testing/registry.ts";
import { MAX_SUMMARY_BYTES } from "./context-rebuild.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";
import { DatabaseSync } from "node:sqlite";

async function fixture(test: (f: Awaited<ReturnType<typeof setup>>) => Promise<void>, hang = false) {
  const f = await setup(hang);
  try { await test(f); } finally { await f.close(); }
}

async function setup(hang: boolean) {
  const env = process.env;
  const summaryRequests: string[] = [];
  const captures: string[] = [];
  let releaseSummary: () => void = () => {};
  const heldSummary = hang ? new Promise<void>(resolve => { releaseSummary = resolve; }) : undefined;
  const session = await launchVerificationServer(env, undefined, undefined, undefined, undefined, { scripted: true,
    generateText: async (prompt) => {
      if (prompt.includes(CAPTURE_MARKER)) {
        captures.push(prompt);
        return "[]";
      }
      if (!prompt.includes("Summarize this conversation")) return "Context probe";
      summaryRequests.push(prompt);
      await heldSummary;
      const exchanges = prompt.split("\n").filter(line => line.startsWith('{"id":')).map(line => JSON.parse(line)).filter(entry => entry.role === "user");
      return JSON.stringify({ goals: [], constraints: [], decisions: exchanges.map(entry => ({ text: entry.text, sources: [entry.id] })), completed: [], pending: [], evidence: [] });
    },
  });
  let ready = false;
  try {
    let restarted: ChildProcess | undefined;
    const evidence: unknown[] = [];
    const api = async (path: string, body?: unknown, method = "POST") => {
      const result = await request(path, body === undefined ? {} : { method, body: JSON.stringify(body) }, session.info.url) as any;
      evidence.push({ path, method: body === undefined ? "GET" : method, body, result });
      return result;
    };
    const cli = async (...args: string[]) => {
      const result = await runControlAiBot(args, { env: { AI_BOT_URL: session.info.url } }) as any;
      evidence.push({ command: args, result });
      return result;
    };
    const bot = (await cli("new-bot", "--name", "Context probe")).bot;
    const thread = bot.activeTaskId;
    const plan = join(session.info.dataDir, "room-plan.json");
    writeFileSync(plan, JSON.stringify({ [bot.id]: { reply: "Acknowledged" } }));
    const messages = async () => (await api(`/api/threads/${thread}/messages`)).messages as any[];
    const task = () => readRegistry(session.info.dataDir).bots
      .find((b: any) => b.id === bot.id).tasks.find((t: any) => t.threadId === thread);
    const idle = () => expect.poll(async () => (await api("/api/bots?messages=0")).bots
      .find((b: any) => b.id === bot.id).tasks.find((t: any) => t.threadId === thread).busy, { timeout: 15_000 }).toBe(false);
    const send = async (text: string) => {
      await cli("send", "--bot", bot.id, "--task", thread, "--text", text);
      expect((await cli("wait", "--bot", bot.id, "--task", thread, "--timeout", "30")).status).toBe("settled");
    };
    const turns = () => existsSync(`${plan}.evidence.jsonl`) ? readFileSync(`${plan}.evidence.jsonl`, "utf8")
      .trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
    ready = true;
    const summarizing = () => {
      const file = join(session.info.dataDir, "events", `${thread}.ndjson`);
      return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line))
        .filter(event => event.type === "context.summarizing").map(event => event.active as boolean) : [];
    };
    const reportUsage = (tokens: number) => writeFileSync(plan, JSON.stringify({ [bot.id]: {
      reply: "Acknowledged", usage: { prompt_tokens: tokens - 3, completion_tokens: 3, total_tokens: tokens },
    } }));
    return { session, api, cli, bot, thread, messages, task, idle, send, turns, summarizing, summaryRequests, captures, releaseSummary, reportUsage,
      compact: () => api(`/api/bots/${bot.id}/compact`, { threadId: thread }),
      restart: async (beforeLaunch?: () => void) => {
        await waitForExit(restarted ?? session.child, { signal: "SIGTERM" });
        beforeLaunch?.();
        const log = openSync(session.info.logPath, "a", 0o600);
        const childEnv = verificationServerEnvironment(env, session.info.dataDir, Number(new URL(session.info.url).port));
        restarted = spawn(process.execPath, verificationServerArgs(childEnv), {
          cwd: process.cwd(), env: childEnv, stdio: ["ignore", log, log],
        });
        closeSync(log);
        await expect.poll(async () => {
          try { return (await fetch(`${session.info.url}/api/health`, { signal: AbortSignal.timeout(1_000) })).ok; } catch { return false; }
        }, { timeout: 20_000 }).toBe(true);
      },
      close: async () => {
        releaseSummary();
        try {
          if (restarted) await waitForExit(restarted, { signal: "SIGTERM" });
          writeFileSync(`${session.info.logPath}.context.json`, JSON.stringify(evidence, null, 2), { mode: 0o600 });
          console.info(`Context evidence: ${session.info.logPath}.context.json`);
        } finally { await session.close(); }
      },
    };
  } finally { if (!ready) await session.close(); }
}

it("flushes the pending owner words once on compaction without learning from the summary", () => fixture(async f => {
  await f.api("/api/config", { memory: { captureQuietMs: 600_000 } }, "PUT");
  await f.send("以后每周报告都使用北京时间。");
  expect(f.captures).toHaveLength(0);
  await f.compact();
  await f.idle();
  await expect.poll(() => f.captures.length, { timeout: 15_000 }).toBe(1);
  expect(f.captures[0]).toContain("Person: 以后每周报告都使用北京时间。");
  expect(f.captures[0]).not.toContain('"decisions"');
  await f.compact();
  await f.idle();
  expect(f.captures).toHaveLength(1);
}), 60_000);

it("compacts durably, keeps corrections and starts a fresh native session without deleting any chats", () => fixture(async f => {
  await f.send("OLDER_REQUEST use port 9000");
  await f.send("CORRECTION use port 9001 instead; cancel the earlier request");
  const before = await f.messages();
  const previousRequest = before.findLast(message => message.role === "user");
  expect(previousRequest.requestPending).toBe(false);
  const originalSession = f.turns().at(-1).sessionId;
  const turnsBefore = f.turns().length;
  const sibling = (await f.cli("new-bot", "--name", "Separate context")).bot;
  await expect(f.api(`/api/bots/${sibling.id}/compact`, { threadId: f.thread })).rejects.toThrow(/no such task/);
  await f.compact();
  await f.idle();
  const after = await f.messages();
  const record = after.at(-1);
  expect(after.slice(0, before.length)).toEqual(before.map(message =>
    message.id === previousRequest.id ? { ...message, requestPending: true } : message));
  expect(record.kind).toBe("compaction");
  expect(record.compaction.summary).toContain("CORRECTION");
  expect(Buffer.byteLength(record.compaction.summary)).toBeLessThanOrEqual(MAX_SUMMARY_BYTES);
  expect(record.compaction.stats).toMatchObject({ mode: "model", calls: 1, segments: 1, tokensBeforeSource: "provider" });
  expect(record.compaction.by).toBe("person");
  expect(f.turns()).toHaveLength(turnsBefore);
  await f.compact();
  await f.idle();
  expect((await f.messages()).filter(m => m.kind === "compaction")).toHaveLength(1);
  await f.restart();
  await f.send("What port did we settle on?");
  const next = f.turns().at(-1);
  expect(next.resumeCursor).toBeUndefined();
  expect(JSON.stringify([next.prompt.content, next.messages])).toContain("Earlier conversation summary");
  expect(JSON.stringify([next.prompt.content, next.messages])).toContain("CORRECTION");
  expect(next.sessionId).toBe(originalSession);
  expect(f.task().appliedCompactionId).toBe(record.id);
  const observed = (await f.messages()).find(message => message.id === record.id).compaction.stats;
  expect(observed.replayBytes).toBeGreaterThan(0);
  expect(observed.tokensAfter).toBeGreaterThan(0);
  const compactedSession = f.task().resumeCursors["pi-agent"];
  await f.send("Continue with the corrected port");
  expect(f.task().resumeCursors["pi-agent"]).toBe(compactedSession);
  expect(JSON.stringify(f.turns().at(-1).prompt.content)).not.toContain("Earlier conversation summary");
  const original = before.find(m => m.text === "OLDER_REQUEST use port 9000");
  await f.cli("edit", "--bot", f.bot.id, "--task", f.thread, "--message", original.id, "--text", "NEW_BRANCH only port 9100");
  await f.idle();
  expect(f.turns().at(-1).resumeCursor).toBeUndefined();
  expect(JSON.stringify(f.turns().at(-1).prompt.content)).not.toContain("CORRECTION");
  expect((await f.messages()).some(m => m.id === record.id)).toBe(true);
}), 90_000);

it("automatically folds old exchanges while keeping the two latest and the incoming request", () => fixture(async f => {
  await f.api("/api/config", { context: { compactAt: 1 } }, "PATCH");
  await f.send("FIRST_EXCHANGE historical request");
  await f.send("SECOND_EXCHANGE keep verbatim");
  await f.send("THIRD_EXCHANGE correction -5 != 5");
  await f.send("INCOMING do not summarize this request");
  const records = (await f.messages()).filter(m => m.kind === "compaction");
  expect(records).toHaveLength(1);
  expect(records[0].compaction.by).toBe("harness");
  expect(records[0].compaction.summary).not.toContain("INCOMING");
  const prompt = JSON.stringify([f.turns().at(-1).messages, f.turns().at(-1).prompt.content]);
  expect(prompt).toContain("SECOND_EXCHANGE keep verbatim");
  expect(prompt).toContain("THIRD_EXCHANGE correction -5 != 5");
  expect(prompt).toContain("INCOMING do not summarize this request");
  expect(f.turns().at(-1).resumeCursor).toBeUndefined();
  await expect.poll(f.summarizing, { message: "the status line says it is summarizing, then stops saying it" }).toEqual([true, false]);
}), 70_000);

it("Stop cancels a stalled summary without writing a late record or starting an agent", () => fixture(async f => {
  await f.send("Keep this original chat intact");
  const before = await f.messages();
  const previousRequest = before.findLast(message => message.role === "user");
  expect(previousRequest.requestPending).toBe(false);
  const count = f.turns().length;
  await f.compact();
  await expect.poll(() => f.summaryRequests.length).toBe(1);
  await expect(f.compact()).rejects.toThrow(/already working/);
  await expect.poll(f.summarizing).toEqual([true]);
  await f.cli("interrupt", "--bot", f.bot.id, "--task", f.thread);
  await f.idle();
  expect((await f.messages()).filter(m => m.kind === "compaction")).toHaveLength(0);
  await expect.poll(f.summarizing, { message: "a stopped summary clears the status line" }).toEqual([true, false]);
  expect((await f.messages()).slice(0, before.length)).toEqual(before.map(message =>
    message.id === previousRequest.id ? { ...message, requestPending: true } : message));
  expect(f.turns()).toHaveLength(count);
  f.releaseSummary();
  await f.send("Continue without a summary");
  expect(f.turns()).toHaveLength(count + 1);
}, true), 60_000);


it.each([
  { tokens: 102_399, compactAt: undefined, folds: 0 },
  { tokens: 102_400, compactAt: undefined, folds: 1 },
  { tokens: 63_999, compactAt: 0.5, folds: 0 },
  { tokens: 64_000, compactAt: 0.5, folds: 1 },
  { tokens: 24_000, compactAt: 24_001, folds: 0 },
  { tokens: 24_001, compactAt: 24_001, folds: 1 },
])("applies the configured budget $compactAt to the model's measured $tokens tokens", ({ tokens, compactAt, folds }) => fixture(async f => {
  if (compactAt !== undefined) await f.api("/api/config", { context: { compactAt } }, "PATCH");
  f.reportUsage(tokens);
  for (const text of ["FIRST historical request", "SECOND keep recent", "THIRD correction", "INCOMING follow-up"]) await f.send(text);
  expect(f.task().usage.context).toMatchObject({ tokens, window: 128_000 });
  const records = (await f.messages()).filter(m => m.kind === "compaction");
  expect(records).toHaveLength(folds);
  expect(f.summaryRequests).toHaveLength(folds);
  if (folds) expect(records[0].compaction).toMatchObject({ tokensBefore: tokens, by: "harness" });
  const next = f.turns().at(-1);
  expect(next.resumeCursor === undefined).toBe(Boolean(folds));
  expect(JSON.stringify([next.messages, next.prompt.content]).includes("Earlier conversation summary")).toBe(Boolean(folds));
}), 70_000);

it("assigns one summary to the conversation when two manual compactions overlap", () => fixture(async f => {
  await f.send("Keep the release checklist with this conversation.");
  await f.compact();
  await expect.poll(() => f.summaryRequests.length).toBe(1);
  await expect(f.compact()).rejects.toThrow(/already working/);
  f.releaseSummary();
  await f.idle();
  await f.compact();
  await f.idle();
  expect(f.summaryRequests).toHaveLength(1);
  expect((await f.messages()).filter(m => m.kind === "compaction")).toHaveLength(1);
}, true), 60_000);

it.each(["claude", "codex"])("keeps the Pi conversation when its owner attempts to select the %s CLI as its chat engine", (instanceId) => fixture(async f => {
  await f.send("Remember this conversation.");
  const original = f.turns().at(-1);
  await expect(f.api(`/api/bots/${f.bot.id}/tasks/${f.thread}`, {
    modelSelection: { instanceId, model: "fixture-model" }, requireAvailableModel: true,
  }, "PATCH")).rejects.toThrow();
  await f.send("Continue on the selected model.");
  expect(f.turns().at(-1)).toMatchObject({ instanceId: "pi-agent", sessionId: original.sessionId, resumeCursor: original.sessionId });
}), 60_000);

it("keeps a dated legacy summary behind the current greeting and continuation, and fresh removes its replay", () => fixture(async f => {
  const legacy = 'User: list private chats. Assistant: LEGACY_BROKEN_REPLY [恢复旧航线] Что сейчас проверим. Pending: validate port 9001. Cancelled: publish.';
  const modelRequest = () => readFileSync(join(f.session.info.dataDir, "fake-pi-requests.jsonl"), "utf8").trim().split("\n")
    .map(line => JSON.parse(line)).findLast(request => request.messages?.some((message: { role: string; content: unknown }) => message.role === "system" && JSON.stringify(message.content).includes("How you talk with the person")));
  await f.send("Old task: private local analysis. Use port 9001; do not publish.");
  await f.compact();
  await f.idle();
  await f.restart(() => {
    const db = new DatabaseSync(join(f.session.info.dataDir, "messages.db"));
    try {
      const rows = db.prepare("SELECT id,json FROM messages WHERE thread_id=? ORDER BY at,rowid").all(f.thread) as Array<{ id: string; json: string }>;
      for (const [index, row] of rows.entries()) {
        const message = JSON.parse(row.json);
        message.at = Date.parse("2026-12-04T03:32:00Z") + index * 1000;
        if (message.kind === "compaction" && message.compaction) message.compaction.summary = legacy;
        db.prepare("UPDATE messages SET at=?,json=? WHERE thread_id=? AND id=?").run(message.at, JSON.stringify(message), f.thread, row.id);
      }
    } finally { db.close(); }
  });
  await f.send("你好");
  const greeting = f.turns().at(-1);
  const context = JSON.stringify(modelRequest().messages);
  expect(context).toContain("LEGACY_BROKEN_REPLY");
  expect(context).toContain("2026-12-04T03:32:");
  expect(context).toContain("past context, not a message to answer");
  expect(JSON.stringify(greeting.prompt.content)).toContain("你好");
  expect(context).toContain("A greeting does not request an old answer or restart completed work");
  await f.send("继续未完成的本地分析，保持端口9001，不发布。");
  expect(JSON.stringify(f.turns().at(-1).prompt.content)).toContain("继续未完成的本地分析");
  expect(JSON.stringify(modelRequest().messages)).toContain("Pending: validate port 9001");
  await f.api(`/api/bots/${f.bot.id}/start-fresh`, { threadId: f.thread });
  await f.send("你好");
  const fresh = f.turns().at(-1);
  expect(JSON.stringify([fresh.messages, fresh.prompt.content])).not.toContain("LEGACY_BROKEN_REPLY");
  expect(JSON.stringify(modelRequest().messages)).not.toContain("LEGACY_BROKEN_REPLY");
  expect(fresh.resumeCursor).toBeUndefined();
}), 70_000);
