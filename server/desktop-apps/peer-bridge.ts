import type { ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Readable, Writable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { CdpConnection, type CdpSession } from "../browser/cdp/connection.ts";
import { pipeTransport } from "../browser/cdp/transport.ts";
import { mappedSessionTitle, nativeSessionTitleFields } from "../native-session-mapping.ts";
import { launchWorkBuddyPipe } from "./workbuddy-bridge.ts";
import { OFFICEACE_RENDERER } from "./officeace-renderer.ts";
import { QODER_RENDERER } from "./qoder-renderer.ts";
import { TRAE_RENDERER, TRAE_OPEN_IDE } from "./trae-renderer.ts";
import { queryQoderCampaign } from "./qoder-campaign.ts";
import { PeerBridgeError } from "./peer-protocol.ts";
import type { PeerBridge, PeerIdentity, PeerOperation, PeerSource } from "./peer-protocol.ts";

export type PeerLaunch = (source: PeerSource) => { child: ChildProcess; pageUrl: string };
function launch(source: PeerSource) {
  const child = launchWorkBuddyPipe(source.executable, ["--remote-debugging-pipe"]);
  const pageUrl = source.id === "officeace-desktop" ? "" : source.id === "qoder-cn-desktop" ? "qoder-cn-app://renderer/index.html"
    : pathToFileURL(join(dirname(source.executable), "resources/app/out/vs/code/electron-browser/workbench/workbench.html")).href;
  return { child, pageUrl };
}

export async function connectPeerBridge(source: PeerSource, signal: AbortSignal, start: PeerLaunch = launch): Promise<{ bridge: PeerBridge; identity: PeerIdentity }> {
  signal.throwIfAborted();
  if (!/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(source.version)) throw new PeerBridgeError("version");
  if (source.id === "officeace-desktop") {
    const [major, minor] = source.version.split(".").map(Number);
    if (source.version.includes("-") || major < 1 || major === 1 && minor < 11) throw new PeerBridgeError("version");
  }
  const { child, pageUrl } = start(source), input = child.stdio[3] as Writable, output = child.stdio[4] as Readable;
  if (!input || !output) throw new Error("The app's private desktop pipe is unavailable.");
  const cdp = new CdpConnection(pipeTransport(input, output), { defaultTimeoutMs: 15000 });
  const key = `__aibot_peer_${randomBytes(16).toString("hex")}`;
  const renderer = source.id === "officeace-desktop" ? OFFICEACE_RENDERER : source.id === "qoder-cn-desktop" ? QODER_RENDERER : TRAE_RENDERER;
  let active = true, exited = false, page: CdpSession | undefined, targetId = "", identity: PeerIdentity | undefined;
  const unref = () => { child.unref(); for (const stream of child.stdio) if (stream && "unref" in stream && typeof stream.unref === "function") stream.unref(); };
  child.once("exit", () => { active = false; exited = true; cdp.close(); });
  child.once("error", () => { active = false; exited = true; cdp.close(); });
  let officeOrigin: string | undefined;
  const samePage = (value: string, expectedPage = pageUrl) => {
    try {
      let url = new URL(value);
      if (source.id === "officeace-desktop") {
        return /^https?:\/\/127\.0\.0\.1:\d+$/.test(url.origin) && !url.username && !url.password
          && (officeOrigin ? officeOrigin === url.origin : url.pathname === "/");
      }
      const expectedUrl = new URL(expectedPage);
      if (expectedUrl.protocol === "qoder-cn-app:") return url.protocol === expectedUrl.protocol && url.host === "renderer" && url.pathname === "/index.html";
      const expected = fileURLToPath(expectedUrl);
      if (url.protocol === "vscode-file:" && url.host === "vscode-app") url = new URL(`file://${url.pathname}`);
      return url.protocol === "file:" && normalize(fileURLToPath(url)).toLowerCase() === normalize(expected).toLowerCase();
    } catch { return false; }
  };
  const evaluate = async <T>(operation: PeerOperation, args: Record<string, unknown>): Promise<T> => {
    const fields = operation === "list" ? nativeSessionTitleFields(source.id) : undefined;
    const listTitle = fields ? `, row => (${mappedSessionTitle.toString()})(row, ${JSON.stringify(fields)})?.slice(0, 300)` : "";
    const value = await page!.send<{ result: { value?: T }; exceptionDetails?: { exception?: { description?: string } } }>("Runtime.evaluate", {
      expression: `(${renderer})(${JSON.stringify({ operation, args, key, version: source.version, account: identity?.account, officeOrigin })}${listTitle})`, returnByValue: true, awaitPromise: true,
    }, { pageWorld: true });
    if (value.exceptionDetails) {
      const reason = /AIBOT_PEER_(protocol|login|account|changed)\b/.exec(value.exceptionDetails.exception?.description ?? "")?.[1];
      if (reason) throw new PeerBridgeError(reason as "protocol" | "login" | "account" | "changed");
      throw new Error("Native desktop operation failed. Read the original state before any retry.");
    }
    return value.result.value as T;
  };
  const assert = async (signal: AbortSignal) => {
    signal.throwIfAborted();
    if (!active || exited || cdp.closed || !page) throw new Error("The original desktop bridge is offline. Connect it again in Apps.");
    const { targetInfo } = await cdp.root.send<{ targetInfo: { url: string } }>("Target.getTargetInfo", { targetId });
    if (!samePage(targetInfo.url)) { active = false; throw new Error("The native main page changed."); }
    signal.throwIfAborted();
  };
  const request = async <T>(operation: PeerOperation, args: Record<string, unknown>, signal: AbortSignal, assertCurrent: () => void = () => {}): Promise<T> => {
    await assert(signal);
    assertCurrent(); signal.throwIfAborted();
    let value: T;
    if (operation === "focus") {
      await evaluate("inspect", args);
      await assert(signal); assertCurrent();
      await page!.send("Page.bringToFront", {});
      value = { focused: true } as T;
    } else if (source.id === "qoder-cn-desktop" && (operation === "checkin-status" || operation === "checkin-claim")) {
      await evaluate("probe", {});
      value = await queryQoderCampaign(cdp, page!, key, operation === "checkin-claim" ? args.campaignId : undefined, signal, () => evaluate("campaign", {})) as T;
      await evaluate("probe", {});
    } else value = await evaluate<T>(operation, args);
    await assert(signal);
    if (JSON.stringify(value)?.length > 150000) throw new Error("The native result exceeded its budget. Read a smaller page.");
    return value;
  };
  try {
    const deadline = Date.now() + 45000;
    let openedIde = false;
    while (!page) {
      signal.throwIfAborted();
      if (exited || cdp.closed || Date.now() >= deadline) throw new PeerBridgeError("restart");
      const targets = await cdp.root.send<{ targetInfos: Array<{ targetId: string; type: string; url: string }> }>("Target.getTargets");
      const target = targets.targetInfos.find(value => value.type === "page" && samePage(value.url));
      if (!target) {
        const agentPage = source.id === "trae-cn-desktop" && !openedIde && targets.targetInfos.find(value => value.type === "page" && samePage(value.url, pathToFileURL(join(dirname(source.executable), "resources/app/out/vs/code/electron-browser/solo/solo-lite.html")).href));
        if (agentPage) {
          openedIde = true;
          const { sessionId } = await cdp.root.send<{ sessionId: string }>("Target.attachToTarget", { targetId: agentPage.targetId, flatten: true });
          try { await cdp.session(sessionId)!.send("Runtime.evaluate", { expression: `(${TRAE_OPEN_IDE})()`, awaitPromise: true, returnByValue: true }, { pageWorld: true }); }
          finally { await cdp.root.send("Target.detachFromTarget", { sessionId }).catch(() => {}); }
        }
        await delay(100, undefined, { signal }); continue;
      }
      if (source.id === "officeace-desktop") officeOrigin = new URL(target.url).origin;
      const attached = await cdp.root.send<{ sessionId: string }>("Target.attachToTarget", { targetId: target.targetId, flatten: true });
      page = cdp.session(attached.sessionId); targetId = target.targetId;
    }
    for (;;) {
      try { identity = await request<PeerIdentity>("probe", {}, signal); break; }
      catch (error) { signal.throwIfAborted(); if (error instanceof PeerBridgeError || Date.now() >= deadline || exited || cdp.closed) throw error; await delay(100, undefined, { signal }); }
    }
    if (!identity?.account || identity.version !== source.version) throw new Error("Native account or version was not verified.");
    const bridge: PeerBridge = { get alive() { return active && !exited && !cdp.closed; }, get closed() { return exited || cdp.closed; }, request,
      disconnect: () => { active = false; },
      reconnect: async signal => { active = true; try { await request("probe", {}, signal); } catch (error) { active = false; throw error; } },
      dispose: () => { active = false; unref(); if (page && !cdp.closed) void evaluate("release", {}).catch(() => {}).finally(() => cdp.close()); else cdp.close(); },
    };
    return { bridge, identity };
  } catch (error) { active = false; const restart = !page && (exited || cdp.closed); cdp.close(); unref(); throw restart ? new PeerBridgeError("restart") : error; }
}
