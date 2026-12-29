import { describe, expect, it, vi } from "vitest";

const spawnSync = vi.hoisted(() => vi.fn((): { status: number | null; stdout: string } => ({ status: 0, stdout: "" })));
vi.mock("node:child_process", async (original) => ({ ...await original<typeof import("node:child_process")>(), spawnSync }));

import { CHROME_FOR_TESTING_VERSION, chromeForTestingExecutable, chromeForTestingPin } from "./install.ts";
import { chromeHost, chromePolicyManaged, installedGoogleChrome, installedMicrosoftEdge, isHeadlessShell, registryData, resolveChromePlan, type ChromeHost } from "./resolve.ts";

const WIN_CHROME = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

function host(platform: NodeJS.Platform, files: string[], options: Partial<ChromeHost> & { registry?: Record<string, string>; keys?: string[] } = {}): ChromeHost {
  const present = new Set(files);
  return {
    platform,
    arch: platform === "win32" ? "x64" : "arm64",
    env: {},
    dataDir: "/data",
    home: platform === "win32" ? "C:\\Users\\ada" : "/home/ada",
    exists: (path) => present.has(path),
    list: (directory) => [...present].filter((path) => path.startsWith(`${directory}/`)).map((path) => path.slice(directory.length + 1).split("/")[0]!),
    registryValue: (key) => options.registry?.[key] ?? null,
    registryKeyExists: (key) => options.keys?.includes(key) ?? false,
    ...options,
  };
}

const managed = { managed: true };

