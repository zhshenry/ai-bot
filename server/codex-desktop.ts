import { execFileSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { codexInstallationSource } from "../shared/native-cli.ts";

let cached: { at: number; paths: string[] } | null = null;

export function resetCodexDesktopCache(): void { cached = null; }

export function orderCodexCandidates(paths: string[], platform: NodeJS.Platform = process.platform): string[] {
  const seen = new Set<string>();
  return paths.filter((file) => {
    const named = file.replaceAll("\\", "/"), key = platform === "win32" ? named.toLowerCase() : named;
    if (seen.has(key) || /(?:^|\/)openai\.codex_[^/]+\/app\/codex\.exe$/i.test(named)) return false;
    seen.add(key); return true;
  }).sort((a, b) => {
    const source = Number(codexInstallationSource(a) === "desktop") - Number(codexInstallationSource(b) === "desktop");
    if (source || codexInstallationSource(a) === "cli") return source;
    const av = /OpenAI\.Codex_([\d.]+)_/i.exec(a)?.[1];
    const bv = /OpenAI\.Codex_([\d.]+)_/i.exec(b)?.[1];
    return av && bv ? bv.localeCompare(av, undefined, { numeric: true }) : 0;
  });
}

export function scanCodexDesktop(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string[] {
  if (platform !== "win32") return [];
  const file = (value: string) => { try { return statSync(value).isFile(); } catch { return false; } };
  let packages: string[] = [];
  try {
    const output = execFileSync(join(env.SystemRoot || env.SYSTEMROOT || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), [
      "-NoProfile", "-NonInteractive", "-Command",
      "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new(); @(Get-AppxPackage -Name OpenAI.Codex -ErrorAction Stop | Select-Object -ExpandProperty InstallLocation) | ConvertTo-Json -Compress",
    ], { encoding: "utf8", windowsHide: true, timeout: 4000, maxBuffer: 64 * 1024, stdio: ["ignore", "pipe", "pipe"] });
    const roots: unknown = JSON.parse(output.replace(/^\uFEFF/, ""));
    packages = (Array.isArray(roots) ? roots : [roots]).filter((root): root is string => typeof root === "string" && isAbsolute(root))
      .map((root) => join(root, "app", "resources", "codex.exe")).filter(file);
  } catch {}
  const bin = join(env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "OpenAI", "Codex", "bin");
  const relocated = [join(bin, "codex.exe")];
  try {
    relocated.push(...readdirSync(bin, { withFileTypes: true }).filter((entry) => entry.isDirectory() && /^[a-f0-9]{16,64}$/i.test(entry.name))
      .map((entry) => join(bin, entry.name, "codex.exe")));
  } catch {}
  const existing = relocated.flatMap((path) => {
    try { const info = statSync(path); return info.isFile() ? [{ path, modified: info.mtimeMs }] : []; } catch { return []; }
  }).sort((a, b) => b.modified - a.modified).map((entry) => entry.path);
  return orderCodexCandidates([...packages, ...existing], platform);
}

export function codexDesktopExecutables(): string[] {
  if (!cached || Date.now() - cached.at >= 60_000) cached = { at: Date.now(), paths: scanCodexDesktop() };
  return cached.paths;
}
