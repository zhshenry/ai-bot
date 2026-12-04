import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cursorDesktopNode, nativeCliInstallationSource } from "../shared/native-cli.ts";
import { findCliCandidates, resolveCliSpawn, whichWin } from "./env-path.ts";
import { nativeDesktopCandidates, orderNativeCandidates, resetNativeDesktopCache, scanNativeDesktop } from "./native-desktop.ts";
import { distrustHomePrograms } from "./bot-box/program-trust.ts";

let root: string;
const executable = (path: string) => { mkdirSync(dirname(path), { recursive: true });writeFileSync(path, "fixture-program");return path; };
const env = () => ({ USERPROFILE: root, LOCALAPPDATA: join(root, "Local"), APPDATA: join(root, "Roaming"), ProgramFiles: join(root, "Programs") });
const cursor = (version = "2026.11.22-e9042b2") => {
  const base = join(env().APPDATA, "Cursor", "User", "globalStorage", "anysphere.cursor-agent-worker", "agent-cli", ".local", "share", "cursor-agent", "versions", version);
  executable(join(base, "node.exe"));return executable(join(base, "index.js"));
};
const claude = (version = "2.1.197", msix = false) => executable(join(msix ? join(env().LOCALAPPDATA, "Packages", "Claude_fixture", "LocalCache", "Roaming") : env().APPDATA, "Claude", "claude-code", version, "claude.exe"));
const dsh = (allUsers = false) => {
  const base = join(allUsers ? env().ProgramFiles : join(env().LOCALAPPDATA, "Programs"), "DeepSeek Harness");
  executable(join(base, "DeepSeek Harness.exe"));executable(join(base, "resources", "app.asar"));
  const shim = executable(join(base, "resources", "runtime", "cli", "bin", "dsh.cmd"));
  writeFileSync(shim, '@echo off\r\nset "ELECTRON_RUN_AS_NODE=1"\r\n"%~dp0..\\..\\..\\..\\DeepSeek Harness.exe" --expose-internals "%~dp0..\\..\\..\\app.asar\\dsh\\node_modules\\@deepseek-ai\\dsh-desktop-host\\lib\\cli.js" %*\r\n');
  return shim;
};

beforeEach(() => { root = mkdtempSync(join(tmpdir(), "ai-bot-native-desktop-"));resetNativeDesktopCache(); });
afterEach(() => { vi.restoreAllMocks();vi.unstubAllEnvs();resetNativeDesktopCache();rmSync(root, { recursive: true, force: true }); });

