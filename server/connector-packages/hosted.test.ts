import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { HOSTED_MCP_ENDPOINTS } from "../../shared/hosted-mcp.ts";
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
