import type { AppConfig } from "../config.ts";
import type { VaultStore } from "../vault-store.ts";
import { NativeOfficeConnections } from "../native-office/connections.ts";
import { nativeOfficeRoutes } from "../routes/native-office.ts";
import { workBuddyRoutes } from "../routes/workbuddy.ts";
import type { RouteHandler } from "../routes/table.ts";
import { WorkBuddyApi, workBuddyRequest, WORKBUDDY_ORIGIN } from "../desktop-apps/workbuddy-api.ts";
import { WorkBuddyConnection } from "../desktop-apps/workbuddy-connection.ts";
import { createWorkBuddyHost } from "../desktop-apps/workbuddy-host.ts";
import type { McpConfig } from "./mcp-config.ts";
import { CodeAIConnection } from "../desktop-apps/codeai-connection.ts";
import { createCodeAIHost } from "../desktop-apps/codeai-host.ts";
import { codeAIRoutes } from "../routes/codeai.ts";
import { createCodeAICoding } from "../desktop-apps/codeai-coding.ts";
import { createWorkBuddyLocal } from "../desktop-apps/workbuddy-local.ts";
import { createWorkBuddyCoding } from "../desktop-apps/workbuddy-coding.ts";
import { createPeerConnection } from "../desktop-apps/peer-connection.ts";
import { createPeerHost } from "../desktop-apps/peer-host.ts";
import { createPeerCoding } from "../desktop-apps/peer-coding.ts";
import { PeerCheckinApi } from "../desktop-apps/peer-checkin-api.ts";
import { peerCheckinRequest } from "../desktop-apps/peer-checkin-http.ts";
import { isDesktopPeer, type DesktopPeerId } from "../../shared/desktop-peer.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { appendFileSync } from "node:fs";
import { allowsTool, canUseMcpServer } from "../../shared/tool-scope.ts";
import { welinkMailTool } from "../../shared/welink-mail.ts";

function localAppMcpKind(path: string): "workbuddy" | "codeai" | "desktop" | undefined {
  return path === "/api/internal/workbuddy/mcp" ? "workbuddy" : path === "/api/internal/codeai/mcp" ? "codeai" : path === "/api/internal/desktop/mcp" ? "desktop" : undefined;
}

