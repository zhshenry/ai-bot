import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { HOSTED_MCP_ENDPOINTS, hostedReadTools, managedHostedMcpId } from "../../shared/hosted-mcp.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { customMcpServers, type AppConfig } from "../config.ts";
import { RemoteMcpClient, remoteMcpSpec } from "../mcp-http.ts";
import { parseMcpServerMutation, parseStoredMcpServer } from "../mcp-registry.ts";
import { storedGrantSpec } from "../mcp-grant-spec.ts";
import { switchConnector } from "./runtime.ts";
import { profile } from "./format.ts";

const ids = Object.keys(HOSTED_MCP_ENDPOINTS) as (keyof typeof HOSTED_MCP_ENDPOINTS)[];
afterEach(() => { for (const id of ids) switchConnector(id, undefined); });

it.each(ids)("limits only a verified %s binding and preserves grant identity, login and original instance", async id => {
  const original = { type: "http", url: HOSTED_MCP_ENDPOINTS[id], enabled: true, headers: { Authorization: "Bearer fixture" } };
  const managed = { ...original, connectorId: id };
  const cfg = { mcpServers: { original, managed } } as unknown as AppConfig;
  expect(storedGrantSpec("managed", managed)).toEqual(storedGrantSpec("managed", original));
  expect(customMcpServers(cfg)).toHaveProperty("original");
  expect(customMcpServers(cfg)).not.toHaveProperty("managed");
  const parsed = parseStoredMcpServer("managed", managed);
  if (!parsed.ok) throw new Error(parsed.error);
  const rekey = parseMcpServerMutation("managed", { ...original, headers: { Authorization: true } }, parsed.server);
  expect(rekey).toMatchObject({ ok: true, server: { connectorId: id, headers: original.headers } });
  expect(parseMcpServerMutation("managed", { ...original, url: "https://elsewhere.invalid/" }, parsed.server).ok).toBe(false);
  expect(parseMcpServerMutation("other", managed).ok).toBe(false);
  const tools = id === "github" ? ["get_me"] : ["read"];
  switchConnector(id, { instance: "fixture", tools, config: { service: id, transport: "http", authentication: "host" } });
  expect(Object.keys(customMcpServers(cfg, ["original"]))).toEqual(["original"]);
  const target = remoteMcpSpec(customMcpServers(cfg).managed)!;
  expect(target.connectorTools).toEqual(tools);
  expect(managedHostedMcpId(target)).toBe(id);
  expect(managedHostedMcpId({ connectorId: id, url: original.url })).toBe(id);
  expect(managedHostedMcpId(original)).toBeUndefined();
  expect(parseStoredMcpServer("custom", target).ok).toBe(false);
  expect(parseStoredMcpServer("custom", { ...original, brokeredConnectorId: id }).ok).toBe(false);
  expect(customMcpServers(cfg).original).not.toHaveProperty("connectorTools");
  const fetch = vi.fn<typeof globalThis.fetch>();
  const client = new RemoteMcpClient(target, { fetch });
  const call = { name: id === "github" ? "search_repositories" : "unclassified_write", arguments: {} };
  const signal = new AbortController().signal;
  await expect(client.request("tools/call", call, signal)).rejects.toThrow("not enabled");
  await expect(client.notify("tools/call", call, signal)).rejects.toThrow("not enabled");
  expect(fetch).not.toHaveBeenCalled();
  switchConnector(id, null);
  expect(Object.keys(customMcpServers(cfg))).toEqual(["original"]);
  expect(cfg.mcpServers?.managed).toEqual(managed);
});

it("distinguishes independent GitHub reads from paired lookup, ordinary reads and unverified vendor actions", () => {
  expect(hostedReadTools("github", ["get_me"])).toEqual(["get_me"]);
  expect(hostedReadTools("github", ["get_me", "search_repositories"])).toEqual(["get_me", "search_repositories", "list_my_repositories"]);
  expect(hostedReadTools("github", ["read", "write"])).toEqual(["list_issues", "list_pull_requests", "issue_read", "pull_request_read"]);
  for (const id of ["mcd", "luckin"] as const) expect(hostedReadTools(id, ["read", "write"])).toEqual([]);
  const proxy = { type: "http", url: "http://127.0.0.1:1234/b/test/mcp-rides", headers: {} };
  expect(managedHostedMcpId(proxy)).toBeUndefined();
  expect(remoteMcpSpec({ ...proxy, brokeredConnectorId: "didi" })).toBeUndefined();
  expect(remoteMcpSpec({ ...proxy, url: "http://127.0.0.1:1234/test", connectorTools: ["read"], brokeredConnectorId: "didi" })).toBeUndefined();
});

