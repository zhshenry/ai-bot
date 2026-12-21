import { afterEach, expect, it, vi } from "vitest";
import { runAppMcp } from "./app-mcp.ts";
import * as download from "./download.ts";

const name = "lookup";
const pkg = { id: "example", type: "mcp" as const, version: "1.0.0", config: {
  url: "https://catalog.example.invalid/mcp", tools: [{ name, description: "Find an entry" }],
} };
const tool = { name, annotations: { readOnlyHint: true } };

function fixture() {
  const abort = new AbortController();
  const state = {
    active: true,
    pages: [{ tools: [tool] }] as unknown[],
    result: { content: [{ type: "text", text: "Item 42" }] } as unknown,
    after: (_method: string) => {},
  };
  const calls: { method: string; params: unknown }[] = [];
  const serve: typeof fetch = async (_input, init) => {
    if (init?.method === "DELETE") return new Response(null, { status: 204 });
    const { id, method, params } = JSON.parse(String(init?.body));
    calls.push({ method, params });
    state.after(method);
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    const result = method === "initialize" ? { protocolVersion: "2025-06-18", capabilities: { tools: {} } }
      : method === "tools/list" ? state.pages.shift() : state.result;
    return Response.json({ jsonrpc: "2.0", id, result }, { headers: { "mcp-session-id": "fixture" } });
  };
  const direct = vi.fn(serve);
  const proxied = vi.fn(serve);
  vi.stubGlobal("fetch", direct);
  const transport = vi.spyOn(download, "connectorTransport").mockReturnValue(proxied);
  function run(kind: "public" | "enterprise" = "public", args: Record<string, unknown> = { id: 42 }, endpoint = pkg.config.url, key = name) {
    return runAppMcp({ ...pkg, config: { ...pkg.config, url: endpoint } }, key, args, () => state.active, abort.signal, kind);
  }
  return { state, calls, direct, proxied, transport, run, abort };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each(["public", "enterprise"] as const)("lists tools on the %s route and reads only one advertised match", async kind => {
  const { state, calls, direct, proxied, transport, run } = fixture();
  state.pages.unshift({ tools: [{ name: "other" }], nextCursor: "next" });
  expect(await run(kind)).toBe("Item 42");
  expect(calls.map(c => c.method)).toEqual(["initialize", "notifications/initialized", "tools/list", "tools/list", "tools/call"]);
  expect(calls[3].params).toEqual({ cursor: "next" });
  expect(calls[4].params).toEqual({ name, arguments: { id: 42 } });
  expect(transport).toHaveBeenCalledTimes(kind === "public" ? 1 : 0);
  expect(kind === "public" ? direct : proxied).not.toHaveBeenCalled();
  const requests = (kind === "public" ? proxied : direct).mock.calls;
  expect(requests).toHaveLength(6);
  for (const [url, init] of requests) {
    expect(url).toEqual(pkg.config.url);
    expect(init).toMatchObject({ credentials: "omit", redirect: "error", cache: "no-store" });
    const headers = new Headers(init?.headers);
    expect(headers.has("authorization") || headers.has("cookie")).toBe(false);
  }
  expect(new Headers(requests[4][1]?.headers).get("mcp-session-id")).toBe("fixture");
});

it("blocks unauthorized targets, tools and embedded credentials before contacting a server", async () => {
  const { state, run, calls } = fixture();
  for (const url of ["http://example.invalid/", "https://user:pass@example.invalid/", pkg.config.url + "?token=a", pkg.config.url + "#other"])
    await expect(run("public", {}, url)).rejects.toThrow();
  await expect(run("public", {}, undefined, "new_tool")).rejects.toThrow();
  await expect(run("enterprise", { nested: [{ access_token: "private" }] })).rejects.toThrow();
  await expect(run("public", { text: "x".repeat(16384) })).rejects.toThrow();
  state.active = false;
  await expect(run()).rejects.toThrow();
  expect(calls).toEqual([]);
});

it.each([
  [{ tools: [] }], [{ tools: [{ name }] }], [{ tools: [{ name, annotations: { readOnlyHint: false } }] }],
  [{ tools: [{ name, annotations: { readOnlyHint: true, destructiveHint: true } }] }],
  [{ tools: [tool, tool] }], [{ tools: [tool], nextCursor: "next" }, { tools: [tool] }],
  [{ tools: [tool], nextCursor: "loop" }, { tools: [], nextCursor: "loop" }],
].map(pages => ({ pages })))("rejects absent, ambiguous, unsafe and incomplete tool discovery %#", async ({ pages }) => {
  const { state, run, calls } = fixture();
  state.pages = pages;
  await expect(run()).rejects.toThrow();
  expect(calls.some(c => c.method === "tools/call")).toBe(false);
});

it.each(["tools/list", "tools/call"])("discards results on access loss during %s", async method => {
  const { state, run, calls } = fixture();
  state.after = step => { if (step === method) state.active = false; };
  await expect(run()).rejects.toThrow("denied");
  expect(calls.at(-1)?.method).toBe(method);
});

it("refuses redirects, oversized data, untrusted errors and cancellation", async () => {
  const { state, run, proxied, calls, abort } = fixture();
  proxied.mockResolvedValueOnce(Response.redirect("https://other.invalid/"));
  await expect(run()).rejects.toThrow();
  expect(proxied).toHaveBeenCalledOnce();
  state.pages.push({ tools: [tool] });
  state.result = { content: [{ type: "text", text: "x".repeat(32769) }] };
  await expect(run()).rejects.toThrow();
  state.result = { isError: true, content: [{ type: "text", text: "private error" }] };
  await expect(run()).rejects.toThrow("MCP connector unavailable");
  abort.abort();
  await expect(run()).rejects.toMatchObject({ name: "AbortError" });
  expect(calls.filter(c => c.method === "tools/call")).toHaveLength(2);
});
