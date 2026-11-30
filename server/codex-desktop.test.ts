import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { codexInstallationSource } from "../shared/native-cli.ts";
import { codexDesktopExecutables, orderCodexCandidates, resetCodexDesktopCache, scanCodexDesktop } from "./codex-desktop.ts";
import { findCliCandidates, resolveCliSpawn, whichWin } from "./env-path.ts";

const query = vi.hoisted(() => vi.fn());
vi.hoisted(() => vi.resetModules());
vi.mock("node:child_process", async (original) => ({ ...await original<typeof import("node:child_process")>(), execFileSync: query }));
let root: string;
const executable = (file: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, "fixture-codex"); return file; };
const packaged = (version = "26.1120.6357.0") => join(root, `OpenAI.Codex_${version}_x64__fixture`);
const runtime = (base = packaged()) => executable(join(base, "app", "resources", "codex.exe"));
const env = () => ({ LOCALAPPDATA: root, SystemRoot: join(root, "Windows") });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ai-bot-codex-desktop-"));
  query.mockReset().mockReturnValue("[]"); resetCodexDesktopCache();
});
afterEach(() => { vi.unstubAllEnvs(); resetCodexDesktopCache(); rmSync(root, { recursive: true, force: true }); });

describe("Codex Desktop discovery", () => {
  it("uses the installed Windows package's native runtime rather than its GUI launcher", () => {
    const base = packaged(); const cli = runtime(base); executable(join(base, "app", "Codex.exe"));
    query.mockReturnValue(JSON.stringify(base));
    expect(scanCodexDesktop(env(), "win32")).toEqual([cli]);
    const [program, args, options] = query.mock.calls[0]!;
    expect(program).toBe(join(root, "Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"));
    expect(args).toContain("-NoProfile"); expect(args.at(-1)).toContain("Get-AppxPackage -Name OpenAI.Codex");
    expect(options).toMatchObject({ windowsHide: true, timeout: 4000, maxBuffer: 65536 });
  });

  it("finds the relocated Desktop runtime even if package queries are denied", () => {
    query.mockImplementation(() => { throw new Error("access denied"); });
    const old = executable(join(root, "OpenAI", "Codex", "bin", "1111111111111111", "codex.exe"));
    const current = executable(join(root, "OpenAI", "Codex", "bin", "2222222222222222", "codex.exe"));
    utimesSync(old, 10, 10); utimesSync(current, 20, 20);
    executable(join(root, "OpenAI", "Codex", "bin", ".staging-partial", "codex.exe"));
    expect(scanCodexDesktop(env(), "win32")).toEqual([current, old]);
  });

  it("finds a directly relocated program and ignores missing or malformed package entries", () => {
    const direct = executable(join(root, "OpenAI", "Codex", "bin", "codex.exe"));
    query.mockReturnValue(JSON.stringify([packaged(), 7, null, "relative"]));
    expect(scanCodexDesktop(env(), "win32")).toEqual([direct]);
  });

  it("handles package-query timeouts, invalid JSON and inaccessible locations without failing discovery", () => {
    for (const output of ["", "not json", "{}", JSON.stringify(packaged())]) {
      query.mockReturnValue(output); expect(scanCodexDesktop(env(), "win32")).toEqual([]);
    }
    query.mockImplementation(() => { throw new Error("timed out"); }); expect(scanCodexDesktop(env(), "win32")).toEqual([]);
  });

  it("does not query Windows packages on Linux", () => {
    expect(scanCodexDesktop(env(), "linux")).toEqual([]); expect(query).not.toHaveBeenCalled();
  });

  it.skipIf(process.platform !== "win32")("refreshes the package location after a Desktop update", () => {
    vi.stubEnv("LOCALAPPDATA", root); vi.stubEnv("SystemRoot", join(root, "Windows"));
    const before = runtime(packaged("26.1101.1000.0")); query.mockReturnValue(JSON.stringify(packaged("26.1101.1000.0")));
    expect(codexDesktopExecutables()).toEqual([before]);
    const after = runtime(); query.mockReturnValue(JSON.stringify(packaged()));
    expect(codexDesktopExecutables()).toEqual([before]); resetCodexDesktopCache();
    expect(codexDesktopExecutables()).toEqual([after]); expect(query).toHaveBeenCalledTimes(2);
  });

  it.skipIf(process.platform !== "win32")("caches ordinary lookups for one minute", () => {
    vi.stubEnv("LOCALAPPDATA", root); vi.stubEnv("SystemRoot", join(root, "Windows"));
    const clock = vi.spyOn(Date, "now").mockReturnValue(1000);
    try {
      const first = runtime(packaged("26.1101.1000.0")); query.mockReturnValue(JSON.stringify(packaged("26.1101.1000.0")));
      expect(codexDesktopExecutables()).toEqual([first]); expect(codexDesktopExecutables()).toEqual([first]);
      const second = runtime(); query.mockReturnValue(JSON.stringify(packaged())); clock.mockReturnValue(61_000);
      expect(codexDesktopExecutables()).toEqual([second]); expect(query).toHaveBeenCalledTimes(2);
    } finally { clock.mockRestore(); }
  });
});

