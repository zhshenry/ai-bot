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

export function createLocalAppsHost(deps: {
  supported: boolean; dataDir: string; vault: VaultStore; cfg(): AppConfig; config: McpConfig; routes: RouteHandler[];
  bot: Parameters<typeof createWorkBuddyHost>[0]["bot"]; mint: Parameters<typeof createWorkBuddyHost>[0]["mint"]; origin: string;
  canClaim: Parameters<typeof createWorkBuddyHost>[0]["canClaim"];
}) {
  const office = new NativeOfficeConnections({ supported: deps.supported, servers: () => deps.cfg().mcpServers ?? {}, config: deps.config });
  const fixture = process.env.AI_BOT_TEST_WORKBUDDY_ORIGIN;
  const origin = fixture && /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(fixture) ? fixture : WORKBUDDY_ORIGIN;
  const connection = new WorkBuddyConnection({ supported: deps.supported, dataDir: deps.dataDir, vault: deps.vault, server: () => deps.cfg().mcpServers?.workbuddy, config: deps.config,
    api: new WorkBuddyApi(workBuddyRequest(origin), Date.now, undefined, origin) });
  const workbuddy = createWorkBuddyHost({ connection, bot: deps.bot, mint: deps.mint, canClaim: deps.canClaim, origin: deps.origin });
  office.start(); deps.routes.push(nativeOfficeRoutes(office), workBuddyRoutes(connection));
  return { workbuddy, close: () => { office.close(); connection.close(); } };
}
