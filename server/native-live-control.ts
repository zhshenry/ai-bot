import { randomUUID } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { connect } from "node:net";
import { isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";
import { LIVE_BRIDGE_PROTOCOL, livePath } from "./native-live-bridge.ts";
import { installLiveExtension, liveExtensionFiles } from "./native-live-install.ts";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { piProcessEntry } from "./pi-session-occupancy.ts";
import { resolveCli } from "./procs.ts";
import type { CliControlApproval } from "./native-cli-control.ts";

export const liveControlActions = ["enable_control", "active_list", "status", "steer", "queue", "interrupt", "rename"] as const;
interface LiveControlFields {
  action: typeof liveControlActions[number]; threadId?: string;
  sessionKey?: string; runtimeKey?: string; message?: string; title?: string;
}
export type LiveControl = LiveControlFields & ({ application: "pi" } | { application: "deepseek" });
export interface LiveControlSource {
  cli: string; environment: Record<string, string>; home: string; signal: AbortSignal; assertCurrent(): void;
}
interface Manifest {
  protocol: string; application: string; home: string; entry: string; pid: number;
  instance: string; endpoint: string; token: string; moduleHash: string; runtimeHash: string;
}

function nativeEntry(source: LiveControlSource, application: LiveControl["application"]) {
  const env = nativeCliEnvironment(source.environment);
  if (application === "pi") return piProcessEntry(source.cli, env);
  const launch = resolveCli(source.cli, [], env);
  const entry = launch.args.find(arg => isAbsolute(arg) && /\.[cm]?js$/i.test(arg)) ?? source.cli;
  if (!isAbsolute(entry)) throw new Error("Choose the full DSH CLI path before enabling original-session control.");
  return entry;
}

export function parseLiveControl(raw: any): LiveControl | null {
  if ((raw?.application !== "pi" && raw?.application !== "deepseek") || !liveControlActions.includes(raw.action)) return null;
  if (raw.action === "active_list" || raw.action === "enable_control") return raw;
  if (typeof raw.threadId !== "string" || !raw.threadId || raw.threadId.length > 4096) return null;
  if (raw.action === "status") return raw;
  if (![raw.sessionKey, raw.runtimeKey].every(value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value))) return null;
  if (raw.action === "rename" && (typeof raw.title !== "string" || !raw.title.trim() || raw.title.length > 200)) return null;
  if ((raw.action === "queue" || raw.action === "steer") && (typeof raw.message !== "string" || !raw.message.trim() || raw.message.length > 4000)) return null;
  return raw;
}

function manifests(source: LiveControlSource, application: LiveControl["application"]): Manifest[] {
  const root = join(realpathSync(source.home), "aibot-control");
  let files: string[];
  try {
    const stat = lstatSync(root);
    if (stat.isSymbolicLink() || !stat.isDirectory() || process.platform !== "win32" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077))) throw new Error("The native control directory is not private.");
    files = readdirSync(root).filter(file => /^[a-f0-9-]{36}\.json$/.test(file));
  } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
  if (files.length > 1000) throw new Error("Native control discovery exceeds its manifest budget.");
  const installed = liveExtensionFiles(application, source.home);
  for (const file of installed.files) if (lstatSync(file.path).isSymbolicLink() || readFileSync(file.path, "utf8") !== file.contents) throw new Error("The native control extension changed. Reload the verified extension.");
  const entry = nativeEntry(source, application);
  const live = files.flatMap(file => {
    const path = join(root, file), stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 || process.platform !== "win32" && (stat.uid !== process.getuid?.() || (stat.mode & 0o077))) return [];
    let row: Manifest;
    try { row = JSON.parse(readFileSync(path, "utf8")); } catch { return []; }
    if (row.protocol !== LIVE_BRIDGE_PROTOCOL || row.application !== (application === "pi" ? "pi" : "dsh")
      || row.home !== livePath(source.home) || row.entry !== livePath(entry) || row.instance + ".json" !== file
      || !Number.isSafeInteger(row.pid) || row.pid <= 0 || !/^[a-f0-9]{64}$/.test(row.token ?? "")
      || row.moduleHash !== installed.moduleHash || row.runtimeHash !== installed.runtimeHash) return [];
    const expected = process.platform === "win32" ? `\\\\.\\pipe\\aibot-live-${row.instance}` : join(tmpdir(), `aibot-live-${row.instance}.sock`);
    if (row.endpoint !== expected) return [];
    try { process.kill(row.pid, 0); } catch { return []; }
    return [row];
  });
  if (live.length > 20) throw new Error("Too many live native control instances. Close unused native terminals first.");
  return live;
}

