import { createHash, randomBytes } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** Every Chrome-related file AI Bot keeps lives under `<data dir>/browser`. */
export function browserRoot(dataDir: string): string {
  return join(dataDir, "browser");
}

export class BrowserProfileError extends Error {
  readonly status = 409;
  readonly reason: "Invalid" | "Conflict" | "Busy" | "Newer";
  readonly errorKey: string;
  constructor(message: string, reason: BrowserProfileError["reason"] = "Invalid") {
    super(message);
    this.reason = reason;
    this.errorKey = {
      Invalid: "serverError.browser.profileInvalid",
      Conflict: "serverError.browser.profileConflict",
      Busy: "serverError.browser.profileBusy",
      Newer: "serverError.browser.profileNewer",
    }[reason];
  }
}

const KEY = /^(bot|shared|temp|mychrome|cdp):[A-Za-z0-9._:@-]{1,200}$/;

export type ProfileKind = "bot" | "shared" | "temp" | "mychrome" | "cdp";

export function profileKind(key: string): ProfileKind {
  const match = KEY.exec(key);
  if (!match) throw new Error(`Not a browser profile key: ${key.slice(0, 80)}`);
  return match[1] as ProfileKind;
}

function writeAtomic(path: string, text: string, mode = 0o600): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const temporary = `${path}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(temporary, text, { mode });
  renameSync(temporary, path);
}

function readJson(path: string): unknown {
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; }
}

export function readWorkspaceId(dataDir: string): string | null {
  const root = browserRoot(dataDir), profiles = join(root, "profiles");
  for (const path of [root, profiles]) {
    const entry = lstatSync(path, { throwIfNoEntry: false });
    if (entry && !entry.isDirectory()) throw new BrowserProfileError("无法核对浏览器工作区目录。");
  }
  const file = join(root, "workspace-id");
  const entry = lstatSync(file, { throwIfNoEntry: false });
  if (!entry && (!existsSync(profiles) || !readdirSync(profiles).length)) return null;
  if (entry?.isFile()) {
    const existing = readFileSync(file, "utf8").trim();
    if (/^[0-9a-f]{32}$/.test(existing)) return existing;
  }
  throw new BrowserProfileError("无法核对浏览器工作区标识，已保留原配置。");
}

/** A random 128-bit id per data directory, so a copied or moved workspace never shares a cookie jar with its source. */
export function workspaceId(dataDir: string): string {
  const existing = readWorkspaceId(dataDir);
  if (existing) return existing;
  const id = randomBytes(16).toString("hex");
  writeAtomic(join(browserRoot(dataDir), "workspace-id"), `${id}\n`);
  return id;
}

export function profileHash(workspace: string, key: string): string {
  return createHash("sha256").update(workspace).update("\0").update(key).digest("hex").slice(0, 24);
}

/** A temporary browser's profile sits apart, so the sweep can delete what nothing uses. */
export function profileDir(dataDir: string, key: string, workspace = workspaceId(dataDir)): string {
  const hash = profileHash(workspace, key);
  return join(browserRoot(dataDir), profileKind(key) === "temp" ? "temp" : "profiles", hash);
}

export interface ProfileRecord {
  key: string;
  backend: "local" | "my-chrome" | "cdp-url";
  egress: "direct" | { via: string };
  /** The calibrated identity file this profile was last launched with. */
  identity: string | null;
  /** The newest Chrome that opened it; an older one must not. */
  chromeVersion: string | null;
  createdAt: string;
  migratedFrom?: string;
}

const RECORD_FILE = "aibot-profile.json";

export function readProfileRecord(dir: string): ProfileRecord | null {
  const record = readJson(join(dir, RECORD_FILE)) as ProfileRecord | null;
  return record && typeof record.key === "string" ? record : null;
}

export function writeProfileRecord(dir: string, record: ProfileRecord): void {
  writeAtomic(join(dir, RECORD_FILE), `${JSON.stringify(record, null, 2)}\n`);
}

/**
 * Chrome must never offer to save a password a person typed into a window and
 * later fill it into a page the bot reads; sign-in to Chrome and translation
 * bubbles stay off; tabs and session cookies come back after a restart.
 */
export function profilePreferences(acceptLanguages: string): Record<string, unknown> {
  return {
    session: { restore_on_startup: 1 },
    credentials_enable_service: false,
    profile: { password_manager_enabled: false },
    autofill: { profile_enabled: false, credit_card_enabled: false },
    signin: { allowed: false },
    translate: { enabled: false },
    intl: { accept_languages: acceptLanguages },
  };
}

function merge(into: Record<string, unknown>, from: Record<string, unknown>): Record<string, unknown> {
  for (const [key, value] of Object.entries(from)) {
    const existing = into[key];
    into[key] = value && typeof value === "object" && !Array.isArray(value) && existing && typeof existing === "object" && !Array.isArray(existing)
      ? merge({ ...existing as Record<string, unknown> }, value as Record<string, unknown>)
      : value;
  }
  return into;
}

/** Merges into the profile's Preferences; only while its Chrome is not running, which rewrites the file on exit. */
export function mergePreferences(dir: string, preferences: Record<string, unknown>): void {
  const file = join(dir, "Default", "Preferences");
  const current = readJson(file);
  const base = current && typeof current === "object" && !Array.isArray(current) ? current as Record<string, unknown> : {};
  writeAtomic(file, JSON.stringify(merge(base, preferences)));
}

/** A crash left behind is not offered back to anyone as a "restore pages?" bubble. */
export function markCleanExit(dir: string): void {
  if (!existsSync(join(dir, "Default", "Preferences"))) return;
  mergePreferences(dir, { profile: { exit_type: "Normal", exited_cleanly: true } });
}

/** The tabs Chrome would reopen, so a restart comes back on one blank tab; sign-ins stay. Chrome 153 keeps them in
 * Default/Sessions and Default/Sessions_Encrypted. */
export function forgetOpenTabs(dir: string): void {
  for (const folder of ["Sessions", "Sessions_Encrypted"]) rmSync(join(dir, "Default", folder), { recursive: true, force: true });
}

export interface EnsuredProfile {
  dir: string;
  record: ProfileRecord;
  created: boolean;
}

export function ensureProfile(dataDir: string, key: string, { acceptLanguages = "en-US,en", backend = "local" as ProfileRecord["backend"], now = () => new Date() } = {}): EnsuredProfile {
  const dir = profileDir(dataDir, key);
  const existing = readProfileRecord(dir);
  if (existing) {
    mergePreferences(dir, profilePreferences(acceptLanguages));
    return { dir, record: existing, created: false };
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const record: ProfileRecord = { key, backend, egress: "direct", identity: null, chromeVersion: null, createdAt: now().toISOString() };
  mergePreferences(dir, profilePreferences(acceptLanguages));
  writeProfileRecord(dir, record);
  return { dir, record, created: true };
}

export function checkShellProfile(dir: string, key: string, version: string | undefined, legacy = false): boolean {
  const refuse = () => { throw new BrowserProfileError("原浏览器登录目录版本或归属无法确认。请保留原目录并选择兼容配置。"); };
  const marker = join(dir, "aibot-shell-version.json");
  if (existsSync(dir)) {
    if (!lstatSync(dir).isDirectory()) refuse();
    for (const name of ["Default", "Local State", "Last Version", RECORD_FILE, "aibot-shell-version.json"]) {
      const entry = join(dir, name);
      if (lstatSync(entry, { throwIfNoEntry: false })?.isSymbolicLink()) return refuse();
    }
    const record = readProfileRecord(dir);
    if (legacy && existsSync(join(dir, RECORD_FILE))) return refuse();
    const prior = readJson(marker) as { key?: string; version?: string } | null;
    const versions: unknown[] = [];
    if (existsSync(marker)) {
      if (prior?.key !== key) refuse();
      versions.push(prior?.version);
    }
    if (!legacy && existsSync(join(dir, RECORD_FILE))) {
      if (!record || record.key !== key || record.backend !== "local") return refuse();
      if (record.chromeVersion || !prior) versions.push(record.chromeVersion);
    }
    if (!prior && !record && readdirSync(dir).length) return refuse();
    const last = join(dir, "Last Version");
    if (existsSync(last)) versions.push(readFileSync(last, "utf8").trim());
    if (!versions.length && readdirSync(dir).length) refuse();
    for (const value of versions) {
      if (typeof value !== "string" || !/^\d+\.\d+\.\d+\.\d+$/.test(value)) return refuse();
      if (version && compareVersions(value, version) > 0) throw new BrowserProfileError(`登录目录由更高版本的浏览器 ${value} 写入，不能用 ${version} 打开。请使用兼容配置。`, "Newer");
    }
    if (prior?.version === version) return false;
  }
  return true;
}

export function reserveShellProfile(dir: string, key: string, version: string, legacy = false): void {
  if (!checkShellProfile(dir, key, version, legacy)) return;
  // A process may write to the directory before it answers the DevTools handshake.
  writeAtomic(join(dir, "aibot-shell-version.json"), JSON.stringify({ key, version }));
}

export function compareVersions(a: string, b: string): number {
  const left = a.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const right = b.split(".").map((part) => Number.parseInt(part, 10) || 0);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0);
    if (difference) return Math.sign(difference);
  }
  return 0;
}

/** Why `binaryVersion` may not open this profile: an older Chrome would corrupt what a newer one wrote. */
export function downgradeRefusal(record: ProfileRecord, binaryVersion: string): string | null {
  if (!record.chromeVersion || compareVersions(binaryVersion, record.chromeVersion) >= 0) return null;
  return `This browser profile was last opened by Chrome ${record.chromeVersion}; Chrome ${binaryVersion} is older and would damage it. Update Chrome, or get Chrome for Testing ${record.chromeVersion} in Settings.`;
}

export function recordOpenedBy(dir: string, binaryVersion: string, identityFile?: string): ProfileRecord | null {
  const record = readProfileRecord(dir);
  if (!record) return null;
  const newer = !record.chromeVersion || compareVersions(binaryVersion, record.chromeVersion) > 0;
  const next = { ...record, ...(newer ? { chromeVersion: binaryVersion } : {}), ...(identityFile ? { identity: identityFile } : {}) };
  writeProfileRecord(dir, next);
  return next;
}

/** The version number in a product string such as "Chrome/153.0.8010.12". */
export function versionOf(product: string): string {
  return /(\d+(?:\.\d+){1,3})/.exec(product)?.[1] ?? product;
}

export function removeProfile(dir: string): void {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
