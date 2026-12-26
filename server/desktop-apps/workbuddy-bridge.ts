import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Readable, Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { CdpConnection, type CdpSession } from "../browser/cdp/connection.ts";
import { DriverError } from "../browser/cdp/errors.ts";
import { pipeTransport } from "../browser/cdp/transport.ts";
import { WORKBUDDY_RENDERER, type WorkBuddyBridgeOperation } from "./workbuddy-renderer.ts";
import type { WorkBuddyHistorySource } from "./workbuddy-history.ts";
import type { WorkBuddyControlProblem } from "../../shared/workbuddy-local.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";

export class WorkBuddyBridgeError extends Error {
  readonly problem: WorkBuddyControlProblem;
  readonly retryBridge?: WorkBuddyBridge;
  constructor(problem: WorkBuddyControlProblem, retryBridge?: WorkBuddyBridge) {
    super(`WorkBuddy desktop connection: ${problem}`);
    this.problem = problem;
    this.retryBridge = retryBridge;
  }
}

export interface WorkBuddyBridge {
  readonly alive: boolean;
  readonly closed: boolean;
  request<T = any>(operation: WorkBuddyBridgeOperation, args: Record<string, unknown>, signal: AbortSignal): Promise<T>;
  reconnect(signal: AbortSignal): Promise<void>;
  disconnect(): void;
  dispose(): void;
}
export type WorkBuddyLaunch = (source: WorkBuddyHistorySource) => { child: ChildProcess; pageUrl: string };

