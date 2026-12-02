import { describe, expect, it, vi } from "vitest";
import { isRetiredAppPath, isRetiredAppServer, RETIRED_APP_MESSAGE } from "../shared/retired-connected-apps.ts";
import { customMcpServers, type AppConfig } from "./config.ts";
import { enabledUrlServers } from "./host/mcp-servers-host.ts";
import { listMcpServers, parseMcpServerMutation } from "./mcp-registry.ts";
import { retiredAppRoutes } from "./routes/retired-apps.ts";

const ENDPOINTS = ["https://mcp.whop.com/mcp", "https://mcp.agentcard.sh/mcp", "https://mcp.agentmail.to/mcp", "https://mcp.vapi.ai/mcp", "https://api.telnyx.com/v2/mcp", "https://mcp.agentphone.ai/mcp", "https://www.bubblav.com/mcp", "https://mcp.higgsfield.ai/mcp", "https://api.postiz.com/mcp"];

describe("retired connected apps", () => {
  it.each(ENDPOINTS)("refuses adding %s and excludes its stored tools without changing saved credentials", (url) => {
    const old = { type: "http", url, enabled: true, headers: { Authorization: "fixture-secret" } };
    const notes = { type: "http", url: "https://notes.example/mcp", enabled: true };
    const cfg = { mcpServers: { renamed: old, notes } } as unknown as AppConfig;
    const saved = JSON.stringify(cfg);
    expect(parseMcpServerMutation("renamed", old)).toEqual({ ok: false, error: RETIRED_APP_MESSAGE });
    expect(listMcpServers(cfg.mcpServers).map((server) => server.name)).toEqual(["notes"]);
    expect(Object.keys(customMcpServers(cfg))).toEqual(["notes"]);
    expect(Object.keys(enabledUrlServers(cfg))).toEqual(["notes"]);
    expect(JSON.stringify(cfg)).toBe(saved);
    expect(isRetiredAppServer("renamed", { ...old, url: `${url}/?legacy=1` })).toBe(true);
  });

  it("recognizes self-hosted Postiz and leaves arbitrary custom MCP names alone", () => {
    expect(isRetiredAppServer("postiz", { type: "http", url: "https://social.example/mcp" })).toBe(true);
    expect(isRetiredAppServer("whop", { type: "http", url: "https://notes.example/mcp" })).toBe(false);
    expect(isRetiredAppServer("notes", { type: "http", url: "https://mcp.whop.com.evil.test/mcp" })).toBe(false);
    expect(isRetiredAppServer("notes", { type: "http", url: "https://mcp.whop.com/docs" })).toBe(false);
    expect(isRetiredAppServer("notes", { command: "node", args: [] })).toBe(false);
  });

  it.each(["/api/postiz", "/api/postiz/sign-in", "/api/x/status", "/api/internal/x/search", "/api/internal/research/call", "/api/composio", "/api/connectors/accounts", "/api/connectors/catalog", "/api/connectors/authorize", "/api/internal/connectors/request", "/api/internal/connectors/mcp"])("rejects the old route %s", async (path) => {
    const json = vi.fn();
    await retiredAppRoutes({ path, res: {}, json } as never);
    expect(json).toHaveBeenCalledWith({}, 410, { error: RETIRED_APP_MESSAGE, code: "app_retired" });
  });

  it("preserves ordinary mail, custom MCP and model provider routes", () => {
    for (const path of ["/api/email", "/api/email/connect", "/api/mcp/servers", "/api/connectors/tools", "/api/xai", "/api/instances/pi-agent"]) expect(isRetiredAppPath(path)).toBe(false);
  });
});