describe("Codex installation identity and priority", () => {
  it("distinguishes Desktop package and relocated runtimes from standalone CLIs", () => {
    expect(codexInstallationSource("C:\\Program Files\\WindowsApps\\OpenAI.Codex_26.1120_x64__test\\app\\resources\\codex.exe")).toBe("desktop");
    expect(codexInstallationSource("C:\\Users\\Test\\AppData\\Local\\OpenAI\\Codex\\bin\\a7d4c4900eafc659\\codex.exe")).toBe("desktop");
    expect(codexInstallationSource("C:/Users/Test/AppData/Local/OpenAI/Codex/bin/codex.exe")).toBe("desktop");
    expect(codexInstallationSource("C:\\Users\\Test\\AppData\\Roaming\\npm\\codex.cmd")).toBe("cli");
  });

  it("prefers standalone CLIs even if a Desktop path was first, deduplicates paths and excludes the GUI", () => {
    const desktop = runtime(), cli = executable(join(root, "standalone", "codex.exe"));
    expect(orderCodexCandidates([join(packaged(), "app", "Codex.exe"), desktop, cli, desktop.toUpperCase()], "win32")).toEqual([cli, desktop]);
  });

  it("preserves standalone PATH order and distinct case-sensitive Linux paths", () => {
    const paths = ["/tools/OpenAI.Codex_0.170_x64/codex", "/tools/OpenAI.Codex_0.171_x64/codex", "/Tool/codex", "/tool/codex"];
    expect(orderCodexCandidates(paths, "linux")).toEqual(paths);
  });

  it("prefers the latest installed Desktop package version", () => {
    const older = runtime(packaged("26.99.1000.0")), newer = runtime();
    expect(orderCodexCandidates([older, newer])).toEqual([newer, older]);
  });

  it("uses the same preference when listing and actually resolving the executable", () => {
    const desktop = runtime(), cli = executable(join(root, "standalone", "codex.exe"));
    const path = [dirname(desktop), dirname(cli)].join(delimiter);
    vi.stubEnv("PATHEXT", ".exe;.cmd");
    expect(findCliCandidates(process.platform === "win32" ? "codex" : "codex.exe", path)).toEqual([cli, desktop]);
    expect(whichWin("codex", { PATH: path, PATHEXT: ".exe;.cmd" })).toBe(cli);
    if (process.platform === "win32") expect(resolveCliSpawn("codex", ["app-server"], { PATH: path, PATHEXT: ".exe;.cmd" })).toMatchObject({ command: cli, args: ["app-server"] });
  });

  it("keeps an explicit Desktop path even when a separate CLI exists", () => {
    const desktop = runtime(), cli = executable(join(root, "standalone", "codex.exe"));
    expect(whichWin(desktop, { PATH: dirname(cli), PATHEXT: ".exe" })).toBe(desktop);
  });
});
