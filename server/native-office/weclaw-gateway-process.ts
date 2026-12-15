import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import { win32 } from "node:path";
import { promisify } from "node:util";
import { z } from "zod";
import { officeEnvironment } from "./cli.ts";
import { windowsProcessOwnerScript } from "./windows-process-owner.ts";

const hostNames = new Set(["weclaw desktop.exe", "weclaw-daemon.exe", "agent-bridge.exe"]);
const pid = z.number().int().positive();
const processInfo = z.object({ pid, parentPid: z.number().int().nonnegative(), path: z.string(), started: z.string().regex(/^\d{1,20}$/), ownerSid: z.string().min(1), sessionId: z.number().int().nonnegative(), enginePort: z.number().int().min(1).max(65535).optional() });
const snapshot = z.object({ ownerSid: z.string().min(1), sessionId: z.number().int().nonnegative(), processes: z.array(processInfo).max(4096), listeners: z.array(z.object({ pid, address: z.string(), port: z.number().int().min(1).max(65535) })).max(16384) });
export type GatewaySnapshot = z.infer<typeof snapshot>;
type GatewayProcess = z.infer<typeof processInfo>;

function insideDirectory(file: string, directory: string): boolean {
  const relative = win32.relative(directory.toLowerCase(), file.toLowerCase());
  return relative !== "" && relative !== ".." && !relative.startsWith("..\\") && !win32.isAbsolute(relative);
}

export function weclawInstallRoot(enginePath: string): string {
  const directory = win32.dirname(enginePath);
  if (/\\resources\\bundled\\opencode$/i.test(directory)) return win32.dirname(win32.dirname(win32.dirname(directory)));
  return win32.basename(directory).toLowerCase() === "opencode" ? win32.dirname(directory) : directory;
}

export function chooseGatewayListener(value: unknown, enginePath: string): { origin: string; identity: string } | { conflict: true } | undefined {
  const parsed = snapshot.safeParse(value);
  if (!parsed.success) return { conflict: true };
  const data = parsed.data, root = weclawInstallRoot(enginePath);
  const processes = data.processes.filter(row => insideDirectory(row.path, root) && row.ownerSid === data.ownerSid && row.sessionId === data.sessionId);
  if (new Set(processes.map(row => row.pid)).size !== processes.length) return { conflict: true };
  const byPid = new Map(processes.map(row => [row.pid, row]));
  const ancestors = (row: GatewayProcess) => {
    const chain: GatewayProcess[] = [];
    while (chain.length < 32 && !chain.some(item => item.pid === row.pid)) {
      chain.push(row);
      const parent = byPid.get(row.parentPid);
      if (!parent || BigInt(parent.started) > BigInt(row.started)) break;
      row = parent;
    }
    return chain;
  };
  const listeners = data.listeners.filter(row => row.address === "127.0.0.1" || row.address === "::1");
  const engines = processes.filter(row => row.path.toLowerCase() === enginePath.toLowerCase() && listeners.some(listener => listener.pid === row.pid && listener.port === row.enginePort));
  if (engines.length > 1) return { conflict: true };
  if (!engines.length) return undefined;
  const engine = engines[0]!, engineHosts = ancestors(engine).filter(row => hostNames.has(win32.basename(row.path).toLowerCase()));
  const candidates = processes.filter(row => hostNames.has(win32.basename(row.path).toLowerCase())).flatMap(row => {
    const host = ancestors(row).find(parent => engineHosts.some(item => item.pid === parent.pid && item.started === parent.started));
    return host ? listeners.filter(listener => listener.pid === row.pid).map(listener => ({ ...listener, process: row, host })) : [];
  });
  const identity = (row: typeof candidates[number]) => [row.process.path.toLowerCase(), row.pid, row.process.started, row.port, engine.pid, engine.started, row.host.pid, row.host.started].join(":");
  const ids = new Set(candidates.map(identity));
  if (!ids.size) return undefined;
  if (ids.size > 1) return { conflict: true };
  const selected = candidates.find(row => row.address === "127.0.0.1") ?? candidates[0]!;
  return { origin: `http://${selected.address === "::1" ? "[::1]" : selected.address}:${selected.port}`, identity: identity(selected) };
}

const listenerScript = String.raw`
$ErrorActionPreference = "Stop"
$env:PSModulePath = [IO.Path]::Combine($PSHOME, "Modules")
${windowsProcessOwnerScript}
$engine = [IO.Path]::GetFullPath($env:AI_BOT_WECLAW_ENGINE)
$root = [IO.Path]::GetFullPath($env:AI_BOT_WECLAW_ROOT)
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
$processes = @()
foreach ($candidate in @(Get-CimInstance Win32_Process)) {
  if (-not $candidate.ExecutablePath -or $candidate.SessionId -ne $session) { continue }
  $path = [IO.Path]::GetFullPath($candidate.ExecutablePath)
  if (-not $path.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { continue }
  $ownerSid = [AiBotProcessOwner]::Sid([uint32]$candidate.ProcessId)
  if ($ownerSid -ne $sid) { continue }
  $row = @{ pid = [int]$candidate.ProcessId; parentPid = [int]$candidate.ParentProcessId; path = $path; started = $candidate.CreationDate.ToUniversalTime().Ticks.ToString(); ownerSid = $ownerSid; sessionId = [int]$candidate.SessionId }
  if ($path -ieq $engine -and $candidate.CommandLine -match '(?:^|\s)"?serve"?(?:\s|$)') {
    $match = [regex]::Match($candidate.CommandLine, '(?:^|\s)"?--port(?:=|"?\s+)"?(\d{1,5})"?(?=\s|$)')
    if ($match.Success -and [int]$match.Groups[1].Value -ge 1 -and [int]$match.Groups[1].Value -le 65535) { $row.enginePort = [int]$match.Groups[1].Value }
  }
  $processes += $row
}
$ids = @($processes | ForEach-Object { $_.pid })
$listeners = @(Get-CimInstance -Namespace root/StandardCimv2 -ClassName MSFT_NetTCPConnection -Filter 'State = 2' | Where-Object { $_.OwningProcess -in $ids -and $_.LocalAddress -in @("127.0.0.1", "::1") } | ForEach-Object { @{ pid = [int]$_.OwningProcess; address = $_.LocalAddress; port = [int]$_.LocalPort } })
ConvertTo-Json -Depth 4 -Compress -InputObject @{ ownerSid = $sid; sessionId = $session; processes = @($processes); listeners = @($listeners) }
`;

export async function listGatewayListeners(enginePath: string, signal: AbortSignal): Promise<GatewaySnapshot> {
  const { stdout } = await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", listenerScript], {
    windowsHide: true, timeout: 8000, maxBuffer: 1024 * 1024, signal, env: { ...officeEnvironment(), AI_BOT_WECLAW_ENGINE: enginePath, AI_BOT_WECLAW_ROOT: weclawInstallRoot(enginePath) },
  });
  const data = snapshot.parse(JSON.parse(String(stdout).replace(/^\uFEFF/, "")));
  data.processes = data.processes.flatMap(row => { try { return [{ ...row, path: realpathSync(row.path) }]; } catch { return []; } });
  return data;
}
