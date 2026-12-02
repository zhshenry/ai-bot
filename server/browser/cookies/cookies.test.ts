import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { removeTempDir } from "../../testing/cleanup.ts";
import { importCookies, type CookieSink } from "./importer.ts";
import { googleCookie, importSite, writable, type WritableCookie } from "./policy.ts";
import { decryptChromium, deriveCbcKey, readChromium } from "./readers.ts";
import { chromiumKey, firefoxProfiles, locate } from "./sources.ts";
import { chromiumDatabase, fakeKeys, firefoxProfile, fixtureFiles, gcmValue, localState } from "./testing/fixtures.ts";

const folders: string[] = [];
afterAll(async () => { for (const folder of folders) await removeTempDir(folder); });
const home = () => {
  const folder = mkdtempSync(join(tmpdir(), "aibot-cookie-import-"));
  folders.push(folder);
  return folder;
};

// Encrypted by Python's hashlib (PBKDF2) and the OpenSSL command line (AES-128-CBC, IV of 16 spaces), not by the code
// under test: Linux v10 ("peanuts", 1 round, no digest) and v11.
const LINUX_V10 = Buffer.from("763130de80b475a05bf7a01e53e70781dbf6d5", "hex");
const LINUX_V11 = Buffer.from("763131f17dc4093744be3d8576d56252e2b064ef557d8d7769580dfecded47bc6059248235ea94fa6c0d103cd1ad7032f21675", "hex");

const NOW = 1_800_000_000;
const LATER = NOW + 86_400 * 30;

class RecordingSink implements CookieSink {
  readonly written: WritableCookie[] = [];
  async write(cookies: WritableCookie[]) {
    this.written.push(...cookies);
    return { written: cookies.length, refused: 0 };
  }
}

function linuxChrome(folder: string, rows: Parameters<typeof chromiumDatabase>[1]) {
  const root = join(folder, ".config", "google-chrome");
  localState(root, { Default: "Person", "Profile 1": "Work", "Profile 9": "No cookies" });
  chromiumDatabase(join(root, "Default", "Network", "Cookies"), rows).close();
  chromiumDatabase(join(root, "Profile 1", "Cookies"), []).close();
  return root;
}

describe("decrypting Chromium cookie values", () => {
  it("reads Linux values encrypted outside this code", () => {
    const linux = { type: "cbc" as const, v10: deriveCbcKey("peanuts", 1), v11: deriveCbcKey("fixture-keyring-password", 1) };
    expect(decryptChromium(LINUX_V10, linux, "example.com")).toEqual({ value: "linux-value" });
    expect(decryptChromium(LINUX_V11, linux, ".example.com")).toEqual({ value: "keyring-value" });
    expect(decryptChromium(LINUX_V11, { ...linux, v11: null }, ".example.com")).toEqual({ error: "failed" });
    expect(decryptChromium(LINUX_V11, { ...linux, v11: deriveCbcKey("changed-password", 1) }, ".example.com")).toEqual({ error: "failed" });
  });

  it("reads Windows' AES-GCM values with and without the host's digest, and leaves app-bound ones alone", () => {
    const key = randomBytes(32);
    expect(decryptChromium(gcmValue(key, ".example.com", "win-value"), { type: "gcm", key }, ".example.com")).toEqual({ value: "win-value" });
    expect(decryptChromium(gcmValue(key, ".example.com", "old-value", false), { type: "gcm", key }, ".example.com")).toEqual({ value: "old-value" });
    expect(decryptChromium(gcmValue(randomBytes(32), "a.test", "x"), { type: "gcm", key }, "a.test")).toEqual({ error: "failed" });
    expect(decryptChromium(Buffer.from(`v20${"a".repeat(40)}`), { type: "gcm", key }, "a.test")).toEqual({ error: "protected" });
  });

  it("unwraps a Windows profile's key from Local State through DPAPI, and says when there is none to unwrap", async () => {
    const folder = home();
    const root = join(folder, "Local", "Google", "Chrome", "User Data");
    const key = randomBytes(32);
    localState(root, { Default: "Person" }, Buffer.from("dpapi-wrapped"));
    chromiumDatabase(join(root, "Default", "Network", "Cookies"), []).close();
    const files = fixtureFiles(folder, "win32", { env: { LOCALAPPDATA: join(folder, "Local") } });
    // win32 paths over a POSIX fixture folder: only the key's lookup goes through the BrowserFiles here.
    const located = { source: { id: "chrome", name: "Google Chrome", engine: "chromium" as const, root }, profile: { id: "Default", name: "Person", directory: join(root, "Default"), cookies: join(root, "Default", "Network", "Cookies") } };
    const keys = fakeKeys({ windows: key });
    expect(await chromiumKey(files, located, keys)).toEqual({ type: "gcm", key });
    expect(keys.asked).toEqual(["windows:13"]);
    localState(root, { Default: "Person" });
    await expect(chromiumKey(files, located, keys)).rejects.toThrow(/keeps no key/);
  });
});

