import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import { browserBundleSpec, CHROME_VERSION } from "../../browser-bundle-release.ts";
import { browserEngineStatus, browserProfileDirectory, resolveAgentBrowserBinary } from "../../browser-engine.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { FAKE_IDENTITY } from "../testing/fake-chrome.ts";
import { verifyWindowsBundle, windowsBundle } from "./bundled.ts";
import { identityFile } from "./calibrate.ts";
import { chromeArgs } from "./flags.ts";
import { browserIdentity, headedIdentity, isChromeIdentity } from "./identity.ts";
import { ChromeLauncher } from "./launcher.ts";
import { listProcesses, strays } from "./processes.ts";
import { reserveShellProfile } from "./profile.ts";
import { chromeHost, resolveChromePlan } from "./resolve.ts";

const execFile = vi.hoisted(() => vi.fn());
vi.mock("node:child_process", async original => ({ ...await original<typeof import("node:child_process")>(), execFile }));

vi.mock("../../browser-bundle-release.ts", async (original) => {
  const release = await original<typeof import("../../browser-bundle-release.ts")>();
  const { createHash } = await import("node:crypto");
  return { ...release, browserBundleSpec(target: string) {
    const spec = release.browserBundleSpec(target);
    return { ...spec,
      chrome: { ...spec.chrome, executableSha256: createHash("sha256").update("shell").digest("hex") },
      engine: { ...spec.engine, sha256: createHash("sha256").update("engine").digest("hex") },
    };
  } };
});

const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await removeTempDir(root); });

function fixture() {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), "aibot-bundle-")));
  roots.push(root);
  const bundle = windowsBundle(join(root, "resources"));
  const files = ([[bundle.chrome, "shell"], [bundle.launcher, "launcher"], [bundle.engine, "engine"]] as const).map(([file, contents]) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, contents);
    return { kind: "file", path: relative(bundle.directory, file).replaceAll("\\", "/"), bytes: contents.length,
      sha256: createHash("sha256").update(contents).digest("hex") };
  });
  const manifest = JSON.stringify({ ...browserBundleSpec("win32-x64"), files });
  writeFileSync(bundle.manifest, manifest);
  mkdirSync(bundle.licenses);
  const env = { AI_BOT_RESOURCES_PATH: dirname(bundle.directory), AI_BOT_BROWSER_MANIFEST_SHA256: createHash("sha256").update(manifest).digest("hex") };
  const options = { dataDir: join(root, "data"), platform: "win32" as const, arch: "x64", env };
  const probe = vi.fn((): never => { throw new Error("unexpected system browser probe"); });
  const host = { ...chromeHost(options), list: probe, registryValue: probe, registryKeyExists: probe };
  return { bundle, options: { ...options, host }, probe };
}

