import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test, vi } from "vitest";
import { anchorFromFile, anchorPath, readAnchor, readSavedPage, writeAnchor } from "./weclaw-history.ts";
import { createHistoryDatabase } from "../testing/weclaw-history.ts";
import { readFileSync } from "node:fs";

const cleanups: Array<() => void> = [];
afterEach(() => { vi.unstubAllEnvs(); for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });

function profile() {
  const root = mkdtempSync(join(tmpdir(), "aibot-weclaw-history-"));
  cleanups.push(() => rmSync(root, { recursive: true, force: true }));
  vi.stubEnv("USERPROFILE", root);
  const folder = join(root, ".local", "share", "weclaw");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, "opencode.db");
  createHistoryDatabase(file);
  return { root, folder, file, data: join(root, "data") };
}

test("a read-only connection sees committed WAL rows without checkpointing", () => {
  const { file } = profile();
  const writer = new DatabaseSync(file);
  expect(writer.prepare("PRAGMA journal_mode = WAL").get()).toMatchObject({ journal_mode: "wal" });
  writer.prepare("INSERT INTO session (id, title, directory, time_created, time_updated) VALUES (?, ?, ?, ?, ?)").run("ses_wal", "WAL", "C:/fixture", 1, 2);
  const page = readSavedPage(file, { offset: 0, limit: 20 });
  expect(page.sessions).toEqual([expect.objectContaining({ id: "ses_wal", directory: "C:/fixture" })]);
  expect(writer.prepare("PRAGMA journal_mode").get()).toMatchObject({ journal_mode: "wal" });
  writer.close();
});

test("a saved source must match the bound install, environment and actual online session dataset", () => {
  const { folder, data } = profile();
  const environment = join(folder, "pro"); mkdirSync(environment);
  const file = join(environment, "opencode.db"); createHistoryDatabase(file);
  const database = new DatabaseSync(file);
  database.prepare("INSERT INTO session VALUES (?, ?, ?, ?, ?)").run("ses_fixture", "Fixture", "C:/fixture", 1, 2); database.close();
  const input = { account: "fixture-user", env: "pro", installPath: "C:/weclaw/weclaw-cli.exe", databasePath: file, verifiedAt: "2026-12-10T00:00:00.000Z" };
  expect(() => anchorFromFile({ ...input, nativeSessions: [{ id: "ses_other", directory: "C:/fixture" }] })).toThrow(/online profile/);
  expect(() => anchorFromFile({ ...input, nativeSessions: [] })).toThrow(/linked/);
  writeAnchor(data, anchorFromFile({ ...input, nativeSessions: [{ id: "ses_fixture", directory: "C:/fixture" }] }));
  expect(readAnchor(data, input.account, input.installPath, "pro").env).toBe("pro");
  expect(() => readAnchor(data, input.account, input.installPath, "lab")).toThrow(/binding/);
  expect(() => readAnchor(data, input.account, "C:/another/weclaw-cli.exe", "pro")).toThrow(/binding/);
});

test("saved pages exclude reasoning and raw tools, bound text sizes, and preserve complete message entries", () => {
  const { file } = profile(), database = new DatabaseSync(file);
  database.prepare("INSERT INTO session VALUES (?, ?, ?, ?, ?)").run("ses_fixture", "Fixture", "C:/fixture", 1, 2);
  const message = database.prepare("INSERT INTO message (id, session_id, role, time_created) VALUES (?, ?, ?, ?)");
  const part = database.prepare("INSERT INTO part VALUES (?, ?, ?, ?)");
  for (let index = 0; index < 23; index++) { message.run(`msg_${index}`, "ses_fixture", "user", index); part.run(`part_${index}`, `msg_${index}`, "text", index === 22 ? "x".repeat(40_000) : `body_${index}`); }
  part.run("reasoning", "msg_22", "reasoning", "PRIVATE_REASONING"); part.run("tool", "msg_22", "tool", "RAW_TOOL_PAYLOAD"); database.close();
  const first = readSavedPage(file, { sessionId: "ses_fixture", offset: 0, limit: 20 });
  expect(first.messages).toHaveLength(20); expect(first.nextOffset).toBe(20);
  expect(first.messages!.at(-1)).toMatchObject({ id: "msg_22", text: "x".repeat(32_000), truncated: true });
  expect(JSON.stringify(first)).not.toMatch(/PRIVATE_REASONING|RAW_TOOL_PAYLOAD/);
  const last = readSavedPage(file, { sessionId: "ses_fixture", offset: first.nextOffset!, limit: 20 });
  expect(last.messages).toHaveLength(3); expect(last.nextOffset).toBeNull();
  expect(new Set([...first.messages!, ...last.messages!].map(row => row.id)).size).toBe(23);
});

