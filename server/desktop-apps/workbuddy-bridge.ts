import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Readable, Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { CdpConnection, type CdpSession } from "../browser/cdp/connection.ts";
import { pipeTransport } from "../browser/cdp/transport.ts";
import { WORKBUDDY_RENDERER, type WorkBuddyBridgeOperation } from "./workbuddy-renderer.ts";
import type { WorkBuddyHistorySource } from "./workbuddy-history.ts";
import type { WorkBuddyLocalStatus } from "../../shared/workbuddy-local.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";

export class WorkBuddyBridgeError extends Error {
  readonly problem: NonNullable<NonNullable<WorkBuddyLocalStatus["control"]>["problem"]>;
  constructor(problem: WorkBuddyBridgeError["problem"]) { super(`WorkBuddy desktop connection: ${problem}`); this.problem = problem; }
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
  return spawn(process.execPath, [SPAWNED_PROXIES.workbuddyPipe, JSON.stringify({ executable, args })], { env, detached: true, windowsHide: true, stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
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
  let exited = false, active = true, page: CdpSession | undefined, jobArgs: Record<string, unknown> | undefined;
  const key = `__aibot_workbuddy_${randomBytes(16).toString("hex")}`;
  const unref = () => { child.unref(); for (const stream of child.stdio) if (stream && "unref" in stream && typeof stream.unref === "function") stream.unref(); };
  child.once("exit", () => { exited = true; active = false; connection.close(); });
  child.once("error", () => { exited = true; active = false; connection.close(); });
  const samePage = (value: string) => {
    try { const url = new URL(value); return url.protocol === "file:" && normalize(fileURLToPath(url)).toLowerCase() === normalize(fileURLToPath(pageUrl)).toLowerCase(); }
    catch { return false; }
  };
  const request = async <T>(operation: WorkBuddyBridgeOperation, args: Record<string, unknown>, callSignal: AbortSignal): Promise<T> => {
    callSignal.throwIfAborted();
    if (!active || exited || connection.closed || !page) throw new Error("WorkBuddy control disconnected. Connect its desktop bridge again.");
    const info = await connection.root.send<{ targetInfo: { url: string } }>("Target.getTargetInfo", { targetId: pageTarget });
    if (!samePage(info.targetInfo.url)) { active = false; throw new Error("WorkBuddy main page changed."); }
    callSignal.throwIfAborted();
    if (!active) throw new Error("WorkBuddy control disconnected.");
    if (operation === "start") {
      if (jobArgs) throw new Error("WorkBuddy already has a tracked task. Wait for it to finish before dispatching another.");
      jobArgs = { sessionId: args.sessionId, project: args.project, jobId: args.jobId };
    }
    const value = await page.send<{ result: { value?: T }; exceptionDetails?: { exception?: { description?: string } } }>("Runtime.evaluate", {
      expression: `(${WORKBUDDY_RENDERER})(${JSON.stringify({ operation, args, account, key })})`, awaitPromise: true, returnByValue: true,
    }, { pageWorld: true });
    callSignal.throwIfAborted();
    if (value.exceptionDetails) {
      const reason = /AIBOT_WORKBUDDY_(version|protocol|login|account)\b/.exec(value.exceptionDetails.exception?.description ?? "")?.[1];
      if (reason) throw new WorkBuddyBridgeError(reason as WorkBuddyBridgeError["problem"]);
      throw new Error("WorkBuddy native operation failed. Read its current state before retrying.");
    }
    if (operation === "release") jobArgs = undefined;
    return value.result.value as T;
  };
  let pageTarget: string | undefined;
  try {
    const deadline = Date.now() + 40_000;
    while (!page) {
      signal.throwIfAborted();
      if (exited || connection.closed || Date.now() >= deadline) throw new WorkBuddyBridgeError("restart");
      const targets = await connection.root.send<{ targetInfos: Array<{ targetId: string; type: string; url: string }> }>("Target.getTargets");
      const target = targets.targetInfos.find(target => target.type === "page" && samePage(target.url));
      if (!target) { await delay(100, undefined, { signal }); continue; }
      const attached = await connection.root.send<{ sessionId: string }>("Target.attachToTarget", { targetId: target.targetId, flatten: true });
      page = connection.session(attached.sessionId); pageTarget = target.targetId;
    }
    for (;;) {
      signal.throwIfAborted();
      const ready = await page.send<{ result: { value?: boolean } }>("Runtime.evaluate", { expression: "typeof globalThis.__wbInvoke === 'function' && typeof globalThis.workbuddyDesktop?.appVersion === 'string'", returnByValue: true }, { pageWorld: true });
      if (ready.result.value) break;
      if (exited || Date.now() >= deadline) throw new WorkBuddyBridgeError("protocol");
      await delay(100, undefined, { signal });
    }
    await request("probe", {}, signal);
    return { get alive() { return active && !exited && !connection.closed; }, get closed() { return exited || connection.closed; }, request,
      reconnect: async signal => { active = true; try { await request("probe", {}, signal); if (jobArgs) await request("release", jobArgs, signal); } catch (error) { active = false; throw error; } },
      disconnect: () => { active = false; }, dispose: () => {
        active = false; unref();
        if (page && !connection.closed) void page.send("Runtime.evaluate", { expression: `globalThis[${JSON.stringify(key)}]?.unsubscribe?.(); delete globalThis[${JSON.stringify(key)}]`, returnByValue: true }, { pageWorld: true }).catch(() => {}).finally(() => connection.close());
        else connection.close();
      } };
  } catch (error) { active = false; const restart = !page && (exited || connection.closed); connection.close(); unref(); throw restart ? new WorkBuddyBridgeError("restart") : error; }
}
