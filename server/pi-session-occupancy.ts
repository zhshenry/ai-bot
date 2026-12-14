import { execFile } from "node:child_process";
import { basename, isAbsolute, join } from "node:path";
import { promisify } from "node:util";
import { botEngineSessions, resolveCli } from "./procs.ts";

const exec = promisify(execFile);
interface ProcessRow { pid: number; commandLine: string; executable?: string }
const key = (value: string) => process.platform === "win32" ? value.replaceAll("\\", "/").toLowerCase() : value;

export function piProcessEntry(cli: string, environment: NodeJS.ProcessEnv): string {
  const launch = resolveCli(cli, [], environment);
  const script = launch.args.find(arg => isAbsolute(arg) && /\.[cm]?[jt]s$/i.test(arg));
  const entry = script ?? (isAbsolute(cli) ? cli : launch.command);
  if (!isAbsolute(entry) || /^(?:node|bun|deno|cmd|powershell|pwsh)(?:\.exe)?$/i.test(basename(entry))) {
    throw new Error("The connected Pi process cannot be identified. Choose its full CLI path before continuing a native session.");
  }
  return entry;
}

export function blockingPiProcesses(rows: ProcessRow[], entry: string, owned: ReadonlySet<number>): number[] {
  const needle = key(entry);
  return rows.filter(row => Number.isSafeInteger(row.pid) && row.pid > 0 && row.pid !== process.pid && !owned.has(row.pid)
    && (key(row.commandLine).includes(needle) || row.executable && key(row.executable) === needle)).map(row => row.pid);
}

export async function assertPiSessionIdle(cli: string, environment: NodeJS.ProcessEnv, signal: AbortSignal, ownPid?: number): Promise<void> {
  signal.throwIfAborted();
  const entry = piProcessEntry(cli, environment);
  let rows: ProcessRow[];
  try {
    if (process.platform === "win32") {
      const program = join(process.env.SystemRoot || "C:/Windows", "System32/WindowsPowerShell/v1.0/powershell.exe");
      const result = await exec(program, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command",
        "@(Get-CimInstance Win32_Process | Select-Object ProcessId,CommandLine,ExecutablePath) | ConvertTo-Json -Compress"],
      { windowsHide: true, timeout: 10_000, maxBuffer: 4 * 1024 * 1024, encoding: "utf8", signal });
      const data = JSON.parse(result.stdout.trim());
      if (!Array.isArray(data)) throw new Error();
      rows = data.map(row => ({ pid: row.ProcessId, commandLine: typeof row.CommandLine === "string" ? row.CommandLine : "", executable: row.ExecutablePath }));
    } else {
      const result = await exec("ps", ["-axo", "pid=,args="], { timeout: 10_000, maxBuffer: 4 * 1024 * 1024, encoding: "utf8", signal });
      rows = result.stdout.split("\n").flatMap(line => { const match = /^\s*(\d+)\s+(.+)$/.exec(line); return match ? [{ pid: Number(match[1]), commandLine: match[2] }] : []; });
    }
  } catch {
    signal.throwIfAborted();
    throw new Error("Pi process activity could not be verified. No native continuation was sent; retry after closing the original Pi terminal.");
  }
  signal.throwIfAborted();
  const owned = new Set(botEngineSessions().live); if (ownPid) owned.add(ownPid);
  const blocked = blockingPiProcesses(rows, entry, owned);
  if (blocked.length) throw new Error(`Pi is open outside AI Bot (process ${blocked.slice(0, 8).join(", ")}). Its session activity is unknown. Finish and close that Pi terminal before binding or continuing; no task was sent.`);
}
