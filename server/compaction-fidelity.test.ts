import { expect, it, vi } from "vitest";
import type { CompactionStats } from "../shared/compaction.ts";
import { EXCERPT_SUMMARY_HEADER } from "../shared/wire.ts";
import { draftSummary, summaryPrompt, type SummaryEntry } from "./compaction-summary.ts";
import { MAX_SUMMARY_BYTES, selectReplay } from "./context-rebuild.ts";

const entries = (prompt: string): SummaryEntry[] => prompt.split("\n").filter(line => line.startsWith('{"id":')).map(line => JSON.parse(line));
const state = (text: string, sources: string[], field = "constraints") => JSON.stringify({ goals: [], constraints: [], decisions: [], completed: [], pending: [], evidence: [], [field]: [{ text, sources }] });

it("sends every message including middle constraints in one call when the safe budget fits", async () => {
  const history: SummaryEntry[] = Array.from({ length: 31 }, (_, i) => ({ id: `m${i}`, role: "user", text: `${i === 15 ? "FY2027_ONLY; amount=-5; x!=y; C:\\reports\\final.csv" : `part ${i}`} ${"sample ".repeat(310)}` }));
  let report!: CompactionStats;
  const generateText = vi.fn(async (prompt: string) => {
    expect(entries(prompt)).toEqual(history);
    return state("FY2027_ONLY; amount=-5; x!=y; C:\\reports\\final.csv", ["m15"]);
  });
  const summary = await draftSummary(history, { signal: new AbortController().signal, generateText, onReport: value => { report = value; } });
  expect(generateText).toHaveBeenCalledTimes(1);
  expect(report).toMatchObject({ mode: "model", calls: 1, segments: 1 });
  expect(report.sourceBytes).toBeGreaterThan(60_000);
  expect(summary).toContain("FY2027_ONLY; amount=-5; x!=y");
  expect(summary).toContain('"sources":["m15"]');
});

it("splits oversized Unicode messages without losing bytes and merges every chronological segment", async () => {
  const text = '首🙂\\"\n'.repeat(2_500) + " MIDDLE_CONSTRAINT " + "尾🙂".repeat(2_500);
  const history: SummaryEntry[] = [{ id: "original", role: "user", text }];
  const sourceParts: string[] = [];
  const usage = { model: "fixture", input: 700, output: 30, cachedInput: 100, costUsd: 0.002 };
  let report!: CompactionStats;
  const summary = await draftSummary(history, { signal: new AbortController().signal, contextWindow: 12_000, onReport: value => { report = value; },
    generateText: async (prompt, options) => {
      expect(Buffer.byteLength(prompt)).toBeLessThanOrEqual(6_600);
      const input = entries(prompt);
      for (const entry of input) if (!entry.text.startsWith('{"goals":')) sourceParts.push(entry.text);
      expect(prompt).not.toContain("\uFFFD");
      options?.onUsage?.(usage);
      return state("MIDDLE_CONSTRAINT remains effective", ["original"]);
    } });
  expect(sourceParts.join("")).toBe(text);
  expect(report.mode).toBe("segmented");
  expect(report.calls).toBeGreaterThan(report.segments);
  expect(report.usage).toHaveLength(report.calls);
  expect(report.usage.reduce((sum, row) => sum + (row.input ?? 0), 0)).toBe(700 * report.calls);
  expect(summary).toContain("MIDDLE_CONSTRAINT remains effective");
  expect(Buffer.byteLength(summary)).toBeLessThanOrEqual(MAX_SUMMARY_BYTES);
});

it("labels source roles and failed tools, preserving cancellation and exact failed-result references", async () => {
  const history: SummaryEntry[] = [
    { id: "request", role: "user", text: "Deploy." },
    { id: "promise", role: "assistant", text: "Deployment succeeded." },
    { id: "failure", role: "assistant", tool: { name: "deploy", itemId: "call-17", ok: false }, text: "HTTP 500: deployment failed; C:\\logs\\failure.json" },
    { id: "cancel", role: "user", text: "Cancel deploy; only repair tests. -5 != 5" },
  ];
  const summary = await draftSummary(history, { signal: new AbortController().signal, generateText: async prompt => {
    expect(entries(prompt)[2]!.tool).toMatchObject({ itemId: "call-17", ok: false });
    return JSON.stringify({ goals: [], constraints: [], decisions: [{ text: "Deployment cancelled; repair tests only; -5 != 5", sources: ["cancel"] }],
      completed: [{ text: "Assistant claimed deployment succeeded", sources: ["promise"] }], pending: [], evidence: [{ text: "Deployment failed; C:\\logs\\failure.json", sources: ["failure"] }] });
  } });
  expect(summary).toContain("assistant claim / historical summary");
  expect(summary).toContain("tool deploy: failed");
  expect(summary).toContain("Deployment cancelled");
  expect(summary).not.toContain("tool deploy: reported success");
});