export function launchWorkBuddyPipe(executable: string, args: string[], environment: NodeJS.ProcessEnv = process.env) {
  const env: NodeJS.ProcessEnv = { ...environment, ELECTRON_RUN_AS_NODE: "1" }; delete env.NODE_OPTIONS;
  return spawn(process.execPath, [SPAWNED_PROXIES.workbuddyPipe, JSON.stringify({ executable, args })], { env, cwd: dirname(executable), detached: true, windowsHide: true, stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
}
function launch(source: WorkBuddyHistorySource) {
  const child = launchWorkBuddyPipe(source.installation, ["--remote-debugging-pipe"]);
  return { child, pageUrl: pathToFileURL(join(dirname(source.installation), "resources", "app.asar", "renderer", "index.html")).href };
}

export async function connectWorkBuddyBridge(source: WorkBuddyHistorySource, account: string, signal: AbortSignal, start: WorkBuddyLaunch = launch): Promise<WorkBuddyBridge> {
  signal.throwIfAborted();
  const { child, pageUrl } = start(source);
  const input = child.stdio[3] as Writable, output = child.stdio[4] as Readable;
  if (!input || !output) throw new Error("WorkBuddy private debug pipe is unavailable.");
  const connection = new CdpConnection(pipeTransport(input, output), { defaultTimeoutMs: 8000 });
  let exited = false, active = false, page: CdpSession | undefined;
  const jobs = new Map<unknown, Record<string, unknown>>();
  const key = `__aibot_workbuddy_${randomBytes(16).toString("hex")}`;
  const unref = () => { child.unref(); for (const stream of child.stdio) if (stream && "unref" in stream && typeof stream.unref === "function") stream.unref(); };
  child.once("exit", () => { exited = true; active = false; connection.close(); });
  child.once("error", () => { exited = true; active = false; connection.close(); });
  const samePage = (value: string) => {
    try { const url = new URL(value); return url.protocol === "file:" && normalize(fileURLToPath(url)).toLowerCase() === normalize(fileURLToPath(pageUrl)).toLowerCase(); }
    catch { return false; }
  };
  const request = async <T>(operation: WorkBuddyBridgeOperation, args: Record<string, unknown>, callSignal: AbortSignal, remaining?: () => number): Promise<T> => {
    callSignal.throwIfAborted();
    if ((!active && !remaining) || exited || connection.closed || !page) throw new Error("WorkBuddy control disconnected. Connect its desktop bridge again.");
    const info = await connection.root.send<{ targetInfo: { url: string } }>("Target.getTargetInfo", { targetId: pageTarget }, { timeoutMs: remaining?.() });
    if (!samePage(info.targetInfo.url)) { active = false; throw new Error("WorkBuddy main page changed."); }
    callSignal.throwIfAborted();
    if (!active && !remaining) throw new Error("WorkBuddy control disconnected.");
    if (operation === "start") {
      if (jobs.has(args.sessionId)) throw new Error("WorkBuddy already has a tracked task. Wait for it to finish before dispatching another.");
      jobs.set(args.sessionId, { sessionId: args.sessionId, project: args.project, jobId: args.jobId });
    }
    const value = await page.send<{ result: { value?: T }; exceptionDetails?: { exception?: { description?: string } } }>("Runtime.evaluate", {
      expression: `(${WORKBUDDY_RENDERER})(${JSON.stringify({ operation, args, account, key })})`, awaitPromise: true, returnByValue: true,
    }, { pageWorld: true, timeoutMs: remaining?.() });
    callSignal.throwIfAborted();
    if (value.exceptionDetails) {
      const reason = /AIBOT_WORKBUDDY_(version|protocol|login|account)\b/.exec(value.exceptionDetails.exception?.description ?? "")?.[1];
      if (reason) throw new WorkBuddyBridgeError(reason as WorkBuddyBridgeError["problem"]);
      throw new Error("WorkBuddy native operation failed. Read its current state before retrying.");
    }
    if (operation === "focus") {
      const current = value.result.value as { sessionId?: string; project?: string } | undefined;
      if (!current || current.sessionId !== args.sessionId || current.project !== args.project) throw new Error("WorkBuddy chat changed.");
      await page.send("Page.bringToFront", {});
      return { focused: true } as T;
    }
    if (operation === "release" && jobs.get(args.sessionId)?.jobId === args.jobId) jobs.delete(args.sessionId);
    return value.result.value as T;
  };
  let pageTarget: string | undefined;
  const handshake = async (signal: AbortSignal) => {
    const deadline = Date.now() + 60_000;
    const remaining = () => {
      signal.throwIfAborted();
      const ms = deadline - Date.now();
      if (ms <= 0) throw new WorkBuddyBridgeError("timeout");
      return ms;
    };
    while (!page) {
      signal.throwIfAborted();
      if (exited || connection.closed) throw new WorkBuddyBridgeError("restart");
      const targets = await connection.root.send<{ targetInfos: Array<{ targetId: string; type: string; url: string }> }>("Target.getTargets", {}, { timeoutMs: remaining() });
      const target = targets.targetInfos.find(target => target.type === "page" && samePage(target.url));
      if (!target) { await delay(100, undefined, { signal }); continue; }
      const attached = await connection.root.send<{ sessionId: string }>("Target.attachToTarget", { targetId: target.targetId, flatten: true }, { timeoutMs: remaining() });
      page = connection.session(attached.sessionId); pageTarget = target.targetId;
    }
    for (;;) {
      signal.throwIfAborted();
      const ready = await page.send<{ result: { value?: boolean } }>("Runtime.evaluate", { expression: "typeof globalThis.__wbInvoke === 'function' && typeof globalThis.workbuddyDesktop?.appVersion === 'string'", returnByValue: true }, { pageWorld: true, timeoutMs: remaining() });
      if (ready.result.value) break;
      if (exited) throw new WorkBuddyBridgeError("offline");
      await delay(100, undefined, { signal });
    }
    await request("probe", {}, signal, remaining);
    for (const jobArgs of jobs.values()) await request("release", jobArgs, signal, remaining);
    signal.throwIfAborted();
  };
  const bridge: WorkBuddyBridge = {
    get alive() { return active && !exited && !connection.closed; },
    get closed() { return exited || connection.closed; },
    request: (operation, args, signal) => request(operation, args, signal),
    async reconnect(signal) {
      active = false;
      try { await handshake(signal); active = true; }
      catch (error) {
        signal.throwIfAborted();
        if (bridge.closed) throw new WorkBuddyBridgeError(page ? "offline" : "restart");
        if ((error instanceof DriverError && error.code === "timeout") || (error instanceof WorkBuddyBridgeError && error.problem === "timeout")) {
          throw new WorkBuddyBridgeError("timeout", bridge);
        }
        throw error;
      }
    },
    disconnect() { active = false; },
    dispose() {
      active = false; unref();
      if (page && !connection.closed) void page.send("Runtime.evaluate", { expression: `globalThis[${JSON.stringify(key)}]?.unsubscribe?.(); delete globalThis[${JSON.stringify(key)}]`, returnByValue: true }, { pageWorld: true }).catch(() => {}).finally(() => connection.close());
      else connection.close();
    },
  };
  try { await bridge.reconnect(signal); return bridge; }
  catch (error) {
    if (!(error instanceof WorkBuddyBridgeError && error.retryBridge)) { connection.close(); unref(); }
    throw error;
  }
}
