import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CHROME_VERSION } from "../../browser-bundle-release.ts";
import * as engine from "../../browser-engine.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { LocalBackend } from "../backends.ts";
import { FAKE_IDENTITY } from "../testing/fake-chrome.ts";
import * as bundle from "./bundled.ts";
import { ChromeLauncher } from "./launcher.ts";
import { browserRoot, checkShellProfile, ensureProfile, profileDir, recordOpenedBy, reserveShellProfile } from "./profile.ts";
import { ProcessRegistry } from "./processes.ts";

const key = "bot:safety";
const newer = "999.0.0.1";
let dataDir: string;

beforeEach(() => { dataDir = mkdtempSync(join(tmpdir(), "aibot-shell-profile-")); });
afterEach(async () => {
  vi.restoreAllMocks();
  await removeTempDir(dataDir);
});

function snapshot(dir: string) {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).map(entry => {
    const path = join(entry.parentPath, entry.name);
    return [path, entry.isFile() ? readFileSync(path, "hex") : null];
  });
}

function backend() {
  const registry = new ProcessRegistry(browserRoot(dataDir));
  const launch = vi.fn(async () => { throw new Error("unexpected launch"); });
  const local = new LocalBackend({
    dataDir, host: "desktop", platform: "win32", registry, launch,
    binary: async () => ({ path: "/fake/shell", bundledShell: true, identity: { ...FAKE_IDENTITY, product: "HeadlessChrome/" + CHROME_VERSION } }),
    screen: async () => ({ width: 1280, height: 800, deviceScaleFactor: 1 }),
    egressPort: async () => null,
  });
  const open = () => local.open({ key, mode: "headless", fresh: true, viewport: { width: 1280, height: 800 }, downloadDir: join(dataDir, "downloads") });
  return { open, launch, registry };
}

