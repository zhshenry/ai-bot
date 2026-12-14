import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { isDesktopPeerServer, type DesktopPeerId, type DesktopPeerStatus } from "../../shared/desktop-peer.ts";
import type { RoutineAppAction } from "../../shared/routine-app-action.ts";
import type { WorkBuddyCheckin } from "../../shared/workbuddy.ts";
import { writeFileAtomic } from "../atomic.ts";
import { CheckinLedger } from "../app-checkin/ledger.ts";
import type { McpConfig } from "../host/mcp-config.ts";
import { mcpServerServes } from "../mcp-registry.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { discoverDesktopApp } from "./discovery.ts";
import { connectPeerBridge } from "./peer-bridge.ts";
import type { PeerBridge, PeerIdentity, PeerOperation, PeerSource } from "./peer-protocol.ts";

const bindingSchema = z.object({ revision: z.string().uuid(), host: z.string(), account: z.string().min(1), source: z.object({ id: z.enum(["qoder-cn-desktop", "trae-cn-desktop"]), executable: z.string(), version: z.string() }).strict() }).strict();
export function createPeerConnection(deps: { id: DesktopPeerId; supported: boolean; dataDir: string; server(): unknown; config: Pick<McpConfig, "add" | "replace" | "remove">;
  discover?: () => PeerSource; connect?: typeof connectPeerBridge }) {
  const file = join(deps.dataDir, `${deps.id}.json`), host = createHash("sha256").update(`${process.platform}:${hostname()}`).digest("hex");
  const ledger = new CheckinLedger(join(deps.dataDir, `${deps.id}-checkin.json`), deps.id);
  let bridge: PeerBridge | undefined, closed = false, pending: { id: string; abort: AbortController } | undefined, problem: DesktopPeerStatus["problem"];
  const cancelled = new Set<string>();
  const binding = () => existsSync(file) ? bindingSchema.parse(JSON.parse(readFileSync(file, "utf8"))) : undefined;
  const source = () => {
    if (deps.discover) return deps.discover();
    const installation = discoverDesktopApp(deps.id).installations[0];
    if (!installation?.version) throw new Error("No supported desktop installation.");
    return { id: deps.id, executable: installation.executable, version: installation.version };
  };
  const current = () => {
    const saved = binding(), server = deps.server() as { args?: string[]; enabled?: boolean; runsOn?: unknown } | undefined;
    if (closed || !deps.supported || !saved || saved.host !== host || saved.source.id !== deps.id || !isDesktopPeerServer(server, deps.id) || server?.enabled !== true || server.runsOn !== undefined || server.args?.[2] !== saved.revision || JSON.stringify(source()) !== JSON.stringify(saved.source)) throw new Error("Desktop binding changed.");
    return saved;
  };
  const revision = () => { try { return current().revision; } catch { return; } };
  const status = (): DesktopPeerStatus => {
    let saved; try { saved = binding(); } catch { return { supported: deps.supported, configured: true, connected: false, state: "unavailable", problem: "changed" }; }
    const base = { supported: deps.supported, configured: !!saved, connected: false, account: saved?.account, version: saved?.source.version };
    if (pending) return { ...base, state: "connecting", requestId: pending.id };
    try { current(); if (bridge?.alive) return { ...base, connected: true, state: "ready" }; } catch {}
    return { ...base, state: saved ? "unavailable" : "disconnected", ...(saved || problem ? { problem: problem ?? "offline" } : {}) };
  };
  const start = (id: string) => {
    if (closed || !deps.supported || cancelled.has(id)) throw new Error("Desktop connection request cancelled.");
    if (pending) { if (pending.id === id) return status(); throw new Error("Already connecting."); }
    if (status().connected) return status();
    const server = deps.server() as { bot?: string } | undefined;
    if (server && !isDesktopPeerServer(server, deps.id)) throw new Error("A different server uses this name.");
    const selected = source(), abort = new AbortController(); pending = { id, abort }; problem = undefined;
    void (async () => {
      let candidate: PeerBridge | undefined;
      try {
        const value = await (deps.connect ?? connectPeerBridge)(selected, abort.signal); candidate = value.bridge;
        abort.signal.throwIfAborted();
        if (closed || pending?.id !== id || JSON.stringify(selected) !== JSON.stringify(source())) throw new Error("Desktop changed during connection.");
        const previous = binding();
        if (previous && previous.account !== value.identity.account) { problem = "account"; throw new Error("Disconnect the previous account first."); }
        const saved = { revision: previous?.revision ?? randomUUID(), host, account: value.identity.account, source: selected };
        const old = existsSync(file) ? readFileSync(file) : undefined;
        mkdirSync(deps.dataDir, { recursive: true }); writeFileAtomic(file, JSON.stringify(saved));
        try {
          const spec = { command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "desktop", saved.revision, deps.id], env: {}, enabled: true, ...(server?.bot ? { bot: server.bot } : {}) };
          const result = server ? deps.config.replace(deps.id, spec) : deps.config.add(deps.id, spec);
          if (!("body" in result)) throw new Error("Desktop configuration was not saved.");
        } catch (error) { if (old) writeFileAtomic(file, old); else unlinkSync(file); throw error; }
        bridge?.dispose(); bridge = candidate; candidate = undefined;
      } catch { candidate?.dispose(); problem ??= "protocol"; }
      finally { if (pending?.id === id) pending = undefined; }
    })();
    return status();
  };
  const disconnect = (id?: string) => {
    if (id) { cancelled.add(id); if (cancelled.size > 128) cancelled.delete(cancelled.values().next().value!); }
    if (id && pending?.id !== id) return status();
    pending?.abort.abort(); pending = undefined; bridge?.dispose(); bridge = undefined; problem = undefined;
    if (!id) {
      if (deps.server() && (!isDesktopPeerServer(deps.server(), deps.id) || !("body" in deps.config.remove(deps.id)))) throw new Error("Desktop configuration changed.");
      if (existsSync(file)) unlinkSync(file);
    }
    return status();
  };
  const access = (signal: AbortSignal, check: () => void) => {
    signal.throwIfAborted(); check(); const saved = current(), selected = bridge;
    const assert = () => { check(); if (!selected?.alive || selected !== bridge || current().revision !== saved.revision) throw new Error("Reconnect the original Desktop account in Apps."); };
    assert();
    return { ...saved, identity: `${saved.host}:${saved.account}`, assert, request: async <T = any>(operation: PeerOperation, args: Record<string, unknown>, callSignal = signal): Promise<T> => {
      assert(); const identity = await selected!.request<PeerIdentity>("probe", {}, callSignal);
      if (identity.account !== saved.account || identity.version !== saved.source.version) throw new Error("Native account changed.");
      assert(); callSignal.throwIfAborted();
      const result = operation === "probe" ? identity as T : await selected!.request<T>(operation, args, callSignal, assert);
      const after = await selected!.request<PeerIdentity>("probe", {}, callSignal); assert();
      if (after.account !== saved.account || after.version !== saved.source.version) throw new Error("Native account changed.");
      return result;
    } };
  };
  const checkin = async (period: string | undefined, signal: AbortSignal, check: () => void): Promise<WorkBuddyCheckin> => {
    const use = access(signal, check);
    const read = async () => {
      const value = await use.request<any>("checkin-status", {});
      if (deps.id === "trae-cn-desktop") {
        if (value.account !== use.account || !/^\d{4}-\d{2}-\d{2}$/.test(value.period) || typeof value.data?.enable !== "boolean" || typeof value.data.checked_in !== "boolean") throw new Error("Unsupported native check-in status.");
        return { result: { account: use.account, period: value.period, status: value.data.checked_in ? "claimed" : value.data.enable ? "ready" : "unavailable", reward: typeof value.data.credits === "number" && value.data.credits >= 0 ? value.data.credits : null, claimedThisRequest: false } as WorkBuddyCheckin };
      }
      const time = Date.parse(value.date), day = Number.isFinite(time) && new Date(time + 8 * 3600000 - 10 * 3600000).toISOString().slice(0, 10);
      if (!day || Math.abs(Date.now() - time) > 5 * 60000 || !Array.isArray(value.campaigns)) throw new Error("Qoder daily period is unverified.");
      const daily = value.campaigns.filter((item: any) => /daily|check.?in|每日|每天|签到/i.test(`${item.campaignKey} ${item.title}`) && ["CLAIM_BENEFIT", "", undefined].includes(item.actionType) && item.benefit?.kind === "CREDITS");
      if (daily.length > 1) throw new Error("Choose the exact daily activity.");
      const item = daily[0], reward = item?.benefit?.amount;
      if (item && (typeof item.campaignId !== "string" || !/^[\w-]{1,160}$/.test(item.campaignId))) throw new Error("Qoder daily activity ID is unverified.");
      return { campaignId: item?.campaignId, result: { account: use.account, period: day, status: item?.claimStatus === "CLAIMABLE" ? "ready" : ["CLAIMED", "GRANTED"].includes(item?.claimStatus) ? "claimed" : ["PENDING", "PROCESSING", "CLAIMING"].includes(item?.claimStatus) ? "pending" : "unavailable", reward: typeof reward === "number" && reward >= 0 ? reward : null, claimedThisRequest: false } as WorkBuddyCheckin };
    };
    return ledger.run(use.account, signal, async () => {
      const initial = await read(); use.assert();
      if (period === undefined) return ledger.inspect(initial.result);
      if (period !== initial.result.period) throw new Error("The daily period changed. Read status again.");
      return ledger.claim(initial.result, signal, use.assert, async () => {
        const receipt = await use.request<any>("checkin-claim", { campaignId: initial.campaignId, expectedPeriod: period });
        return { confirmed: receipt.confirmed === true && (!receipt.period || receipt.period === period), reward: typeof receipt.data?.reward === "number" ? receipt.data.reward : typeof receipt.data?.credits === "number" ? receipt.data.credits : initial.result.reward };
      }, async () => (await read()).result);
    });
  };
  return { id: deps.id, status, start, disconnect, revision, access, checkin,
    serves: (botId: string) => !!deps.server() && mcpServerServes(deps.server() as { bot?: string }, botId),
    actionTarget: (): RoutineAppAction => { const saved = current(); return { kind: "bot-checkin", connectionId: deps.id, accountRef: createHash("sha256").update(saved.account).digest("hex"), accountName: saved.account.slice(0, 128), connectionRevision: saved.revision, hostRef: saved.host }; },
    close: () => { closed = true; pending?.abort.abort(); bridge?.dispose(); },
  };
}
export type PeerConnection = ReturnType<typeof createPeerConnection>;
