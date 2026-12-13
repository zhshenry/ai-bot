import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import type { RoutineActionResult } from "../../shared/routine-app-action.ts";
import * as atomic from "../atomic.ts";
import { syncWorkBuddyCsv } from "./workbuddy-csv.ts";

test("updates the same CSV by period and preserves historic rows and verified claims", () => {
  const folder = mkdtempSync(join(tmpdir(), "aibot-checkin-csv-"));
  const file = join(folder, "checkin-log-main.csv");
  const history = '\uFEFFdate,status,auto_claimed,reward,note\r\n2026-12-08,claimed,1,100,"保留, 原记录\r\n第二行"\r\n';
  const ready: RoutineActionResult = { actionId: "run", connectionId: "workbuddy-desktop", period: "2026-12-09", status: "not-executed", reward: 100, claimedThisRun: false };
  try {
    writeFileSync(file, history);
    syncWorkBuddyCsv(folder, ready);
    expect(readFileSync(file, "utf8")).toContain("2026-12-09,ready,0,100");
    syncWorkBuddyCsv(folder, { ...ready, status: "succeeded", claimedThisRun: true });
    syncWorkBuddyCsv(folder, { ...ready, status: "already-completed", reward: null });
    syncWorkBuddyCsv(folder, { ...ready, status: "unknown", reward: null });
    const saved = readFileSync(file, "utf8");
    expect(saved.startsWith(history)).toBe(true);
    expect(saved).toContain("2026-12-09,claimed,1,100");
    expect(saved.match(/2026-12-09/g)).toHaveLength(1);
    expect(readdirSync(folder)).toEqual(["checkin-log-main.csv"]);
    writeFileSync(file, "wrong,header\r\nkeep,this\r\n");
    expect(() => syncWorkBuddyCsv(folder, ready)).toThrow("unexpected format");
    expect(readFileSync(file, "utf8")).toBe("wrong,header\r\nkeep,this\r\n");
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test("preserves an edit made while replacing the CSV and merges it on the next write", () => {
  const folder = mkdtempSync(join(tmpdir(), "aibot-checkin-edit-"));
  const file = join(folder, "checkin-log-main.csv");
  const header = "date,status,auto_claimed,reward,note\r\n";
  const edited = header + "2026-12-08,claimed,0,100,External edit\r\n";
  const result: RoutineActionResult = { actionId: "run", connectionId: "workbuddy-desktop", period: "2026-12-09", status: "succeeded", claimedThisRun: true, reward: 100 };
  const replacement = vi.spyOn(atomic, "renameWithRetry").mockImplementationOnce((from, to, rename) => {
    writeFileSync(file, edited);
    rename!(from, to);
  });
  try {
    writeFileSync(file, header);
    expect(() => syncWorkBuddyCsv(folder, result)).toThrow("changed during the update");
    expect(readFileSync(file, "utf8")).toBe(edited);
    expect(readdirSync(folder)).toEqual(["checkin-log-main.csv"]);
    syncWorkBuddyCsv(folder, result);
    expect(readFileSync(file, "utf8")).toContain(edited + "2026-12-09,claimed,1,100,");
  } finally {
    replacement.mockRestore();
    rmSync(folder, { recursive: true, force: true });
  }
});
