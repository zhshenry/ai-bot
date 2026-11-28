import { readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DATA_DIR } from "./config.ts";
import { compactionBoundary, selectReplay, type CompactionRecord } from "./context-rebuild.ts";
import { historyContinuesAfter, nextCompactionBatchRange } from "./history-progress.ts";
import { historyContext } from "./history-context.ts";
import { closeMessageDb, insertMessage } from "./message-db.ts";
import { buildRecall } from "./recall.ts";
import { dreamBatch, type DreamCursors, type DreamSource } from "./memory-dream.ts";
import { checkDreamFacts } from "./memory-fact-checks.ts";
import { createMemoryUpkeep, type UpkeepEngine } from "./memory-upkeep.ts";
import { flushMemoryJournal } from "./memory-journal.ts";
import { workspaceDir } from "./workspace.ts";
import * as profile from "./profile-learned.ts";
import { callTool, type ToolCallContext } from "./drivers/agents-call.ts";
import { createPiAgentRuntime, PiAgentDriver } from "./drivers/pi-agent.ts";

const bot = { id: "continuous-memory-test", name: "Scout" };
const now = new Date(2026, 10, 26, 12).getTime(), day = 24 * 60 * 60_000;
type Line = ReturnType<DreamSource["activePath"]>[number];
const user = (id: string, at: number, text = "Anna likes short replies") => ({ id, at, text, role: "user", kind: "text" } satisfies Line);
const source = (path: readonly Line[]): DreamSource => ({ tasks: () => [{ threadId: "main", askedAt: now - 100 * day, title: "Continuous chat" }], activePath: () => path });
const collect = (path: readonly Line[], since = now - 7 * day, cursors: DreamCursors = {}) => dreamBatch(source(path), bot.id, since, () => true, undefined, now, cursors);

beforeEach(() => { closeMessageDb();rmSync(DATA_DIR, { recursive: true, force: true }); });
afterEach(async () => { await flushMemoryJournal(bot.id);closeMessageDb();vi.restoreAllMocks();rmSync(DATA_DIR, { recursive: true, force: true }); });

describe("history cursor continuity", () => {
  it("starts at message zero and preserves an exclusive batch cursor", () => {
    expect(nextCompactionBatchRange(null, 50)).toEqual({ fromSeqExclusive: -1, take: 50 });
    expect(nextCompactionBatchRange(49, 50)).toEqual({ fromSeqExclusive: 49, take: 50 });
    expect(historyContinuesAfter(-1, [0, 1, 2])).toBe(true);
    expect(historyContinuesAfter(49, [50, 52])).toBe(false);
  });
  it("refuses a summary that would hide the gap between its anchors", () => {
    const history = ["old", "uncovered correction", "keep", "summary"].map((text, index) => ({ id: String(index), role: "user" as const, text }));
    const record: CompactionRecord & { id: string } = { id: "3", foldedThroughId: "0", firstKeptId: "2", summary: "old decision", tokensBefore: 100, by: "harness" };
    expect(compactionBoundary(history, record)).toBe(0);
    expect(selectReplay(history, { compaction: record }).transcript.some((line) => line.text === "uncovered correction")).toBe(true);
    expect(compactionBoundary(history, { ...record, foldedThroughId: "1" })).toBe(2);
  });
});

describe("recalling a compressed portion of the current chat", () => {
  it("restricts FTS before ranking to authorized old active-path IDs", () => {
    insertMessage("main", { id: "old", role: "user", kind: "text", text: "Amber budget is 125", at: 1 });
    for (let index = 0; index < 25; index++) insertMessage("main", { id: `recent-${index}`, role: "user", kind: "text", text: "Amber budget recent and branch decoy", at: index + 2 });
    insertMessage("foreign", { id: "private", role: "user", kind: "text", text: "Amber budget private 999", at: 100 });
    const input = { botId: bot.id, message: "Amber budget", threadIds: [], currentHistory: { threadId: "main", messageIds: ["old"] }, label: () => "main chat", author: () => "Person" };
    const found = buildRecall(input)!;
    expect(found.text).toContain("125");expect(found.text).toContain('thread_id "main" · message_id "old"');
    expect(found.text).not.toContain("decoy");expect(found.text).not.toContain("999");
    expect(buildRecall({ ...input, currentHistory: { threadId: "main", messageIds: [] } })).toBeNull();
    vi.spyOn(profile, "isForgotten").mockReturnValue(true);
    expect(buildRecall(input)).toBeNull();
  });
  it("reads bounded neighboring original messages and later corrections", async () => {
    const path = [user("before", 1, "Project background"), user("hit", 2, "Use the old endpoint"), user("correction", 3, "Correction: use the new endpoint"), user("large", 4, "修正".repeat(2_000))];
    const nearby = historyContext(path, "hit");
    expect(nearby.map((line) => line.messageId)).toEqual(["before", "correction", "large"]);
    expect(nearby.every((line) => Buffer.byteLength(line.text) <= 1_200)).toBe(true);
    expect(nearby.at(-1)?.truncated).toBe(true);
    expect(historyContext(path, "inactive-branch")).toEqual([]);
    const api = vi.fn(async (_path: string) => ({ text: "Use the old endpoint", role: "user", at: 2, context: nearby }));
    const context: ToolCallContext = { botId: bot.id, threadId: "main", externalRuntime: false, sharedComputers: false, client: { api, apiResponse: async () => ({ ok: true, status: 200, body: {} }) } };
    const result = await callTool("session_search", { thread_id: "main", message_id: "hit" }, context);
    expect(api.mock.calls[0]?.[0]).toContain("/api/internal/session-read?");
    expect(result.text).toContain("Correction: use the new endpoint");
    expect(result.text).toContain("later explicit corrections take precedence");
  });
});

