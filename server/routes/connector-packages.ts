import { join } from "node:path";
import { publicConnectorIds, enterpriseConnectorIds, isConnectorId, isEnterpriseConnectorId, type ConnectorId } from "../../shared/connector-packages.ts";
import type { PrivateMessageChannel } from "../im-channels/private-channel.ts";
import { builtInEnterprise } from "../connector-packages/source.ts";
import { connectorDirectory, ConnectorHost, enterpriseSource, publicSource } from "../connector-packages/host.ts";
import { activeConnector, switchConnector } from "../connector-packages/runtime.ts";
import { connectorProblem } from "../connector-packages/problem.ts";
import { previouslyManaged } from "../connector-packages/store.ts";
import { fromPairedDevice, isLoopbackHost, isProxied, ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createConnectorRoutes(publicHost: ConnectorHost | undefined,
  affected: (id: ConnectorId) => { bots: number; tasks: number }, enterpriseHost?: ConnectorHost): RouteHandler {
  return async ({ path, url, auth, method, req, res, json, readBody }) => {
    if (path === "/api/connector-packages") {
      res.setHeader("Cache-Control", "no-store");
      if (!ownerOrAdmin(auth) || isProxied(req) || fromPairedDevice(req, auth) || !isLoopbackHost(req.headers.host))
        return json(res, 403, { error: "Only the local owner can check connector packages." });
      if (method !== "GET") return json(res, 405, { error: "Read-only status." });
      const source = url.searchParams.get("source");
      if (source !== null && source !== "public" && source !== "enterprise")
        return json(res, 400, { error: "Unknown connector source." });
      const includeAvailable = url.searchParams.get("includeAvailable") === "1";
      const list = async (host: ConnectorHost | undefined, ids: readonly ConnectorId[]) => {
        if (!host) return [];
        await host.refresh(url.searchParams.get("refresh") === "1");
        const rows = await Promise.allSettled(ids.map(async id => [id, await host.status(id)] as const));
        return rows.flatMap(row => row.status === "fulfilled" && (includeAvailable || row.value[1].installed) ? [row.value] : []);
      };
      const rows = await Promise.all([
        source !== "enterprise" ? list(publicHost, publicConnectorIds) : [],
        source !== "public" ? list(enterpriseHost, enterpriseConnectorIds) : [],
      ]);
      return json(res, 200, { packages: Object.fromEntries(rows.flat()) });
    }
    const match = /^\/api\/connector-packages\/([a-z-]+)(\/local)?$/.exec(path);
    if (!match || !isConnectorId(match[1])) return PASS;
    const id = match[1];
    if (isEnterpriseConnectorId(id) && !enterpriseHost) return PASS;
    const host = isEnterpriseConnectorId(id) ? enterpriseHost : publicHost;
    res.setHeader("Cache-Control", "no-store");
    if (!ownerOrAdmin(auth) || isProxied(req) || fromPairedDevice(req, auth) || !isLoopbackHost(req.headers.host))
      return json(res, 403, { error: "Only the local owner can manage connector packages." });
    if (match[2] && method !== "GET") return json(res, 405, { error: "Read-only status." });
    if (!host) return json(res, method === "GET" ? 200 : 409, { configured: false });
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once("close", abort);
    try {
      if (method === "POST") {
        if (req.headers["content-type"]?.split(";")[0]?.trim() !== "application/json") return json(res, 415, { error: "JSON required" });
        const body = await readBody(req);
        switch (body?.action) {
          case "prepare": return json(res, 200, await host.prepare(id, body.expectedVersion));
          case "install": await host.install(id, body.token, controller.signal, body.approveAdded === true); break;
          case "enable": case "disable": case "cancel": case "uninstall":
            host.manage(id, body.action, body.token); break;
          case "refresh": await host.refresh(true); break;
          default: return json(res, 400, { error: "Invalid connector action" });
        }
      } else if (method === "GET") {
        if (!match[2]) await host.refresh();
      } else return json(res, 405, { error: "Invalid connector method" });
      return json(res, 200, { ...await host.status(id), affected: affected(id) });
    } catch (error) {
      if (!controller.signal.aborted) return json(res, 409, { problem: connectorProblem(error), error: "Connector unavailable or changed. Refresh and try again." });
    } finally {
      res.off("close", abort);
    }
  };
}

export function connectorRoutes(options: {
  dataDir: string;
  version: string;
  channels: Record<"feishu" | "weixin" | "qq", PrivateMessageChannel>;
  logins: Record<"feishu" | "weixin", { cancel(): void }>;
  bots: () => readonly { id: string; mcpServers?: readonly string[] }[];
  routines: () => readonly { botId: string }[];
  servers: () => Record<string, unknown> | undefined;
}) {
  const { channels, logins, dataDir } = options;
  const changed = (id: ConnectorId) => {
    if (id !== "feishu" && id !== "weixin" && id !== "qq") return;
    const current = activeConnector(id);
    if (!current && id !== "qq") logins[id].cancel();
    channels[id].setConnector(current && "textField" in current.config
      ? { instance: current.instance, tools: current.tools, textField: current.config.textField, replyLimit: current.config.replyLimit }
      : null);
  };
  let host: ConnectorHost | undefined;
  try {
    const source = publicSource(options.version);
    if (source) host = new ConnectorHost({ dataDir, source, changed,
      channelBusy: id => (id === "feishu" || id === "weixin" || id === "qq") && channels[id].connectorBusy });
  } catch {
    console.warn("Public connector source unavailable. Managed connections are paused.");
  }
  if (!host) for (const id of publicConnectorIds) {
    if (!previouslyManaged(join(dataDir, "connector-packages"), id)) continue;
    switchConnector(id, null);
    changed(id);
  }
  let enterprise: ConnectorHost | undefined;
  try {
    const source = enterpriseSource(options.version);
    if (source) {
      enterprise = new ConnectorHost({ dataDir, source, changed });
      console.info("Enterprise connector source ready. System CA requested: " + (process.platform === "win32" && !source.base.startsWith("file:") || process.env.NODE_USE_SYSTEM_CA === "1")
        + " source=" + (process.env.AI_BOT_ENTERPRISE_CONNECTOR_CONFIG ? "managed" : "builtin"));
      if (source.minimumSequence !== undefined) void enterprise.refresh();
    }
  } catch {
    console.warn("Enterprise connector source unavailable. Managed connections are paused.");
  }
  if (!enterprise) for (const id of enterpriseConnectorIds) {
    if (previouslyManaged(join(dataDir, "connector-packages"), id) ||
      previouslyManaged(connectorDirectory(dataDir, builtInEnterprise.keyId), id)) switchConnector(id, null);
  }
  return createConnectorRoutes(host, id => {
    const names = Object.entries(options.servers() ?? {}).filter(([, raw]) =>
      raw && typeof raw === "object" && "connectorId" in raw && raw.connectorId === id).map(([name]) => name);
    const bots = options.bots().filter(bot => !names.length || !bot.mcpServers || names.some(name => bot.mcpServers?.includes(name)));
    const ids = new Set(bots.map(bot => bot.id));
    return { bots: bots.length, tasks: options.routines().filter(task => ids.has(task.botId)).length };
  }, enterprise);
}
