import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { TeamMemory } from "./team-memory.ts";
import { archiveRetiredGroupContext } from "./retired-group-context.ts";
import { removeTempDir } from "./testing/cleanup.ts";

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "aibot-account-memory-")); });
afterEach(async () => { await removeTempDir(dir); });
const source = { botId: "writer", botName: "Writer", threadId: "writer-thread", at: Date.now() };

it("shares accepted facts across Bot groups without importing legacy group notes", () => {
  const legacyPath = join(dir, "team-memory.json");
  const legacy = new TeamMemory(legacyPath);
  const old = legacy.propose("Finance", { kind: "term", name: "Old group secret", detail: "Only kept as historical data." }, source);
  legacy.resolve("Finance", old.entry.id, "accept");
  const bytes = readFileSync(legacyPath, "utf8");
  const shared = new TeamMemory(join(dir, "account-memory.json"), { scope: "account" });
  expect(shared.list("Finance")).toEqual([]);
  const added = shared.propose("Finance", { kind: "term", name: "Project Atlas", detail: "The account's reporting project." }, source);
  shared.resolve("Finance", added.entry.id, "accept");
  expect(shared.list("Design").map(entry => entry.name)).toEqual(["Project Atlas"]);
  expect(shared.systemPrompt("Design")).toBe(shared.systemPrompt("Finance"));
  expect(shared.systemPrompt("Design")).toContain("Account shared memory");
  expect(shared.search("Design", "Atlas", 5)).toHaveLength(1);
  expect(shared.systemPrompt("Design")).not.toContain("Old group secret");
  expect(readFileSync(legacyPath, "utf8")).toBe(bytes);
  expect(new TeamMemory(join(dir, "account-memory.json"), { scope: "account" }).list("Other")).toHaveLength(1);
});

it("keeps another account's file isolated and restores the current shared revision on undo", () => {
  const shared = new TeamMemory(join(dir, "account-memory.json"), { scope: "account" });
  const first = shared.propose("One", { kind: "decision", key: "reports/language", name: "Report language", detail: "Chinese" }, source);
  shared.resolve("One", first.entry.id, "accept");
  const next = shared.propose("Two", { kind: "decision", key: "reports/language", name: "Report language", detail: "English" }, source);
  shared.resolve("Two", next.entry.id, "accept");
  const saved = shared.list("Three").find(entry => entry.id === next.entry.id)!;
  expect(shared.undoAccept("Four", saved.id, saved.revision!)).toBe(true);
  expect(shared.list("Five").find(entry => entry.status === "accepted")?.detail).toBe("Chinese");
  mkdirSync(join(dir, "other-account"));
  expect(new TeamMemory(join(dir, "other-account", "account-memory.json"), { scope: "account" }).list("One")).toEqual([]);
});

it("leaves legacy version-one group records untouched instead of importing them", () => {
  const file = join(dir, "team-memory.json");
  const bytes = '{"version":1,"sections":{"Finance":[]}}';
  writeFileSync(file, bytes);
  const shared = new TeamMemory(join(dir, "account-memory.json"), { scope: "account" });
  expect(shared.list("Finance")).toEqual([]);
  expect(readFileSync(file, "utf8")).toBe(bytes);
});

it("archives the original group data once without creating shared facts", () => {
  const old = '{"version":1,"sections":{"Finance":[]}}';
  writeFileSync(join(dir, "team-memory.json"), old);
  writeFileSync(join(dir, "section-contexts.json"), '{"instructions":"legacy group rule"}');
  archiveRetiredGroupContext(dir);
  expect(readFileSync(join(dir, "retired-group-context", "team-memory.json"), "utf8")).toBe(old);
  writeFileSync(join(dir, "team-memory.json"), "later group metadata");
  archiveRetiredGroupContext(dir);
  expect(readFileSync(join(dir, "retired-group-context", "team-memory.json"), "utf8")).toBe(old);
  expect(new TeamMemory(join(dir, "account-memory.json"), { scope: "account" }).list("")).toEqual([]);
});