describe("listing another browser's profiles", () => {

  it("never takes a path from a profile file that climbs out of the browser's folder", () => {
    expect(firefoxProfiles("/r", "[Profile0]\nName=a\nIsRelative=1\nPath=../../etc\n[Profile1]\nName=b\nIsRelative=1\nPath=Profiles/x\n")).toEqual([{ id: "Profiles/x", name: "b", directory: "/r/Profiles/x" }]);
  });
});

describe("importing one site", () => {
  const request = (folder: string, platform: NodeJS.Platform, keys: ReturnType<typeof fakeKeys>, overrides: Partial<Parameters<typeof importCookies>[0]> = {}) => ({
    files: fixtureFiles(folder, platform), keys, scratch: join(folder, "scratch"), source: "chrome", profile: "Default", site: "example.com",
    sink: new RecordingSink(), now: NOW, ...overrides,
  });

  it("never imports Google, and says so instead of asking for a key", async () => {
    const folder = home();
    linuxChrome(folder, [{ host: ".google.com", name: "SID", value: "s", expires: LATER }]);
    const keys = fakeKeys({ linux: "fixture-keyring-password"  });
    expect(await importCookies(request(folder, "linux", keys, { site: "accounts.google.com" }))).toEqual({ ok: false, reason: "google" });
    expect(keys.asked).toEqual([]);
    expect(googleCookie(".google.com", "anything")).toBe(true);
    expect(googleCookie("mail.google.com", "x")).toBe(true);
    expect(googleCookie(".youtube.com", "SID")).toBe(false);
    expect(googleCookie(".notgoogle.com", "SIDCC")).toBe(false);
  });

  it("refuses what is not one site", async () => {
    const folder = home();
    for (const site of ["github.io", "com", "co.uk", "127.0.0.1", "localhost", "javascript:alert(1)", ""]) {
      expect(importSite(site), site).toBeNull();
      expect(await importCookies(request(folder, "linux", fakeKeys({}), { site }))).toEqual({ ok: false, reason: "not-a-site" });
    }
    expect(importSite("https://App.GitHub.com/x")).toBe("github.com");
    expect(importSite("me.github.io")).toBe("me.github.io");
    expect(importSite("shop.example.co.uk")).toBe("example.co.uk");
  });

  it("reads a database the browser still has open, from a copy with its write-ahead log, and deletes the copy", async () => {
    const folder = home();
    const root = join(folder, ".config", "google-chrome");
    localState(root, { Default: "Person" });
    const scratch = join(folder, "scratch");
    mkdirSync(join(scratch, "copy-left-by-a-crash"), { recursive: true });
    writeFileSync(join(scratch, "copy-left-by-a-crash", "Cookies"), "old copy");
    // Still open, in WAL mode, never checkpointed: the rows live only in Cookies-wal.
    const live = chromiumDatabase(join(root, "Default", "Network", "Cookies"), [{ host: ".example.com", name: "wal", value: "in-the-log", expires: LATER }], { wal: true });
    try {
      const sink = new RecordingSink();
      const result = await importCookies(request(folder, "linux", fakeKeys({ linux: "fixture-keyring-password"  }), { sink }));
      expect(result.ok).toBe(true);
      expect(sink.written.map((cookie) => cookie.name)).toEqual(["wal"]);
      expect(readdirSync(scratch)).toEqual([]);
    } finally {
      live.close();
    }
  });

  it("imports from Linux Chromium with Chromium's fixed password and the keyring's, asking the keyring by the browser's name", async () => {
    const folder = home();
    const root = join(folder, ".config", "google-chrome");
    localState(root, { Default: "Person" });
    chromiumDatabase(join(root, "Default", "Cookies"), [
      { host: "example.com", name: "v10", encrypted: LINUX_V10, expires: LATER },
      { host: ".example.com", name: "v11", encrypted: LINUX_V11, expires: LATER },
    ]).close();
    const keys = fakeKeys({ linux: "fixture-keyring-password" });
    const sink = new RecordingSink();
    expect(await importCookies(request(folder, "linux", keys, { sink }))).toMatchObject({ ok: true, imported: 2 });
    expect(sink.written.map((cookie) => cookie.value)).toEqual(["linux-value", "keyring-value"]);
    expect(keys.asked).toEqual(["linux:chrome"]);
  });

  it("says the sign-in could not be read when no value decrypts, not that the site has none", async () => {
    const folder = home();
    linuxChrome(folder, [{ host: ".example.com", name: "session", encrypted: LINUX_V11, expires: LATER }]);
    expect(await importCookies(request(folder, "linux", fakeKeys({ linux: "a-changed-password"  })))).toEqual({ ok: false, reason: "unreadable" });
    expect(await importCookies(request(folder, "linux", fakeKeys({ linux: "fixture-keyring-password"  }), { site: "nowhere.test" }))).toEqual({ ok: false, reason: "nothing-found" });
  });

  it("says a browser's app-bound encryption keeps its cookies to itself", async () => {
    const folder = home();
    const root = join(folder, ".config", "google-chrome");
    localState(root, { Default: "Person" });
    chromiumDatabase(join(root, "Default", "Cookies"), [{ host: ".example.com", name: "a", encrypted: Buffer.from(`v20${"x".repeat(40)}`), expires: LATER }]).close();
    expect(await importCookies(request(folder, "linux", fakeKeys({})))).toEqual({ ok: false, reason: "app-bound" });
  });

  it("imports from Firefox's default container only", async () => {
    const folder = home();
    firefoxProfile(join(folder, ".mozilla", "firefox"), "abc.default", "default", [
      { host: ".example.com", name: "ff", value: "fox", expiry: LATER * 1000, secure: true, sameSite: 0 },
      { host: ".example.com", name: "work", value: "container", expiry: LATER, originAttributes: "^userContextId=2" },
      { host: ".other.test", name: "x", value: "y", expiry: LATER },
    ]);
    const sink = new RecordingSink();
    const result = await importCookies(request(folder, "linux", fakeKeys({}), { source: "firefox", profile: "abc.default", sink }));
    expect(result).toMatchObject({ ok: true, imported: 1 });
    expect(sink.written).toEqual([{ url: "https://example.com/", name: "ff", value: "fox", domain: ".example.com", path: "/", secure: true, httpOnly: false, sameSite: "no_restriction", expirationDate: LATER }]);
  });

  it("finds only profiles the listing offers, never a path a caller names", async () => {
    const folder = home();
    linuxChrome(folder, []);
    const files = fixtureFiles(folder, "linux");
    expect(await locate(files, "chrome", "../../Library")).toBeNull();
    expect(await locate(files, "chrome", "Profile 9")).toBeNull();
    expect(await importCookies(request(folder, "linux", fakeKeys({}), { profile: "/etc" }))).toEqual({ ok: false, reason: "no-source" });
  });
});

