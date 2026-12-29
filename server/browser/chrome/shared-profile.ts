import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import { writeFileAtomic } from "../../atomic.ts";
import { decryptBrowserState, encryptBrowserState } from "../../secret-cipher.ts";
import { browserEngineEncryptionKey, browserProfileDirectory, browserSessionId, browserSessionsDirectory, browserStateBase, shellRestoreKey } from "../../browser-engine.ts";
import { browserRuntimeEnv } from "../../browser-runtime.ts";
import { ProcessRegistry, processAlive } from "./processes.ts";
import { BrowserProfileError, browserRoot, checkShellProfile, profileDir, profileKind, readWorkspaceId, reserveShellProfile } from "./profile.ts";

export function bundledWindows() {
  return process.platform === "win32" && process.arch === "x64" && !!process.env.AI_BOT_RESOURCES_PATH;
}

export function shellSession(key: string) {
  const kind = profileKind(key);
  const id = key.slice(kind.length + 1);
  if (kind === "bot") return browserSessionId(id, "");
  if (kind === "shared" && id !== "guest") return browserSessionId("", id);
}

function populated(dir: string | null) {
  if (!dir) return false;
  const entry = lstatSync(dir, { throwIfNoEntry: false });
  if (!entry) return false;
  if (!entry.isDirectory()) throw new BrowserProfileError("无法核对浏览器登录目录。");
  return readdirSync(dir).some(name => name !== "aibot-uploads");
}

export function sharedProfile(dataDir: string, key: string, session: string, version: string) {
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(version)) throw new BrowserProfileError("无法确认浏览器版本。");
  return { ...inspectSharedProfile(dataDir, key, session, version), version };
}

export function inspectSharedProfile(dataDir: string, key: string, session: string, version?: string) {
  if (session !== shellSession(key)) throw new BrowserProfileError("无法核对浏览器分区。");
  try { return inspectProfile(dataDir, key, session, version); }
  catch (error) {
    if (error instanceof BrowserProfileError) throw error;
    throw new BrowserProfileError("无法核对浏览器登录目录，已保留原配置。");
  }
}

function inspectProfile(dataDir: string, key: string, session: string, version?: string) {
  const legacy = browserProfileDirectory(session, dataDir);
  const root = lstatSync(dirname(legacy), { throwIfNoEntry: false });
  if (root && !root.isDirectory()) throw new BrowserProfileError("无法核对浏览器登录目录。");
  const workspace = readWorkspaceId(dataDir);
  const chrome = workspace && profileDir(dataDir, key, workspace);
  const binding = legacy + ".binding.json";
  const invalid = () => { throw new BrowserProfileError("无法唯一确认原浏览器登录目录，原配置的绑定记录异常或目标缺失。"); };
  const bound = lstatSync(binding, { throwIfNoEntry: false });
  let useLegacy: boolean;
  if (bound) {
    if (!bound.isFile()) return invalid();
    try {
      const entry = JSON.parse(readFileSync(binding, "utf8"));
      if (entry.pending || entry.key !== key || entry.session !== session || typeof entry.legacy !== "boolean") return invalid();
      useLegacy = entry.legacy;
    } catch { return invalid(); }
  } else {
    const dirs = (chrome ? [legacy, chrome] : [legacy]).filter(populated);
    if (dirs.length && (dirs.some(dir => lstatSync(join(dir, "lockfile"), { throwIfNoEntry: false }))
      || new ProcessRegistry(browserRoot(dataDir)).list().some(entry => dirs.includes(entry.userDataDir) && processAlive(entry.pid)))) {
      throw new BrowserProfileError("浏览器登录目录仍在使用，请等待原浏览器关闭。", "Busy");
    }
    if (dirs.length === 2 && chrome) {
      checkShellProfile(legacy, session, version, true);
      checkShellProfile(chrome, key, version);
      throw new BrowserProfileError("发现两份浏览器登录配置，无法唯一确认原浏览器登录目录。两份配置均已保留。请新建并选择一份配置。", "Conflict");
    }
    useLegacy = dirs[0] !== chrome;
  }
  const dir = useLegacy ? legacy : chrome;
  const existed = populated(dir);
  if (!dir || (bound && !existed)) return invalid();
  const owner = useLegacy ? session : key;
  checkShellProfile(dir, owner, version, useLegacy);
  const restore = shellRestoreKey(session, dataDir);
  return { dataDir, dir, key, session, owner, legacy: useLegacy, binding, bound: !!bound, existed, restore,
    state: join(browserSessionsDirectory(browserRuntimeEnv({})), browserStateBase(session, restore) + ".json.enc") };
}

export type SharedProfile = ReturnType<typeof sharedProfile>;

// Chromium on Windows keeps lockfile undeletable until the last profile writer exits.
export function requireReleased(dir: string) {
  if (process.platform !== "win32") return;
  try { unlinkSync(join(dir, "lockfile")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new BrowserProfileError("浏览器登录目录仍在使用，请等待原浏览器关闭。", "Busy");
  }
}

function adoptSession(profile: SharedProfile) {
  const { dataDir, key, state, dir, legacy, existed } = profile;
  const original = legacy ? join(dirname(state), browserStateBase(profile.session) + ".json.enc") : join(dir, "session-cookies.enc");
  if (existsSync(state)) {
    if (!lstatSync(state).isFile()) throw new Error("无法检查原浏览器登录状态。");
    unlinkSync(state);
  }
  if (!existed || !existsSync(original)) return;
  if (!lstatSync(original).isFile()) throw new Error("无法检查原浏览器登录状态。");
  const secret = browserEngineEncryptionKey(dataDir);
  let data;
  try {
    data = JSON.parse(decryptBrowserState(readFileSync(original), legacy ? secret : secret + ":session:" + key));
  } catch { return; }
  const saved = legacy ? data?.cookies : data;
  if (!Array.isArray(saved)) return;
  const cookies = saved.filter(c => c?.session === true && c.partitionKey == null && c.partitionKeyOpaque === undefined);
  mkdirSync(dirname(state), { recursive: true, mode: 0o700 });
  writeFileAtomic(state, encryptBrowserState(JSON.stringify({ cookies, origins: [] }), secret), { mode: 0o600 });
  return original;
}

export function bindProfile(profile: SharedProfile) {
  const { dataDir, dir, owner, version, legacy, binding, key, session } = profile;
  const current = sharedProfile(dataDir, key, session, version);
  if (current.dir !== dir || current.state !== profile.state || (profile.bound && !current.bound)) throw new Error("浏览器登录目录已变更。");
  reserveShellProfile(dir, owner, version, legacy);
  if (current.bound) return;
  mkdirSync(dirname(binding), { recursive: true, mode: 0o700 });
  writeFileSync(binding, JSON.stringify({ key, session, legacy, pending: true }), { mode: 0o600, flag: "wx" });
  let original: string | undefined;
  try {
    original = adoptSession(current);
    writeFileAtomic(binding, JSON.stringify({ key, session, legacy }), { mode: 0o600 });
  } catch (error) {
    unlinkSync(binding);
    throw error;
  }
  if (original) unlinkSync(original);
}