function request(source: LiveControlSource, row: Manifest, payload: Record<string, unknown>): Promise<Record<string, any>> {
  source.assertCurrent(); source.signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const socket = connect(row.endpoint); socket.setEncoding("utf8"); let data = "", settled = false;
    const finish = (error?: Error, value?: Record<string, any>) => {
      if (settled) return; settled = true; source.signal.removeEventListener("abort", abort); socket.destroy();
      if (error) reject(error); else resolve(value!);
    };
    const abort = () => finish(new Error("Native control was cancelled."));
    source.signal.addEventListener("abort", abort, { once: true });
    socket.setTimeout(12_000, () => finish(new Error("Native control did not confirm the result.")));
    socket.on("error", () => finish(new Error("The original native bridge is unavailable. Reload it in the original process.")));
    socket.on("close", () => finish(new Error("Native control closed before confirming the result.")));
    socket.on("connect", () => socket.write(JSON.stringify({ ...payload, protocol: LIVE_BRIDGE_PROTOCOL, instance: row.instance, token: row.token }) + "\n"));
    socket.on("data", chunk => {
      data += chunk.toString("utf8"); if (Buffer.byteLength(data) > 128 * 1024) { finish(new Error("Native control exceeds its output budget.")); return; }
      if (!data.includes("\n")) return;
      try {
        const value = JSON.parse(data.slice(0, data.indexOf("\n")));
        source.assertCurrent();
        if (!value?.ok || !value.result || typeof value.result !== "object") throw new Error("Native control rejected the target or its current execution. Refresh status.");
        finish(undefined, value.result);
      } catch { finish(new Error("Native control rejected the target or its current execution. Refresh status.")); }
    });
    if (source.signal.aborted) abort();
  });
}

export async function assertDshHostNotAttached(source: LiveControlSource, threadId: string): Promise<void> {
  const instances = manifests(source, "deepseek");
  if (!instances.length) return;
  const statuses = await Promise.allSettled(instances.map(instance => request(source, instance, { action: "status", threadId })));
  source.signal.throwIfAborted();
  if (statuses.some(result => result.status === "fulfilled" && result.value.threadId === threadId && result.value.status !== "notLoaded")) {
    throw new Error("This session is attached to its original DSH Host. Use coding_threads queue/steer there instead of starting another ACP continuation.");
  }
  if (statuses.some(result => result.status === "rejected")) throw new Error("The original DSH Host could not be verified. No competing ACP continuation was started.");
}

export async function controlLiveCli(source: LiveControlSource, query: LiveControl, approve: CliControlApproval): Promise<Record<string, unknown>> {
  source.assertCurrent(); source.signal.throwIfAborted();
  if (query.action === "enable_control") {
    if (!await approve({ application: query.application, action: "enable_control", nativeProfile: source.home,
      scope: "Install the local original-session bridge. It exposes status, messages, stop and rename to permitted Bots; native tool permissions remain in the original app." })) throw new Error("Permission denied or expired. The original profile was left unchanged.");
    source.assertCurrent(); return installLiveExtension(query.application, source.home, nativeEntry(source, query.application));
  }
  const instances = manifests(source, query.application);
  if (!instances.length) throw new Error("No verified original-process control bridge is running. Use enable_control, then reload Pi or load the generated patch in the original DSH Web/Remote Host.");
  if (query.action === "active_list") {
    const sessions: any[] = []; let truncated = false, unavailable = 0;
    const values = await Promise.allSettled(instances.map(instance => request(source, instance, { action: "active_list" })));
    for (const value of values) {
      if (value.status === "fulfilled" && Array.isArray(value.value.sessions)) { sessions.push(...value.value.sessions); truncated ||= value.value.truncated === true; }
      else { source.signal.throwIfAborted(); unavailable++; }
    }
    return { sessions: sessions.slice(0, 20), truncated: truncated || sessions.length > 20, unavailable };
  }
  const matches = [];
  const statuses = await Promise.allSettled(instances.map(instance => request(source, instance, { action: "status", threadId: query.threadId })));
  for (let index = 0; index < statuses.length; index++) {
    const result = statuses[index];
    if (result.status === "fulfilled" && result.value.threadId === query.threadId) matches.push({ instance: instances[index], status: result.value });
    else source.signal.throwIfAborted();
  }
  if (matches.length !== 1) throw new Error("The original session is missing or open in multiple native processes. Select a single original instance before controlling it.");
  const { instance, status } = matches[0];
  if (query.action === "status") return status;
  if (query.sessionKey !== status.sessionKey || query.runtimeKey !== status.runtimeKey) throw new Error("The native session or execution changed. Check status again.");
  if (!await approve({ application: query.application, action: query.action, threadId: query.threadId, title: status.title, project: status.project,
    ...(query.message ? { message: query.message } : {}), ...(query.title ? { newTitle: query.title } : {}) })) throw new Error("Permission denied or expired. The original session was left unchanged.");
  source.assertCurrent();
  const current = manifests(source, query.application).find(row => row.instance === instance.instance && row.pid === instance.pid && row.token === instance.token);
  if (!current) throw new Error("The original process restarted or its connection changed. Check status again.");
  const requestId = randomUUID();
  try { return await request(source, current, { ...query, value: query.action === "rename" ? query.title : query.message, requestId }); }
  catch { return { threadId: query.threadId, status: "unverified", requestId, hint: "Check status and recentRequests, then the original history. Do not repeat this write automatically." }; }
}