test("replaced files, escaped paths, locks, and unknown schemas are refused", () => {
  const { file, data } = profile();
  const anchor = anchorFromFile({ account: "fixture-user", installPath: "C:/weclaw/weclaw-cli.exe", databasePath: file, verifiedAt: "2026-12-09T00:00:00.000Z" });
  writeAnchor(data, anchor);
  expect(readAnchor(data, "FIXTURE-USER").databasePath).toBe(anchor.databasePath);
  const writer = new DatabaseSync(file);
  writer.exec("BEGIN EXCLUSIVE");
  expect(() => readSavedPage(file, { offset: 0, limit: 20 })).toThrow(/busy/i);
  writer.close();
  rmSync(file);
  createHistoryDatabase(file);
  expect(() => readAnchor(data, "fixture-user")).toThrow(/replaced/i);
  const stored = anchorPath(data, "fixture-user");
  const escaped = join(data, "escaped.db");
  writeFileSync(escaped, "");
  const body = JSON.parse(readFileSync(stored, "utf8")) as { databasePath: string };
  body.databasePath = escaped;
  writeFileSync(stored, JSON.stringify(body));
  expect(() => readAnchor(data, "fixture-user")).toThrow(/outside|verified/i);
  const database = new DatabaseSync(file);
  database.exec("PRAGMA user_version = 2");
  database.close();
  expect(() => readSavedPage(file, { offset: 0, limit: 20 })).toThrow(/schema/i);
});

test("bad text parts are not reported as an empty page", () => {
  const { file } = profile();
  const database = new DatabaseSync(file);
  database.prepare("INSERT INTO session VALUES (?, ?, ?, ?, ?)").run("ses_fixture", "Fixture", "C:/fixture", 1, 2);
  database.prepare("INSERT INTO message (id, session_id, role, time_created) VALUES (?, ?, ?, ?)").run("msg_user", "ses_fixture", "user", 1);
  database.prepare("INSERT INTO part (id, message_id, type, text) VALUES (?, ?, ?, ?)").run("part_bad", "msg_user", "text", null);
  database.close();
  expect(() => readSavedPage(file, { sessionId: "ses_fixture", offset: 0, limit: 20 })).toThrow(/schema/i);
});

test("a profile root junction cannot turn another user directory into an authorized history root", () => {
  const f = profile(), outside = mkdtempSync(join(tmpdir(), "aibot-weclaw-foreign-")); cleanups.push(() => rmSync(outside, { recursive: true, force: true }));
  const file = join(outside, "opencode.db"); createHistoryDatabase(file);
  rmSync(f.folder, { recursive: true, force: true }); symlinkSync(outside, f.folder, "junction");
  expect(() => anchorFromFile({ account: "fixture-user", installPath: "owned-cli", databasePath: file, verifiedAt: "2026-12-10T00:00:00.000Z" })).toThrow(/profile|outside|verified/i);
});

test("an anchor from another OS identity is refused and a missing session is not an empty successful history", () => {
  const f = profile(), anchor = anchorFromFile({ account: "fixture-user", installPath: "owned-cli", databasePath: f.file, verifiedAt: "2026-12-10T00:00:00.000Z" });
  writeAnchor(f.data, { ...anchor, sid: "foreign-os-user" });
  expect(() => readAnchor(f.data, "fixture-user")).toThrow(/identity|verified|user/i);
  expect(() => readSavedPage(f.file, { sessionId: "ses_missing", offset: 0, limit: 20 })).toThrow(/session/i);
});