describe("Dream segments within one continuous chat", () => {
  it("uses current message dates even when the chat itself started long ago", () => {
    const batch = collect([user("old", now - 10 * day), user("day-a", now - 2 * day), user("day-b", now - day), user("future", now + day)]);
    expect(batch.conversations).toHaveLength(2);
    expect(batch.conversations.map((item) => item.segment?.cursor)).toEqual(["day-b", "day-a"]);
    expect(new Set(batch.conversations.map((item) => item.threadId)).size).toBe(1);
    expect(batch.hasMore).toBe(false);
  });
  it("separates task periods and excludes guests, automation and their replies", () => {
    const start = now - 2 * 60 * 60_000;
    const batch = collect([user("a", start), { ...user("guest", start + 1), sender: { name: "Guest" } }, { id: "reply", at: start + 2, role: "bot", kind: "text", text: "Guest private answer", requestMessageId: "guest" }, { ...user("automation", start + 3), automation: {} }, user("b", start + 31 * 60_000)]);
    expect(batch.conversations).toHaveLength(2);
    expect(JSON.stringify(batch)).not.toContain("Guest private");expect(JSON.stringify(batch)).not.toContain('"automation"');
    expect(checkDreamFacts("Anna likes short replies", [1, 2], ["Anna likes short replies", "Anna likes short replies"], batch.conversations)).toBe(true);
    expect(checkDreamFacts("Anna likes short replies", [1, 2], ["Anna likes short replies", "Anna likes short replies"], [batch.conversations[0]!, batch.conversations[0]!])).toBe(false);
  });
  it("resumes a bounded same-millisecond backlog by message ID without skipping", () => {
    const path = Array.from({ length: 25 }, (_, index) => user(`m${index}`, now - day, `${index}: ${"x".repeat(500)}${"中".repeat(550)}`));
    const first = collect(path), cursor = first.conversations[0]!.segment!.cursor;
    expect(first.hasMore).toBe(true);
    const second = collect(path, now, { main: cursor });
    const ids = [...first.conversations, ...second.conversations].flatMap((item) => item.segment!.lineIds);
    expect(ids).toHaveLength(path.length);expect(new Set(ids).size).toBe(path.length);expect(second.hasMore).toBe(false);
  });
  it("bounds verbose replies and UTF-8 text without cutting a code point", () => {
    const at = now - day;
    const path: Line[] = [user("owner", at), ...Array.from({ length: 80 }, (_, index) => ({ id: `reply-${index}`, at: at + index + 1, role: "bot", kind: "text", text: "A short reply" })), user("next", at + 100)];
    expect(collect(path).conversations.every((segment) => segment.lines.length <= 50)).toBe(true);
    const unicode = collect([user("long", at, "说明".repeat(4_000))]).conversations[0]!;
    expect(unicode.lines.reduce((size, line) => size + Buffer.byteLength(line.text), 0)).toBeLessThanOrEqual(4_000);
    expect(unicode.lines[0]!.text).not.toContain("\uFFFD");
  });
});

