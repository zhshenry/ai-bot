import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  ExternalLink,
  FlaskConical,
  Globe,
  Info,
  Loader2,
  LogIn,
  LogOut,
  Pencil,
  Plus,
  RefreshCw,
  ServerCog,
  Trash2,
} from "lucide-react";

import { openExternalLink } from "@/lib/app-links";
import { cn } from "@/lib/cn";
import { activeLocale, t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { updateMcpServers } from "@/lib/mcp-servers";
import { reserveConnectionPage } from "@/lib/connector-oauth";
import { completeMcpSignIn, mcpSignInLink, runMcpSignIn, type McpSignInStatus } from "@/lib/mcp-sign-in";
import { listenLiveFrames } from "@/lib/live-events";
import { api, useStore } from "@/state/store";
import { ConnectorActions, useConnectorPackage } from "./ConnectorPackage";
import { HostedConnector, type HostedCardsProps } from "./HostedConnector";

import { McpAppsSwitch } from "./McpAppsSwitch";
import { Switch } from "./SettingsPrimitives";
import { ClaudeCodeSwitches } from "./ClaudeCodeSwitches";
import { McpNetworkStatus, networkFailure } from "./McpNetworkStatus";
import { HostedMcpIcon } from "./HostedMcpIcon";
import { McpListToolbar, McpServerRow, mcpHealth, useMcpList } from "./McpServerList";
import { AppCatalogRow } from "./AppCatalogRow";
import type { McpMessage } from "./McpResultBudgetField";
import { McpServerEditor, type McpServerSubmission } from "./McpServerEditor";
import { isRemoteMcpListing, type McpServerListing } from "./mcp-draft";
import { HOSTED_KEY_HEADER, HOSTED_MCP_APPS, hostedConnections, hostedMcpApp, hostedServerName, mcpServerConnected, ownMcpServer, type HostedApp, type HostedMcpAppId } from "@/lib/hosted-mcp-apps";
import { isRetiredAppServer } from "../../shared/retired-connected-apps";
import { CHAT_TOOL_LIMIT, chatToolBudgetFit } from "../../shared/tool-budget";
import { McpAppDetails } from "./McpAppDetails";
import { ConfirmDialog } from "./ConfirmDialog";

export interface ProbeResult {
  ok: boolean;
  tools?: Array<{ name: string; description?: string }>;
  total?: number;
  error?: string;
  auth?: "required";
  /** `keys`: the server refused the headers it was sent; `unreachable` and `timeout` may pass on a second try. */
  reason?: "keys" | "unreachable" | "timeout" | "tls" | "proxy" | "proxy-auth" | "protocol" | "forbidden";
  status?: number;
  route?: "system" | "environment" | "direct";
  activate?: boolean;
  /** This panel's own note: the test ran right after the server was saved, so a failure means it was saved but off. */
  saved?: boolean;
}

/** A passing test after a save switches the server on by itself. A click on its switch this soon after was aimed at the
 * Off the person saw, so it keeps the server on instead of switching it straight back off. */
export const SWITCH_SETTLE_MS = 1_500;

async function toolsCheck(
  name: string,
  request: (path: string, init?: RequestInit) => Promise<ProbeResult>,
  signal?: AbortSignal,
): Promise<ProbeResult> {
  try {
    return await request(`/api/mcp/servers/${encodeURIComponent(name)}/test`, { method: "POST", signal });
  } catch (cause) {
    if (signal?.aborted) throw cause;
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause), reason: "unreachable" };
  }
}

export async function signedInToolsCheck(
  name: string,
  request: (path: string, init?: RequestInit) => Promise<ProbeResult>,
  signal: AbortSignal | undefined,
  service: string,
  failed: LocaleKey = "hostedMcp.testFailed",
): Promise<ProbeResult> {
  const tested = await toolsCheck(name, request, signal);
  if (tested.ok) return tested;
  if (networkFailure(tested)) return { ...tested, error: networkFailure(tested) };
  const reason = (tested.error ?? "").trim();
  return { ...tested, error: t(failed, { service, reason: reason && !/[.!?]$/.test(reason) ? `${reason}.` : reason }) };
}

function githubProbe(result: ProbeResult): ProbeResult {
  if (result.ok || result.reason === "keys") return result;
  const key = result.reason ?? "other";
  return { ...result, error: t(`githubMcp.failure.${key}`) };
}

/** Security: names the headers, never their values. */
function failureReason(server: McpServerListing, result: ProbeResult): string {
  if (isRemoteMcpListing(server) && networkFailure(result)) return networkFailure(result)!;
  if (result.reason !== "keys" || !isRemoteMcpListing(server)) return result.error ?? "";
  const reason = result.status ? `HTTP ${result.status}` : t("mcp.check.unauthorized");
  if (!server.headerKeys.length) return t("mcp.check.keysNeeded", { reason });
  return t("mcp.check.keysRefused", { reason, names: new Intl.ListFormat(activeLocale(), { style: "long", type: "conjunction" }).format(server.headerKeys) });
}

/** The test's answer, with what the server's tool count alone does to an AI that takes a limited number of tools. */
export function connectedLabel(result: Pick<ProbeResult, "tools" | "total">): string {
  const count = Math.max(result.total ?? 0, result.tools?.length ?? 0);
  if (!count) return t("mcp.check.connectedNone");
  const connected = count === 1 ? t("mcp.check.connectedOne") : t("mcp.check.connectedMany", { count });
  const fit = chatToolBudgetFit(count);
  return fit === "fits" ? connected : `${connected}. ${t(fit === "exceeds" ? "mcp.check.overLimit" : "mcp.check.crowdsLimit", { count, limit: CHAT_TOOL_LIMIT })}`;
}

export type { HostedCardsProps };

/** `hostedCards`: render the one-click card of each hosted MCP app (one instance, one server load, one sign-in at a time)
 * instead of the server list. `hideHosted`: leave hosted apps' servers (and Postiz's) out of the list, since their cards show them. */
