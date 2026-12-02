import { expect, it, vi } from "vitest";
import { GMAIL_MCP_PROTOCOL, GMAIL_MCP_URL } from "../shared/gmail-mcp.ts";
import { RemoteMcpClient } from "./mcp-http.ts";

it.each(["application/json", "text/event-stream"])("uses Gmail stateless discovery, per-request metadata and %s responses", async contentType => {
  const calls: Array<{ body: Record<string, unknown>; headers: Headers }> = [];
  const client = new RemoteMcpClient({ type: "http", url: GMAIL_MCP_URL, headers: { Authorization: "Bearer fixture-token" } }, { fetch: vi.fn(async (_url, init) => {
    const body = JSON.parse(init!.body as string); calls.push({ body, headers: new Headers(init!.headers) });
    const result = body.method === "server/discover" ? { _meta: { "io.modelcontextprotocol/serverInfo": { name: "Gmail", version: "fixture" } } } : { tools: [] };
    const frame = JSON.stringify({ jsonrpc: "2.0", id: body.id, result });
    return new Response(contentType === "application/json" ? frame : `data: ${frame}\n\n`, { headers: { "content-type": contentType } });
  }) });
  const signal = new AbortController().signal;
  expect(await client.initialize("fixture", signal)).toMatchObject({ protocolVersion: GMAIL_MCP_PROTOCOL, serverInfo: { name: "Gmail" } });
  await client.request("tools/list", {}, signal); await client.notify("notifications/initialized", {}, signal); await client.close();
  expect(calls.map(call => call.body.method)).toEqual(["server/discover", "tools/list"]);
  for (const call of calls) {
    expect(call.headers.get("mcp-protocol-version")).toBe(GMAIL_MCP_PROTOCOL);
    expect(call.headers.get("authorization")).toBe("Bearer fixture-token");
    expect(call.headers.get("mcp-method")).toBe(call.body.method);
    expect(call.body.params).toMatchObject({ _meta: { "io.modelcontextprotocol/protocolVersion": GMAIL_MCP_PROTOCOL, "io.modelcontextprotocol/clientCapabilities": { elicitation: { form: {} } } } });
  }
});
