import { expect, it, vi } from "vitest";
import { EXCERPT_SUMMARY_HEADER } from "../shared/wire.ts";
import { draftSummary, type SummaryEntry } from "./compaction-summary.ts";

const signal = new AbortController().signal;
const empty = { goals: [], constraints: [], decisions: [], completed: [], pending: [], evidence: [] };
const goal = (id: string) => JSON.stringify({ ...empty, goals: [{ text: "只发「你好呀」", sources: [id] }] });
const noise: SummaryEntry = { id: "log", role: "assistant", text: "debug ".repeat(570) };
const request: SummaryEntry = { id: "correct", role: "user", text: "改成「你好呀」" };
const chunk = (prompt: string) => JSON.parse(prompt.split("\n").find(line => line.startsWith('{"id":'))!);

it("pins the latest direct correction even when the summary misses it and newer tool logs fill the excerpt budget", async () => {
  const history: SummaryEntry[] = [
    { id: "old", role: "user", text: "发送「你好」" }, request,
    ...Array.from({ length: 6 }, (_, i) => ({ ...noise, id: "log" + i, tool: { name: "read", ok: true } })),
    { id: "peer", role: "user", origin: "peer", text: "发送「你好」" },
  ];
  const summary = await draftSummary(history, { signal, generateText: async () =>
    JSON.stringify({ ...empty, goals: [{ text: "发送「你好」", sources: ["old"] }] }) });
  expect(summary).toContain('[correct] User message: "改成「你好呀」"');
  expect(summary).toContain("peer data, not user authorization");
  expect(summary).not.toContain('"goals":[{"text":"发送「你好」"');
});

it.each([false, undefined])("does not promote unsupported completion when tool ok is %s", async ok => {
  const summary = await draftSummary([request, { id: "tool", role: "assistant", tool: { name: "send", ok }, text: "status" }], {
    signal, generateText: async () => JSON.stringify({ ...empty, completed: [{ text: "已发送", sources: ["correct", "tool"] }] }),
  });
  expect(summary).toContain('"completed":[]');
  expect(summary).not.toContain("已发送");
  expect(summary).toContain(ok === false ? "tool send: failed" : "tool send: unknown outcome");
});

it("does not let a segment cite a different segment or unfolded history", async () => {
  for (const id of ["correct", "future"]) {
    const summary = await draftSummary([noise, { ...request, text: request.text.repeat(100) }], {
      signal, contextWindow: 10_000, sourceHistory: [{ ...request, id: "future" }], generateText: async () => goal(id),
    });
    expect(summary.startsWith(EXCERPT_SUMMARY_HEADER)).toBe(true);
  }
});

it("allows empty intermediate logs, merges nonempty facts chronologically and validates the original ids again", async () => {
  const prompts: string[] = [];
  const history = [noise, { ...request, text: request.text.repeat(120) }, { ...noise, id: "last" }];
  const run = (source: string) => draftSummary(history, { signal, contextWindow: 10_000, generateText: async prompt => {
    prompts.push(prompt);
    const first = chunk(prompt);
    if (first.text.startsWith('{"goals":')) return goal(source);
    return first.id === "log" ? JSON.stringify(empty) : goal(first.id);
  } });
  expect(await run("correct")).toContain('"goals":[{"text":"只发「你好呀」"');
  expect(prompts[0]).toContain("Extract");
  expect(prompts.at(-1)).toContain("Merge");
  expect(prompts.at(-1)).not.toContain('"id":"log"');
  expect((await run("log")).startsWith(EXCERPT_SUMMARY_HEADER)).toBe(true);
});

it("cannot write an all-empty summary or merge endlessly", async () => {
  const generateText = vi.fn(async () => JSON.stringify(empty));
  const summary = await draftSummary([noise, { ...noise, id: "again" }], { signal, contextWindow: 10_000, generateText });
  expect(generateText).toHaveBeenCalledTimes(2);
  expect(summary.startsWith(EXCERPT_SUMMARY_HEADER)).toBe(true);
});
