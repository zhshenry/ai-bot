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
import { isDesktopPeer, type DesktopPeerId } from "../../shared/desktop-peer.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { appendFileSync } from "node:fs";

function localAppMcpKind(path: string): "workbuddy" | "codeai" | "desktop" | undefined {
  return path === "/api/internal/workbuddy/mcp" ? "workbuddy" : path === "/api/internal/codeai/mcp" ? "codeai" : path === "/api/internal/desktop/mcp" ? "desktop" : undefined;
}

export function createLocalAppsHost(deps: {
  supported: boolean; dataDir: string; vault: VaultStore; cfg(): AppConfig; config: McpConfig; routes: RouteHandler[];
  bot: Parameters<typeof createWorkBuddyHost>[0]["bot"]; mint: Parameters<typeof createWorkBuddyHost>[0]["mint"]; origin: string;
  canClaim: Parameters<typeof createWorkBuddyHost>[0]["canClaim"];
  botCheckin?: (turn: Parameters<NonNullable<Parameters<typeof createWorkBuddyHost>[0]["botCheckin"]>>[0], id?: "workbuddy-desktop" | DesktopPeerId) => ReturnType<NonNullable<Parameters<typeof createWorkBuddyHost>[0]["botCheckin"]>>;
  mintCodeai: Parameters<typeof createCodeAIHost>[0]["mint"];
  mintWorkbuddyLocal: Parameters<typeof createWorkBuddyLocal>[0]["mint"];
  mintDesktop?: Parameters<typeof createPeerHost>[0]["mint"];
}) {
  const office = new NativeOfficeConnections({ supported: deps.supported, servers: () => deps.cfg().mcpServers ?? {}, config: deps.config });
  const fixture = process.env.AI_BOT_TEST_WORKBUDDY_ORIGIN;
  const origin = fixture && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(fixture) ? fixture : WORKBUDDY_ORIGIN;
  const connection = new WorkBuddyConnection({ supported: deps.supported, dataDir: deps.dataDir, vault: deps.vault, server: () => deps.cfg().mcpServers?.workbuddy, config: deps.config,
    api: new WorkBuddyApi(workBuddyRequest(origin), Date.now, undefined, origin) });
  const localFixture = join(deps.dataDir, "workbuddy-local-fixture");
  const workbuddyLocal = createWorkBuddyLocal({ supported: deps.supported, dataDir: deps.dataDir, server: () => deps.cfg().mcpServers?.["workbuddy-desktop"], config: deps.config, bot: deps.bot, mint: deps.mintWorkbuddyLocal, origin: deps.origin,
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
  const desktop = createPeerHost({ connections: {
    "qoder-cn-desktop": createPeerConnection({ id: "qoder-cn-desktop", supported: deps.supported, dataDir: deps.dataDir, server: () => deps.cfg().mcpServers?.["qoder-cn-desktop"], config: deps.config }),
    "trae-cn-desktop": createPeerConnection({ id: "trae-cn-desktop", supported: deps.supported, dataDir: deps.dataDir, server: () => deps.cfg().mcpServers?.["trae-cn-desktop"], config: deps.config }),
  }, bot: deps.bot, origin: deps.origin, mint: deps.mintDesktop ?? (() => { throw new Error("Native desktop token issuer unavailable."); }), canClaim: deps.canClaim, botCheckin: deps.botCheckin });
  const peerCoding = createPeerCoding({ host: desktop, dataDir: deps.dataDir, bot: deps.bot });
  const desktopCoding = (id: string) => isDesktopPeer(id) ? peerCoding : id === "workbuddy-desktop" ? workbuddyCoding : codeaiCoding;
  const coding: NativeCliApps = {
    list: () => [...codeaiCoding.list(), ...workbuddyCoding.list(), ...peerCoding.list()],
    conversations: (query, parent, signal) => desktopCoding(query.application).conversations!(query, parent, signal),
    run: (...args) => desktopCoding(args[0]).run(...args),
    control: (query, ...args) => desktopCoding(query.application).control!(query, ...args),
  };
  office.start(); deps.routes.push(nativeOfficeRoutes(office), workBuddyRoutes(connection), codeAIRoutes(codeaiConnection), workbuddyLocal.routes, desktop.routes);
  return { workbuddy, codeai, desktop, coding, kind: localAppMcpKind, mount<T extends Record<string, unknown>>(servers: T, bot: Parameters<typeof workbuddy.mount>[1], turn: Parameters<typeof workbuddy.mount>[2]): T { return desktop.mount(workbuddyLocal.mount(codeai.mount(workbuddy.mount(servers, bot, turn), bot, turn), bot, turn), bot, turn); }, close: () => { office.close(); connection.close(); codeaiConnection.close(); workbuddyLocal.close(); desktop.close(); } };
}