const product = `HeadlessChrome/${CHROME_VERSION}`;
const native = {
  userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ${product} Safari/537.36`,
  hints: {
    brands: [{ brand: "HeadlessChrome", version: CHROME_VERSION.split(".")[0]! }],
    fullVersionList: [{ brand: "HeadlessChrome", version: CHROME_VERSION }],
    uaFullVersion: CHROME_VERSION, platform: "Windows", platformVersion: "10.0.0", architecture: "x86", model: "", bitness: "64",
  },
};

describe("the installed Windows browser", () => {
  it("keeps the verified bundle's launcher without a machine installation or when pinned", async () => {
    const { options, bundle, probe } = fixture();
    for (const path of [undefined, bundle.chrome, bundle.launcher]) {
      const host = { ...options.host, env: { ...options.env, AI_BOT_CHROME_PATH: path } };
      expect(resolveChromePlan(host, { managed: true })).toMatchObject({ kind: "chrome", chrome: { source: "bundled", path: bundle.launcher }, fallback: null });
    }
    const legacy = new ChromeLauncher(options);
    expect(legacy.env()).toEqual({});
    await legacy.ready({ command: bundle.engine, env: { AGENT_BROWSER_EXECUTABLE_PATH: bundle.launcher } });
    await expect(legacy.ready({ command: bundle.engine, env: { AGENT_BROWSER_EXECUTABLE_PATH: bundle.chrome } })).rejects.toThrow();
    expect(probe).not.toHaveBeenCalled();
  });

  it("uses the calibrated full browser version for both drivers and blocks downgrades before launch", async () => {
    const { options, bundle } = fixture();
    const executable = join(options.dataDir, "chrome.exe");
    mkdirSync(options.dataDir);
    writeFileSync(executable, "full chrome");
    const env = { ...options.env, AI_BOT_CHROME_PATH: executable };
    const version = "159.0.8154.113";
    const calibrate = vi.fn(async () => ({ ...FAKE_IDENTITY, userAgentMetadata: { ...FAKE_IDENTITY.userAgentMetadata, fullVersion: version } }));
    const full = { ...options, env, host: { ...options.host, env }, calibrate, screen: async () => ({ width: 1280, height: 800 }), log: () => {} };
    const legacy = new ChromeLauncher(full);
    const modern = new ChromeLauncher({ ...full, wrapper: false });
    await expect(legacy.profileVersion()).resolves.toBe(version);
    await expect(modern.profileVersion()).resolves.toBe(version);
    expect(calibrate).toHaveBeenCalledTimes(1);
    const dir = browserProfileDirectory("session", options.dataDir);
    const spec = { command: bundle.engine, env: { ...legacy.env(), AGENT_BROWSER_PROFILE: dir, AGENT_BROWSER_SESSION: "session" } };
    const unrelated = join(options.dataDir, "unrelated");
    await expect(legacy.ready({ ...spec, env: { ...spec.env, AGENT_BROWSER_PROFILE: unrelated } })).rejects.toThrow();
    expect(existsSync(unrelated)).toBe(false);
    await legacy.ready(spec);
    expect(spec.env).toMatchObject({ AGENT_BROWSER_EXECUTABLE_PATH: executable });
    const marker = join(dir, "aibot-shell-version.json");
    expect(JSON.parse(readFileSync(marker, "utf8"))).toEqual({ key: "session", version });
    writeFileSync(join(dir, "Last Version"), "160.0.1.0");
    await expect(legacy.ready(spec)).rejects.toThrow();
    expect(JSON.parse(readFileSync(marker, "utf8")).version).toBe(version);
    writeFileSync(executable, "updated chrome");
    calibrate.mockRejectedValueOnce(new Error("calibration failed"));
    await expect(legacy.profileVersion()).rejects.toThrow(/calibration failed/);
    expect(JSON.parse(readFileSync(marker, "utf8")).version).toBe(version);
    writeFileSync(bundle.engine, "changed engine");
    await expect(modern.binary()).rejects.toThrow();
    await expect(legacy.ready(spec)).rejects.toThrow(/校验失败/);
  });

  it.runIf(process.platform === "win32")("falls back only to the verified package when automatic machine Chrome fails calibration", async () => {
    const { options, bundle } = fixture();
    const executable = join(options.dataDir, "Google", "Chrome", "Application", "chrome.exe");
    mkdirSync(dirname(executable), { recursive: true });
    writeFileSync(executable, "full chrome");
    const env = { ...options.env, ProgramFiles: options.dataDir };
    const host = { ...options.host, env, registryValue: () => options.dataDir, registryKeyExists: () => false };
    const calibrate = vi.fn(async (_path: string) => browserIdentity(native, CHROME_VERSION)).mockRejectedValueOnce(new Error("pipe closed"));
    const legacy = new ChromeLauncher({ ...options, env, host, calibrate, log: () => {} });
    const spec = { command: bundle.engine, env: { ...legacy.env(), AGENT_BROWSER_ARGS: "--my-flag" } };
    await legacy.ready(spec);
    expect(calibrate.mock.calls.map(([path]) => path)).toEqual([executable, bundle.launcher]);
    expect(spec.env).toEqual(expect.objectContaining({ AGENT_BROWSER_EXECUTABLE_PATH: bundle.launcher, AGENT_BROWSER_ARGS: "--my-flag\n--use-angle=default" }));
    await expect(legacy.profileVersion()).resolves.toBe(CHROME_VERSION);
  });

  it("never opens a shared profile with a cached version that disagrees with Chrome", async () => {
    const { options } = fixture();
    const executable = join(options.dataDir, "chrome.exe");
    mkdirSync(options.dataDir);
    writeFileSync(executable, "full chrome");
    const env = { ...options.env, AI_BOT_CHROME_PATH: executable };
    const full = { ...options, env, host: { ...options.host, env }, calibrate: async () => FAKE_IDENTITY, wrapper: false, log: () => {} };
    await new ChromeLauncher(full).binary();
    const cache = identityFile(options.dataDir, executable);
    writeFileSync(cache, JSON.stringify({ ...JSON.parse(readFileSync(cache, "utf8")), product: "Chrome/999.0.0.1" }));
    await expect(new ChromeLauncher(full).binary()).resolves.toMatchObject({ product: FAKE_IDENTITY.product });
  });

  it("keeps a named external browser separate and refuses a missing one", () => {
    const { options } = fixture();
    const external = join(options.dataDir, "chrome.exe");
    const host = { ...options.host, env: { ...options.env, AI_BOT_CHROME_PATH: external } };
    expect(resolveChromePlan(host, { managed: true })).toMatchObject({ kind: "legacy" });
    mkdirSync(options.dataDir);
    writeFileSync(external, "external");
    expect(resolveChromePlan(host, { managed: true })).toMatchObject({ chrome: { source: "named", path: external }, fallback: null });
  });

  it("never substitutes the legacy engine's bundled browser for an invalid explicit path", async () => {
    const { options, bundle } = fixture();
    const env = { ...options.env, AI_BOT_CHROME_PATH: join(options.dataDir, "missing.exe") };
    const legacy = new ChromeLauncher({ ...options, env, host: { ...options.host, env } });
    await expect(legacy.ready({ command: bundle.engine, env: { AGENT_BROWSER_EXECUTABLE_PATH: bundle.launcher } })).rejects.toThrow();
  });

  it("refuses to use a cached engine or PATH if the entire packaged folder is missing", () => {
    const { options, bundle } = fixture();
    const lookup = { ...options, env: { AI_BOT_RESOURCES_PATH: options.dataDir, PATH: bundle.directory },
      exists: (path: string) => !path.startsWith(windowsBundle(options.dataDir).directory) };
    expect(resolveAgentBrowserBinary(lookup)).toBeNull();
    expect(browserEngineStatus(lookup)).toMatchObject({ kind: "unavailable", installable: false });
  });

  it("checks the independent manifest pin and rechecks changed files after a successful launch check", () => {
    const { bundle, options: { env } } = fixture();
    expect(() => verifyWindowsBundle({ AI_BOT_RESOURCES_PATH: env.AI_BOT_RESOURCES_PATH })).toThrow();
    expect(verifyWindowsBundle(env)).toEqual(bundle);
    writeFileSync(bundle.launcher, "changed launcher");
    expect(() => verifyWindowsBundle(env)).toThrow();
    writeFileSync(bundle.launcher, "launcher");
    writeFileSync(bundle.manifest, readFileSync(bundle.manifest, "utf8") + " ");
    expect(() => verifyWindowsBundle(env)).toThrow();
  });

  it("retries failed calibration with the same driver and checks the bundle even with a warm identity", async () => {
    const { bundle, options, probe } = fixture();
    const calibrate = vi.fn(async () => browserIdentity(native, CHROME_VERSION)).mockRejectedValueOnce(new Error("pipe closed"));
    const launcher = new ChromeLauncher({ ...options, wrapper: false, engine: () => ({ managed: true }), calibrate, log: () => {} });
    await expect(launcher.binary()).rejects.toThrow(/pipe closed/);
    await expect(launcher.binary()).resolves.toMatchObject({ source: "bundled", path: bundle.launcher });
    writeFileSync(bundle.chrome, "changed shell");
    await expect(launcher.binary()).rejects.toThrow();
    expect(calibrate).toHaveBeenCalledTimes(2);
    expect(probe).not.toHaveBeenCalled();
  });

  it("preserves native identity and refuses mismatched versions and full Chrome cache reuse", () => {
    const shell = browserIdentity(native, CHROME_VERSION);
    expect(shell.userAgent).toBe(native.userAgent);
    expect(isChromeIdentity(shell, CHROME_VERSION)).toBe(true);
    expect(isChromeIdentity(shell)).toBe(false);
    expect(() => headedIdentity(native)).toThrow();
    expect(() => browserIdentity(native, "1.0.0.0")).toThrow();
    expect(() => browserIdentity({ ...native, hints: { ...native.hints, brands: [{ brand: "Chromium", version: "153" }] } }, CHROME_VERSION)).toThrow();
  });

  it("keeps the CDP pipe and isolates cross-site frames only for Shell", () => {
    const input = { userDataDir: "profile", mode: "headless" as const, host: "desktop" as const, platform: "win32" as const };
    expect(chromeArgs({ ...input, bundledShell: true })).toEqual(expect.arrayContaining(["--remote-debugging-pipe", "--site-per-process", "--use-angle=default", "about:blank"]));
    expect(chromeArgs({ ...input, bundledShell: true, angleBackend: "d3d11" }).filter(arg => arg.startsWith("--use-angle="))).toEqual(["--use-angle=d3d11"]);
    expect(chromeArgs(input)).not.toContain("--use-angle=default");
  });

  it("keeps the live Shell beneath its registered Windows launcher during a process sweep", async () => {
    const { bundle, options: { dataDir: root } } = fixture();
    const userDataDir = join(root, "profiles", "test");
    const args = `--user-data-dir="${userDataDir}" --remote-debugging-pipe`;
    execFile.mockImplementationOnce((_file, argv, _options, done) => {
      const command = argv.join(" ");
      const rows = [{ ProcessId: 102, ParentProcessId: 101, CommandLine: `"${bundle.chrome}" ${args}` }];
      if (!command.includes("-Filter") || command.includes("aibot-headless")) {
        rows.push({ ProcessId: 101, ParentProcessId: 100, CommandLine: `"${bundle.launcher}" ${args}` });
      }
      done(null, JSON.stringify(rows));
    });
    const processes = await listProcesses("win32");
    expect(processes).not.toBeNull();
    const registered = [{ pid: 101, ownerPid: 100, userDataDir, startTime: null, launchedAt: "now" }];
    expect(strays({ root, processes: processes!, registered, alive: () => true })).toEqual([]);
    expect(strays({ root, processes: processes!, registered, alive: () => false }).map(item => item.pid)).toContain(102);
  });

  it.each([true, false])("does not claim a nonempty unowned profile even with a compatible Last Version (legacy %s)", legacy => {
    const { options: { dataDir } } = fixture();
    mkdirSync(dataDir);
    writeFileSync(join(dataDir, "Last Version"), CHROME_VERSION);
    expect(() => reserveShellProfile(dataDir, "session", CHROME_VERSION, legacy)).toThrow();
    expect(existsSync(join(dataDir, "aibot-shell-version.json"))).toBe(false);
  });

  it.each([true, false])("refuses a downgrade after an interrupted launch without rewriting the profile (legacy %s)", legacy => {
    const { options: { dataDir } } = fixture();
    const marker = join(dataDir, "aibot-shell-version.json");
    reserveShellProfile(dataDir, "session", CHROME_VERSION, legacy);
    const original = readFileSync(marker, "utf8");
    expect(() => reserveShellProfile(dataDir, "session", "1.0.0.0", legacy)).toThrow();
    expect(() => reserveShellProfile(dataDir, "other", CHROME_VERSION, legacy)).toThrow();
    expect(readFileSync(marker, "utf8")).toBe(original);
    expect(existsSync(join(dataDir, "Default"))).toBe(false);
  });
});
