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
