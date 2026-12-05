import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { createRequire } from "node:module";
import { join } from "node:path";
import { GROK_BUILD_CLI_VERSION, NATIVE_CLIS, cursorDesktopNode, nativeCliInstallationSource } from "../shared/native-cli.ts";
import { orderCodexCandidates } from "./codex-desktop.ts";

type DesktopPrograms = Record<"claudeAgent" | "cursorAgent" | "deepseekAgent", string[]>;
let cached: { at: number; programs: DesktopPrograms } | undefined;
export function resetNativeDesktopCache(): void { cached = undefined; }

const directories = (root: string) => {
  try { return readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name); } catch { return []; }
};
const file = (path: string) => { try { return statSync(path).isFile(); } catch { return false; } };
const archiveStatSync: typeof statSync = process.versions.electron ? createRequire(process.execPath)("original-fs").statSync : statSync;
/** Electron 43 exposes an ASAR root as a directory; installation checks need the physical archive file. */
export const desktopArchiveIsFile = (path: string): boolean => { try { return archiveStatSync(path).isFile(); } catch { return false; } };
const versionOrder = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true });
const cursorProgramOrder = (a: string, b: string) => {
  const first = a.replaceAll("\\", "/").split("/").at(-2)!;
  const second = b.replaceAll("\\", "/").split("/").at(-2)!;
  return Number(GROK_BUILD_CLI_VERSION.test(second)) - Number(GROK_BUILD_CLI_VERSION.test(first)) || versionOrder(first, second);
};

export function scanNativeDesktop(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): DesktopPrograms {
  const programs: DesktopPrograms = { claudeAgent: [], cursorAgent: [], deepseekAgent: [] };
  if (platform !== "win32") return programs;
  const home = env.USERPROFILE || env.HOME || homedir();
  const local = env.LOCALAPPDATA || join(home, "AppData", "Local"), roaming = env.APPDATA || join(home, "AppData", "Roaming");
  const claudeHomes = [join(roaming, "Claude"), ...directories(join(local, "Packages")).filter((name) => /^Claude_[a-z0-9]+$/i.test(name))
    .map((name) => join(local, "Packages", name, "LocalCache", "Roaming", "Claude"))];
  for (const base of claudeHomes) {
    const versions = join(base, "claude-code");
    programs.claudeAgent.push(...directories(versions).filter((name) => /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(name)).sort(versionOrder)
      .map((version) => join(versions, version, "claude.exe")).filter(file));
  }
  // Cursor Desktop 2026.11.22 downloads a Windows Agent build with node.exe and index.js into extension storage.
  for (const product of ["Grok Build", "GrokBuild", "Cursor"]) for (const cache of ["grok-build", "cursor-agent"]) {
    const versions = join(roaming, product, "User", "globalStorage", "anysphere.cursor-agent-worker", "agent-cli", ".local", "share", cache, "versions");
    for (const version of directories(versions).filter((name) => /^\d{4}\.\d{2}\.\d{2}-[\w-]+$/.test(name) || GROK_BUILD_CLI_VERSION.test(name))) {
      const base = join(versions, version), executable = join(base, "grok.exe"), script = join(base, "index.js");
      if (file(executable)) programs.cursorAgent.push(executable);
      else if (file(script) && file(join(base, "node.exe"))) programs.cursorAgent.push(script);
    }
  }
  programs.cursorAgent.sort(cursorProgramOrder);
  for (const base of [join(local, "Programs", "DeepSeek Harness"), join(env.ProgramFiles || "C:\\Program Files", "DeepSeek Harness")]) {
    const shim = join(base, "resources", "runtime", "cli", "bin", "dsh.cmd");
    if (file(shim) && file(join(base, "DeepSeek Harness.exe")) && desktopArchiveIsFile(join(base, "resources", "app.asar"))) programs.deepseekAgent.push(shim);
  }
  return programs;
}

export function nativeDesktopCandidates(name: string): string[] {
  const kind = NATIVE_CLIS.find((cli) => cli.command === name.replace(/\.(exe|cmd|com|bat)$/i, "").toLowerCase())?.driverKind;
  if (!kind || !(kind === "claudeAgent" || kind === "cursorAgent" || kind === "deepseekAgent")) return [];
  if (!cached || Date.now() - cached.at >= 60_000) cached = { at: Date.now(), programs: scanNativeDesktop() };
  return cached.programs[kind].filter((program) => {
    const node = kind === "cursorAgent" ? cursorDesktopNode(program) : undefined;
    return file(program) && (!node || file(node));
  });
}

export function orderNativeCandidates(name: string, paths: string[], platform: NodeJS.Platform = process.platform): string[] {
  const kind = NATIVE_CLIS.find((cli) => cli.command === name.replace(/\.(exe|cmd|com|bat)$/i, "").toLowerCase())?.driverKind;
  if (kind === "codex") return orderCodexCandidates(paths, platform);
  if (!kind) return paths;
  const seen = new Set<string>();
  return paths.filter((path) => {
    const normalized = path.replaceAll("\\", "/"), key = platform === "win32" ? normalized.toLowerCase() : normalized;
    if (seen.has(key) || kind === "claudeAgent" && /(?:^|\/)Claude_[^/]+\/app\/claude\.exe$/i.test(normalized)) return false;
    seen.add(key);return true;
  }).sort((a, b) => {
    const source = Number(nativeCliInstallationSource(kind, a) === "desktop") - Number(nativeCliInstallationSource(kind, b) === "desktop");
    if (source || nativeCliInstallationSource(kind, a) === "cli") return source;
    if (kind === "cursorAgent") return cursorProgramOrder(a, b);
    if (kind === "deepseekAgent") return 0;
    return versionOrder(a.replaceAll("\\", "/").split("/").at(-2)!, b.replaceAll("\\", "/").split("/").at(-2)!);
  });
}
