import { afterEach, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { piCompaction } from "./pi-compaction.ts";
import { compactionCheckpoint } from "../compaction-checkpoint.ts";
import type { SummaryEntry } from "../compaction-summary.ts";
import type { CompactionStats } from "../../shared/compaction.ts";

const directories: string[] = [];
afterEach(() => { for (const directory of directories.splice(0)) {
  const target = resolve(directory);expect(dirname(target)).toBe(resolve(tmpdir()));expect(basename(target)).toMatch(/^aibot-compaction-/);
  rmSync(target, { recursive: true, force: true });
} });
const history: SummaryEntry[] = Array.from({ length: 5 }, (_, i) => ({ id: `source-${i}`, role: "user", text: "Private synthetic history only. ".repeat(100) }));
const answer = (prompt: string) => JSON.stringify({ goals: [{ text: "Retain the task", sources: [JSON.parse(prompt.split("\n").find(line => line.startsWith('{"id":'))!).id] }], constraints: [], decisions: [], completed: [], pending: [], evidence: [] });
function fixture() {
  const dataDir = mkdtempSync(join(tmpdir(), "aibot-compaction-"));directories.push(dataDir);
  const report = vi.fn<(stats: CompactionStats) => void>(), usage = vi.fn();
  const options = { dataDir, session: "session", threadId: "thread", turnId: "turn", automatic: false, model: "fixture-model", scope: () => "connection-a", budget: () => 10_000, window: () => 10_000,
    report, usage, summarizing: vi.fn(), progress: vi.fn(), generateText: vi.fn(async (prompt: string) => answer(prompt)) };
  const file = join(dataDir, "pi-agent-compactions", "session.json");
  return { options, file, dataDir, report, usage };
}

it("persists validated fragments across controllers, pauses automatic rework and resumes an explicit continuation", async () => {
  const f = fixture();let calls = 0;
  const first = piCompaction({ ...f.options, generateText: async prompt => { if (++calls === 2) throw Object.assign(new Error("fixture sign-in required"), { status: 401 });return answer(prompt); } });
  await expect(first.summarize(history, new AbortController().signal)).rejects.toMatchObject({ text: { key: "serverError.model.contextSummaryFailed" } });
  expect(existsSync(f.file)).toBe(true);
  const automatic = piCompaction({ ...f.options, automatic: true });
  await expect(automatic.summarize(history, new AbortController().signal)).rejects.toMatchObject({ text: { key: "serverError.model.contextSummaryPaused" } });
  expect(f.options.generateText).not.toHaveBeenCalled();
  const generateText = vi.fn(async (prompt: string, input) => { input?.onUsage?.({ model: "fixture-model", input: 7, output: 2 });return answer(prompt); });
  const explicit = piCompaction({ ...f.options, generateText });
  await expect(explicit.summarize(history, new AbortController().signal)).resolves.toContain("Retain the task");
  expect(f.report.mock.calls.at(-1)![0].reused).toBeGreaterThan(0);
  expect(f.usage.mock.calls.filter(([value]) => value.input === 7)).toHaveLength(generateText.mock.calls.length);
  expect(existsSync(f.file)).toBe(true);explicit.applied();explicit.committed();expect(existsSync(f.file)).toBe(false);
  const logs = readdirSync(join(f.dataDir, "pi-agent-compactions")).filter(name => name.endsWith(".ndjson"));
  const records = readFileSync(join(f.dataDir, "pi-agent-compactions", logs[0]), "utf8").trim().split("\n").map(line => JSON.parse(line));
  expect(records.filter(record => record.kind === "compaction")).toHaveLength(3);
  expect(records[0]).toMatchObject({ threadId: "thread", turnId: "turn", model: "fixture-model", contextWindow: 10_000, runtimeVersion: expect.any(String), requests: expect.any(Array) });
  expect(JSON.stringify(records)).not.toContain("Private synthetic history");
});

it("invalidates another connection's checkpoint and can discard disposable corrupted progress", () => {
  const f = fixture(), checkpoint = compactionCheckpoint(f.file, "connection-a", false);
  checkpoint.state.retried = true;checkpoint.save();
  expect(compactionCheckpoint(f.file, "connection-a", true).state.retried).toBe(true);
  expect(compactionCheckpoint(f.file, "connection-b", true).state.retried).toBe(false);
  writeFileSync(f.file, "incomplete fixture JSON");expect(compactionCheckpoint(f.file, "connection-a", true).state.states).toEqual({});
});

it("never stores a late result after Stop and still records the cancelled attempt", async () => {
  const f = fixture(), abort = new AbortController();let finish!: (value: string) => void, prompt = "";
  const generateText = vi.fn(async (text: string) => { prompt = text;return new Promise<string>(resolve => { finish = resolve; }); });
  const runtime = piCompaction({ ...f.options, generateText });const pending = runtime.summarize(history, abort.signal);
  await vi.waitFor(() => expect(generateText).toHaveBeenCalledOnce());abort.abort();await expect(pending).rejects.toThrow();
  finish(answer(prompt));await Promise.resolve();expect(existsSync(f.file)).toBe(false);expect(f.report).not.toHaveBeenCalled();
  const file = readdirSync(join(f.dataDir, "pi-agent-compactions")).find(name => name.endsWith(".ndjson"))!;
  expect(JSON.parse(readFileSync(join(f.dataDir, "pi-agent-compactions", file), "utf8")).failureKind).toBe("cancelled");
});

it("records main and automatic-review usage separately without changing their totals", () => {
  const f = fixture(), runtime = piCompaction(f.options);
  runtime.recordUsage("main", { model: "fixture-model", input: 10, output: 2 });runtime.recordUsage("review", { model: "fixture-model", input: 3, output: 1 });
  expect(f.usage).not.toHaveBeenCalled();
  const file = readdirSync(join(f.dataDir, "pi-agent-compactions")).find(name => name.endsWith(".ndjson"))!;
  const rows = readFileSync(join(f.dataDir, "pi-agent-compactions", file), "utf8").trim().split("\n").map(line => JSON.parse(line));
  expect(rows.map(row => row.purpose)).toEqual(["main", "review"]);expect(rows.map(row => row.usage.input)).toEqual([10, 3]);
});