describe("Dream progress and evidence persistence", () => {
  const loop = (path: readonly Line[], engine: UpkeepEngine) => createMemoryUpkeep({
    bots: () => [bot], bot: () => bot, busy: () => false, engine: () => engine, addToAboutMe: () => 0, sourceLabel: () => "main", quietMs: () => 1_000, tidyHour: () => 3, now: () => new Date(now),
    conversations: (_id, since, until, cursors) => dreamBatch(source(path), bot.id, since, () => true, undefined, until, cursors),
  });
  it("learns across dates in the same chat, records exact evidence IDs, and does not relearn after restart", async () => {
    const path = [user("day-a", now - 2 * day), user("day-b", now - day)];
    const generateText = vi.fn(async () => JSON.stringify({ learned: [{ text: "Anna likes short replies", from: [1, 2], evidence: ["Anna likes short replies", "Anna likes short replies"], confidence: 0.9 }] }));
    const result = await loop(path, { generateText }).dream(bot.id);
    expect(result).toMatchObject({ conversations: 1, segments: 2 });expect(result.learned).toHaveLength(1);
    const memory = readFileSync(join(workspaceDir(bot.id), "MEMORY.md"), "utf8");
    expect(memory).toContain("main#day-a");expect(memory).toContain("main#day-b");
    await loop(path, { generateText }).dream(bot.id);
    expect(generateText).toHaveBeenCalledOnce();
  });
  it("keeps cursor progress unchanged on a malformed response and retries the same segments", async () => {
    const path = [user("a", now - 2 * day), user("b", now - day)];
    const failed = await loop(path, { generateText: async () => "not JSON" }).dream(bot.id);
    expect(failed.note).toContain("invalid answer");
    const generateText = vi.fn(async () => "{}");
    expect((await loop(path, { generateText }).dream(bot.id)).segments).toBe(2);
    expect(generateText).toHaveBeenCalledOnce();
  });
  it("rechecks the readable history before writing and preserves forgotten-fact suppression", async () => {
    const path: Line[] = [user("a", now - 2 * day), user("b", now - day)];
    const answer = JSON.stringify({ learned: [{ text: "Anna likes short replies", from: [1, 2], evidence: ["Anna likes short replies", "Anna likes short replies"], confidence: 0.9 }] });
    const changed = await loop(path, { generateText: async () => { path[0] = { ...path[0]!, sender: { name: "Guest" } };return answer; } }).dream(bot.id);
    expect(changed.note).toContain("history changed");expect(changed.learned).toEqual([]);
    path[0] = user("a", now - 2 * day);
    vi.spyOn(profile, "isForgotten").mockReturnValue(true);
    expect((await loop(path, { generateText: async () => answer }).dream(bot.id)).learned).toEqual([]);
  });
  it("persists partial backlog cursors and drains all same-time segments after restart", async () => {
    const path = Array.from({ length: 25 }, (_, index) => user(`m${index}`, now - day, `${index}: ${"x".repeat(500)}${"中".repeat(550)}`));
    const generateText = vi.fn(async () => "{}");
    const first = await loop(path, { generateText }).dream(bot.id);
    const second = await loop(path, { generateText }).dream(bot.id);
    expect(first.segments! + second.segments!).toBe(25);
    await loop(path, { generateText }).dream(bot.id);
    expect(generateText).toHaveBeenCalledTimes(2);
  });
  it("runs single-chat Dream through the actual embedded Pi SDK without tools", async () => {
    const requests: Array<{ tools?: unknown[]; messages: Array<{ content: string | Array<{ type: string; text?: string }> }> }> = [];
    const server = createServer(async (request, response) => {
      let body = "";for await (const chunk of request) body += chunk;
      requests.push(JSON.parse(body));
      const answer = JSON.stringify({ learned: [{ text: "Anna likes short replies", from: [1, 2], evidence: ["Anna likes short replies", "Anna likes short replies"], confidence: 0.9 }] });
      const base = { id: "dream-fixture", object: "chat.completion.chunk", created: 1, model: "fixture-model" };
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.end([
        { ...base, choices: [{ index: 0, delta: { role: "assistant", content: answer }, finish_reason: null }] },
        { ...base, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 20, completion_tokens: 10, total_tokens: 30 } },
      ].map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Fixture address missing");
    const runtime = createPiAgentRuntime({ instanceId: "dream-pi", displayName: "Dream fixture", environment: {}, enabled: true,
      config: PiAgentDriver.decodeConfig({ url: `http://127.0.0.1:${address.port}/v1`, models: ["fixture-model"] }) });
    try {
      const path = [user("day-a", now - 2 * day), user("day-b", now - day)];
      const result = await loop(path, { generateText: (prompt, options) => runtime.generateText!(prompt, options) }).dream(bot.id);
      expect(result).toMatchObject({ conversations: 1, segments: 2 });expect(result.learned).toHaveLength(1);
      expect(requests).toHaveLength(1);expect(requests[0]?.tools ?? []).toHaveLength(0);
      const content = requests[0]?.messages.at(-1)?.content;
      expect(typeof content === "string" ? content : content?.map((part) => part.text ?? "").join("\n")).toContain("History segment main:day-a");
    } finally { await runtime.dispose();await new Promise<void>((resolve) => server.close(() => resolve())); }
  });
});
