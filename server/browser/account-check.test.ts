import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { browserEngineEncryptionKey, browserProfileDirectory, browserRestoreKey, shellRestoreKey } from "../browser-engine.ts";
import * as atomic from "../atomic.ts";
import { decryptBrowserState, encryptBrowserState } from "../secret-cipher.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { profileDir, reserveShellProfile } from "./chrome/profile.ts";
import { bindProfile, inspectSharedProfile, sharedProfile, shellSession } from "./chrome/shared-profile.ts";
import { ProcessRegistry } from "./chrome/processes.ts";

let dataDir: string;
const version = "153.0.0.0", session = "bot-test", key = "bot:test";
const read = () => sharedProfile(dataDir, key, session, version);

beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), "aibot-shell-"));
  vi.stubEnv("USERPROFILE", dataDir);
  vi.stubEnv("HOME", dataDir);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await removeTempDir(dataDir);
});

it("keeps the same binding for either driver and never falls back to an obsolete second directory", () => {
  const first = read();
  expect(first.existed).toBe(false);
  expect(existsSync(first.dir)).toBe(false);
  bindProfile(first);
  reserveShellProfile(profileDir(dataDir, key), key, version);
  expect(read().dir).toBe(first.dir);
  expect(read().bound).toBe(true);
  expect(read().state).toBe(join(dataDir, ".agent-browser", "sessions", "v2@." + shellRestoreKey(session, dataDir) + "." + session + ".json.enc"));
  writeFileSync(first.binding, "{");
  expect(read).toThrow(/无法唯一/);
});

it("adopts exactly one old profile, rejects mismatched owners, versions and ambiguous upgrades", () => {
  const old = browserProfileDirectory(session, dataDir);
  reserveShellProfile(old, session, version, true);
  expect(read().dir).toBe(old);
  expect(() => sharedProfile(dataDir, key, session, "130.0.0.0")).toThrow(/更高版本/);
  expect(() => sharedProfile(dataDir, "bot:someone", session, version)).toThrow(/分区/);
  reserveShellProfile(profileDir(dataDir, key), key, version);
  expect(read).toThrow(/无法唯一/);
  expect(existsSync(join(old, "aibot-shell-version.json"))).toBe(true);
});

it("only inspects a new workspace and refuses to replace a missing or damaged identity with existing profiles", () => {
  expect(read().existed).toBe(false);
  expect(readdirSync(dataDir)).toEqual([]);
  const dir = profileDir(dataDir, key);
  reserveShellProfile(dir, key, version);
  const file = join(dataDir, "browser", "workspace-id");
  unlinkSync(file);
  expect(read).toThrow(/工作区/);
  expect(existsSync(file)).toBe(false);
  writeFileSync(file, "damaged");
  expect(read).toThrow(/工作区/);
  expect(readFileSync(file, "utf8")).toBe("damaged");
});

it("does not classify a busy, incompatible or foreign directory as a safe idle conflict", () => {
  const old = browserProfileDirectory(session, dataDir), dir = profileDir(dataDir, key);
  reserveShellProfile(old, session, version, true);
  reserveShellProfile(dir, key, version);
  expect(read).toThrow(expect.objectContaining({ status: 409, errorKey: "serverError.browser.profileConflict" }));
  const lock = join(old, "lockfile");
  writeFileSync(lock, "held");
  expect(read).toThrow(/仍在使用/);
  expect(readFileSync(lock, "utf8")).toBe("held");
  unlinkSync(lock);
  const registry = new ProcessRegistry(join(dataDir, "browser"));
  registry.add({ pid: process.pid, ownerPid: process.pid, startTime: null, launchedAt: new Date().toISOString(), userDataDir: dir });
  expect(read).toThrow(/仍在使用/);
  expect(registry.list()).toHaveLength(1);
  registry.remove(process.pid);
  reserveShellProfile(dir, key, "999.0.0.0");
  expect(read).toThrow(/更高版本/);
  writeFileSync(join(dir, "aibot-shell-version.json"), JSON.stringify({ key: "bot:other", version }));
  expect(read).toThrow(/归属/);
  expect(existsSync(old + ".binding.json")).toBe(false);
});

