import { execFile } from "node:child_process";
import { realpathSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { homedir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { officeEnvironment, officeFixture } from "./cli.ts";
import { WeclawFailure } from "./weclaw-gateway.ts";
import { windowsProcessOwnerScript } from "./windows-process-owner.ts";

const runtimeScript = String.raw`
$ErrorActionPreference = "Stop"
$probe = [Diagnostics.Stopwatch]::StartNew()
[Console]::Error.WriteLine("runtime-stage start " + $probe.ElapsedMilliseconds)
$env:PSModulePath = [IO.Path]::Combine($PSHOME, "Modules")
${windowsProcessOwnerScript}
$expected = [IO.Path]::GetFullPath($env:AI_BOT_WECLAW_ENGINE)
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
$rows = @()
[Console]::Error.WriteLine("runtime-stage process-query " + $probe.ElapsedMilliseconds)
$engines = @(Get-CimInstance Win32_Process -Filter "Name='weclaw-opencode.exe'")
[Console]::Error.WriteLine("runtime-stage tcp-query " + $probe.ElapsedMilliseconds)
$listeners = if ($engines.Count -gt 0) { @(Get-CimInstance -Namespace root/StandardCimv2 -ClassName MSFT_NetTCPConnection -Filter 'State = 2') } else { @() }
[Console]::Error.WriteLine("runtime-stage process-validation " + $probe.ElapsedMilliseconds)
foreach ($engineProcess in $engines) {
  if (-not $engineProcess.ExecutablePath -or [IO.Path]::GetFullPath($engineProcess.ExecutablePath) -ine $expected -or $engineProcess.SessionId -ne $session) { continue }
  if ($engineProcess.CommandLine -notmatch '(?:^|\s)"?serve"?(?:\s|$)') { continue }
  $portMatch = [regex]::Match($engineProcess.CommandLine, '(?:^|\s)"?--port(?:=|"?\s+)"?(\d{1,5})"?(?=\s|$)')
  if (-not $portMatch.Success) { continue }
  $port = [int]$portMatch.Groups[1].Value
  if ($port -lt 1 -or $port -gt 65535) { continue }
  $ownerSid = [AiBotProcessOwner]::Sid([uint32]$engineProcess.ProcessId)
  if ($ownerSid -ne $sid) { continue }
  foreach ($listener in $listeners) {
    if ($listener.OwningProcess -ne $engineProcess.ProcessId -or $listener.LocalPort -ne $port) { continue }
    if ($listener.LocalAddress -notin @("127.0.0.1", "::1")) { continue }
    $rows += @{ pid = $engineProcess.ProcessId; address = $listener.LocalAddress; port = $port; started = $engineProcess.CreationDate.ToUniversalTime().Ticks.ToString() }
  }
}
[Console]::Error.WriteLine("runtime-stage json " + $probe.ElapsedMilliseconds)
ConvertTo-Json -Compress -InputObject @($rows)
`;

export async function weclawRuntime(executable: string, signal: AbortSignal): Promise<{ origin: string; identity: string }> {
  const fixture = officeFixture();
  if (fixture) return { origin: fixture, identity: "owned-office-fixture" };
  if (process.platform !== "win32") throw new Error("Employee Assistant local sessions require its Windows Desktop runtime.");
  const engine = realpathSync(join(dirname(executable), "weclaw-opencode.exe"));
  const { stdout } = await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", runtimeScript], { windowsHide: true, timeout: 8000, maxBuffer: 16384, signal, env: { ...officeEnvironment(), AI_BOT_WECLAW_ENGINE: engine } });
  const rows: unknown = JSON.parse(stdout.replace(/^\uFEFF/, ""));
  if (!Array.isArray(rows) || rows.some(row => !Number.isSafeInteger(row?.pid) || row.pid < 1 || !["127.0.0.1", "::1"].includes(row?.address) || !Number.isSafeInteger(row?.port) || row.port < 1 || row.port > 65535 || typeof row.started !== "string" || !/^\d+$/.test(row.started)) || new Set(rows.map(row => [row.pid, row.port, row.started].join(":"))).size > 1) throw new WeclawFailure("Conflicting or invalid verified Employee Assistant instances were found.", { reason: "source-changed", preflight: true });
  if (!rows.length) throw new WeclawFailure("A single verified Employee Assistant session service could not be identified.", { availability: true, preflight: true });
  const row = rows.find(row => row.address === "127.0.0.1") ?? rows[0];
  return { origin: `http://${row.address === "::1" ? "[::1]" : row.address}:${row.port}`, identity: [engine.toLowerCase(), row.pid, row.started].join(":") };
}

export function weclawAgentSession(agentId: string): { sessionId: string; directory: string } {
  if (!/^[a-zA-Z0-9._-]{1,128}$/.test(agentId)) throw new Error("Invalid Employee Assistant agent ID.");
  const file = join(process.env.USERPROFILE || homedir(), ".local", "share", "weclaw", "session-pro.db");
  if (!existsSync(file)) throw new Error("Employee Assistant's local agent/session mapping is unavailable.");
  const database = new DatabaseSync(file, { readOnly: true });
  try {
    const rows = database.prepare('SELECT session_id, directory FROM AgentSession WHERE agent_id = ? LIMIT 2').all(agentId);
    if (rows.length !== 1 || typeof rows[0].session_id !== "string" || !/^ses_[a-zA-Z0-9]+$/.test(rows[0].session_id) || typeof rows[0].directory !== "string") throw new Error("The agent does not map to one verified local session.");
    return { sessionId: rows[0].session_id, directory: rows[0].directory };
  } finally { database.close(); }
}