describe("Windows desktop task engines", () => {
  it("finds Grok Build product and cache directories without losing legacy Cursor builds", () => {
    const legacy = cursor();
    const unified = executable(join(env().APPDATA, "Grok Build", "User", "globalStorage", "anysphere.cursor-agent-worker", "agent-cli", ".local", "share", "grok-build", "versions", "2.0.1", "grok.exe"));
    const nodeBuild = join(env().APPDATA, "GrokBuild", "User", "globalStorage", "anysphere.cursor-agent-worker", "agent-cli", ".local", "share", "cursor-agent", "versions", "2026.12.05-new");
    executable(join(nodeBuild, "node.exe"));const script = executable(join(nodeBuild, "index.js"));
    expect(scanNativeDesktop(env(), "win32").cursorAgent).toEqual([unified, script, legacy]);
    for (const program of [unified, script]) expect(nativeCliInstallationSource("cursorAgent", program)).toBe("desktop");
    expect(orderNativeCandidates("cursor-agent", [legacy, unified, script])).toEqual([unified, script, legacy]);
    expect(nativeCliInstallationSource("cursorAgent", join(env().APPDATA, "Grok Build", "Grok Build.exe"))).toBe("cli");
  });

  it("ignores incomplete and temporary Grok Build downloads", () => {
    const versions = join(env().APPDATA, "Grok Build", "User", "globalStorage", "anysphere.cursor-agent-worker", "agent-cli", ".local", "share", "grok-build", "versions");
    executable(join(versions, "2.0.1", "index.js"));
    executable(join(versions, ".tmp-download", "grok.exe"));
    expect(scanNativeDesktop(env(), "win32").cursorAgent).toEqual([]);
  });

  it("finds Cursor's cached Agent build, both Claude desktop data layouts and the DSH dispatcher", () => {
    const agent = cursor(), code = claude(), msixCode = claude("2.1.196", true), command = dsh();
    expect(scanNativeDesktop(env(), "win32")).toEqual({ cursorAgent: [agent], claudeAgent: [code, msixCode], deepseekAgent: [command] });
    for (const [kind, program] of [["cursorAgent", agent], ["claudeAgent", code], ["claudeAgent", msixCode], ["deepseekAgent", command]]) expect(nativeCliInstallationSource(kind, program)).toBe("desktop");
  });

  it("ignores incomplete downloads and GUI launchers", () => {
    const agent = cursor();rmSync(join(dirname(agent), "node.exe"));
    executable(join(env().APPDATA, "Cursor", "User", "globalStorage", "anysphere.cursor-agent-worker", "agent-cli", ".local", "share", "cursor-agent", "versions", ".tmp-download", "index.js"));
    const command = dsh();rmSync(join(dirname(command), "..", "..", "..", "app.asar"));
    executable(join(env().LOCALAPPDATA, "Claude", "app-4.4212.0", "claude.exe"));
    expect(scanNativeDesktop(env(), "win32")).toEqual({ cursorAgent: [], claudeAgent: [], deepseekAgent: [] });
  });

  it("orders cached Agent builds by version and also discovers an all-users DSH installation", () => {
    const old = cursor("2026.11.09-old"), current = cursor();
    const cmd = dsh(true);
    expect(scanNativeDesktop(env(), "win32").cursorAgent).toEqual([current, old]);
    expect(orderNativeCandidates("cursor-agent", [old, current])).toEqual([current, old]);
    expect(scanNativeDesktop(env(), "win32").deepseekAgent).toEqual([cmd]);
  });

  it("does not guess Windows installations on other platforms", () => {
    cursor();claude();dsh();
    expect(scanNativeDesktop(env(), "linux")).toEqual({ cursorAgent: [], claudeAgent: [], deepseekAgent: [] });
  });
});