it("keeps discovery read-only and requires the actual compatible browser version to bind", () => {
  const dir = profileDir(dataDir, key);
  const installed = "158.0.1.7";
  reserveShellProfile(dir, key, installed);
  const found = inspectSharedProfile(dataDir, key, session);
  expect(found.dir).toBe(dir);
  expect(found).not.toHaveProperty("version");
  expect(read).toThrow(/更高版本/);
  expect(() => sharedProfile(dataDir, key, session, "158")).toThrow(/版本/);
  expect(existsSync(found.binding)).toBe(false);
  writeFileSync(join(dir, "Last Version"), "unverified");
  expect(() => inspectSharedProfile(dataDir, key, session)).toThrow(/版本/);
  writeFileSync(join(dir, "Last Version"), installed);
  bindProfile(sharedProfile(dataDir, key, session, installed));
  expect(inspectSharedProfile(dataDir, key, session).bound).toBe(true);
});

it("does not bind a previously inspected directory while a writer has it open", () => {
  const dir = profileDir(dataDir, key);
  reserveShellProfile(dir, key, version);
  const candidate = read(), lock = join(dir, "lockfile");
  writeFileSync(lock, "occupied");
  expect(() => bindProfile(candidate)).toThrow(/仍在使用/);
  expect(readFileSync(lock, "utf8")).toBe("occupied");
  expect(existsSync(candidate.binding)).toBe(false);
  unlinkSync(lock);
  bindProfile(candidate);
  expect(read().bound).toBe(true);
});

it("rejects a foreign ownership marker and collisions between sanitized session names", () => {
  const dir = profileDir(dataDir, key);
  reserveShellProfile(dir, "bot:other", version);
  expect(read).toThrow(/归属/);
  const shared = sharedProfile(dataDir, "shared:a:b", "a_b", version);
  bindProfile(shared);
  expect(() => sharedProfile(dataDir, "shared:a_b", "a_b", version)).toThrow(/无法唯一/);
  expect(shellSession("temp:guest")).toBeUndefined();
  expect(shellSession("mychrome:mine")).toBeUndefined();
  expect(shellSession("bot:test.team")).not.toBe(session);
  expect(shellSession("shared:team")).toBe("team");
});

it("converts only the active encrypted session backup, never imports an unrelated state", () => {
  const dir = profileDir(dataDir, key);
  reserveShellProfile(dir, key, version);
  const profile = read(), secret = browserEngineEncryptionKey(dataDir);
  expect(profile.dir).toBe(dir);
  const file = join(dir, "session-cookies.enc");
  const cookies = [{ domain: "test.invalid", session: true, value: "fixture" }];
  writeFileSync(file, encryptBrowserState(JSON.stringify(cookies), secret + ":session:" + key));
  mkdirSync(dirname(profile.state), { recursive: true });
  writeFileSync(profile.state, "obsolete");
  const atomicWrite = atomic.writeFileAtomic;
  const commit = vi.spyOn(atomic, "writeFileAtomic").mockImplementation((path, ...args) => {
    if (path === profile.binding) throw new Error("binding failed");
    return atomicWrite(path, ...args);
  });
  try { expect(() => bindProfile(profile)).toThrow("binding failed"); }
  finally { commit.mockRestore(); }
  expect(existsSync(file)).toBe(true);
  const concurrent = read();
  bindProfile(profile);
  bindProfile(concurrent);
  expect(JSON.parse(decryptBrowserState(readFileSync(profile.state), secret))).toEqual({ cookies, origins: [] });
  expect(existsSync(file)).toBe(false);
  expect(read().dir).toBe(dir);
});

it("isolates restore keys by workspace and consumes a verified legacy backup once", () => {
  reserveShellProfile(browserProfileDirectory(session, dataDir), session, version, true);
  const profile = read(), secret = browserEngineEncryptionKey(dataDir);
  const old = join(dirname(profile.state), "v2@." + browserRestoreKey(session) + "." + session + ".json.enc");
  expect(profile.restore).not.toBe(shellRestoreKey(session, join(dataDir,"other")));
  const cookie = { session: true, value: "test" };
  mkdirSync(dirname(old), { recursive: true });
  writeFileSync(old, encryptBrowserState(JSON.stringify({cookies: [cookie, { session: false }], origins: []}), secret));
  bindProfile(profile);
  expect(existsSync(old)).toBe(false);
  expect(JSON.parse(decryptBrowserState(readFileSync(profile.state), secret)).cookies).toEqual([cookie]);
});

it("never treats a cleared profile as confirmation to use a different folder", async () => {
  const profile = read();
  bindProfile(profile);
  await removeTempDir(profile.dir);
  reserveShellProfile(profileDir(dataDir, key), key, version);
  expect(read).toThrow(/无法唯一/);
});
