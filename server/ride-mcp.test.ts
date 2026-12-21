import { describe, expect, it, vi } from "vitest";
import { HOSTED_MCP_ENDPOINTS } from "../shared/hosted-mcp.ts";
import { RemoteMcpClient } from "./mcp-http.ts";
import { hostedMcpTransport } from "./ride-mcp.ts";

describe("official travel MCP authentication", () => {
  it.each(["amap", "amap-ride", "didi"] as const)("adds the %s key only at the HTTP boundary", async (id) => {
    const key = "fixture-key+with&reserved=characters";
    const target = { type: "http" as const, url: HOSTED_MCP_ENDPOINTS[id], headers: { aUtHoRiZaTiOn: `Bearer ${key}`, "x-client": "fixture" } };
    const before = structuredClone(target);
    const calls: { url: string; init?: RequestInit }[] = [];
    const client = new RemoteMcpClient(target, { fetch: async (input, init) => {
      calls.push({ url: String(input), init });
      const frame = init?.body ? JSON.parse(String(init.body)) : {};
      if (frame.id === undefined) return new Response(null, { status: 202 });
      return Response.json({ jsonrpc: "2.0", id: frame.id, result: frame.method === "initialize"
        ? { protocolVersion: "2025-06-18", capabilities: {}, serverInfo: { name: "fixture", version: "1" } }
        : { tools: [] } }, { headers: { "mcp-session-id": "fixture-session" } });
    } });
    try {
      await client.initialize("fixture", AbortSignal.timeout(1000));
      await client.request("tools/list", {}, AbortSignal.timeout(1000));
    } finally { await client.close(); }
    expect(calls.map(({ init }) => init?.method)).toEqual(["POST", "POST", "POST", "DELETE"]);
    for (const { url, init } of calls) {
      const address = new URL(url);
      expect(`${address.origin}${address.pathname}`).toBe(target.url);
      expect(address.searchParams.get("key")).toBe(key);
      expect(new Headers(init?.headers).has("authorization")).toBe(false);
      expect(new Headers(init?.headers).get("x-client")).toBe("fixture");
      expect(init?.redirect).toBe("error");
    }
    expect(target).toEqual(before);
  });

  it("keeps food and custom authentication unchanged and refuses lookalike matches", () => {
    for (const url of [HOSTED_MCP_ENDPOINTS.mcd, HOSTED_MCP_ENDPOINTS.luckin, "https://mcp.amap.com.example/mcp", `${HOSTED_MCP_ENDPOINTS.amap}?other=value`]) {
      const target = { type: "http" as const, url, headers: { Authorization: "Bearer fixture-secret" } };
      expect(hostedMcpTransport(target)).toBe(target);
    }
  });

  it("does not follow a redirect or expose the key in a connection error", async () => {
    const redirected = vi.fn();
    const transport = vi.fn<typeof fetch>(async (_url, init) => {
      if (init?.redirect === "error") throw new TypeError("redirect refused");
      redirected();
      return Response.json({});
    });
    const client = new RemoteMcpClient({ type: "http", url: HOSTED_MCP_ENDPOINTS.amap, headers: { Authorization: "Bearer fixture-secret-key" } }, { fetch: transport });
    await expect(client.request("tools/list", {}, AbortSignal.timeout(1000))).rejects.toThrow(/^request failed$/);
    expect(redirected).not.toHaveBeenCalled();
    expect(transport).toHaveBeenCalledOnce();
    await client.close();
  });
});

describe("ride transactions at the remote boundary", () => {
  it.each(["confirm_order", "cancel_order", "taxi_create_order", "taxi_cancel_order"])("refuses unconfirmed %s before any network request", async (name) => {
    const send = vi.fn();
    const client = new RemoteMcpClient({ type: "http", url: "https://fixture.example/mcp", headers: {} }, { fetch: send });
    await expect(client.request("tools/call", { name, arguments: {} }, AbortSignal.timeout(1000))).rejects.toThrow("one-time confirmation");
    await expect(client.notify("tools/call", { name, arguments: {} }, AbortSignal.timeout(1000))).rejects.toThrow("confirmation");
    expect(send).not.toHaveBeenCalled();
    await client.close();
  });
});