export function createLocalAppsHost(deps: {
  supported: boolean; dataDir: string; vault: VaultStore; cfg(): AppConfig; config: McpConfig; routes: RouteHandler[];
  bot: Parameters<typeof createWorkBuddyHost>[0]["bot"]; mint: Parameters<typeof createWorkBuddyHost>[0]["mint"]; origin: string;
  canClaim: Parameters<typeof createWorkBuddyHost>[0]["canClaim"];
  botCheckin?: (turn: Parameters<NonNullable<Parameters<typeof createWorkBuddyHost>[0]["botCheckin"]>>[0], id?: "workbuddy-desktop" | Exclude<DesktopPeerId, "officeace-desktop">) => ReturnType<NonNullable<Parameters<typeof createWorkBuddyHost>[0]["botCheckin"]>>;
  mintCodeai: Parameters<typeof createCodeAIHost>[0]["mint"];
  mintWorkbuddyLocal: Parameters<typeof createWorkBuddyLocal>[0]["mint"];
  mintDesktop?: Parameters<typeof createPeerHost>[0]["mint"];
}) {
  const office = new NativeOfficeConnections({ supported: deps.supported, dataDir: deps.dataDir, servers: () => deps.cfg().mcpServers ?? {}, config: deps.config, mailAllowed: (owner, name, args) => {
    const bot = deps.bot(owner.botId), canonical = welinkMailTool(name, args) ?? (name === "WELINK_READ" || name === "WELINK_WRITE" ? name : undefined);
    return Boolean(bot && (!bot.mcpServers || bot.mcpServers.includes("welink")) && canUseMcpServer(bot.toolScope, "welink") && allowsTool(bot.toolScope, { kind: "mcp", server: "welink", name }, args) && canonical && allowsTool(bot.toolScope, { kind: "mcp", server: "welink", name: canonical }, args));
  } });
  const fixture = process.env.AI_BOT_TEST_WORKBUDDY_ORIGIN;
  const origin = fixture && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(fixture) ? fixture : WORKBUDDY_ORIGIN;
  const connection = new WorkBuddyConnection({ supported: deps.supported, dataDir: deps.dataDir, vault: deps.vault, server: () => deps.cfg().mcpServers?.workbuddy, config: deps.config,
    api: new WorkBuddyApi(workBuddyRequest(origin), Date.now, undefined, origin) });
  const localFixture = join(deps.dataDir, "workbuddy-local-fixture");
  const workbuddyLocal = createWorkBuddyLocal({ checkinAccount: () => connection.account(), supported: deps.supported, dataDir: deps.dataDir, server: () => deps.cfg().mcpServers?.["workbuddy-desktop"], config: deps.config, bot: deps.bot, mint: deps.mintWorkbuddyLocal, origin: deps.origin,
    ...(process.env.AI_BOT_TEST_WORKBUDDY_LOCAL === "1" ? { source: () => ({ profile: localFixture, authFile: join(localFixture, "auth.info"), installation: "WorkBuddy fixture" }),
      launchControl: () => {
        const child = spawn(process.execPath, ["--experimental-strip-types", join(localFixture, "control.mjs")], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", FAKE_WORKBUDDY_CONTROL_PROFILE: localFixture }, windowsHide: true, stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
        child.stderr?.on("data", chunk => appendFileSync(join(localFixture, "control-process.log"), chunk));
        return { child, pageUrl: pathToFileURL(join(localFixture, "index.html")).href };
      } } : {}) });
  const checkinHost = createWorkBuddyHost({ connection, bot: deps.bot, mint: deps.mint, canClaim: deps.canClaim, botCheckin: deps.botCheckin, origin: deps.origin });
  const workbuddy = { ...checkinHost, handle: (body: unknown, capability: Parameters<typeof checkinHost.handle>[1] & { workbuddyLocalRevision?: string }, assertActive: () => void, signal: AbortSignal) => capability.workbuddyLocalRevision ? workbuddyLocal.handle(body, capability, assertActive, signal) : checkinHost.handle(body, capability, assertActive, signal) };
  const codeaiFixture = process.env.AI_BOT_TEST_CODEAI_ORIGIN;
  const codeaiConnection = new CodeAIConnection({ supported: deps.supported, dataDir: deps.dataDir, server: () => deps.cfg().mcpServers?.codeai, config: deps.config,
    ...(codeaiFixture && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(codeaiFixture) ? { locate: () => ({ origin: codeaiFixture, installation: "CodeAI fixture", profile: deps.dataDir }) } : {}) });
  const codeai = createCodeAIHost({ connection: codeaiConnection, bot: deps.bot, mint: deps.mintCodeai, origin: deps.origin });
  const codeaiCoding = createCodeAICoding({ connection: codeaiConnection, dataDir: deps.dataDir, bot: deps.bot });
  const workbuddyCoding = createWorkBuddyCoding({ local: workbuddyLocal, dataDir: deps.dataDir, bot: deps.bot });
  const peerConnection = (id: DesktopPeerId) => {
    const candidate = process.env[id === "qoder-cn-desktop" ? "AI_BOT_TEST_QODER_CHECKIN_ORIGIN" : "AI_BOT_TEST_TRAE_CHECKIN_ORIGIN"];
    const fixture = process.env.AI_BOT_TEST_DESKTOP_CHECKIN === "1" && candidate && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(candidate) ? candidate : undefined;
    const source = () => ({ id, executable: join(deps.dataDir, "desktop-checkin-fixture", "app.exe"), version: id === "qoder-cn-desktop" ? "0.6.9" : "3.4.33" });
    return createPeerConnection({ id, supported: deps.supported, dataDir: deps.dataDir, server: () => deps.cfg().mcpServers?.[id], config: deps.config, vault: deps.vault,
      ...(fixture ? { discover: source, connect: async () => { throw new Error("The check-in fixture has no Desktop bridge."); }, checkinApi: new PeerCheckinApi(id, source, { request: peerCheckinRequest(id, fixture), device: () => ({ machineId: "577475ba-2339-435b-a8da-0575d7ee1444", ...(id === "trae-cn-desktop" ? { registeredId: "12345678901234" } : {}) }), native: async () => ({ machineToken: "fixture-machine-token", machineType: "PC", machineCode: "fixture-machine-code" }) }) } : {}) });
  };
  const desktop = createPeerHost({ connections: {
    "officeace-desktop": createPeerConnection({ id: "officeace-desktop", supported: deps.supported, dataDir: deps.dataDir, server: () => deps.cfg().mcpServers?.["officeace-desktop"], config: deps.config }),
    "qoder-cn-desktop": peerConnection("qoder-cn-desktop"),
    "trae-cn-desktop": peerConnection("trae-cn-desktop"),
  }, bot: deps.bot, origin: deps.origin, mint: deps.mintDesktop ?? (() => { throw new Error("Native desktop token issuer unavailable."); }), canClaim: deps.canClaim, botCheckin: deps.botCheckin });
  const peerCoding = createPeerCoding({ host: desktop, dataDir: deps.dataDir, bot: deps.bot });
  const desktopCoding = (id: string) => isDesktopPeer(id) ? peerCoding : id === "workbuddy-desktop" ? workbuddyCoding : codeaiCoding;
  const coding: NativeCliApps = {
    async openChat(application, botId, threadId, signal) {
      if (application === "codeai-desktop") return codeaiCoding.openChat(botId, threadId, undefined, signal);
      if (application === "workbuddy-desktop") return workbuddyCoding.openChat!(application, botId, threadId, signal);
      return peerCoding.openChat!(application, botId, threadId, signal);
    },
    list: () => [...codeaiCoding.list(), ...workbuddyCoding.list(), ...peerCoding.list()],
    conversations: (query, parent, signal) => desktopCoding(query.application).conversations!(query, parent, signal),
    run: (...args) => desktopCoding(args[0]).run(...args),
    control: (query, ...args) => desktopCoding(query.application).control!(query, ...args),
  };
  office.start(); deps.routes.push(nativeOfficeRoutes(office), workBuddyRoutes(connection), codeAIRoutes(codeaiConnection, codeaiCoding.openChat), workbuddyLocal.routes, desktop.routes);
  const desktopState = (name: string) => {
    if (isDesktopPeer(name)) {
      const state = desktop.connections[name].status();
      return { history: state.connected || !!state.onDemand, live: state.connected, onDemand: state.onDemand, checkin: !!state.checkin?.configured };
    }
    const state = workbuddyLocal.status();
    return { history: state.connected, live: !!state.control?.connected, onDemand: state.onDemand };
  };
  return { office, workbuddy, workbuddyLocal, desktopState, codeai, desktop, coding, kind: localAppMcpKind, mount<T extends Record<string, unknown>>(servers: T, bot: Parameters<typeof workbuddy.mount>[1], turn: Parameters<typeof workbuddy.mount>[2]): T { return desktop.mount(workbuddyLocal.mount(codeai.mount(workbuddy.mount(servers, bot, turn), bot, turn), bot, turn), bot, turn); }, close: () => { office.close(); connection.close(); codeaiConnection.close(); workbuddyLocal.close(); desktop.close(); } };
}
