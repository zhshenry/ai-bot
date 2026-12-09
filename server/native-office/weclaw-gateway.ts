import { execFile } from "node:child_process";
import { win32 } from "node:path";
import { realpathSync } from "node:fs";
import { promisify } from "node:util";
import { z } from "zod";
import { officeEnvironment } from "./cli.ts";
import { sameBoundAccount } from "./meeting-content.ts";
import { windowsProcessOwnerScript } from "./windows-process-owner.ts";

export const WECLAW_REASONS = ["gateway-unverified", "account-mismatch", "source-changed", "status-unsupported", "message-not-observed", "offline-source-unverified", "unsupported-schema", "database-busy"] as const;
export type WeclawReason = typeof WECLAW_REASONS[number];

export class WeclawFailure extends Error {
  readonly reason: WeclawReason | undefined;
  readonly availability: boolean;
  readonly preflight: boolean;
  constructor(message: string, options: { reason?: WeclawReason; availability?: boolean; preflight?: boolean } = {}) {
    super(message);
    this.name = "WeclawFailure";
    this.reason = options.reason;
    this.availability = options.availability === true;
    this.preflight = options.preflight === true;
  }
}

const loopback = /^http:\/\/(?:127\.0\.0\.1|\[::1\]):[1-9]\d{0,4}$/;
const healthSchema = z.object({ service: z.string(), userId: z.string(), env: z.string().optional() }).passthrough();

export interface GatewayListener {
  pid: number;
  path: string;
  address: string;
  port: number;
  started: string;
}

function insideDirectory(file: string, directory: string): boolean {
  const rel = win32.relative(directory.toLowerCase(), file.toLowerCase());
  return rel !== "" && !rel.startsWith("..") && !win32.isAbsolute(rel);
}

export function chooseGatewayListener(rows: GatewayListener[], enginePath: string): { origin: string; identity: string } | { conflict: true } | undefined {
  const root = win32.dirname(enginePath), parent = win32.dirname(root);
  const eligible = rows.filter(row => row.path.toLowerCase() !== enginePath.toLowerCase()
    && ["weclaw-daemon.exe", "agent-bridge.exe"].includes(win32.basename(row.path).toLowerCase())
    && (insideDirectory(row.path, root) || insideDirectory(row.path, parent))
    && (row.address === "127.0.0.1" || row.address === "::1")
    && Number.isSafeInteger(row.pid) && row.pid > 0
    && Number.isSafeInteger(row.port) && row.port >= 1 && row.port <= 65535
    && /^\d+$/.test(row.started));
  const ids = new Set(eligible.map(row => [row.path.toLowerCase(), row.pid, row.started, row.port].join(":")));
  if (ids.size === 0) return undefined;
  if (ids.size > 1) return { conflict: true };
  const row = eligible.find(item => item.address === "127.0.0.1") ?? eligible[0];
  return { origin: `http://${row.address === "::1" ? "[::1]" : row.address}:${row.port}`, identity: [row.path.toLowerCase(), row.pid, row.started].join(":") };
}

const listenerScript = String.raw`
$ErrorActionPreference = "Stop"
$env:PSModulePath = [IO.Path]::Combine($PSHOME, "Modules")
${windowsProcessOwnerScript}
$engine = [IO.Path]::GetFullPath($env:AI_BOT_WECLAW_ENGINE)
$root = [IO.Path]::GetDirectoryName($engine)
$parent = [IO.Path]::GetDirectoryName($root)
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
$session = [Diagnostics.Process]::GetCurrentProcess().SessionId
$rows = @()
foreach ($candidate in @(Get-CimInstance Win32_Process -Filter "Name='weclaw-daemon.exe' OR Name='agent-bridge.exe'")) {
  if (-not $candidate.ExecutablePath) { continue }
  $path = [IO.Path]::GetFullPath($candidate.ExecutablePath)
  if ($path -ieq $engine) { continue }
  $inRoot = $path.StartsWith($root + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase) -or $path.StartsWith($parent + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)
  if (-not $inRoot -or $candidate.SessionId -ne $session) { continue }
  $ownerSid = [AiBotProcessOwner]::Sid([uint32]$candidate.ProcessId)
  if ($ownerSid -ne $sid) { continue }
  foreach ($listener in @(Get-CimInstance -Namespace root/StandardCimv2 -ClassName MSFT_NetTCPConnection -Filter "State = 2 AND OwningProcess = $($candidate.ProcessId)")) {
    if ($listener.LocalAddress -notin @("127.0.0.1", "::1")) { continue }
    $rows += @{ pid = $candidate.ProcessId; path = $path; address = $listener.LocalAddress; port = [int]$listener.LocalPort; started = $candidate.CreationDate.ToUniversalTime().Ticks.ToString() }
  }
}
ConvertTo-Json -Compress -InputObject @($rows)
`;