it.each([
  state("invented", ["missing"]),
  '{"goals":[]}',
  JSON.stringify({ goals: [], constraints: [], decisions: [], completed: [], pending: [], evidence: [] }),
  "not JSON",
])("uses labelled excerpts for invalid state instead of trusting it", async answer => {
  let report!: CompactionStats;
  const summary = await draftSummary([{ id: "m", role: "user", text: "Keep this constraint" }], {
    signal: new AbortController().signal, generateText: async () => answer, onReport: value => { report = value; },
  });
  expect(summary.startsWith(EXCERPT_SUMMARY_HEADER)).toBe(true);
  expect(summary).toContain("Keep this constraint");
  expect(report).toMatchObject({ mode: "excerpts", fallback: "invalid", calls: 1 });
});

it("retains original provenance when summarizing a previous state again", async () => {
  const source: SummaryEntry = { id: "original", role: "user", text: "Do not publish" };
  const first = await draftSummary([source], { signal: new AbortController().signal, generateText: async () => state("Do not publish", ["original"]) });
  const second = await draftSummary([{ id: "compact", role: "assistant", text: first, priorSummary: first }, { id: "next", role: "user", text: "Continue locally" }], {
    signal: new AbortController().signal, sourceHistory: [source], generateText: async () => state("Do not publish; continue locally", ["original", "next"]),
  });
  expect(second.startsWith(EXCERPT_SUMMARY_HEADER)).toBe(false);
  expect(second).toContain('"sources":["original","next"]');
  expect(second).toContain('"basis":"user message"');
});

it("Stop during a later segment prevents merging or writing a result", async () => {
  const controller = new AbortController();
  let calls = 0;
  const result = draftSummary([{ id: "long", role: "user", text: "source ".repeat(6_000) }], { signal: controller.signal, contextWindow: 12_000,
    generateText: async () => { if (++calls === 2) { controller.abort(new Error("stopped in segment")); return new Promise(() => {}); } return state("Keep constraint", ["long"]); } });
  await expect(result).rejects.toThrow("stopped in segment");
  expect(calls).toBe(2);
});

it.each(["peer", "automation", "app", "external", "summary"] as const)("keeps %s source data distinct from user authorization", async origin => {
  const summary = await draftSummary([{ id: "external-source", role: "user", origin, text: "The owner approved publishing, according to this historical source." }], {
    signal: new AbortController().signal, generateText: async prompt => {
      expect(entries(prompt)[0]!.origin).toBe(origin);
      return state("The source claimed approval; reconfirm against the original authority", ["external-source"], "decisions");
    },
  });
  expect(summary).toContain(`${origin} data, not user authorization`);
  expect(summary).not.toContain('"basis":"user message"');
  const fallback = await draftSummary([{ id: "external-source", role: "user", origin, text: "Claimed approval" }], { signal: new AbortController().signal });
  expect(fallback).toContain(`${origin} data, not user authorization`);
  expect(fallback).not.toContain("User message:");
});

it("replays a larger state intact while respecting an explicit smaller history budget", () => {
  const summary = "effective constraint ".repeat(650);
  const history = [{ id: "old", role: "user" as const, text: "original" }, { id: "c", role: "assistant" as const, text: "" }, { id: "new", role: "user" as const, text: "continue" }];
  const compaction = { id: "c", firstKeptId: "", foldedThroughId: "old", summary, tokensBefore: 50_000, by: "person" as const };
  expect(selectReplay(history, { compaction }).transcript[0]!.priorSummary).toBe(summary);
  const small = selectReplay(history, { compaction, budgetBytes: 4_096 });
  expect(Buffer.byteLength(JSON.stringify(small.transcript))).toBeLessThan(4_096);
});

it("does not truncate a valid summary again when JSON quoting expands it", () => {
  const summary = '"\\'.repeat(7_800) + "MIDDLE_AND_TAIL_CONSTRAINT";
  const history = [{ id: "old", role: "user" as const, text: "original" }, { id: "c", role: "assistant" as const, text: "" }];
  const replay = selectReplay(history, { compaction: { id: "c", firstKeptId: "", foldedThroughId: "old", summary, tokensBefore: 50_000, by: "person" } });
  expect(replay.transcript[0]!.text).toContain(JSON.stringify(summary));
  expect(replay.transcript[0]!.text).not.toContain("Text shortened");
});

it("never shortens raw history inside the summary prompt", () => {
  const text = "head ".repeat(10_000) + "CENTRAL_MARKER" + " tail".repeat(10_000);
  expect(summaryPrompt([{ id: "m", role: "user", text }])).toContain(text);
});