describe("the cookies a bot's browser can take", () => {
  it("skips what a browser would refuse or could not keep, and maps the rest", () => {
    const base = { host: ".example.com", name: "n", value: "v", path: "/", secure: true, httpOnly: false, expires: LATER, sameSite: "lax" as const };
    expect(writable({ ...base, name: "__Secure-x", secure: false }, NOW)).toEqual({ skip: "secure-prefix" });
    expect(writable({ ...base, host: "example.com", name: "__Host-x" }, NOW)).toMatchObject({ name: "__Host-x" });
    expect(writable({ ...base, name: "", value: "" }, NOW)).toEqual({ skip: "empty" });
    expect(writable({ ...base, host: ".mail.google.com" }, NOW)).toEqual({ skip: "google" });
    expect(writable({ ...base, path: "x" }, NOW)).toMatchObject({ path: "/" });
  });
});


describe("reading Chromium's table", () => {
  afterEach(() => vi.restoreAllMocks());

  it("asks for the key only when a row of the site is encrypted", async () => {
    const folder = home();
    const file = join(folder, "Cookies");
    chromiumDatabase(file, [{ host: ".example.com", name: "plain", value: "v", expires: LATER }, { host: ".other.test", name: "x", encrypted: LINUX_V11 }]).close();
    const key = vi.fn(async () => ({ type: "cbc" as const, v10: deriveCbcKey("peanuts", 1), v11: deriveCbcKey("fixture-keyring-password", 1) }));
    const read = await readChromium(file, join(folder, "scratch"), "example.com", key);
    expect(read.cookies.map((cookie) => cookie.name)).toEqual(["plain"]);
    expect(key).not.toHaveBeenCalled();
  });
});

