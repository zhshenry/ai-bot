import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { summarizeTokenUsage } from "./token-usage.ts";
import { appendUsage, flushUsageLedger, readAllUsage, type UsageRow } from "./usage-ledger.ts";

const row = (at: string, extra: Partial<UsageRow> = {}): UsageRow => ({
  at, botId: "bot", botName: "Bot", threadId: "thread", instanceId: "pi", driverKind: "piAgent", model: "fixture",
  input: 100, output: 20, cachedInput: 60, costUsd: null, trigger: { kind: "owner" }, ...extra,
});
const now = new Date("2026-12-01T01:00:00Z");
const directories: string[] = [];
const directory = () => { const path = mkdtempSync(join(tmpdir(), "aibot-token-usage-")); directories.push(path); return path; };
afterEach(() => { for (const path of directories.splice(0)) rmSync(path, { recursive: true, force: true }); });

describe("Token consumption totals", () => {
  it("groups historical models under stable Bot IDs and keeps connections and same-name Bots apart", () => {
    const usage = summarizeTokenUsage([
      row("2026-12-01T00:10:00Z", { botName: "Old name", model: "first", input: 1000, output: 40, cachedInput: 900 }),
      row("2026-12-01T00:30:00Z", { botName: "Renamed", model: "second", input: 200, output: 20 }),
      row("2026-12-01T00:20:00Z", { model: "first", instanceId: "other", input: 300, output: 30 }),
      row("2026-12-01T00:15:00Z", { model: "first", driverKind: "other-driver", input: 400, output: 40 }),
      row("2026-12-01T00:10:00Z", { botId: "another", botName: "Renamed", input: 5000, output: 10 }),
      row("2023-01-01T00:00:00Z", { botId: "deleted", model: "retired", input: 10000, output: 1 }),
    ], "UTC", now);
    expect(usage.byBot.month.map(bot => bot.botId)).toEqual(["another", "bot"]);
    const grouped = usage.byBot.month[1]!;
    expect(grouped).toMatchObject({ botName: "Renamed", input: 1900, output: 130, total: 2030, cachedInput: 1080 });
    expect(grouped.models).toHaveLength(4);
    expect(new Set(grouped.models.map(model => model.key)).size).toBe(4);
    expect(grouped.models.map(model => model.total)).toEqual([1040, 440, 330, 220]);
    expect(usage.byBot.allTime[0]).toMatchObject({ botId: "deleted", models: [expect.objectContaining({ model: "retired" })] });
    for (const period of ["today", "month", "allTime"] as const) {
      for (const metric of ["input", "output", "cachedInput", "total"] as const) {
        expect(usage.byBot[period].reduce((sum, bot) => sum + bot[metric], 0)).toBe(usage[period][metric]);
        for (const bot of usage.byBot[period]) expect(bot.models.reduce((sum, model) => sum + model[metric], 0)).toBe(bot[metric]);
      }
    }
  });

  it("keeps unknown models and missing usage in their groups without counting future or invalid records", () => {
    const usage = summarizeTokenUsage([
      row(now.toISOString(), { model: "", usageStatus: "unavailable" }),
      row(now.toISOString(), { model: "known", usageStatus: "partial", input: 19, output: 3, cachedInput: 99 }),
      row("2026-12-01T01:00:01Z", { botId: "future" }),
      row("invalid", { botId: "invalid" }),
    ], "UTC", now);
    expect(usage.byBot.today).toHaveLength(1);
    expect(usage.byBot.today[0]).toMatchObject({ total: 22, partialTurns: 1, unavailableTurns: 1 });
    expect(usage.byBot.today[0]!.models).toEqual([
      expect.objectContaining({ model: "known", total: 22, cachedInput: 19, partialTurns: 1 }),
      expect.objectContaining({ model: "", total: 0, unavailableTurns: 1 }),
    ]);
    expect(summarizeTokenUsage([], "UTC", now).byBot).toEqual({ today: [], month: [], allTime: [] });
    const boundary = summarizeTokenUsage([row("2026-11-30T16:00:00Z")], "Asia/Shanghai", now);
    expect(boundary.byBot.today[0]!.total).toBe(120);
    expect(summarizeTokenUsage([row("2026-11-30T16:00:00Z")], "UTC", now).byBot.today).toEqual([]);
  });
  it("counts all historical input and output once, including cache and legacy rows", () => {
    const usage = summarizeTokenUsage([
      row("2023-02-01T00:00:00Z", { cachedInput: undefined }),
      row("2026-11-30T15:59:59Z"), row("2026-11-30T16:00:00Z"), row("2026-12-01T00:30:00Z"),
      row("2026-12-01T01:00:01Z"), row("invalid"),
    ], "Asia/Shanghai", now);
    expect(usage).toMatchObject({
      timeZone: "Asia/Shanghai", asOf: now.toISOString(),
      today: { total: 240, input: 200, output: 40, cachedInput: 120 },
      month: { total: 240 }, allTime: { total: 480, input: 400, output: 80, cachedInput: 180 },
    });
  });

  it("uses the viewer's calendar at month boundaries and across daylight saving", () => {
    const rows = [row("2026-11-30T16:00:00Z"), row("2026-12-01T00:30:00Z")];
    expect(summarizeTokenUsage(rows, "UTC", now).today.total).toBe(120);
    expect(summarizeTokenUsage(rows, "America/Los_Angeles", now).month.total).toBe(240);
    const dst = summarizeTokenUsage([row("2026-03-08T05:00:00Z"), row("2026-03-09T03:59:59Z"), row("2026-03-08T04:59:59Z")],
      "America/New_York", new Date("2026-03-09T03:59:59Z"));
    expect(dst.today.total).toBe(240);
    expect(dst.month.total).toBe(360);
  });

  it("keeps missing reports distinct from zero and clamps invalid counts and cache", () => {
    const usage = summarizeTokenUsage([
      row(now.toISOString(), { usageStatus: "unavailable" }),
      row(now.toISOString(), { usageStatus: "partial", input: 10.9, output: -4, cachedInput: 99 }),
      row(now.toISOString(), { input: NaN, output: Infinity, cachedInput: 12 }),
    ], "UTC", now);
    expect(usage.allTime).toEqual({ total: 10, input: 10, output: 0, cachedInput: 10, partialTurns: 1, unavailableTurns: 1 });
    expect(summarizeTokenUsage([], "UTC", now).allTime).toEqual({ total: 0, input: 0, output: 0, cachedInput: 0, partialTurns: 0, unavailableTurns: 0 });
  });
});

describe("all-history Token ledger read", () => {
  it("reads every retained month, invalidates cached files after appends, and excludes future rows", async () => {
    const dataDir = directory();
    for (const at of ["2023-01-01T00:00:00Z", "2025-07-01T00:00:00Z", "2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z"]) appendUsage(dataDir, row(at));
    await flushUsageLedger(dataDir);
    writeFileSync(join(dataDir, "usage", "notes.jsonl"), JSON.stringify(row(now.toISOString())));
    expect(readAllUsage(dataDir, now)).toHaveLength(3);
    appendUsage(dataDir, row("2026-12-01T00:30:00Z"));
    await flushUsageLedger(dataDir);
    expect(summarizeTokenUsage(readAllUsage(dataDir, now), "UTC", now).allTime.total).toBe(480);
  });

  it("treats an absent ledger as empty but fails when an existing month cannot be read", () => {
    const dataDir = directory();
    expect(readAllUsage(dataDir, now)).toEqual([]);
    mkdirSync(join(dataDir, "usage", "2026-12.jsonl"), { recursive: true });
    expect(() => readAllUsage(dataDir, now)).toThrow();
  });
});