it.each([
  ["amap-ride", ["get_taxi_service", "query_orders"], "taxi_estimate"],
  ["didi", ["taxi_estimate", "taxi_query_order", "taxi_get_driver_location"], "query_orders"],
  ["amap", ["maps_geo", "maps_direction_driving"], "get_message"],
  ["gmail", ["get_message", "list_labels", "list_threads"], "maps_geo"],
  ["github", ["issue_read", "list_pull_requests"], "get_message"],
] as const)("restricts managed %s reads to that service at both HTTP call boundaries", async (id, reads, other) => {
  const send = vi.fn<typeof fetch>(async (_url, init) => {
    const request = JSON.parse(String(init?.body));
    return request.id === undefined ? new Response(null, { status: 202 }) : Response.json({ jsonrpc: "2.0", id: request.id, result: { content: [] } });
  });
  const client = new RemoteMcpClient({ type: "http", url: HOSTED_MCP_ENDPOINTS[id], headers: { Authorization: "Bearer fixture" }, connectorTools: ["read"] }, { fetch: send });
  const signal = AbortSignal.timeout(3000);
  for (const name of reads) await client.request("tools/call", { name }, signal);
  expect(send).toHaveBeenCalledTimes(reads.length);
  for (const name of [other, "unknown_write", "taxi_create_order", "cancel_order"]) {
    await expect(client.request("tools/call", { name }, signal)).rejects.toThrow("not enabled");
    await expect(client.notify("tools/call", { name }, signal)).rejects.toThrow("not enabled");
  }
  expect(send).toHaveBeenCalledTimes(reads.length);
  await client.close();
});

it.each(["amap-ride", "didi", "luckin", "mcd"] as const)("blocks unverified managed %s transactions in a non-confirming client without affecting same-address custom tools", async id => {
  const spec = { type: "http" as const, url: HOSTED_MCP_ENDPOINTS[id], headers: {} };
  const send = vi.fn<typeof fetch>(async (_url, init) => Response.json({ jsonrpc: "2.0", id: JSON.parse(String(init?.body)).id, result: { content: [] } }));
  const managed = { ...spec, connectorTools: ["read", "write"] };
  const client = new RemoteMcpClient(managed, { fetch: send });
  const signal = AbortSignal.timeout(3000);
  const call = { name: "new_vendor_action", arguments: {} };
  await expect(client.request("tools/call", call, signal)).rejects.toThrow("one-time confirmation");
  await expect(client.notify("tools/call", call, signal)).rejects.toThrow("confirmation");
  expect(send).not.toHaveBeenCalled();
  for (const allowed of [new RemoteMcpClient(spec, { fetch: send }), new RemoteMcpClient(managed, { fetch: send, allowRideTransactions: true })]) {
    await allowed.request("tools/call", call, signal);
    await allowed.close();
  }
  expect(send).toHaveBeenCalledTimes(2);
  await client.close();
});

it("preserves the last signed catalog across concurrent staging and rejects invalid versions, entries and altered bytes", context => {
  const output = mkdtempSync(join(tmpdir(), "rel007-publish-"));
  context.onTestFinished(() => rmSync(output, { recursive: true, force: true }));
  const options = { key: generateKeyPairSync("ed25519").privateKey, output, keyId: "fixture" };
  function pack(id: "github" | "gmail", version = "1.0.0") {
    return { files: {
      "manifest.json": { id, ...profile(id), platform: "win32-x64", source: "public", api: 1, version, minHost: "0.2.4", entry: "connector.json" },
      "connector.json": { service: id, transport: "http", authentication: "host" },
    }, changes: "Fixture" };
  }
  const path = join(output, "connectors.json");
  const first = stageCatalog({ ...options, packages: [pack("github")] });
  const before = readFileSync(path);
  expect(() => stageCatalog({ ...options, packages: [pack("github", "0.9.0")] })).toThrow("immutable");
  expect(() => stageCatalog({ ...options, packages: [pack("gmail"), pack("gmail")] })).toThrow("Duplicate");
  const lock = join(output, ".catalog.lock");
  writeFileSync(lock, "");
  expect(() => stageCatalog({ ...options, packages: [pack("gmail")] })).toThrow("EEXIST");
  expect(readFileSync(path)).toEqual(before);
  rmSync(lock);
  const second = stageCatalog({ ...options, packages: [pack("gmail")] });
  expect(second.entries[0]).toEqual(first.entries[0]);
  expect(second.entries).toHaveLength(2);
  const saved = readFileSync(path);
  writeFileSync(join(output, "github", "github-1.0.0.aibot"), "truncated");
  expect(() => stageCatalog({ ...options, packages: [pack("gmail", "1.0.1")] })).toThrow("changed");
  expect(readFileSync(path)).toEqual(saved);
});