describe("bundled Shell profile preflight", () => {
  it("full Windows Chrome checks the shared agent-browser profile before creating its own", async () => {
    const session = engine.browserSessionId("safety", "");
    const dir = engine.browserProfileDirectory(session, dataDir);
    reserveShellProfile(dir, session, newer, true);
    const before = snapshot(dir);
    const launch = vi.fn(async () => { throw new Error("unexpected launch"); });
    const local = new LocalBackend({
      dataDir, host: "desktop", platform: "win32", launch,
      binary: async () => ({ path: "/fake/chrome", identity: FAKE_IDENTITY }),
      screen: async () => ({ width: 1280, height: 800, deviceScaleFactor: 1 }),
      egressPort: async () => null,
    });
    await expect(local.open({ key, session, mode: "headless", fresh: true, viewport: { width: 1280, height: 800 }, downloadDir: join(dataDir, "downloads") }))
      .rejects.toThrow(/999\.0\.0\.1/);
    expect(launch).not.toHaveBeenCalled();
    expect(snapshot(dir)).toEqual(before);
  });

  it("does not initialize or upgrade a target during a switch check", () => {
    const dir = join(dataDir, "profile");
    checkShellProfile(dir, key, CHROME_VERSION);
    expect(readdirSync(dataDir)).toEqual([]);
    reserveShellProfile(dir, key, CHROME_VERSION);
    const before = snapshot(dir);
    checkShellProfile(dir, key, newer);
    expect(snapshot(dir)).toEqual(before);
  });
  it.each([false, true])("remembers a reservation even when launch never answers (legacy %s)", legacy => {
    const dir = join(dataDir, "profile");
    reserveShellProfile(dir, key, CHROME_VERSION, legacy);
    reserveShellProfile(dir, key, CHROME_VERSION, legacy);
    reserveShellProfile(dir, key, newer, legacy);
    const before = snapshot(dir);
    expect(() => reserveShellProfile(dir, key, CHROME_VERSION, legacy)).toThrow();
    expect(() => reserveShellProfile(dir, "bot:other", newer, legacy)).toThrow();
    expect(snapshot(dir)).toEqual(before);
  });

  it.each(["missing", "corrupt", "incomplete", "wrong owner", "newer record", "newer browser", "version only"])("leaves the directory intact on %s", condition => {
    const dir = profileDir(dataDir, key);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "Local State"), "fixture");
    if (condition === "corrupt") writeFileSync(join(dir, "aibot-profile.json"), "{");
    if (condition === "incomplete") ensureProfile(dataDir, key);
    if (condition === "wrong owner") writeFileSync(join(dir, "aibot-shell-version.json"), JSON.stringify({ key: "bot:other", version: CHROME_VERSION }));
    if (condition === "newer record") recordOpenedBy(ensureProfile(dataDir, key).dir, newer);
    if (condition === "newer browser") writeFileSync(join(dir, "Last Version"), newer);
    if (condition === "version only") writeFileSync(join(dir, "Last Version"), CHROME_VERSION);
    const before = snapshot(dir);
    expect(() => reserveShellProfile(dir, key, CHROME_VERSION)).toThrow();
    expect(snapshot(dir)).toEqual(before);
  });

  it("preserves the identity of a compatible profile and rejects reuse by the legacy driver", () => {
    const { dir } = ensureProfile(dataDir, key);
    recordOpenedBy(dir, CHROME_VERSION);
    reserveShellProfile(dir, key, CHROME_VERSION);
    const before = snapshot(dir);
    expect(() => reserveShellProfile(dir, key, CHROME_VERSION, true)).toThrow();
    expect(snapshot(dir)).toEqual(before);
  });

  it.each(["downgrade", "occupied", "running"])("stops before editing preferences or clearing tabs on %s", async condition => {
    const { open, launch, registry } = backend();
    const { dir } = ensureProfile(dataDir, key);
    recordOpenedBy(dir, condition === "downgrade" ? newer : CHROME_VERSION);
    const release = condition === "occupied" ? registry.reserve(dir) : undefined;
    if (condition === "running") registry.add({ pid: process.pid, ownerPid: process.pid, startTime: null, userDataDir: dir, launchedAt: new Date().toISOString() });
    mkdirSync(join(dir, "Default", "Sessions"));
    writeFileSync(join(dir, "Default", "Sessions", "tab"), "fixture");
    const before = snapshot(dir);
    try {
      await expect(open()).rejects.toThrow();
      expect(launch).not.toHaveBeenCalled();
      expect(snapshot(dir)).toEqual(before);
    } finally { release?.(); }
  });

  it("does not edit another profile via a redirected Default folder", async () => {
    const { open, launch } = backend();
    const dir = profileDir(dataDir, key);
    reserveShellProfile(dir, key, CHROME_VERSION);
    const other = join(dataDir, "other");
    mkdirSync(other);
    writeFileSync(join(other, "Preferences"), '{"fixture":true}');
    symlinkSync(other, join(dir, "Default"), "junction");
    const before = snapshot(other);
    await expect(open()).rejects.toThrow();
    expect(snapshot(other)).toEqual(before);
    expect(launch).not.toHaveBeenCalled();
  });

  it("checks the legacy launcher profile before accepting a bundled launch", async () => {
    const paths = bundle.windowsBundle(dataDir);
    vi.spyOn(bundle, "verifyWindowsBundle").mockReturnValue(paths);
    vi.spyOn(engine, "browserEngineStatus").mockReturnValue({ kind: "ready", binaryPath: paths.engine, managed: true, version: "0.45" });
    const launcher = new ChromeLauncher({ dataDir, platform: "win32", arch: "x64", env: { AI_BOT_RESOURCES_PATH: dataDir } });
    const dir = engine.browserProfileDirectory("safety", dataDir);
    const request = { command: paths.engine, env: {
      AGENT_BROWSER_SESSION: "safety", AGENT_BROWSER_PROFILE: dir, AGENT_BROWSER_EXECUTABLE_PATH: paths.launcher,
    } };
    await launcher.ready(request);
    writeFileSync(join(dir, "Last Version"), newer);
    const before = snapshot(dir);
    await expect(launcher.ready(request)).rejects.toThrow();
    expect(snapshot(dir)).toEqual(before);
  });
});
