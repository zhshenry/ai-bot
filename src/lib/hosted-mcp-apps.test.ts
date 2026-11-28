import { describe, expect, it } from "vitest";
import { HOSTED_MCP_APPS, hostedConnections, hostedMcpApp, hostedServerName, ownMcpServer } from "./hosted-mcp-apps";

describe("retired hosted apps", () => {
  it("offers only the two official food apps and ignores retired connection counts", () => {
    expect(HOSTED_MCP_APPS.map((app) => app.id)).toEqual(["mcd", "luckin"]);
    expect(hostedConnections([{ type: "http", url: "https://mcp.agentmail.to/mcp", enabled: true, auth: "signed-in" }])).toEqual({ mcd: false, luckin: false });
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
    expect(hostedMcpApp({ type: "http", url: `${app.url}/` })).toBe(app);
    expect(ownMcpServer({ name: "my-food", type: "http", url: app.url })).toBe(false);
    expect(hostedMcpApp({ type: "sse", url: app.url })).toBeUndefined();
    expect(hostedMcpApp({ type: "http", url: `${app.url}?token=example` })).toBeUndefined();
    expect(hostedMcpApp({ type: "http", url: `${app.url}#example` })).toBeUndefined();
    const lookalike = new URL(app.url);
    lookalike.hostname += ".example";
    expect(hostedMcpApp({ type: "http", url: lookalike.href })).toBeUndefined();
  });

  it("counts a connection only when enabled and holding an Authorization header", () => {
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
