import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { NATIVE_CLIS, cursorDesktopNode, nativeCliInstallationSource } from "../shared/native-cli.ts";
import { orderCodexCandidates } from "./codex-desktop.ts";

type DesktopPrograms = Record<"claudeAgent" | "cursorAgent" | "deepseekAgent", string[]>;
let cached: { at: number; programs: DesktopPrograms } | undefined;
export function resetNativeDesktopCache(): void { cached = undefined; }

const directories = (root: string) => {
  try { return readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name); } catch { return []; }
};
const file = (path: string) => { try { return statSync(path).isFile(); } catch { return false; } };
const versionOrder = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true });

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
  const cursorVersions = join(roaming, "Cursor", "User", "globalStorage", "anysphere.cursor-agent-worker", "agent-cli", ".local", "share", "cursor-agent", "versions");
  programs.cursorAgent = directories(cursorVersions).filter((name) => /^\d{4}\.\d{2}\.\d{2}-[\w-]+$/.test(name)).sort(versionOrder)
    .filter((version) => file(join(cursorVersions, version, "node.exe"))).map((version) => join(cursorVersions, version, "index.js")).filter(file);
  for (const base of [join(local, "Programs", "DeepSeek Harness"), join(env.ProgramFiles || "C:\\Program Files", "DeepSeek Harness")]) {
    const shim = join(base, "resources", "runtime", "cli", "bin", "dsh.cmd");
    if (file(shim) && file(join(base, "DeepSeek Harness.exe")) && file(join(base, "resources", "app.asar"))) programs.deepseekAgent.push(shim);
  }
  return programs;
}

export function nativeDesktopCandidates(name: string): string[] {
  const kind = NATIVE_CLIS.find((cli) => cli.command === name.replace(/\.(exe|cmd|com|bat)$/i, "").toLowerCase())?.driverKind;
  if (!kind || !(kind === "claudeAgent" || kind === "cursorAgent" || kind === "deepseekAgent")) return [];
  if (!cached || Date.now() - cached.at >= 60_000) cached = { at: Date.now(), programs: scanNativeDesktop() };
  return cached.programs[kind].filter((program) => file(program) && (kind !== "cursorAgent" || file(cursorDesktopNode(program) ?? "")));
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
    if (kind === "deepseekAgent") return 0;
    return versionOrder(a.replaceAll("\\", "/").split("/").at(-2)!, b.replaceAll("\\", "/").split("/").at(-2)!);
  });
}