export function McpServersPanel({ embedded = false, startAdding = false, onBusy, hostedCards, hideHosted = false, refreshKey = 0 }: {
  embedded?: boolean;
  startAdding?: boolean;
  onBusy?(value: boolean): void;
  hostedCards?: HostedCardsProps;
  hideHosted?: boolean;
  refreshKey?: number;
} = {}) {
  const { state: store } = useStore();
  const connector = useConnectorPackage();
  const onPackages = hostedCards?.onPackages;
  const botName = (id: string) => store.bots?.find((bot) => bot.id === id)?.name ?? id;
  const policy = store.config?.managedPolicy;
  const restricted = Boolean(policy && !policy.mcp.allowCustom);
  const [servers, setServers] = useState<McpServerListing[] | null>(null);
  const [editing, setEditing] = useState<string | "new" | null>(startAdding && (!restricted || policy?.mcp.allowlist.length) ? "new" : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | McpMessage | null>(null);
  const [notice, setNotice] = useState<(McpMessage & { stateKey?: LocaleKey }) | null>(null);
  const [probe, setProbe] = useState<Record<string, ProbeResult>>({});
  const [signingIn, setSigningIn] = useState<string | null>(null);
  const signInAbort = useRef<AbortController | null>(null);
  const signInComplete = useRef<((result: McpSignInStatus) => void) | null>(null);
  const [signInFlow, setSignInFlow] = useState<McpSignInStatus | null>(null);
  const [callbackUrl, setCallbackUrl] = useState("");
  const [callbackError, setCallbackError] = useState<string | null>(null);
  const [completingSignIn, setCompletingSignIn] = useState(false);
  const [fixingKeys, setFixingKeys] = useState(false);
  /** Each server a passing test just switched on, and when; and the one being tested to switch it on. */
  const switchedOn = useRef<Record<string, number>>({});
  const [connecting, setConnecting] = useState<string | null>(null);
  /** A failed card action belongs to that card alone: the cards share one instance, and `error` shows on every one. */
  const [cardFailure, setCardFailure] = useState<{ id: HostedMcpAppId; message: string } | null>(null);
  const [keys, setKeys] = useState<Partial<Record<HostedMcpAppId, string>>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [keySetup, setKeySetup] = useState<HostedMcpAppId | null>(null);
  const [githubRepositories, setGithubRepositories] = useState(false);
  const [oauthSetup, setOauthSetup] = useState<HostedMcpAppId | null>(null);
  const [oauthClientId, setOauthClientId] = useState("");
  const [oauthClientSecret, setOauthClientSecret] = useState("");
  const [confirm, setConfirm] = useState<{ server: McpServerListing; action: "remove" | "signout"; card?: HostedApp } | null>(null);
  const keySetupTrigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => { if (keySetup === null) keySetupTrigger.current?.focus(); }, [keySetup]);
  const loadGeneration = useRef(0);
  const mounted = useRef(true);
  const hostedOf = (server: McpServerListing) => isRemoteMcpListing(server) ? hostedMcpApp(server) : undefined;
  const connections = useMemo(() => servers && hostedConnections(servers), [servers]);
  const onConnections = hostedCards?.onConnections;
  useEffect(() => { if (connections) onConnections?.(connections); }, [connections, onConnections]);
  const onServers = hostedCards?.onServers;
  useEffect(() => { if (servers) onServers?.(servers); }, [servers, onServers]);

  const listed = (next: McpServerListing[] | undefined) => {
    const active = (next ?? []).filter((server) => !isRetiredAppServer(server.name, server));
    setServers(active);
    updateMcpServers(active);
    return active;
  };
  const forgetProbe = (name: string) => setProbe((current) => {
    const next = { ...current };
    delete next[name];
    return next;
  });

  const load = useCallback(() => {
    const generation = ++loadGeneration.current;
    setBusy("load");
    setError(null);
    setLoadError(null);
    return api("/api/mcp/servers")
      .then((result) => {
        if (generation === loadGeneration.current) {
          setServers(result.servers ?? []);
          updateMcpServers(result.servers ?? []);
          onPackages?.({ public: result.connectorPackages === true, enterprise: result.enterpriseConnectorPackages === true,
            ...(result.enterpriseDiscovery === true && { discovery: true }) });
        }
      })
      .catch((cause) => {
        if (generation === loadGeneration.current) setLoadError(cause instanceof Error ? cause.message : String(cause));
      })
      .finally(() => {
        if (generation === loadGeneration.current) setBusy(null);
      });
  }, [onPackages]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => { mounted.current = false; loadGeneration.current += 1; };
  }, [load, refreshKey]);

  const busyNow = useRef<string | null>(null);
  busyNow.current = busy;
  useEffect(() => {
    const refresh = () => {
      if (busyNow.current !== null) return;
      const generation = loadGeneration.current;
      void api("/api/mcp/servers").then((result) => {
        if (!mounted.current || busyNow.current !== null || generation !== loadGeneration.current) return;
        setServers(result.servers ?? []);
        updateMcpServers(result.servers ?? []);
      }).catch(() => {});
    };
    return listenLiveFrames({
      onFrame: (frame) => { if (frame.kind === "mcp.changed") refresh(); },
      onMissedFrames: refresh,
    });
  }, []);

  useEffect(() => { onBusy?.(busy !== null || signingIn !== null); }, [busy, signingIn, onBusy]);
  const inventory = hostedCards ? [] : servers?.filter(server => !hideHosted || ownMcpServer(server)) ?? [];
  const list = useMcpList(inventory, probe);
  const closeEditor = () => { setEditing(null); setFixingKeys(false); };
  const openEditor = (name: string | "new", keys = false) => {
    setEditing(name);
    if (embedded) { list.choose("all"); list.update(""); document.querySelector("[data-apps-list]")?.scrollTo?.({ top: 0 }); }
    setFixingKeys(keys);
    setError(null);
    setNotice(null);
  };

  /** Tests a server and turns it on when it answers; what it said stays on its row. `saved`: it was just saved. */
  const connect = async (name: string, saved = false): Promise<ProbeResult> => {
    setBusy(`test:${name}`);
    setConnecting(name);
    loadGeneration.current += 1;
    forgetProbe(name);
    let result: ProbeResult = await toolsCheck(name, api);
    if (result.ok) {
      try {
        listed((await api(`/api/mcp/servers/${encodeURIComponent(name)}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) })).servers);
        switchedOn.current[name] = Date.now();
      } catch (cause) {
        result = { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
      }
    }
    if (!result.ok) result.activate = true;
    if (saved) result = { ...result, saved: true };
    if (mounted.current) {
      setProbe((current) => ({ ...current, [name]: result }));
      setBusy(null);
      setConnecting(null);
    }
    return result;
  };

  const addServers = async (items: McpServerSubmission[]) => {
    setBusy("save");
    loadGeneration.current += 1;
    setError(null);
    setNotice(null);
    const added: string[] = [];
    let latest = servers ?? [];
    try {
      for (const item of items) {
        const body = item.ownKey
          ? { ...item.body, headers: Object.fromEntries(Object.keys(item.body.headers ?? {}).map((name) => [name, ""])) }
          : item.body;
        latest = listed((await api("/api/mcp/servers", { method: "POST", body: JSON.stringify({ name: item.name, ...body }) })).servers);
        if (item.ownKey) {
          await api("/api/team/connection-scopes", { method: "PUT", body: JSON.stringify({ kind: "mcp", id: item.name, scope: "person" }) });
          await api(`/api/team/my-connections/mcp/${encodeURIComponent(item.name)}/key`, { method: "PUT", body: JSON.stringify({ value: item.ownKey, url: body.url }) });
          latest = listed((await api(`/api/mcp/servers/${encodeURIComponent(item.name)}`, {
            method: "PUT", body: JSON.stringify({ ...body, enabled: false }),
          })).servers);
        }
        added.push(item.name);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
    setBusy(null);
    if (added.length) closeEditor();
    for (const name of added) {
      const result = await connect(name, true);
      const server = latest.find((each) => each.name === name);
      if (result.auth === "required" && server && added.length === 1 && mounted.current) await signIn(server);
    }
  };

  const saveEdit = async ([item]: McpServerSubmission[]) => {
    const existing = servers?.find((server) => server.name === editing);
    if (!item || !existing) return;
    setBusy("save");
    loadGeneration.current += 1;
    setError(null);
    setNotice(null);
    try {
      let body = item.body;
      let ownKey: string | undefined;
      if (store.config?.team && existing.scope !== "team" && typeof body.url === "string" && !body.oauth) {
        const connections = await api("/api/team/my-connections");
        if (connections.mcp.some((connection: { name: string }) => connection.name === item.name)) {
          const headers = (body.headers ?? {}) as Record<string, string | true>;
          if (Object.keys(headers).length > 1) {
            throw new Error(t("mcp.personal.oneHeader"));
          }
          const value = Object.values(headers)[0];
          ownKey = typeof value === "string" ? value : undefined;
          body = { ...body, headers: Object.fromEntries(Object.keys(headers).map((name) => [name, ""])) };
        }
      }
      listed((await api(`/api/mcp/servers/${encodeURIComponent(item.name)}`, { method: "PUT", body: JSON.stringify({ ...body, enabled: existing.enabled }) })).servers);
      if (ownKey) await api(`/api/team/my-connections/mcp/${encodeURIComponent(item.name)}/key`, { method: "PUT", body: JSON.stringify({ value: ownKey, url: body.url }) });
      closeEditor();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(null);
      return;
    }
    setBusy(null);
    if (!existing.runsOn) await connect(item.name, true);
  };

  const toggle = async (server: McpServerListing) => {
    if (server.enabled && Date.now() - (switchedOn.current[server.name] ?? 0) < SWITCH_SETTLE_MS) {
      setNotice({ key: "mcp.switchedOnByTest", params: { name: server.name } });
      return;
    }
    setBusy(`toggle:${server.name}`);
    loadGeneration.current += 1;
    setError(null);
    try {
      listed((await api(`/api/mcp/servers/${server.name}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: !server.enabled }),
      })).servers);
      setNotice({
        key: "mcp.toggled",
        params: { name: server.name },
        stateKey: server.enabled ? "mcp.state.off" : "mcp.state.on",
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const test = async (server: McpServerListing) => {
    setBusy(`test:${server.name}`);
    loadGeneration.current += 1;
    setError(null);
    forgetProbe(server.name);
    const result = await toolsCheck(server.name, api);
    setProbe((current) => ({ ...current, [server.name]: result }));
    setBusy(null);
  };

  async function signIn(server: McpServerListing) {
    const launch = reserveConnectionPage();
    const controller = new AbortController();
    signInAbort.current = controller;
    setSigningIn(server.name);
    setSignInFlow(null);
    setCallbackUrl("");
    setCallbackError(null);
    setError(null);
    setCardFailure(null);
    setNotice(null);
    forgetProbe(server.name);
    const hosted = hostedOf(server);
    try {
      const open = async (url: string) => {
        if (!await launch.open(url) && mounted.current && !controller.signal.aborted) setCallbackError(t("connectors.card.popupBlocked"));
      };
      const result = await runMcpSignIn(server.name, { api, open, signal: controller.signal, onStarted: (status, complete) => {
        setSignInFlow(status);
        signInComplete.current = complete;
      } });
      if (!mounted.current || controller.signal.aborted) return;
      if (result.phase === "succeeded") {
        setSignInFlow({ ...result, flowId: null, authorizationUrl: null });
        const tested = hosted ? await signedInToolsCheck(server.name, api, controller.signal, hosted.label) : await toolsCheck(server.name, api, controller.signal);
        if (controller.signal.aborted || !mounted.current) return;
        setProbe((current) => ({ ...current, [server.name]: { ...tested, activate: true } }));
        if (!tested.ok) return;
        const enabled = await api(`/api/mcp/servers/${server.name}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) });
        if (!mounted.current) return;
        listed(enabled.servers);
        if (hosted) setNotice({ key: "hostedMcp.connected", params: { service: hosted.label } });
      } else if (result.phase !== "cancelled") {
        setProbe((current) => ({ ...current, [server.name]: { ok: false, error: result.message || t("mcp.auth.failed") } }));
      }
    } catch (cause) {
      if (mounted.current && !controller.signal.aborted) setProbe((current) => ({ ...current, [server.name]: { ok: false, error: cause instanceof Error ? cause.message : String(cause) } }));
    } finally {
      launch.cancel();
      if (signInAbort.current === controller) {
        signInAbort.current = null;
        signInComplete.current = null;
        setCompletingSignIn(false);
        setSigningIn(null);
        setSignInFlow(null);
        setCallbackUrl("");
        setCallbackError(null);
        if (mounted.current) void load();
      }
    }
  }

  const cancelKeySetup = (app: HostedApp) => {
    setKeySetup(null);
    setKeys((current) => ({ ...current, [app.id]: "" }));
    setCardFailure((current) => current?.id === app.id ? null : current);
    const server = servers?.find((server) => hostedOf(server) === app);
    if (server) forgetProbe(server.name);
  };

  const cancelOauthSetup = () => {
    setOauthSetup(null);
    setOauthClientId("");
    setOauthClientSecret("");
    keySetupTrigger.current?.focus();
  };

  const connectWithOauth = async (app: HostedApp, existing?: McpServerListing) => {
    if (!app.oauth) return;
    if (oauthSetup !== app.id) {
      setOauthSetup(app.id);
      setOauthClientId(existing && isRemoteMcpListing(existing) ? existing.oauth?.clientId ?? "" : "");
      setOauthClientSecret("");
      return;
    }
    const clientId = oauthClientId.trim(), secret = oauthClientSecret.trim();
    const saved = existing && isRemoteMcpListing(existing) ? existing.oauth : undefined;
    if (!clientId || !secret && !(saved?.clientId === clientId && saved.clientSecretConfigured)) return;
    setBusy(`hosted:${app.id}`);
    setCardFailure(null);
    setNotice(null);
    loadGeneration.current += 1;
    let added: McpServerListing | undefined;
    try {
      const name = existing?.name ?? hostedServerName(app, servers ?? []);
      const entry = { type: "http", url: app.url, headers: {}, enabled: false,
        oauth: { clientId, clientSecret: secret || true, scopes: app.oauth.scopes } };
      const result = await api(existing ? `/api/mcp/servers/${name}` : "/api/mcp/servers", {
        method: existing ? "PUT" : "POST", body: JSON.stringify(existing ? entry : { name, ...entry, ...(connector.installed && { connectorId: app.id }) }),
      });
      if (!mounted.current) return;
      added = listed(result.servers).find(server => server.name === name && hostedOf(server) === app);
      if (!added) throw new Error(t("hostedMcp.setupFailed", { service: app.label }));
      cancelOauthSetup();
    } catch (cause) {
      if (mounted.current) setCardFailure({ id: app.id, message: cause instanceof Error ? cause.message : String(cause) });
    } finally { if (mounted.current) setBusy(null); }
    if (added && mounted.current) await signIn(added);
  };

  const connectHosted = async (app: HostedApp) => {
    if (!servers || busy !== null || signingIn !== null) return;
    const existing = servers.find((server) => hostedOf(server) === app);
    if (app.oauth && (oauthSetup === app.id || !existing || !isRemoteMcpListing(existing) || !existing.oauth?.clientId)) {
      await connectWithOauth(app, existing);
      return;
    }
    if ("key" in app) {
      if (keySetup !== app.id) {
        setGithubRepositories(false);
        setKeySetup(app.id);
        await openExternalLink(app.key.url);
        return;
      }
      await connectWithKey(app, existing);
      return;
    }
    if (existing) { await signIn(existing); return; }
    setBusy(`hosted:${app.id}`);
    loadGeneration.current += 1;
    setError(null);
    setCardFailure(null);
    setNotice(null);
    let added: McpServerListing | undefined;
    try {
      const name = hostedServerName(app, servers);
      const result = await api("/api/mcp/servers", { method: "POST", body: JSON.stringify({ name, type: "http", url: app.url, enabled: false, ...(connector.installed && { connectorId: app.id }) }) });
      if (!mounted.current) return;
      added = listed(result.servers).find((server: McpServerListing) => server.name === name && hostedOf(server) === app);
      if (!added) throw new Error(t("hostedMcp.setupFailed", { service: app.label }));
    } catch (cause) {
      if (mounted.current) setCardFailure({ id: app.id, message: cause instanceof Error ? cause.message : String(cause) });
    } finally { if (mounted.current) setBusy(null); }
    if (added && mounted.current) await signIn(added);
  };

  const connectWithKey = async (app: Extract<HostedApp, { key: unknown }>, existing: McpServerListing | undefined, retry = false) => {
    const key = keys[app.id]?.trim();
    if (!servers || (retry ? !existing : !key)) return;
    setBusy(`hosted:${app.id}`);
    loadGeneration.current += 1;
    setError(null);
    setCardFailure(null);
    setNotice(null);
    const name = existing?.name ?? hostedServerName(app, servers);
    forgetProbe(name);
    try {
      if (!retry) {
        const keptHeaders = Object.fromEntries((existing && isRemoteMcpListing(existing) ? existing.headerKeys : [])
          .filter(name => name.toLowerCase() !== HOSTED_KEY_HEADER.toLowerCase()).map(name => [name, true]));
        const entry = { type: "http", url: app.url, headers: { ...keptHeaders, [HOSTED_KEY_HEADER]: `Bearer ${key}` }, enabled: false,
          ...(app.id === "github" && githubRepositories && { githubRepositories: true }) };
        listed((await api(existing ? `/api/mcp/servers/${name}` : "/api/mcp/servers", {
          method: existing ? "PUT" : "POST",
          body: JSON.stringify(existing ? entry : { name, ...entry, ...(connector.installed && { connectorId: app.id }) }),
        })).servers);
        if (app.id === "github") setKeys(current => ({ ...current, [app.id]: "" }));
      }
      const tested = app.id === "github" ? githubProbe(await toolsCheck(name, api))
        : await signedInToolsCheck(name, api, undefined, app.label, "hostedMcp.keyTestFailed");
      if (!mounted.current) return;
      setProbe((current) => ({ ...current, [name]: tested.reason === "keys" ? { ...tested, error: t("hostedMcp.keyRefused", { service: app.label }) } : { ...tested, activate: true } }));
      if (!tested.ok) return;
      listed((await api(`/api/mcp/servers/${name}`, { method: "PATCH", body: JSON.stringify({ enabled: true }) })).servers);
      setKeys((current) => ({ ...current, [app.id]: "" }));
      setKeySetup(null);
      setNotice({ key: "hostedMcp.connected", params: { service: app.label } });
    } catch (cause) {
      if (mounted.current) setCardFailure({ id: app.id, message: cause instanceof Error ? cause.message : String(cause) });
    } finally { if (mounted.current) setBusy(null); }
  };

  const completeSignIn = async () => {
    if (!signingIn || !signInFlow?.flowId || completingSignIn) return;
    const controller = signInAbort.current;
    setCompletingSignIn(true);
    setCallbackError(null);
    try {
      const result = await completeMcpSignIn(signingIn, signInFlow.flowId, callbackUrl, api);
      if (signInAbort.current === controller) signInComplete.current?.(result);
    } catch (cause) {
      if (signInAbort.current === controller) setCallbackError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (signInAbort.current === controller) setCompletingSignIn(false);
    }
  };

  const signOut = async (server: McpServerListing, card?: HostedApp) => {
    setBusy(`signout:${server.name}`);
    loadGeneration.current += 1;
    setError(null);
    setCardFailure(null);
    setNotice(null);
    forgetProbe(server.name);
    try {
      // A key card's server is the key, so disconnecting removes it and the key with it.
      if (card && "key" in card) {
        listed((await api(`/api/mcp/servers/${server.name}`, { method: "DELETE" })).servers);
        return;
      }
      if (hostedOf(server)) {
        listed((await api(`/api/mcp/servers/${server.name}`, { method: "PATCH", body: JSON.stringify({ enabled: false }) })).servers);
      }
      listed((await api(`/api/mcp/servers/${server.name}/sign-out`, { method: "POST" })).servers);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (card) setCardFailure({ id: card.id, message }); else setError(message);
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => () => signInAbort.current?.abort(), []);

  const remove = async (server: McpServerListing) => {
    setBusy(`delete:${server.name}`);
    loadGeneration.current += 1;
    setError(null);
    try {
      listed((await api(`/api/mcp/servers/${server.name}`, { method: "DELETE" })).servers);
      forgetProbe(server.name);
      if (editing === server.name) closeEditor();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(null);
    }
  };

  const editingServer = editing && editing !== "new" ? servers?.find((server) => server.name === editing) : undefined;

  function renderPasteBack(server: McpServerListing) {
    return (
      <>
        <label className="mt-3 block" htmlFor={`mcp-callback-${server.name}`}>{t("mcp.auth.callbackUrl")}</label>
        <input id={`mcp-callback-${server.name}`} type="text" value={callbackUrl} disabled={completingSignIn} onChange={(event) => setCallbackUrl(event.target.value)}
          autoComplete="off" spellCheck={false} placeholder="http://127.0.0.1:…/mcp-oauth/callback?…"
          className="mt-1 w-full rounded-lg border border-hairline bg-inset px-3 py-2 text-ink outline-none focus:border-accent" />
        <button type="button" disabled={!callbackUrl.trim() || completingSignIn} aria-busy={completingSignIn} onClick={() => void completeSignIn()}
          className="mt-2 inline-flex items-center gap-2 rounded-lg bg-accent px-3 py-2 font-medium text-white disabled:opacity-40">
          {completingSignIn && <Loader2 size={14} className="animate-spin" aria-hidden="true" />}
          {t(completingSignIn ? "mcp.auth.completing" : "mcp.auth.complete")}
        </button>
      </>
    );
  }

  function renderSignIn(server: McpServerListing) {
    const hosted = hostedOf(server);
    return signingIn === server.name && (
      <div className="mt-3 space-y-3 rounded-lg bg-raised px-3 py-3 text-[12px] text-ink-secondary">
        <div role="status" className="flex items-center gap-2">
          <Loader2 size={13} className="animate-spin" /> {signInFlow?.phase !== "succeeded" ? t("mcp.auth.waiting") : hosted ? t("hostedMcp.loadingTools", { service: hosted.label }) : t("mcp.auth.loadingTools")}
        </div>
        {signInFlow?.authorizationUrl && mcpSignInLink(signInFlow.authorizationUrl) && (
          <button type="button" onClick={() => { setCallbackError(null); void openExternalLink(signInFlow.authorizationUrl!).catch(() => setCallbackError(t("mcp.auth.openFailed"))); }} className="text-accent hover:underline">
            {t("mcp.auth.openAgain")}
          </button>
        )}
        {signInFlow?.flowId && (signInFlow.pasteBack
          ? <div>
              <p className="leading-relaxed text-ink">{t("mcp.auth.pasteBackHint")}</p>
              {renderPasteBack(server)}
            </div>
          : <details>
              <summary className="cursor-pointer font-medium text-ink">{t("mcp.auth.otherComputer")}</summary>
              <p className="mt-2 leading-relaxed">{t("mcp.auth.otherComputerHint")}</p>
              {renderPasteBack(server)}
            </details>)}
        {callbackError && <p role="alert" className="text-danger">{callbackError}</p>}
      </div>
    );
  }

  function diagnostics(server: McpServerListing, result: ProbeResult) {
    if (!isRemoteMcpListing(server) || !networkFailure(result)) return null;
    return <McpNetworkStatus server={server} result={result} paused={Boolean(busy || signingIn || editing || server.managedBy || restricted)}
      onResult={(next, updated) => {
        if (updated) {
          listed(updated);
          setKeySetup(null);
        }
        const app = hostedOf(server);
        const current = app?.id === "github" ? githubProbe(next) : next;
        setProbe(previous => ({ ...previous, [server.name]: { ...current, activate: result.activate } }));
      }} />;
  }

  const headerClass = hostedCards?.page
    ? "flex flex-wrap items-center gap-2 sm:gap-4 max-sm:[&>:first-child]:size-9 max-sm:[&>button]:px-2! max-sm:[&>button]:text-[12px]!"
    : "flex items-center gap-3";
  const nameClass = hostedCards?.page
    ? "min-w-0 [overflow-wrap:anywhere] text-[16px] font-semibold leading-6 text-ink sm:text-[20px] sm:leading-7"
    : "truncate text-[14px] font-semibold leading-5 text-ink";

  function renderHostedCard(app: HostedApp) {
    const server = servers?.find((listed) => hostedOf(listed) === app);
    const connected = Boolean(connections?.[app.id]);
    const savedKey = "key" in app && !connected && server && isRemoteMcpListing(server)
      && server.headerKeys.some(name => name.toLowerCase() === HOSTED_KEY_HEADER.toLowerCase());
    const keySetupOpen = "key" in app && !connected && keySetup === app.id;
    const oauthSetupOpen = Boolean(app.oauth) && !connected && oauthSetup === app.id;
    const setupOpen = keySetupOpen || oauthSetupOpen;
    const result = server && probe[server.name];
    const failed = error || (cardFailure?.id === app.id ? cardFailure.message : null) || (result && !result.ok ? result.error : null);
    const pending = busy !== null || signingIn !== null;
    const blocked = Boolean(server?.managedBy) || (restricted && !policy?.mcp.allowlist.length);
    const mine = busy === `hosted:${app.id}` || (server !== undefined && (signingIn === server.name || busy === `signout:${server.name}`));
    if (hostedCards?.onOpen) return <AppCatalogRow id={app.id} name={app.label} externalState={!connected && server ? mcpHealth(server) : undefined} icon={<HostedMcpIcon app={app} />} connected={connected} onOpen={() => hostedCards.onOpen!(app)} />;
    const page = hostedCards?.page === true;
    return <div data-app-tile={app.id} className={page ? "flex min-w-0 flex-col gap-5" : "flex min-w-0 flex-col rounded-xl px-2 py-2 transition-colors hover:bg-raised/40"}>
      <div className={headerClass}>
        <HostedMcpIcon app={app} large={page} />
        <div className={page ? "min-w-0 flex-auto" : "min-w-0 flex-1"}>
          <div className="flex min-w-0 items-center gap-1.5">
            <span className={nameClass}>{app.label}</span>
            {!page && connected && <Check size={13} strokeWidth={2.5} className="shrink-0 text-success" aria-label={t("apps.connected")} />}
          </div>
          {!page && <p className="truncate text-[13px] leading-[18px] text-ink-secondary" title={t(app.description)}>{t(app.description)}</p>}
        </div>
        <ConnectorActions>{server && signingIn === server.name ? <button type="button" data-app-action={page || undefined} onClick={() => signInAbort.current?.abort()} className="inline-flex h-7 shrink-0 items-center rounded-full bg-control/80 px-3 text-[13px] font-medium leading-5 text-ink">{t("mcp.auth.cancel")}</button> :
          <button type="button" data-app-action={page || undefined} data-app-connect={page && !connected && !setupOpen || undefined} aria-label={page && savedKey && !setupOpen ? t("githubMcp.changeKey") : t(connected ? "hostedMcp.disconnect" : setupOpen ? "hostedMcp.cancelSetup" : "hostedMcp.connect", { service: app.label })}
            aria-expanded={("key" in app || app.oauth) && !connected ? setupOpen : undefined} aria-controls={setupOpen ? `hosted-${oauthSetupOpen ? "oauth" : "key"}-${app.id}` : undefined}
            disabled={pending || (servers !== null && !connected && blocked)}
            onClick={(event) => {
              if (("key" in app || app.oauth) && !connected && !setupOpen) keySetupTrigger.current = event.currentTarget;
              void (servers === null ? load() : connected && server ? setConfirm({ server, action: "signout", card: app }) : keySetupOpen ? cancelKeySetup(app) : oauthSetupOpen ? cancelOauthSetup() : connector.connect(() => void connectHosted(app), !!server));
            }}
            className={page ? "ui-button shrink-0 rounded-full px-4" : "inline-flex h-7 min-w-[64px] shrink-0 items-center justify-center gap-2 rounded-full bg-control/80 px-3 text-[13px] font-medium leading-5 text-ink hover:bg-raised-hover disabled:opacity-40"}>
            {pending && (mine || busy === "load") && !setupOpen ? <Loader2 size={14} className="animate-spin" /> : servers === null ? t("connectors.action.retry") : setupOpen ? t("mcp.auth.cancel") : page && savedKey ? t("githubMcp.changeKey") : t(connected ? "connectors.disconnect" : "connectors.action.connect")}
          </button>}</ConnectorActions>
      </div>
      <McpAppDetails page={page} app={app} server={server} connected={connected} attention={Boolean(failed || savedKey)} pending={mine || servers === null}
        label={t(servers === null ? "common.checking" : failed ? "desktopDetail.attention" : connected ? "apps.connected" : savedKey ? "githubMcp.saved" : "apps.detail.disconnected")}>
      {"key" in app && keySetupOpen && servers !== null && <form id={`hosted-key-${app.id}`} noValidate className="mt-2 flex flex-col items-start gap-2"
        onSubmit={(event) => { event.preventDefault(); connector.connect(() => void connectHosted(app), !!server); }}>
        <strong className="text-[13px]">1. {t("hub.authorize")}</strong>
        <p id={`hosted-key-hint-${app.id}`} className="text-[12px] leading-relaxed text-ink-secondary">{t(app.key.hint ?? "hostedMcp.keySetupHint", { service: app.label })}</p>
        <button type="button" onClick={() => void openExternalLink(app.key.url)} className="inline-flex items-center gap-1 text-[12px] font-medium text-accent-text hover:underline">
          {t("hostedMcp.getKey", { service: app.label })}
          <ExternalLink size={11} aria-hidden="true" />
        </button>
        <strong className="mt-1 text-[13px]">2. {t("hub.verify")}</strong>
        <input type="password" value={keys[app.id] ?? ""} disabled={pending} autoComplete="off" spellCheck={false} autoFocus
          aria-label={t("hostedMcp.keyLabel", { service: app.label })} placeholder={t("hostedMcp.keyPlaceholder", { service: app.label })}
          aria-describedby={`hosted-key-hint-${app.id}${failed ? ` hosted-key-error-${app.id}` : ""}`} aria-invalid={result && !result.ok && result.reason === "keys" ? true : undefined}
          onChange={(event) => { const value = event.target.value; setKeys((current) => ({ ...current, [app.id]: value })); }}
          onKeyDown={(event) => { if (event.key === "Escape" && !pending) { event.preventDefault(); event.stopPropagation(); cancelKeySetup(app); } }}
          className="h-8 w-full min-w-0 rounded-lg bg-inset px-2.5 text-[13px] text-ink placeholder:text-ink-secondary focus:outline-none focus:ring-1 focus:ring-accent/50" />
        {app.id === "github" && <label className="flex items-start gap-2 text-[12px] leading-relaxed text-ink-secondary">
          <input type="checkbox" className="mt-1" checked={githubRepositories} disabled={pending} onChange={event => setGithubRepositories(event.target.checked)} />
          {t("githubMcp.listOwned")}
        </label>}
        <button type="submit" disabled={pending || !keys[app.id]?.trim()} aria-label={t("hostedMcp.connect", { service: app.label })} className="ui-button ui-button-primary self-end">
          {mine && <Loader2 size={14} className="animate-spin" />}{t("connectors.action.connect")}
        </button>
      </form>}
      {app.oauth && oauthSetupOpen && <form id={`hosted-oauth-${app.id}`} className="mt-2 flex flex-col gap-2"
        onSubmit={event => { event.preventDefault(); connector.connect(() => void connectHosted(app), !!server); }}
        onKeyDown={event => { if (event.key === "Escape" && !pending) { event.preventDefault(); event.stopPropagation(); cancelOauthSetup(); } }}>
        <strong className="text-[13px]">1. {t("hub.authorize")}</strong>
        <p className="text-[12px] leading-relaxed text-ink-secondary">{t("gmailMcp.setupHint")}</p>
        <button type="button" className="self-start text-[12px] font-medium text-accent-text hover:underline" onClick={() => void openExternalLink(app.oauth!.setup)}>{t("gmailMcp.setupGoogle")}</button>
        <strong className="mt-1 text-[13px]">2. {t("hub.verify")}</strong>
        <input value={oauthClientId} onChange={event => setOauthClientId(event.target.value)} autoFocus autoComplete="off" spellCheck={false} disabled={pending}
          aria-label={t("mcp.oauth.clientId")} placeholder={t("mcp.oauth.clientId")} className="h-8 min-w-0 rounded-lg bg-inset px-2.5 text-[13px] text-ink focus:outline-none focus:ring-1 focus:ring-accent/50" />
        <input type="password" value={oauthClientSecret} onChange={event => setOauthClientSecret(event.target.value)} autoComplete="new-password" disabled={pending}
          aria-label={t("mcp.oauth.clientSecret")} placeholder={t("mcp.oauth.clientSecret")} className="h-8 min-w-0 rounded-lg bg-inset px-2.5 text-[13px] text-ink focus:outline-none focus:ring-1 focus:ring-accent/50" />
        <button type="submit" className="ui-button ui-button-primary self-end" disabled={pending || !oauthClientId.trim() || !oauthClientSecret.trim() && !(server && isRemoteMcpListing(server) && server.oauth?.clientId === oauthClientId.trim() && server.oauth.clientSecretConfigured)}>{t("gmailMcp.authorize")}</button>
      </form>}
      {app.oauth && server && !connected && !setupOpen && signingIn !== server.name && <button type="button" className="mt-1 text-[12px] text-ink-secondary hover:text-ink" onClick={event => { keySetupTrigger.current = event.currentTarget; connector.connect(() => void connectWithOauth(app, server), true); }}>{t("gmailMcp.changeSetup")}</button>}
      {savedKey && "key" in app && !keys[app.id]?.trim() && !blocked &&
        <button type="button" disabled={pending} className="ui-button ui-button-secondary self-start" onClick={() => connector.connect(() => void connectWithKey(app, server, true), true)}>
          {t("githubMcp.recheck")}
        </button>}
      {failed && <p id={`hosted-key-error-${app.id}`} role="alert" className="mt-1.5 text-[12px] text-danger">{typeof failed === "string" ? failed : t(failed.key, failed.params)}</p>}
      {server && renderSignIn(server)}
      {page && connected && connector.installed && server && servers?.filter(item => hostedOf(item) === app).length === 1 &&
        <HostedConnector key={server.name} app={app} server={server} disabled={pending || blocked} saved={next => { if (mounted.current) { loadGeneration.current += 1; listed(next); } }} />}
      {server && result && diagnostics(server, result)}
      {!page && <details className="mt-1 text-[12px] text-ink-secondary">
        <summary className="cursor-pointer">{t("hostedMcp.access")}</summary>
        <p className="mt-2 leading-relaxed">{t(app.notice)}</p>
      </details>}
      </McpAppDetails>
    </div>;
  }

  function renderOwnServer(server: McpServerListing, manage: () => void) {
    const page = hostedCards?.page === true;
    const needsSignIn = isRemoteMcpListing(server) && server.auth === "needs-sign-in";
    const result = probe[server.name];
    const failure = result && !result.ok && !result.auth ? t("mcp.check.failed", { reason: failureReason(server, result) }) : null;
    const status = needsSignIn ? t("mcp.auth.needsSignIn") : server.offFor?.length ? t("mcp.offFor", { bots: server.offFor.map(botName).join(", ") }) : isRemoteMcpListing(server) ? server.url : [server.command, ...server.args].join(" ");
    if (hostedCards?.onOpenServer) return <AppCatalogRow key={server.name} id={server.name} name={server.name}
      icon={<div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-raised text-ink-secondary">{isRemoteMcpListing(server) ? <Globe size={19} /> : <ServerCog size={19} />}</div>}
      caption={t(isRemoteMcpListing(server) ? "hub.remote" : "hub.local")} externalState={mcpHealth(server)} connected={mcpHealth(server) === "connected"} onOpen={() => hostedCards.onOpenServer!(server)} data-mcp-tile="" />;
    return <div key={server.name} data-app-tile={server.name} data-mcp-tile="" className={page ? "flex min-w-0 flex-col gap-5" : "flex min-w-0 flex-col rounded-xl px-2 py-2 transition-colors hover:bg-raised/40"}>
      <div className={headerClass}>
        <div className={page ? "flex size-14 shrink-0 items-center justify-center rounded-2xl bg-raised text-ink-secondary" : "flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-raised text-ink-secondary"}>{isRemoteMcpListing(server) ? <Globe size={page ? 26 : 19} /> : <ServerCog size={page ? 26 : 19} />}</div>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className={nameClass}>{server.name}</span>
            {!page && mcpServerConnected(server) && <Check size={13} strokeWidth={2.5} className="shrink-0 text-success" aria-label={t("apps.connected")} />}
          </div>
          {!page && <p className={cn("truncate text-[13px] leading-[18px]", needsSignIn ? "text-warning" : "text-ink-secondary")} title={status}>{status}</p>}
        </div>
        {signingIn === server.name
          ? <button type="button" data-app-action={page || undefined} onClick={() => signInAbort.current?.abort()} className="inline-flex h-7 shrink-0 items-center rounded-full bg-control/80 px-3 text-[13px] font-medium leading-5 text-ink">{t("mcp.auth.cancel")}</button>
          : <button type="button" data-app-action={page || undefined} disabled={needsSignIn && (busy !== null || signingIn !== null || Boolean(server.managedBy))} onClick={() => void (needsSignIn ? signIn(server) : manage())}
              className="inline-flex h-7 min-w-[64px] shrink-0 items-center justify-center rounded-full bg-control/80 px-3 text-[13px] font-medium leading-5 text-ink hover:bg-raised-hover disabled:opacity-40">
              {t(needsSignIn ? "mcp.auth.signIn" : "apps.mcp.manage")}
            </button>}
      </div>
      <McpAppDetails page={page} server={server} connected={mcpServerConnected(server)} attention={Boolean(failure || needsSignIn || server.keyOff)} pending={signingIn === server.name}
        restriction={server.offFor?.length ? t("mcp.offFor", { bots: server.offFor.map(botName).join(", ") }) : undefined}
        label={t(needsSignIn ? "mcp.auth.needsSignIn" : failure || server.keyOff ? "desktopDetail.attention" : mcpServerConnected(server) ? "apps.connected" : "apps.detail.disconnected")}>
        {server.keyOff && <p className="text-[13px] text-warning">{t("mcp.keyOff")}</p>}
        {result && diagnostics(server, result)}
        {failure && <p role="alert" className="mt-1.5 text-[12px] text-danger">{failure}</p>}
        {renderSignIn(server)}
      </McpAppDetails>
    </div>;
  }

  const removing = confirm?.action === "remove";
  const service = confirm && (confirm.card ?? hostedOf(confirm.server));
  const confirmation = confirm && servers?.includes(confirm.server) && <ConfirmDialog open layer="z-[60]"
    title={t(removing ? "mcp.removeConfirm" : "appDetails.disconnect", { name: removing ? confirm.server.name : service?.label ?? confirm.server.name })}
    body={t(removing ? "mcpDetail.removeBody" : confirm.card && "key" in confirm.card ? "mcpDetail.keyBody" : service ? "mcpDetail.oauthBody" : "mcpDetail.signOutBody")}
    confirmLabel={t(removing ? "common.delete" : service ? "connectors.disconnect" : "mcp.auth.signOut")}
    confirmDisabled={busy !== null || signingIn !== null} onCancel={() => setConfirm(null)}
    onConfirm={() => {
      setConfirm(null);
      void (removing ? remove(confirm.server) : signOut(confirm.server, confirm.card));
    }} />;

  if (hostedCards) {
    const own = hostedCards.ownServers;
    const failed = loadError !== null && servers === null;
    const error = failed && (own || HOSTED_MCP_APPS.some((app) => hostedCards.shown(app.id))) ? (
        <div className="col-span-full flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg bg-danger/10 px-3 py-2">
          <p role="alert" className="min-w-0 break-words text-[13px] text-danger">{t("mcp.loadAppsFailed", { reason: loadError })}</p>
          <button type="button" onClick={() => void load()} disabled={busy !== null} className="rounded-full bg-control px-3 py-1 text-[13px] text-ink hover:bg-raised-hover disabled:opacity-40">
            {t("connectors.action.retry")}
          </button>
        </div>
      ) : null;
    const cards = failed ? [] : HOSTED_MCP_APPS.filter(app => !hostedCards.page || hostedCards.shown(app.id)).map(app => ({ app,
      element: <div key={app.id} className={hostedCards.shown(app.id) ? "contents" : "hidden"}>{renderHostedCard(app)}</div>,
    }));
    const ownCards = own ? servers?.filter(server => (server.enabled || server.keyOff) && ownMcpServer(server) && own.shown(server)).map(server => renderOwnServer(server, own.manage)) ?? [] : [];
    return <>{hostedCards.renderCatalog ? hostedCards.renderCatalog(cards, ownCards, error) : <>{error}{cards.map(card => card.element)}{ownCards}</>}{confirmation}</>;
  }

  const visibleServers = embedded ? list.visible : inventory;
  const panelError = loadError ?? error;

  return (
    <section
      data-mcp-servers
      aria-labelledby="mcp-servers-title"
      className={embedded ? "" : "min-h-0 flex-1 overflow-y-auto px-6 pb-7 pt-5 sm:px-8"}
    >
      {confirmation}
      <div className={embedded ? "" : "mx-auto max-w-[840px]"}>
        {embedded ? <McpListToolbar list={list} add={() => openEditor("new")} disabled={busy !== null || !!(restricted && !policy?.mcp.allowlist.length)}
          reason={restricted && policy ? t("policy.managedBy", { organization: policy.organizationName }) : undefined} />
        : <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <h3 id="mcp-servers-title" className="min-w-0 text-[20px] font-semibold tracking-[-0.01em] text-ink">{t("mcp.title")}</h3>
          <div className="ms-auto flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void load()}
              disabled={busy !== null}
              className="cursor-pointer rounded-full p-2 text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-focus disabled:cursor-default disabled:opacity-40"
              aria-label={t("mcp.refreshAria")}
            >
              <RefreshCw size={16} className={cn(busy === "load" && "animate-spin")} />
            </button>
            <button
              type="button"
              disabled={busy !== null || (restricted && !policy?.mcp.allowlist.length)}
              title={restricted && policy ? t("policy.managedBy", { organization: policy.organizationName }) : undefined}
              onClick={() => openEditor("new")}
              className="ui-button ui-button-primary"
            >
              <Plus size={14} /> {t("mcp.addServer")}
            </button>
          </div>
          <p className="w-full break-words text-[13px] leading-relaxed text-ink-secondary">{t("mcp.subtitle")}</p>
        </div>}

        {restricted && policy && <p role="status" className="mt-3 text-[13px] leading-relaxed text-ink-secondary">{t("policy.mcpRestricted", { organization: policy.organizationName })}</p>}
        {(editing === "new" || editingServer) && (
          <McpServerEditor key={`${editing}${fixingKeys ? ":keys" : ""}`} server={editingServer} fixKeys={fixingKeys} taken={(servers ?? []).map((server) => server.name)} team={Boolean(store.config?.team)}
            busy={busy !== null} onCancel={closeEditor} onSubmit={(items) => void (editing === "new" ? addServers(items) : saveEdit(items))} />
        )}
        {panelError && <div role="alert" className="mt-3 rounded-lg bg-danger/10 px-3 py-2 text-[12px] text-danger">{typeof panelError === "string" ? panelError : t(panelError.key, panelError.params)}</div>}
        {notice && <div role="status" className="mt-3 rounded-lg bg-success/10 px-3 py-2 text-[12px] text-success">{t(notice.key, {
          ...notice.params,
          ...(notice.stateKey ? { state: t(notice.stateKey) } : {}),
        })}</div>}
        {servers === null ? (
          <div className="mt-5 flex min-h-36 items-center justify-center gap-2 rounded-xl border border-hairline/50 bg-raised/35 text-[13px] text-ink-secondary"><Loader2 size={14} className="animate-spin" /><span>{t("mcp.loading")}</span></div>
        ) : !visibleServers.length && !editing && inventory.length ? (
          <div role="status" className="flex min-h-36 flex-col items-center justify-center gap-2 text-[14px] text-ink-secondary">
            {t("hub.empty")}<button type="button" className="text-accent-text" onClick={() => { list.update(""); list.choose("all"); }}>{t("hub.reset")}</button>
          </div>
        ) : !visibleServers.length && !editing ? (
          <div data-mcp-empty="" className="mt-5 flex min-h-36 flex-col items-center justify-center rounded-xl border border-hairline/50 bg-raised/35 px-4 py-6 text-center">
            <ServerCog size={36} aria-hidden="true" className="text-ink-secondary" />
            <div className="mt-3 text-[14px] font-semibold text-ink">{t("mcp.empty.title")}</div>
            <div className="mt-1 max-w-sm text-[13px] text-ink-secondary">{t("mcp.empty.desc")}</div>
          </div>
        ) : (
          <div className="mt-5 space-y-3">
            {visibleServers.map((server) => {
              const hosted = hostedOf(server);
              const result = probe[server.name];
              const auth = isRemoteMcpListing(server) ? server.auth : undefined;
              const canSignIn = isRemoteMcpListing(server) && !server.runsOn
                && (auth === "needs-sign-in" || result?.auth === "required" || ((Boolean(hosted) || Boolean(server.oauth)) && auth !== "signed-in"));
              const icon = hosted ? <HostedMcpIcon app={hosted} /> : isRemoteMcpListing(server) ? <Globe size={19} /> : <ServerCog size={19} />;
              return (
                <McpServerRow key={server.name} embedded={embedded} server={server} result={result} icon={icon}>
                  <div data-mcp-row className="flex flex-wrap items-center gap-3">
                    {!embedded && <div className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl", server.enabled ? "bg-success/10 text-success" : "bg-raised text-ink-secondary")}>
                      {icon}
                    </div>}
                    <div className="min-w-0 flex-[1_1_220px]">
                      <div className="flex flex-wrap items-center gap-2">
                        {(!embedded || hosted) && <span className="min-w-0 truncate text-[14px] font-medium text-ink">{embedded ? server.name : hosted?.label ?? server.name}</span>}
                        {!embedded && <span className={cn("rounded-full px-2 py-0.5 text-[11px]", server.enabled ? "bg-success/10 text-success" : "bg-raised text-ink-secondary")}>{t(server.enabled ? "mcp.badge.on" : "mcp.badge.off")}</span>}
                        {!embedded && auth && <span className={cn("rounded-full px-2 py-0.5 text-[11px]", auth === "signed-in" ? "bg-success/10 text-success" : "bg-warning/10 text-warning")}>{t(auth === "signed-in" ? "mcp.auth.signedIn" : "mcp.auth.needsSignIn")}</span>}
                        {server.managedBy && <span className="rounded-full bg-raised px-2 py-0.5 text-[11px] text-ink-secondary">{t("policy.managedBy", { organization: server.managedBy })}</span>}
                      </div>
                      {server.managedBy && <div className="mt-1 text-[12px] text-ink-secondary">{t("policy.mcpBlocked", { organization: server.managedBy })}</div>}
                      {server.runsOn && <div data-mcp-runs-on className="mt-1 text-[12px] text-ink-secondary">{t("mcp.runsOn", { computer: server.runsOn.label })}</div>}
                      {server.bot && <div data-mcp-own-bot className="mt-1 text-[12px] text-ink-secondary">{t("mcp.ownBot", { bot: botName(server.bot) })}</div>}
                      {server.offFor?.length ? <div data-mcp-off-for className="mt-1 text-[12px] text-ink-secondary">{t("mcp.offFor", { bots: server.offFor.map(botName).join(", ") })}</div> : null}
                      {server.keyOff && <div data-mcp-key-off className="mt-1 text-[12px] text-warning">{t("mcp.keyOff")}</div>}
                      <div className="mt-1 truncate font-mono text-[12px] text-ink-secondary">{isRemoteMcpListing(server) ? server.url : [server.command, ...server.args].join(" ")}</div>
                      {isRemoteMcpListing(server)
                        ? server.headerKeys.length > 0 && <div className="mt-1 truncate text-[11px] text-ink-secondary">{t("mcp.headersSaved", { keys: server.headerKeys.join(", ") })}</div>
                        : server.envKeys.length > 0 && <div className="mt-1 truncate text-[11px] text-ink-secondary">{t("mcp.secretsSaved", { keys: server.envKeys.join(", ") })}</div>}
                      {isRemoteMcpListing(server) && server.oauth && <div className="mt-1 truncate text-[11px] text-ink-secondary">{t(server.oauth.clientSecretConfigured ? "mcp.oauth.savedWithSecret" : "mcp.oauth.saved", { clientId: server.oauth.clientId })}</div>}
                    </div>
                    <div data-mcp-row-actions className="ml-auto flex flex-wrap items-center justify-end gap-1">
                      {signingIn === server.name ? (
                        <button type="button" onClick={() => signInAbort.current?.abort()} className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[12px] text-ink-secondary hover:bg-raised hover:text-ink">
                          <Loader2 size={14} className="animate-spin" /> {t("mcp.auth.cancel")}
                        </button>
                      ) : canSignIn ? (
                        <button type="button" disabled={busy !== null || signingIn !== null || Boolean(server.managedBy)} onClick={() => void signIn(server)} className="flex items-center gap-1.5 rounded-lg bg-accent px-2.5 py-2 text-[12px] font-medium text-white hover:brightness-110 disabled:opacity-40">
                          <LogIn size={14} /> {hosted ? t("hostedMcp.connect", { service: hosted.label }) : t("mcp.auth.signIn")}
                        </button>
                      ) : auth === "signed-in" ? (
                        <button type="button" disabled={busy !== null || signingIn !== null} onClick={() => setConfirm({ server, action: "signout" })} className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[12px] text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-40">
                          {busy === `signout:${server.name}` ? <Loader2 size={14} className="animate-spin" /> : <LogOut size={14} />} {hosted ? t("hostedMcp.disconnect", { service: hosted.label }) : t("mcp.auth.signOut")}
                        </button>
                      ) : null}
                      <button type="button" disabled={busy !== null || signingIn !== null} onClick={() => void test(server)} className="flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[12px] text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-40">
                        {busy === `test:${server.name}` ? <Loader2 size={14} className="animate-spin" /> : <FlaskConical size={14} />} {t("mcp.test")}
                      </button>
                      <button type="button" disabled={busy !== null || signingIn !== null} onClick={() => openEditor(server.name)} className="rounded-lg p-2 text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-40" aria-label={t("mcp.editAria", { name: server.name })}><Pencil size={14} /></button>
                      <button type="button" disabled={busy !== null || signingIn !== null} onClick={() => setConfirm({ server, action: "remove" })} className="rounded-lg p-2 text-ink-secondary hover:bg-danger/10 hover:text-danger disabled:opacity-40" aria-label={t("mcp.removeAria", { name: server.name })}><Trash2 size={14} /></button>
                      <span className="ms-1 flex items-center">
                        {busy === `toggle:${server.name}` && <Loader2 size={13} className="mr-1.5 animate-spin text-ink-secondary" />}
                        <Switch
                          checked={server.enabled}
                          disabled={busy !== null || signingIn !== null}
                          onClick={() => void toggle(server)}
                          aria-label={t("mcp.toggleAria", {
                            name: server.name,
                            state: t(server.enabled ? "mcp.state.off" : "mcp.state.on"),
                          })}
                          className="disabled:opacity-40"
                        />
                      </span>
                    </div>
                  </div>
                  {hosted && <div className="mt-3 text-[12px] leading-relaxed text-ink-secondary">
                    <p>{t(hosted.notice)}</p>
                  </div>}
                  <McpAppsSwitch<McpServerListing> server={server} disabled={busy !== null || signingIn !== null} onSaved={(next) => { loadGeneration.current += 1; listed(next); }} />{renderSignIn(server)}
                  {connecting === server.name && !server.enabled && !result && (
                    <div role="status" data-mcp-testing className="mt-3 flex items-center gap-2 rounded-lg bg-raised px-3 py-2 text-[12px] text-ink-secondary">
                      <Loader2 size={13} className="animate-spin" aria-hidden="true" /> {t("mcp.check.testingOff")}
                    </div>
                  )}
                  {result && diagnostics(server, result)}
                  {result && signingIn !== server.name && (
                    <div role="status" className={cn("mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg px-3 py-2 text-[12px]", result.ok ? "bg-success/10 text-success" : result.auth === "required" ? "bg-warning/10 text-warning" : "bg-danger/10 text-danger")}>
                      {result.auth === "required" ? t("mcp.auth.required") : result.ok ? (
                        <span className="flex items-start gap-2"><CheckCircle2 size={14} className="mt-px shrink-0" /> {connectedLabel(result)}</span>
                      ) : (
                        <>
                          <span className="min-w-0 flex-1">{t(server.enabled ? "mcp.check.failed" : result.saved ? "mcp.check.savedOff" : "mcp.check.failedOff", { reason: failureReason(server, result) })}</span>
                          {(result.reason === "keys" && isRemoteMcpListing(server)) || result.reason === "unreachable" || result.reason === "timeout" ? (
                            <button type="button" disabled={busy !== null || signingIn !== null}
                              onClick={() => result.reason === "keys" ? openEditor(server.name, true) : void connect(server.name)}
                              className="shrink-0 rounded-lg bg-card px-2.5 py-1.5 font-medium text-ink hover:bg-raised-hover disabled:opacity-40">
                              {t(result.reason === "keys" ? "mcp.check.fixKeys" : "mcp.check.tryAgain")}
                            </button>
                          ) : null}
                        </>
                      )}
                    </div>
                  )}
                </McpServerRow>
              );
            })}
          </div>
        )}
        <ClaudeCodeSwitches />
        <div className="mt-5 flex items-start gap-2 text-[12px] leading-relaxed text-ink-secondary">
          <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          <p>{t("mcp.trustNotice")}</p>
        </div>
      </div>
    </section>
  );
}