export async function listGatewayListeners(enginePath: string, signal: AbortSignal): Promise<GatewayListener[]> {
  if (process.platform !== "win32") return [];
  const { stdout } = await promisify(execFile)("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", listenerScript], {
    windowsHide: true, timeout: 8000, maxBuffer: 64 * 1024, signal, env: { ...officeEnvironment(), AI_BOT_WECLAW_ENGINE: enginePath },
  });
  const parsed: unknown = JSON.parse(String(stdout).replace(/^\uFEFF/, "") || "[]");
  const rows = Array.isArray(parsed) ? parsed : [parsed];
  return rows.flatMap(row => {
    const value = row as Partial<GatewayListener>;
    if (typeof value.path !== "string" || typeof value.address !== "string" || typeof value.started !== "string" || typeof value.pid !== "number" || typeof value.port !== "number") return [];
    try { return [{ pid: value.pid, path: realpathSync(value.path), address: value.address, port: value.port, started: value.started }]; } catch { return []; }
  });
}

export async function readLoopbackJson(origin: string, path: string, signal: AbortSignal, init: { method?: "GET" | "POST"; body?: unknown; timeoutMs?: number; preflight?: boolean } = {}): Promise<unknown> {
  if (!loopback.test(origin) || !path.startsWith("/")) throw new WeclawFailure("Invalid local session service.", { reason: "gateway-unverified", preflight: true });
  const timeout = AbortSignal.timeout(init.timeoutMs ?? 10_000);
  const combined = AbortSignal.any([signal, timeout]);
  let response: Response;
  try {
    response = await fetch(`${origin}${path}`, {
      method: init.method ?? "GET", redirect: "error", signal: combined,
      headers: { accept: "application/json", ...(init.body === undefined ? {} : { "content-type": "application/json" }) },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new WeclawFailure("Employee Assistant could not be reached.", { availability: true, preflight: init.preflight === true });
  }
  if (response.status === 204) return null;
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const unavailable = response.status >= 500 || response.status === 429;
    throw new WeclawFailure("Employee Assistant session request failed.", { availability: unavailable, preflight: init.preflight === true && unavailable });
  }
  const reader = response.body?.getReader();
  if (!reader) throw new WeclawFailure("Missing native response.");
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 4 * 1024 * 1024) throw new WeclawFailure("Native response too large; narrow the request.");
      chunks.push(part.value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new WeclawFailure("Employee Assistant returned an unreadable response."); }
}

export interface GatewayDecision {
  state: "verified" | "unavailable" | "rejected";
  reason?: WeclawReason;
  origin?: string;
  identity?: string;
  env?: string;
}

export async function verifyGateway(input: {
  boundAccount: string;
  boundEnv?: string;
  prove: () => Promise<{ origin: string; identity: string } | { conflict: true } | undefined>;
  signal: AbortSignal;
  expectedService?: string;
  fetchImpl?: (origin: string, signal: AbortSignal) => Promise<unknown>;
}): Promise<GatewayDecision> {
  const found = await input.prove();
  if (!found) return { state: "unavailable", reason: "gateway-unverified" };
  if ("conflict" in found) return { state: "rejected", reason: "gateway-unverified" };
  if (!loopback.test(found.origin)) return { state: "rejected", reason: "gateway-unverified" };
  const body = input.fetchImpl ? await input.fetchImpl(found.origin, input.signal) : await readLoopbackJson(found.origin, "/v1/health", input.signal, { preflight: true });
  const parsed = healthSchema.safeParse(body);
  if (!parsed.success || parsed.data.service !== (input.expectedService ?? "agent-bridge")) return { state: "rejected", reason: "gateway-unverified" };
  const env = parsed.data.env?.trim().toLowerCase();
  const boundEnv = input.boundEnv?.trim().toLowerCase();
  if ((boundEnv && env && boundEnv !== env) || !sameBoundAccount(input.boundAccount, parsed.data.userId)) return { state: "rejected", reason: "account-mismatch" };
  if (boundEnv && !env) return { state: "unavailable", reason: "gateway-unverified" };
  return { state: "verified", origin: found.origin, identity: found.identity, ...(env ? { env } : {}) };
}