describe("which Chrome the bots' browser runs", () => {

  it("prefers machine Chrome on managed Windows desktops and keeps explicit choices", () => {
    const env = { AI_BOT_RESOURCES_PATH: "C:\\AI Bot\\resources", ProgramFiles: "C:\\Program Files" };
    const named = "D:\\Tools\\chrome.exe";
    const desktop = host("win32", [WIN_CHROME, named], { env, registryValue: (_key, name) => name === "ProgramFilesDir" ? env.ProgramFiles : null });
    expect(resolveChromePlan(desktop, managed)).toEqual({ kind: "chrome", chrome: { source: "installed", path: WIN_CHROME }, fallback: null });
    for (const option of ["AI_BOT_CHROME_PATH", "AGENT_BROWSER_EXECUTABLE_PATH"]) {
      expect(resolveChromePlan({ ...desktop, env: { ...env, [option]: named } }, managed)).toMatchObject({ chrome: { source: "named", path: named } });
    }
    expect(resolveChromePlan({ ...desktop, env: { ...env, AI_BOT_BROWSER_LEGACY_SHELL: "1" } }, managed)).toMatchObject({ kind: "legacy" });
    expect(resolveChromePlan(desktop, { managed: false })).toMatchObject({ kind: "legacy" });
  });

  it("keeps the package when Chrome is absent, policy-managed, user-installed or redirected", () => {
    const env = { AI_BOT_RESOURCES_PATH: "C:\\AI Bot\\resources", ProgramFiles: "C:\\Program Files", LOCALAPPDATA: "C:\\Users\\ada\\AppData\\Local" };
    const other = env.LOCALAPPDATA + "\\Google\\Chrome\\Application\\chrome.exe";
    const registry = {
      "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion": env.ProgramFiles,
      "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe": other,
    };
    for (const desktop of [
      host("win32", [], { env }),
      host("win32", [other], { env, registry }),
      host("win32", [WIN_CHROME], { env, registryValue: () => "D:\\Program Files" }),
      host("win32", [WIN_CHROME], { env, registry, exists: (_path, machine) => !machine }),
      ...["HKLM", "HKCU"].map(hive => host("win32", [WIN_CHROME], { env, registry, keys: [hive + "\\SOFTWARE\\Policies\\Google\\Chrome"] })),
    ]) expect(resolveChromePlan(desktop, managed)).toMatchObject({ chrome: { source: "bundled" }, fallback: null });
  });

  it("reads Windows' App Paths and machine/user policies from the registry, falling back to Microsoft Edge when Chrome is absent or managed", () => {
    const exe = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
    const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
    const appPaths = "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe";
    const edgeAppPaths = "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\msedge.exe";
    const windows = host("win32", [exe, edge], { registry: { [appPaths]: `"${exe}"`, [edgeAppPaths]: `"${edge}"` } });
    expect(resolveChromePlan(windows, managed)).toMatchObject({ kind: "chrome", chrome: { path: exe, source: "installed" } });
    for (const policyKey of ["HKLM\\SOFTWARE\\Policies\\Google\\Chrome", "HKCU\\SOFTWARE\\Policies\\Google\\Chrome"]) {
      const policed = host("win32", [exe], { registry: { [appPaths]: exe }, keys: [policyKey] });
      expect(chromePolicyManaged(policed)).toBe(true);
      expect(resolveChromePlan(policed, managed)).toEqual({ kind: "legacy", reason: "Google Chrome here is managed by an organization" });
      const policedWithEdge = host("win32", [exe, edge], { registry: { [appPaths]: exe, [edgeAppPaths]: edge }, keys: [policyKey] });
      expect(resolveChromePlan(policedWithEdge, managed)).toEqual({ kind: "chrome", chrome: { path: edge, source: "installed" }, fallback: null });
    }
    const edgeOnly = host("win32", [edge], { env: { "ProgramFiles(x86)": "C:\\Program Files (x86)" } });
    expect(installedMicrosoftEdge(edgeOnly)).toBe(edge);
    expect(resolveChromePlan(edgeOnly, managed)).toEqual({ kind: "chrome", chrome: { path: edge, source: "installed" }, fallback: null });
    for (const edgePolicy of ["HKLM\\SOFTWARE\\Policies\\Microsoft\\Edge", "HKCU\\SOFTWARE\\Policies\\Microsoft\\Edge"]) {
      const managedEdge = host("win32", [edge], { env: { "ProgramFiles(x86)": "C:\\Program Files (x86)" }, keys: [edgePolicy] });
      expect(installedMicrosoftEdge(managedEdge)).toBeNull();
      expect(resolveChromePlan(managedEdge, managed)).toEqual({ kind: "legacy", reason: "no Chrome is installed and none is pinned for this platform", noChrome: true });
    }
    const perUser = host("win32", ["C:\\Users\\ada\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe"], { env: { LOCALAPPDATA: "C:\\Users\\ada\\AppData\\Local" } });
    expect(installedGoogleChrome(perUser)).toMatch(/AppData.Local.Google.Chrome.Application.chrome\.exe$/u);
  });

  it("parses reg.exe's default value and named values", () => {
    const output = "\r\nHKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe\r\n    (Default)    REG_SZ    C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe\r\n    Path    REG_SZ    C:\\Program Files\\Google\\Chrome\\Application\r\n";
    expect(registryData(output, undefined)).toBe("C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe");
    expect(registryData(output, "Path")).toBe("C:\\Program Files\\Google\\Chrome\\Application");
    expect(registryData(output, "Missing")).toBeNull();
  });

  it("skips machine Chrome if the Windows policy check times out", () => {
    spawnSync.mockReturnValueOnce({ status: null, stdout: "" }).mockReturnValueOnce({ status: 1, stdout: "" });
    const desktop = chromeHost({ platform: "win32", env: { SystemRoot: "C:\\Windows" }, dataDir: "/data" });
    expect(chromePolicyManaged(desktop)).toBe(true);
    expect(spawnSync).toHaveBeenCalledWith("C:\\Windows\\System32\\reg.exe", expect.any(Array), expect.any(Object));
    spawnSync.mockReset();
  });

  it("on a Linux desktop without its own Google Chrome keeps the bundled shell, as a fixed choice", () => {
    const linuxDesktop = (files: string[]) => host("linux", files, { env: { AI_BOT_RESOURCES_PATH: "/opt/AI Bot/resources" } });
    expect(resolveChromePlan(linuxDesktop(["/opt/google/chrome/chrome"]), managed)).toMatchObject({ kind: "chrome", chrome: { source: "installed" }, fallback: null });
    expect(resolveChromePlan(linuxDesktop([]), managed)).toEqual({ kind: "legacy", reason: "Google Chrome is not installed", noChrome: true });
    const policy = linuxDesktop(["/opt/google/chrome/chrome", "/etc/opt/chrome/policies/managed/corp.json"]);
    expect(chromePolicyManaged(policy)).toBe(true);
    expect(resolveChromePlan(policy, managed)).toEqual({ kind: "legacy", reason: "Google Chrome here is managed by an organization" });
    expect(chromePolicyManaged(linuxDesktop(["/etc/opt/chrome/policies/managed/README"]))).toBe(false);
  });

  it("on a Linux desktop finds a Google Chrome that is only on PATH, as on NixOS", () => {
    const linuxDesktop = (files: string[]) => host("linux", files, { env: { AI_BOT_RESOURCES_PATH: "/opt/AI Bot/resources", PATH: "/run/wrappers/bin:/run/current-system/sw/bin:/usr/bin" } });
    expect(resolveChromePlan(linuxDesktop(["/run/current-system/sw/bin/google-chrome"]), managed))
      .toEqual({ kind: "chrome", chrome: { path: "/run/current-system/sw/bin/google-chrome", source: "installed" }, fallback: null });
    expect(resolveChromePlan(linuxDesktop(["/usr/bin/google-chrome-stable", "/usr/bin/google-chrome"]), managed))
      .toMatchObject({ kind: "chrome", chrome: { path: "/usr/bin/google-chrome-stable", source: "installed" } });
    expect(resolveChromePlan(linuxDesktop(["/opt/google/chrome/chrome", "/usr/bin/google-chrome"]), managed))
      .toMatchObject({ kind: "chrome", chrome: { path: "/opt/google/chrome/chrome", source: "installed" } });
    expect(resolveChromePlan(linuxDesktop(["/usr/bin/chromium"]), managed)).toEqual({ kind: "legacy", reason: "Google Chrome is not installed", noChrome: true });
    expect(resolveChromePlan(linuxDesktop(["/usr/bin/google-chrome", "/etc/opt/chrome/policies/managed/corp.json"]), managed))
      .toEqual({ kind: "legacy", reason: "Google Chrome here is managed by an organization" });
  });

  it("on a server uses the Chrome for Testing agent-browser installed, newest first", () => {
    const server = host("linux", ["/home/ada/.agent-browser/browsers/chrome-152.0.1.2/chrome", "/home/ada/.agent-browser/browsers/chrome-153.0.8010.47/chrome"]);
    expect(resolveChromePlan(server, managed)).toEqual({ kind: "chrome", chrome: { path: "/home/ada/.agent-browser/browsers/chrome-153.0.8010.47/chrome", source: "agent-browser" }, fallback: null });
  });

  it("on a Linux server without any Chrome downloads Chrome for Testing", () => {
    expect(resolveChromePlan(host("linux", []), managed)).toEqual({ kind: "download", pin: chromeForTestingPin("linux", "arm64") });
    expect(resolveChromePlan({ ...host("linux", []), arch: "x64" }, managed)).toEqual({ kind: "download", pin: chromeForTestingPin("linux", "x64") });
    const downloaded = chromeForTestingExecutable("/data", chromeForTestingPin("linux", "arm64")!);
    expect(downloaded.replaceAll("\\", "/")).toBe("/data/tools/chrome/153.0.8010.47/linux-arm64/chrome-linux-arm64/chrome");
    expect(resolveChromePlan(host("linux", [downloaded]), managed)).toEqual({ kind: "chrome", chrome: { path: downloaded, source: "downloaded" }, fallback: null });
    expect(resolveChromePlan(host("linux", ["/opt/google/chrome/chrome"]), managed)).toEqual({ kind: "chrome", chrome: { path: "/opt/google/chrome/chrome", source: "installed" }, fallback: chromeForTestingPin("linux", "arm64") });
    expect(resolveChromePlan({ ...host("linux", []), arch: "ia32" }, managed)).toEqual({ kind: "legacy", reason: "no Chrome is installed and none is pinned for this platform", noChrome: true });
  });

  it("on a Linux server keeps a browser agent-browser already finds, rather than downloading another", () => {
    const found = { kind: "legacy", reason: "agent-browser found a browser on this server" };
    const withPath = (files: string[], env: NodeJS.ProcessEnv = {}) => host("linux", files, { env: { PATH: "/usr/local/bin:/usr/bin", ...env } });
    expect(resolveChromePlan(withPath(["/usr/bin/chromium"]), managed)).toEqual(found);
    expect(resolveChromePlan(withPath(["/usr/local/bin/google-chrome-stable"]), managed)).toEqual(found);
    expect(resolveChromePlan(withPath(["/home/ada/.cache/puppeteer/chrome/linux-153.0.8010.47/chrome-linux64/chrome"]), managed)).toEqual(found);
    expect(resolveChromePlan(withPath(["/home/ada/.cache/ms-playwright/chromium-1200/chrome-linux/chrome"]), managed)).toEqual(found);
    expect(resolveChromePlan(withPath(["/pw/chromium-1200/chrome-linux64/chrome"], { PLAYWRIGHT_BROWSERS_PATH: "/pw" }), managed)).toEqual(found);
    // agent-browser runs with the augmented PATH, so a browser only there counts too.
    const augmented = { ...host("linux", ["/opt/extra/chromium"], { env: { PATH: "/usr/bin" } }), enginePath: () => "/opt/extra:/usr/bin" };
    expect(resolveChromePlan(augmented, managed)).toEqual(found);
    // A cache entry without its browser executable is incomplete: the server still downloads.
    expect(resolveChromePlan(withPath(["/home/ada/.cache/puppeteer/chrome/linux-153.0.8010.47/README"]), managed)).toMatchObject({ kind: "download" });
    expect(resolveChromePlan(withPath(["/home/ada/.cache/ms-playwright/chromium-1200/INSTALLATION_COMPLETE"]), managed)).toMatchObject({ kind: "download" });
    expect(resolveChromePlan(withPath(["/home/ada/.cache/ms-playwright/firefox-1500", "/opt/firefox/firefox"]), managed)).toMatchObject({ kind: "download" });
    const downloaded = chromeForTestingExecutable("/data", chromeForTestingPin("linux", "arm64")!);
    expect(resolveChromePlan(withPath(["/usr/bin/chromium", downloaded]), managed)).toMatchObject({ kind: "chrome", chrome: { source: "downloaded" } });
  });

  it("wraps a Chrome named by the environment, as the Docker image names its Chrome for Testing", () => {
    const named = (env: NodeJS.ProcessEnv, files: string[]) => host("linux", files, { env });
    expect(resolveChromePlan(named({ AGENT_BROWSER_EXECUTABLE_PATH: "/opt/aibot-browser/chrome" }, ["/opt/aibot-browser/chrome"]), null))
      .toEqual({ kind: "chrome", chrome: { path: "/opt/aibot-browser/chrome", source: "named" }, fallback: null });
    expect(resolveChromePlan(named({ AI_BOT_CHROME_PATH: "/x/chrome", AGENT_BROWSER_EXECUTABLE_PATH: "/y/chrome" }, ["/x/chrome", "/y/chrome"]), null))
      .toMatchObject({ chrome: { path: "/x/chrome" } });
    expect(resolveChromePlan(named({ AGENT_BROWSER_EXECUTABLE_PATH: "/b/chrome-headless-shell-linux64/chrome-headless-shell" }, ["/b/chrome-headless-shell-linux64/chrome-headless-shell"]), managed))
      .toEqual({ kind: "legacy", reason: "the named browser is a headless shell" });
    expect(resolveChromePlan(named({ AGENT_BROWSER_EXECUTABLE_PATH: "/gone/chrome" }, []), managed)).toEqual({ kind: "legacy", reason: "/gone/chrome does not exist" });
  });

  it("leaves the engine's own choice alone when agent-browser itself was named, and on AI_BOT_BROWSER_LEGACY_SHELL=1", () => {
    expect(resolveChromePlan(host("win32", [WIN_CHROME]), { managed: false })).toMatchObject({ kind: "legacy" });
    expect(resolveChromePlan(host("win32", [WIN_CHROME]), null)).toMatchObject({ kind: "legacy" });
    expect(resolveChromePlan(host("win32", [WIN_CHROME, "/x/chrome"], { env: { AI_BOT_BROWSER_LEGACY_SHELL: "1", AI_BOT_CHROME_PATH: "/x/chrome" } }), managed))
      .toEqual({ kind: "legacy", reason: "AI_BOT_BROWSER_LEGACY_SHELL=1" });
  });

  it("downloads only for a platform with a SHA-256 pin, and keeps the bundled shell where none is pinned yet", () => {
    expect(chromeForTestingPin("linux", "arm64")).toMatchObject({ version: CHROME_FOR_TESTING_VERSION, platform: "linux-arm64", sha256: expect.stringMatching(/^[0-9a-f]{64}$/u) });
    expect(resolveChromePlan(host("linux", []), managed)).toEqual({ kind: "download", pin: chromeForTestingPin("linux", "arm64") });
    expect(chromeForTestingPin("win32", "x64")).toBeNull();
    expect(resolveChromePlan(host("win32", []), managed)).toEqual({ kind: "legacy", reason: "no Chrome is installed and none is pinned for this platform", noChrome: true });
  });

  it("knows the headless shell by name", () => {
    expect(isHeadlessShell("/r/browser-engine/chrome/chrome-headless-shell-linux64/chrome-headless-shell")).toBe(true);
    expect(isHeadlessShell("C:\\r\\chrome-headless-shell-win64\\chrome-headless-shell.exe")).toBe(true);
    expect(isHeadlessShell(WIN_CHROME)).toBe(false);
    expect(isHeadlessShell("/opt/aibot-browser/chrome")).toBe(false);
  });
});
