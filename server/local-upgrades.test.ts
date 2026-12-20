import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { localUpgrades } from "./local-upgrades.ts";

const dir = mkdtempSync(join(tmpdir(), "local-upgrades-"));
const memory = join(dir, "cohort.json");
const routines = join(dir, "routine-upgrade.json");
afterEach(() => {
  for (const file of [memory, routines]) rmSync(file, { force: true });
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it("opens both existing v1 formats without enrolling later items or rewriting completed records", () => {
  const existing = { version: 1, tasks: [{ id: "done", fingerprint: "original", deferred: false }] };
  writeFileSync(routines, JSON.stringify(existing, null, 2));
  writeFileSync(memory, JSON.stringify({ cutoff: 42, ids: ["bot"] }));
  const unexpected = vi.fn((): never => { throw new Error("already enrolled"); });
  const tasks = localUpgrades.routinesV1(routines, unexpected, unexpected);
  const bots = localUpgrades.memoryV1(memory, unexpected, unexpected);
  expect(bots.data).toEqual({ cutoff: 42, ids: ["bot"] });
  expect(tasks.data).toEqual(existing);
  expect(tasks.attempt("done", unexpected)).toBe(false);
  expect(bots.attempt("new", unexpected)).toBe(false);
  expect(unexpected).not.toHaveBeenCalled();
  expect(readFileSync(routines, "utf8")).toBe(JSON.stringify(existing, null, 2));
});

it("keeps failed or busy items pending and checkpoints successful siblings across restarts", () => {
  const log = vi.fn();
  const create = vi.fn(() => ({ version: 1 as const, tasks: ["busy", "failed", "done"].map(id => ({ id, fingerprint: id, deferred: true })) }));
  const first = localUpgrades.routinesV1(routines, create, log);
  expect(first.attempt("busy", () => false)).toBe(false);
  expect(first.attempt("failed", () => { throw new Error("offline"); })).toBe(false);
  expect(log).toHaveBeenCalledOnce();
  expect(first.attempt("done", () => true)).toBe(true);
  first.flush();
  const resumed = localUpgrades.routinesV1(routines, create, log);
  expect(create).toHaveBeenCalledOnce();
  expect([...resumed.pending]).toEqual(["busy", "failed"]);
  expect(resumed.attempt("failed", () => true)).toBe(true);
  expect(resumed.attempt("failed", () => true)).toBe(false);
});

it("does not replace a damaged or unsupported marker or interrupt another upgrade", () => {
  const create = vi.fn((): never => { throw new Error("already enrolled"); });
  for (const text of ["{", '{"version":2,"tasks":[]}']) {
    writeFileSync(routines, text);
    expect(() => localUpgrades.routinesV1(routines, create, vi.fn())).toThrow();
    expect(readFileSync(routines, "utf8")).toBe(text);
  }
  localUpgrades.memoryV1(memory, () => ({ cutoff: 10, ids: [] }), vi.fn());
  expect(localUpgrades.memoryV1(memory, create, vi.fn()).pending.size).toBe(0);
  expect(create).not.toHaveBeenCalled();
});
