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
import { join } from "node:path";

function localAppMcpKind(path: string): "workbuddy" | "codeai" | undefined {
  return path === "/api/internal/workbuddy/mcp" ? "workbuddy" : path === "/api/internal/codeai/mcp" ? "codeai" : undefined;
}

export function createLocalAppsHost(deps: {
  supported: boolean; dataDir: string; vault: VaultStore; cfg(): AppConfig; config: McpConfig; routes: RouteHandler[];
  bot: Parameters<typeof createWorkBuddyHost>[0]["bot"]; mint: Parameters<typeof createWorkBuddyHost>[0]["mint"]; origin: string;
  canClaim: Parameters<typeof createWorkBuddyHost>[0]["canClaim"];
  botCheckin: Parameters<typeof createWorkBuddyHost>[0]["botCheckin"];
  mintCodeai: Parameters<typeof createCodeAIHost>[0]["mint"];
  mintWorkbuddyLocal: Parameters<typeof createWorkBuddyLocal>[0]["mint"];
}) {
  const office = new NativeOfficeConnections({ supported: deps.supported, servers: () => deps.cfg().mcpServers ?? {}, config: deps.config });
  const fixture = process.env.AI_BOT_TEST_WORKBUDDY_ORIGIN;
  const origin = fixture && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(fixture) ? fixture : WORKBUDDY_ORIGIN;
  const connection = new WorkBuddyConnection({ supported: deps.supported, dataDir: deps.dataDir, vault: deps.vault, server: () => deps.cfg().mcpServers?.workbuddy, config: deps.config,
    api: new WorkBuddyApi(workBuddyRequest(origin), Date.now, undefined, origin) });
  const localFixture = join(deps.dataDir, "workbuddy-local-fixture");
  const workbuddyLocal = createWorkBuddyLocal({ supported: deps.supported, dataDir: deps.dataDir, server: () => deps.cfg().mcpServers?.["workbuddy-desktop"], config: deps.config, bot: deps.bot, mint: deps.mintWorkbuddyLocal, origin: deps.origin,
    ...(process.env.AI_BOT_TEST_WORKBUDDY_LOCAL === "1" ? { source: () => ({ profile: localFixture, authFile: join(localFixture, "auth.info"), installation: "WorkBuddy fixture" }) } : {}) });
  const checkinHost = createWorkBuddyHost({ connection, bot: deps.bot, mint: deps.mint, canClaim: deps.canClaim, botCheckin: deps.botCheckin, origin: deps.origin });
  const workbuddy = { ...checkinHost, handle: (body: unknown, capability: Parameters<typeof checkinHost.handle>[1] & { workbuddyLocalRevision?: string }, assertActive: () => void, signal: AbortSignal) => capability.workbuddyLocalRevision ? workbuddyLocal.handle(body, capability, assertActive, signal) : checkinHost.handle(body, capability, assertActive, signal) };
  const codeaiFixture = process.env.AI_BOT_TEST_CODEAI_ORIGIN;
  const codeaiConnection = new CodeAIConnection({ supported: deps.supported, dataDir: deps.dataDir, server: () => deps.cfg().mcpServers?.codeai, config: deps.config,
    ...(codeaiFixture && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(codeaiFixture) ? { locate: () => ({ origin: codeaiFixture, installation: "CodeAI fixture", profile: deps.dataDir }) } : {}) });
  const codeai = createCodeAIHost({ connection: codeaiConnection, bot: deps.bot, mint: deps.mintCodeai, origin: deps.origin });
  const coding = createCodeAICoding({ connection: codeaiConnection, dataDir: deps.dataDir, bot: deps.bot });
  office.start(); deps.routes.push(nativeOfficeRoutes(office), workBuddyRoutes(connection), codeAIRoutes(codeaiConnection), workbuddyLocal.routes);
  return { workbuddy, codeai, coding, kind: localAppMcpKind, mount<T extends Record<string, unknown>>(servers: T, bot: Parameters<typeof workbuddy.mount>[1], turn: Parameters<typeof workbuddy.mount>[2]): T { return workbuddyLocal.mount(codeai.mount(workbuddy.mount(servers, bot, turn), bot, turn), bot, turn); }, close: () => { office.close(); connection.close(); codeaiConnection.close(); workbuddyLocal.close(); } };
}