describe("desktop selection and launching", () => {
  it.skipIf(process.platform !== "win32")("launches a bundled Grok Build executable directly", () => {
    const program = executable(join(env().APPDATA, "Grok Build", "User", "globalStorage", "anysphere.cursor-agent-worker", "agent-cli", ".local", "share", "grok-build", "versions", "2.0.1", "grok.exe"));
    expect(resolveCliSpawn(program, ["agent", "stdio"], { PATH: "" })).toEqual({ command: program, args: ["agent", "stdio"] });
    expect(cursorDesktopNode(program)).toBeUndefined();
  });
  it("prefers standalone CLIs, preserves their PATH order, and removes duplicate Windows paths", () => {
    for (const [name, desktop] of [["claude", claude()], ["cursor-agent", cursor()], ["dsh", dsh()]]) {
      const cli = join(root, "first", `${name}.cmd`), second = join(root, "second", `${name}.exe`);
      expect(orderNativeCandidates(name, [desktop, cli, second, desktop.toUpperCase()], "win32")).toEqual([cli, second, desktop]);
    }
    expect(orderNativeCandidates("claude", ["/Tools/claude", "/tools/claude"], "linux")).toHaveLength(2);
  });

  it("excludes the Claude Desktop window executable and prefers the newest Code engine", () => {
    const current = claude("2.1.197"), old = claude("2.1.99", true);
    expect(orderNativeCandidates("claude", ["C:/Program Files/WindowsApps/Claude_4.4212_x64__fixture/app/claude.exe", old, current])).toEqual([current, old]);
    expect(nativeCliInstallationSource("claudeAgent", "C:/Program Files/WindowsApps/Claude_4.4212_x64__fixture/app/claude.exe")).toBe("cli");
  });

  it.skipIf(process.platform !== "win32")("uses Cursor's own Node runtime without a shell or global Node dependency", () => {
    const script = cursor();
    expect(resolveCliSpawn(script, ["acp"], { PATH: "" })).toEqual({ command: join(dirname(script), "node.exe"), args: [script, "acp"] });
  });

  it.skipIf(process.platform !== "win32")("preserves the DSH Electron dispatcher environment and ACP arguments", () => {
    const command = dsh(), base = join(dirname(command), "..", "..", "..", "..");
    expect(resolveCliSpawn(command, ["--profile", "acp"], { PATH: "" })).toEqual({
      command: join(base, "DeepSeek Harness.exe"),
      args: ["--expose-internals", join(base, "resources", "app.asar", "dsh", "node_modules", "@deepseek-ai", "dsh-desktop-host", "lib", "cli.js"), "--profile", "acp"],
      env: { ELECTRON_RUN_AS_NODE: "1" },
    });
  });

  it.skipIf(process.platform !== "win32")("refreshes automatic sources after an update while preserving explicit choices", () => {
    for (const [key, value] of Object.entries(env())) vi.stubEnv(key, value);
    vi.stubEnv("VITEST", "");vi.stubEnv("AI_BOT_TEST_SEALED_PATH", "0");vi.stubEnv("PATHEXT", ".exe;.cmd");
    const old = cursor("2026.11.21-old"), code = claude(), command = dsh();
    expect(findCliCandidates("cursor-agent", "")).toEqual([old]);
    expect(whichWin("claude", { PATH: "" })).toBe(code);expect(whichWin("dsh", { PATH: "" })).toBe(command);
    const current = cursor();expect(nativeDesktopCandidates("cursor-agent")).toEqual([old]);
    resetNativeDesktopCache();expect(findCliCandidates("cursor-agent", "")).toEqual([current, old]);
    expect(whichWin("cursor-agent", { PATH: "" })).toBe(current);expect(whichWin(old, { PATH: "" })).toBe(old);
    rmSync(old);expect(whichWin(old, { PATH: "" })).toBeNull();
    const cli = executable(join(root, "standalone", "cursor-agent.exe"));
    expect(whichWin("cursor-agent", { PATH: dirname(cli), PATHEXT: ".exe" })).toBe(cli);
    expect(findCliCandidates("cursor-agent", dirname(cli))).toEqual([cli, current]);
    rmSync(join(dirname(current), "node.exe"));expect(findCliCandidates("cursor-agent", dirname(cli))).toEqual([cli]);
  });

  it.skipIf(process.platform !== "win32")("expires cached discovery and does not scan outside a sealed fixture", () => {
    for (const [key, value] of Object.entries(env())) vi.stubEnv(key, value);
    vi.stubEnv("VITEST", "");vi.stubEnv("AI_BOT_TEST_SEALED_PATH", "0");
    const clock = vi.spyOn(Date, "now").mockReturnValue(0), first = claude();
    expect(nativeDesktopCandidates("claude")).toEqual([first]);
    const second = claude("2.1.198");expect(nativeDesktopCandidates("claude")).toEqual([first]);
    clock.mockReturnValue(60_000);expect(nativeDesktopCandidates("claude")).toEqual([second, first]);
    vi.stubEnv("AI_BOT_TEST_SEALED_PATH", "1");expect(findCliCandidates("claude", "")).toEqual([]);
  });

  it.skipIf(process.platform !== "win32")("does not discover task engines from a home writable by boxed bots", () => {
    for (const [key, value] of Object.entries(env())) vi.stubEnv(key, value);
    vi.stubEnv("VITEST", "");vi.stubEnv("AI_BOT_TEST_SEALED_PATH", "0");cursor();claude();dsh();
    distrustHomePrograms(root);
    try { for (const command of ["cursor-agent", "claude", "dsh"]) expect(findCliCandidates(command, "")).toEqual([]); }
    finally { distrustHomePrograms(null); }
  });
});
