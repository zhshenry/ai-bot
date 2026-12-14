import { describe, expect, it } from "vitest";
import { HOSTED_MCP_APPS, hostedConnections, hostedMcpApp, hostedServerName, ownMcpServer } from "./hosted-mcp-apps";

describe("retired hosted apps", () => {
  it("keeps native Qoder/TRAE connections in their own cards while retaining unrelated aliases", () => {
    for (const name of ["qoder-cn-desktop", "trae-cn-desktop"]) {
      const server = { name, command: "node", args: ["/fixture/harness-mcp-proxy.js", "desktop", "00000000-0000-4000-8000-000000000001", name] };
      expect(ownMcpServer(server)).toBe(false); expect(ownMcpServer({ ...server, name: "unrelated-alias" })).toBe(true);
    }
  });
  it("offers official food and travel apps and ignores retired connection counts", () => {
    expect(HOSTED_MCP_APPS.map((app) => app.id)).toEqual(["gmail", "github", "mcd", "luckin", "amap", "amap-ride", "didi"]);
    expect(Object.values(hostedConnections([{ type: "http", url: "https://mcp.agentmail.to/mcp", enabled: true, auth: "signed-in" }])).every((connected) => !connected)).toBe(true);
    expect(hostedMcpApp({ type: "http", url: "https://mcp.whop.com/mcp" })).toBeUndefined();
  });

  it("excludes old app connections from custom MCP while preserving unrelated servers", () => {
    expect(ownMcpServer({ name: "old-whop", type: "http", url: "https://mcp.whop.com/mcp/" })).toBe(false);
    expect(ownMcpServer({ name: "postiz", type: "http", url: "https://social.example/mcp" })).toBe(false);
    expect(ownMcpServer({ name: "notes", type: "http", url: "https://notes.example/mcp" })).toBe(true);
    expect(ownMcpServer({ name: "whop", type: "http", url: "https://notes.example/mcp" })).toBe(true);
    expect(ownMcpServer({ name: "local-notes" })).toBe(true);
  });
});

describe.each(HOSTED_MCP_APPS)("the official $label endpoint", (app) => {
  it("recognizes only its exact HTTP endpoint, independently of its saved name", () => {
    expect(hostedMcpApp({ type: "http", url: app.url })).toBe(app);
    expect(hostedMcpApp({ type: "http", url: app.url.endsWith("/") ? app.url.slice(0, -1) : `${app.url}/` })).toBe(app);
    expect(hostedMcpApp({ type: "http", url: `${app.url.replace(/\/$/, "")}//` })).toBeUndefined();
    expect(ownMcpServer({ name: "my-food", type: "http", url: app.url })).toBe(false);
    expect(hostedMcpApp({ type: "sse", url: app.url })).toBeUndefined();
    expect(hostedMcpApp({ type: "http", url: `${app.url}?token=example` })).toBeUndefined();
    expect(hostedMcpApp({ type: "http", url: `${app.url}#example` })).toBeUndefined();
    const lookalike = new URL(app.url);
    lookalike.hostname += ".example";
    expect(hostedMcpApp({ type: "http", url: lookalike.href })).toBeUndefined();
  });

  it("counts a connection only when enabled and holding an Authorization header", () => {
    if (app.oauth) {
      expect(hostedConnections([{ type: "http", url: app.url, enabled: true, auth: "signed-in" }])[app.id]).toBe(true);
      expect(hostedConnections([{ type: "http", url: app.url, enabled: false, auth: "signed-in" }])[app.id]).toBe(false);
      expect(hostedConnections([{ type: "http", url: app.url, enabled: true, headerKeys: ["Authorization"], auth: "needs-sign-in" }])[app.id]).toBe(false);
      return;
    }
    for (const [enabled, headerKeys, connected] of [
      [false, ["Authorization"], false],
      [true, [], false],
      [true, ["authorization"], true],
    ] as const) {
      expect(hostedConnections([{ type: "http", url: app.url, enabled, headerKeys }])[app.id]).toBe(connected);
    }
    expect(hostedServerName(app, [{ name: app.id }, { name: `${app.id}-2` }])).toBe(`${app.id}-3`);
  });
});
