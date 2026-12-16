import { mkdirSync, mkdtempSync, readFileSync, symlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, expect, test, vi } from "vitest";
import { removeTempDir } from "../testing/cleanup.ts";
import { createWeclawChatTable } from "../testing/weclaw-desktop.ts";
import { readWeclawChatRegistry } from "./weclaw-chats.ts";

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => { for (const close of cleanups.splice(0).reverse()) await close(); vi.unstubAllEnvs(); });
const identity = { account: "owner", env: "pro", uuid: "native-uuid-a" };

function fixture() {
  const base = resolve(".aibot-scratch/verify-tools"); mkdirSync(base, { recursive: true });
  const home = mkdtempSync(join(base, "weclaw-chat-registry-")); cleanups.push(() => removeTempDir(home));
  const roaming = join(home, "AppData/Roaming"), folder = join(roaming, "weclaw-desktop/sqlite/pro"); mkdirSync(folder, { recursive: true });
  vi.stubEnv("USERPROFILE", home); vi.stubEnv("APPDATA", roaming);
  const file = join(folder, "home.sqlite"), database = new DatabaseSync(file); cleanups.push(() => database.close());
  database.exec("PRAGMA journal_mode = WAL"); createWeclawChatTable(database);
  const put = (agent: string, uuid: string, title: string | null, typeId = agent) => database.prepare('INSERT INTO Chat (Id, Uuid, Title, TypeId) VALUES (?, ?, ?, ?)').run(agent, uuid, title, typeId);
  return { home, roaming, folder, file, database, put };
}

test("a missing native UUID never probes Chat using a W3 account or guesses from stored rows", () => {
  vi.stubEnv("USERPROFILE", "missing-fixture-profile");
  expect(readWeclawChatRegistry("pro", "owner")).toEqual({ state: "unverified", reason: "chat-identity-unverified" });
});

test("the real nullable Chat shape reads current UUID titles and committed WAL without changing vendor bytes", () => {
  const f = fixture(); f.put("agent-one", identity.uuid, "Renamed Desktop title"); f.put("agent-one", "native-uuid-b", "OTHER_ACCOUNT_TITLE");
  f.put("agent-null", identity.uuid, null); f.put("not-an-agent", identity.uuid, "OTHER_CHAT_TYPE", "different-type-id");
  const before = readFileSync(f.file), wal = readFileSync(f.file + "-wal");
  const result = readWeclawChatRegistry("pro", "owner", identity);
  expect(result).toEqual({ state: "verified", chats: [{ agentId: "agent-null", title: null, projectId: null }, { agentId: "agent-one", title: "Renamed Desktop title", projectId: null, sharedId: true }] });
  expect(JSON.stringify(result)).not.toMatch(/OTHER_ACCOUNT_TITLE|OTHER_CHAT_TYPE|native-uuid/);
  expect(readFileSync(f.file)).toEqual(before); expect(readFileSync(f.file + "-wal")).toEqual(wal);
});

test.each([{ ...identity, account: "other" }, { ...identity, env: "lab" }])("account or environment conflict refuses Chat access", observed => {
  const f = fixture(), before = readFileSync(f.file);
  expect(() => readWeclawChatRegistry("pro", "owner", observed)).toThrow(/identity changed/);
  expect(readFileSync(f.file)).toEqual(before);
});

test("UUID matching stays case sensitive and a missing row cannot reveal another account's title", () => {
  const f = fixture(); f.put("agent-one", identity.uuid.toUpperCase(), "OTHER_UUID_TITLE");
  expect(readWeclawChatRegistry("pro", "owner", identity)).toEqual({ state: "verified", chats: [] });
});

test("unknown Chat schema versions and incomplete columns remain unsupported", () => {
  const f = fixture(); f.database.exec("PRAGMA user_version = 2");
  expect(readWeclawChatRegistry("pro", "owner", identity)).toMatchObject({ state: "unavailable", reason: "unsupported-schema" });
  f.database.exec("PRAGMA user_version = 0; DROP TABLE Chat; CREATE TABLE Chat (Id TEXT, Uuid TEXT, Title TEXT, PRIMARY KEY (Id, Uuid))");
  expect(readWeclawChatRegistry("pro", "owner", identity)).toMatchObject({ state: "unavailable", reason: "unsupported-schema" });
});

test("a redirected Chat database cannot escape the current profile", () => {
  const f = fixture(), outside = f.roaming + "-outside"; mkdirSync(outside, { recursive: true });
  cleanups.push(() => removeTempDir(outside));
  const alternate = f.home + "-other-profile"; mkdirSync(alternate, { recursive: true }); cleanups.push(() => removeTempDir(alternate));
  symlinkSync(alternate, join(outside, "weclaw-desktop"), process.platform === "win32" ? "junction" : "dir");
  mkdirSync(join(alternate, "sqlite/pro"), { recursive: true });
  const database = new DatabaseSync(join(alternate, "sqlite/pro/home.sqlite")); database.close();
  vi.stubEnv("APPDATA", outside);
  expect(readWeclawChatRegistry("pro", "owner", identity)).toMatchObject({ state: "unavailable", reason: "offline-source-unverified" });
});
