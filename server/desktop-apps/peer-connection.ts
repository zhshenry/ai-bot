import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { DESKTOP_PEERS, isDesktopPeerServer, type DesktopPeerId, type DesktopPeerStatus } from "../../shared/desktop-peer.ts";
import type { RoutineAppAction } from "../../shared/routine-app-action.ts";
import type { WorkBuddyCheckin } from "../../shared/workbuddy.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { VaultStore } from "../vault-store.ts";
import type { McpConfig } from "../host/mcp-config.ts";
import { mcpServerServes } from "../mcp-registry.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { discoverDesktopApp } from "./discovery.ts";
import { connectPeerBridge } from "./peer-bridge.ts";
import { PeerBridgeError } from "./peer-protocol.ts";
import type { PeerBridge, PeerIdentity, PeerOperation, PeerSource } from "./peer-protocol.ts";
import { PeerCheckinApi } from "./peer-checkin-api.ts";
import { PeerCheckinConnection } from "./peer-checkin-connection.ts";
import { WorkBuddyError } from "./workbuddy-api.ts";

const bindingSchema = z.object({ onDemand: z.boolean().optional(), revision: z.string().uuid(), host: z.string(), account: z.string().min(1), source: z.object({ id: z.enum(DESKTOP_PEERS), executable: z.string(), version: z.string() }).strict().optional() }).strict();
export function createPeerConnection(deps: { id: DesktopPeerId; supported: boolean; dataDir: string; server(): unknown; config: Pick<McpConfig, "add" | "replace" | "remove">;
  discover?: () => PeerSource; connect?: typeof connectPeerBridge; vault?: Pick<VaultStore, "credential" | "saveCredential" | "forgetCredentials">; checkinApi?: PeerCheckinApi }) {
  const file = join(deps.dataDir, `${deps.id}.json`), host = createHash("sha256").update(`${process.platform}:${hostname()}`).digest("hex");
  let startup: Promise<void> | undefined;
  let bridge: PeerBridge | undefined, closed = false, pending: { id: string; abort: AbortController } | undefined, problem: DesktopPeerStatus["problem"];
  const cancelled = new Set<string>();
  const binding = () => {
    if (!existsSync(file)) return;
    return bindingSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  };
  let cloudAvailable: boolean | undefined;
  const failed = (reason: DesktopPeerStatus["problem"], revision?: string) => {
    problem = reason;
    if (!revision || reason !== "login" && reason !== "account") return;
    const saved = binding();
    if (saved?.onDemand && saved.revision === revision) writeFileAtomic(file, JSON.stringify({ ...saved, onDemand: deps.id === "officeace-desktop" ? false : undefined }));
  };
  const source = () => {
    if (deps.discover) return deps.discover();
    const installation = discoverDesktopApp(deps.id).installations[0];
    if (!installation?.version) throw new Error("No supported desktop installation.");
    return { id: deps.id, executable: installation.executable, version: installation.version };
  };
  const registered = () => {
    const saved = binding(), server = deps.server() as { args?: string[]; enabled?: boolean; runsOn?: unknown } | undefined;
    if (closed || !deps.supported || !saved || saved.host !== host || !isDesktopPeerServer(server, deps.id) || server?.enabled !== true || server.runsOn !== undefined || server.args?.[2] !== saved.revision) throw new Error("Desktop binding changed.");
    return saved;
  };
  const current = () => {
    const saved = registered();
    if (!saved.source || saved.source.id !== deps.id || JSON.stringify(source()) !== JSON.stringify(saved.source)) throw new Error("Desktop binding changed.");
    return { ...saved, source: saved.source };
  };
  const signin = deps.id !== "officeace-desktop" && deps.supported && deps.vault ? new PeerCheckinConnection({ id: deps.id, dataDir: deps.dataDir, vault: deps.vault, api: deps.checkinApi ?? new PeerCheckinApi(deps.id, source),
    assert: account => { if (registered().account !== account) throw new WorkBuddyError("account"); },
    register: (account, onDemand) => {
      if (closed || !deps.supported) throw new Error("Connection unavailable.");
      const previous = binding(), server = deps.server() as { bot?: string } | undefined;
      if (previous && previous.account !== account) throw new WorkBuddyError("account");
      if (server && !isDesktopPeerServer(server, deps.id)) throw new Error("A different server uses this name.");
      const saved = { revision: previous?.revision ?? randomUUID(), host, account, ...(onDemand || previous?.onDemand && previous.host === host ? { onDemand: true } : {}), ...(previous?.source ? { source: previous.source } : {}) };
      const old = existsSync(file) ? readFileSync(file) : undefined;
      mkdirSync(deps.dataDir, { recursive: true }); writeFileAtomic(file, JSON.stringify(saved));
      try {
        const spec = { command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "desktop", saved.revision, deps.id], env: {}, enabled: true, ...(server?.bot ? { bot: server.bot } : {}) };
        if (!("body" in (server ? deps.config.replace(deps.id, spec) : deps.config.add(deps.id, spec)))) throw new Error("Connection configuration was not saved.");
      } catch (error) { if (old) writeFileAtomic(file, old); else unlinkSync(file); throw error; }
    } }) : undefined;
  const revision = () => { try { return (signin?.configured() || binding()?.onDemand ? registered() : current()).revision; } catch { return; } };
  const status = (): DesktopPeerStatus => {
    let saved; try { saved = binding(); } catch { return { supported: deps.supported, configured: true, connected: false, state: "unavailable", problem: "changed" }; }
    let detected: PeerSource | undefined; try { detected = source(); } catch {}
    let onDemand = false;
    try { onDemand = !!detected && registered().onDemand === true && (deps.id !== "officeace-desktop" || saved?.source?.id === deps.id && saved.source.executable === detected.executable); } catch {}
    const base = { installed: !!detected, ...(onDemand ? { onDemand: true } : {}), supported: deps.supported, configured: !!saved, desktopConfigured: !!saved?.source || !!saved?.onDemand, connected: false, account: saved?.account, version: detected?.version ?? saved?.source?.version, ...(signin ? { checkin: signin.current() } : {}) };
    if (pending) return { ...base, state: "connecting", requestId: pending.id };
    try { current(); if (!problem && bridge?.alive) return { ...base, connected: true, state: "ready", ...(cloudAvailable !== undefined ? { cloudAvailable } : {}) }; } catch {}
    if (saved?.onDemand && !onDemand && !problem) return { ...base, state: "unavailable", problem: detected ? "changed" : "offline" };
    if ((!saved?.source || onDemand) && !problem) return { ...base, state: "disconnected" };
    const changed = saved?.source && detected && JSON.stringify(saved.source) !== JSON.stringify(detected);
    return { ...base, state: saved ? "unavailable" : "disconnected", ...(saved || problem ? { problem: problem ?? (changed ? "changed" : "offline") } : {}) };
  };
  const enableOnDemand = () => {
    if (deps.id === "officeace-desktop") return setOfficeWake(true);
    const saved = registered();
    if (!signin?.configured() && !saved.source) throw new Error("Connect the account first.");
    source();
    writeFileAtomic(file, JSON.stringify({ ...saved, onDemand: true }));
    problem = undefined;
    return status();
  };
  const setOfficeWake = (enabled: boolean) => {
    if (deps.id !== "officeace-desktop" || pending) throw new Error("OfficeAce connection unavailable.");
    const saved = registered();
    if (enabled && (!saved.source || saved.source.id !== deps.id || saved.source.executable !== source().executable || problem === "account" || problem === "login"))
      throw new Error("Reconnect OfficeAce before enabling automatic launch.");
    writeFileAtomic(file, JSON.stringify({ ...saved, onDemand: enabled }));
    if (enabled && problem === "offline") problem = undefined;
    return status();
  };
  const desktopAvailable = () => { const state = status(); return state.connected || state.onDemand === true; };
  const start = (id: string, onDemand = false, expectedRevision?: string) => {
    if (closed || !deps.supported || cancelled.has(id)) throw new Error("Desktop connection request cancelled.");
    if (pending) { if (pending.id === id) return status(); throw new Error("Already connecting."); }
    if (status().connected) return status();
    const server = deps.server() as { bot?: string } | undefined;
    if (server && !isDesktopPeerServer(server, deps.id)) throw new Error("A different server uses this name.");
    const selected = source(), abort = new AbortController(); pending = { id, abort }; problem = undefined;
    startup = (async () => {
      let candidate: PeerBridge | undefined;
      try {
        const value = await (deps.connect ?? connectPeerBridge)(selected, abort.signal); candidate = value.bridge;
        abort.signal.throwIfAborted();
        if (closed || pending?.id !== id || JSON.stringify(selected) !== JSON.stringify(source())) throw new Error("Desktop changed during connection.");
        const previous = binding();
        if (expectedRevision && (registered().revision !== expectedRevision || !previous?.onDemand)) throw new Error("Desktop permission changed.");
        if (previous && previous.account !== value.identity.account) throw new PeerBridgeError("account");
        const wake = deps.id === "officeace-desktop" ? !previous || previous.host === host && previous.onDemand === true
          : onDemand || previous?.onDemand && previous.host === host || undefined;
        const saved = { revision: previous?.revision ?? randomUUID(), host, account: value.identity.account, source: selected, onDemand: wake };
        const old = existsSync(file) ? readFileSync(file) : undefined;
        mkdirSync(deps.dataDir, { recursive: true }); writeFileAtomic(file, JSON.stringify(saved));
        if (!expectedRevision) try {
          const spec = { command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "desktop", saved.revision, deps.id], env: {}, enabled: true, ...(server?.bot ? { bot: server.bot } : {}) };
          const result = server ? deps.config.replace(deps.id, spec) : deps.config.add(deps.id, spec);
          if (!("body" in result)) throw new Error("Desktop configuration was not saved.");
        } catch (error) { if (old) writeFileAtomic(file, old); else unlinkSync(file); throw error; }
        cloudAvailable = value.identity.cloudAvailable;
        bridge?.dispose(); bridge = candidate; candidate = undefined;
      } catch (error) { candidate?.dispose(); if (!abort.signal.aborted && pending?.id === id && !closed) failed(error instanceof PeerBridgeError ? error.problem : "protocol", expectedRevision); }
      finally { if (pending?.id === id) pending = undefined; }
    })();
    return status();
  };
  const ensure = async (signal: AbortSignal, check: () => void) => {
    signal.throwIfAborted(); check();
    const state = status();
    if (state.connected) return;
    if (!state.onDemand) throw new Error("Enable desktop conversations in Apps.");
    const saved = registered();
    if (!pending) start(randomUUID(), true, saved.revision);
    await startup;
    signal.throwIfAborted(); check();
    const result = status();
    if (result.problem === "restart" || result.problem === "account" || result.problem === "login") throw new PeerBridgeError(result.problem);
    if (!result.connected || registered().revision !== saved.revision || !result.onDemand) throw new Error("Desktop unavailable: " + (result.problem ?? "changed"));
  };
  const disconnect = (id?: string) => {
    if (id) { cancelled.add(id); if (cancelled.size > 128) cancelled.delete(cancelled.values().next().value!); }
    if (id && pending?.id !== id) return status();
    pending?.abort.abort(); pending = undefined; bridge?.dispose(); bridge = undefined; problem = undefined;
    if (!id) {
      if (signin?.configured()) { const saved = registered(); writeFileAtomic(file, JSON.stringify({ revision: saved.revision, host: saved.host, account: saved.account })); }
      else {
        if (deps.server() && (!isDesktopPeerServer(deps.server(), deps.id) || !("body" in deps.config.remove(deps.id)))) throw new Error("Desktop configuration changed.");
        if (existsSync(file)) unlinkSync(file);
      }
    }
    return status();
  };
  const access = (signal: AbortSignal, check: () => void) => {
    signal.throwIfAborted(); check(); const saved = current(), selected = bridge;
    const assert = () => { check(); if (!selected?.alive || selected !== bridge || current().revision !== saved.revision) throw new Error("Reconnect the original Desktop account in Apps."); };
    assert();
    return { ...saved, identity: `${saved.host}:${saved.account}`, assert, request: async <T = any>(operation: PeerOperation, args: Record<string, unknown>, callSignal = signal): Promise<T> => {
      let probing = true;
      try {
        const probe = async () => {
          const identity = await selected!.request<PeerIdentity>("probe", {}, callSignal);
          if (identity.account !== saved.account) throw new PeerBridgeError("account");
          if (identity.version !== saved.source.version) throw new PeerBridgeError("changed");
          return identity;
        };
        assert(); const identity = await probe();
        assert(); callSignal.throwIfAborted();
        probing = false;
        const result = operation === "probe" ? identity as T : await selected!.request<T>(operation, args, callSignal, assert);
        probing = true;
        await probe(); assert();
        return result;
      } catch (error) {
        if (error instanceof PeerBridgeError && (probing || error.problem === "account" || error.problem === "login") && selected === bridge && !callSignal.aborted) {
          selected!.disconnect(); failed(error.problem, saved.revision);
        }
        throw error;
      }
    } };
  };
  const checkin = async (period: string | undefined, signal: AbortSignal, check: () => void): Promise<WorkBuddyCheckin> => {
    if (!signin) throw new Error("Connect independent check-in in Apps first.");
    return signin.checkin(period, signal, check);
  };
  return { id: deps.id, status, start, enableOnDemand, setOfficeWake, ensure, disconnect, revision, access, checkin, signin,
    disconnectSignin: () => { signin?.disconnect(); if (!binding()?.source && !binding()?.onDemand) { if (deps.server() && (!isDesktopPeerServer(deps.server(), deps.id) || !("body" in deps.config.remove(deps.id)))) throw new Error("Connection configuration changed."); if (existsSync(file)) unlinkSync(file); } return signin?.current(); },
    available: (tool: string) => tool.startsWith("APP_CHECKIN_") ? signin?.configured() === true : desktopAvailable(),
    serves: (botId: string) => !!deps.server() && mcpServerServes(deps.server() as { bot?: string }, botId),
    actionTarget: (): RoutineAppAction => {
      const saved = registered();
      if (deps.id === "officeace-desktop" || !signin) throw new Error("Connect independent check-in in Apps first.");
      return { kind: "bot-checkin", connectionId: deps.id, accountRef: createHash("sha256").update(saved.account).digest("hex"),
        accountName: saved.account.slice(0, 128), connectionRevision: signin.authorizationRevision(saved.revision), hostRef: saved.host };
    },
    close: () => { closed = true; pending?.abort.abort(); bridge?.dispose(); signin?.close(); },
  };
}
export type PeerConnection = ReturnType<typeof createPeerConnection>;
