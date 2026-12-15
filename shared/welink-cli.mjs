import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { basename, delimiter, isAbsolute, join, resolve } from "node:path";

const WINDOWS_DISCOVERY = String.raw`
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$directories = @(
  foreach ($root in @('HKCU:\Software\Microsoft\Windows\CurrentVersion', 'HKLM:\Software\Microsoft\Windows\CurrentVersion', 'HKCU:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion')) {
    Get-ItemProperty -Path "$root\Uninstall\*" -ErrorAction SilentlyContinue |
      Where-Object { $_.DisplayName -match 'WeClaw|UniAssistant|WeLink CLI' } |
      ForEach-Object {
        if ($_.InstallLocation) { $_.InstallLocation.Trim('"') }
        if ($_.DisplayIcon) { [System.IO.Path]::GetDirectoryName(($_.DisplayIcon -replace ',\s*-?\d+$', '').Trim('"')) }
      }
    Get-ItemProperty -Path "$root\App Paths\*" -ErrorAction SilentlyContinue |
      Where-Object { $_.PSChildName -match 'WeClaw|UniAssistant|^welink-cli\.exe$' } |
      ForEach-Object {
        if ($_.'(default)') { [System.IO.Path]::GetDirectoryName($_.'(default)'.Trim('"')) }
      }
  }
  Get-Process -Name '*WeClaw*', '*UniAssistant*', 'welink-cli' -ErrorAction SilentlyContinue |
    ForEach-Object { if ($_.Path) { [System.IO.Path]::GetDirectoryName($_.Path) } }
)
ConvertTo-Json -InputObject @($directories | Where-Object { $_ } | Select-Object -Unique) -Compress
`;

const runDiscovery = (exe, args) => new Promise((done, reject) => {
  execFile(exe, args, { windowsHide: true, timeout: 10_000, maxBuffer: 256 * 1024 }, (error, stdout) => error ? reject(error) : done(String(stdout)));
});
export async function discoverWindowsCliRoots(runner = runDiscovery) {
  if (process.platform !== "win32") return [];
  try {
    const stdout = await runner("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_DISCOVERY]);
    const roots = JSON.parse(stdout.replace(/^\uFEFF/, "").trim());
    return Array.isArray(roots) ? roots.filter(root => typeof root === "string" && isAbsolute(root)) : [];
  } catch { return []; }
}

export function isWelinkCliFile(path) {
  if (typeof path !== "string" || !isAbsolute(path) || basename(path).toLowerCase() !== "welink-cli.exe") return false;
  try { return statSync(path).isFile(); } catch { return false; }
}

export class WelinkCli {
  selectedPath;
  installations = [];
  checkedAt;
  active;
  constructor(directory, roots, env = process.env, discover = discoverWindowsCliRoots, clock = Date.now) {
    this.directory = directory; this.roots = roots; this.env = env; this.discover = discover; this.clock = clock;
    this.path = directory ? join(directory, "welink-cli.json") : undefined;
    try {
      const saved = JSON.parse(readFileSync(this.path, "utf8"));
      if (typeof saved === "string" && isAbsolute(saved) && basename(saved).toLowerCase() === "welink-cli.exe") this.selectedPath = saved;
    } catch {}
  }
  preferred() {
    return [this.selectedPath, ...this.roots.map(root => join(root, "welink", "welink-cli.exe")),
      ...(this.env.PATH ?? this.env.Path ?? "").split(delimiter).filter(Boolean).map(root => resolve(root.replace(/^"|"$/g, ""), "welink-cli.exe"))].find(isWelinkCliFile);
  }
  resolve() {
    return this.preferred() ?? [...this.installations.flatMap(root => [join(root, "welink-cli.exe"), join(root, "resources", "bundled", "opencode", "welink-cli.exe")]),
      join(this.env.ProgramFiles || "C:/Program Files", "WeClaw Desktop/resources/bundled/opencode/welink-cli.exe"),
      join(this.env["ProgramFiles(x86)"] || "C:/Program Files (x86)", "UniAssistant/resources/bundled/opencode/welink-cli.exe")].find(isWelinkCliFile);
  }
  select(path) {
    if (path !== undefined && !isWelinkCliFile(path)) throw new Error("welinkCli.invalid");
    if (this.path) {
      mkdirSync(this.directory, { recursive: true });
      writeFileSync(this.path + ".tmp", JSON.stringify(path ?? null), { mode: 0o600 });
      renameSync(this.path + ".tmp", this.path);
    }
    this.selectedPath = path;
  }
  refresh(force = false) {
    if (this.active) return this.active;
    if (!force && (this.preferred() || this.checkedAt !== undefined && this.clock() - this.checkedAt < 600_000)) return Promise.resolve();
    this.active = this.discover().then(roots => { this.installations = roots; }).catch(() => {})
      .finally(() => { this.checkedAt = this.clock(); this.active = undefined; });
    return this.active;
  }
}
