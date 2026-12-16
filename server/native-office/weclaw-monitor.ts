import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { officeRunner } from "./cli.ts";
import { sameBoundAccount, weclawIdentity } from "./meeting-content.ts";
import { readWeclawChatRegistry } from "./weclaw-chats.ts";
import { readWeclawAgentLinks } from "./weclaw-desktop.ts";
import { createSseState, pushSse } from "./weclaw-events.ts";
import { chooseGatewayListener, listGatewayListeners, verifyGateway } from "./weclaw-gateway.ts";
import { WeclawLedger } from "./weclaw-tracking.ts";

export function trustedGateway(executable: string, account: string, env: string | undefined, signal: AbortSignal) {
  const engine = realpathSync(join(dirname(executable), "weclaw-opencode.exe"));
  return verifyGateway({ boundAccount: account, boundEnv: env, signal, prove: async () => chooseGatewayListener(await listGatewayListeners(engine, signal), engine) });
}

async function proof(executable: string, account: string, signal: AbortSignal) {
  const who = weclawIdentity(await officeRunner("weclaw", executable).run(["whoami"], 5000, signal));
  if (!who.uuid || who.env !== "pro" || !sameBoundAccount(account, who.account)) throw new Error("Missing current Desktop identity");
  const gateway = await trustedGateway(executable, account, who.env, signal);
  if (gateway.state !== "verified" || !gateway.origin || !gateway.identity) throw new Error("Unverified Desktop source");
  const identity = { account, env: who.env, uuid: who.uuid };
  const chats = readWeclawChatRegistry(who.env, account, identity);
  if (chats.state !== "verified") throw new Error("Unverified Desktop registry");
  const allowed = new Set(chats.chats.filter(chat => !chat.sharedId).map(chat => chat.agentId));
  return { identity, origin: gateway.origin, instance: gateway.identity, links: readWeclawAgentLinks(who.env).filter(link => allowed.has(link.agentId)) };
}

export async function watchGateway(root: string, signal: AbortSignal, check: (signal: AbortSignal) => ReturnType<typeof proof>) {
  const controller = new AbortController(), stop = AbortSignal.any([signal, controller.signal]);
  let source = await check(stop);
  if (!/^http:\/\/(?:127\.0\.0\.1|\[::1\]):\d+$/.test(source.origin)) throw new Error("Invalid Desktop source");
  const stream = randomUUID(), ledger = new WeclawLedger(root, source.identity);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const renew = async () => {
    const next = await check(stop);
    stop.throwIfAborted();
    if (next.instance !== source.instance || next.origin !== source.origin || next.identity.uuid !== source.identity.uuid ||
      next.identity.account !== source.identity.account || next.identity.env !== source.identity.env) throw new Error("Source changed");
    source = next;
    ledger.heartbeat(stream);
  };
  const refresh = () => {
    timer = setTimeout(() => { void renew().then(refresh, () => controller.abort()); }, 20000);
    timer.unref();
  };
  try {
    timer = setTimeout(() => controller.abort(), 10000);
    const response = await fetch(source.origin + "/v1/events", { signal: stop, redirect: "error", headers: { accept: "text/event-stream" } });
    clearTimeout(timer);
    if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("text/event-stream")) throw new Error("Desktop events unavailable");
    await renew();
    refresh();
    const state = createSseState(), reader = response.body.getReader();
    let lastRefresh = 0;
    for (; ;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      stop.throwIfAborted();
      const batch: Array<{ agent_id?: string; payload?: { type?: string } }> = [];
      pushSse(state, chunk.value, frame => {
        const value = JSON.parse(frame.data);
        if (value && typeof value === "object") batch.push(value);
      }, () => { throw new Error("Incomplete Desktop event stream"); });
      if (Date.now() - lastRefresh > 2000 && batch.some(item => item.payload?.type === "bridge.chat.started" && !source.links.some(link => link.agentId === item.agent_id))) {
        await renew();
        lastRefresh = Date.now();
      }
      for (const frame of batch) ledger.observe(frame, source.links, stream);
    }
  } finally {
    controller.abort();
    clearTimeout(timer);
    try { ledger.disconnect(stream); } finally { ledger.close(); }
  }
}

export async function monitorDesktop(root: string, executable: string, account: string, signal: AbortSignal) {
  let retry = 5000;
  while (!signal.aborted) {
    const before = Date.now();
    try { await watchGateway(root, signal, s => proof(executable, account, s)); }
    catch { if (signal.aborted) return; }
    retry = Date.now() - before > 30000 ? 5000 : Math.min(60000, retry * 2);
    await delay(retry, undefined, { signal, ref: false }).catch(() => { });
  }
}
