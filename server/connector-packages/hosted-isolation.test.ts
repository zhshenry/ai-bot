import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { sources } from "../../scripts/release/connector-apps.ts";
import { buildConnector, signCatalog } from "../../scripts/release/connector-package.ts";
import { readSource } from "../../scripts/release/connector-publish.ts";
import { HOSTED_MCP_ENDPOINTS, managedHostedMcpId, type HostedMcpId } from "../../shared/hosted-mcp.ts";
import { customMcpServers, type AppConfig } from "../config.ts";
import { storedGrantSpec } from "../mcp-grant-spec.ts";
import { connectorToolAllowed, RemoteMcpClient, remoteMcpSpec } from "../mcp-http.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { ConnectorHost } from "./host.ts";
import { activeConnector, switchConnector } from "./runtime.ts";

const { folders } = sources();
const ids = Object.keys(HOSTED_MCP_ENDPOINTS) as HostedMcpId[];
afterEach(() => {
  for (const id of ids) switchConnector(id, undefined);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it.each(ids)("keeps the same %s host, credentials and custom endpoint across signed policy upgrades", async id => {
  const dataDir = mkdtempSync(join(tmpdir(), "hosted-upgrade-"));
  onTestFinished(() => removeTempDir(dataDir));
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const source = { keyId: "fixture", hostVersion: "0.4.0", base: "https://fixture.invalid/", key: publicKey, platform: "win32-x64" };
  vi.stubEnv("NO_PROXY", "fixture.invalid");
  const host = new ConnectorHost({ dataDir, source, changed() {} });
  const { files, changes } = readSource(folders.get(id)!, id);
  const manifest = files["manifest.json"], full = manifest.tools, limited = full.slice(0, 1);
  const endpoint = { type: "http", url: HOSTED_MCP_ENDPOINTS[id], enabled: true, headers: { Authorization: "Bearer fixture" } };
  const managed = { ...endpoint, connectorId: id };
  const cfg = { mcpServers: { managed, custom: structuredClone(endpoint) } } as unknown as AppConfig;
  const saved = structuredClone(cfg);
  const grant = storedGrantSpec("managed", managed);
  expect(grant).toMatchObject({ url: endpoint.url, headers: endpoint.headers });
  const signal = AbortSignal.timeout(15000);
  let sequence = 0;
  const install = async (tools: typeof full, approve = false, corrupt = false) => {
    const version = sequence === 0 ? manifest.version : "1.1." + sequence;
    const pkg = buildConnector({ ...files, "manifest.json": { ...manifest, version, tools } }, changes, privateKey);
    const signed = signCatalog({ source: "public", keyId: source.keyId, sequence: ++sequence, entries: [pkg.item],
      issuedAt: Date.now() - 1000, expiresAt: Date.now() + 60000, revoked: [] }, privateKey);
    vi.stubGlobal("fetch", async (url: URL) => {
      if (url.href === source.base + "connectors.json") return Response.json(signed);
      if (url.href !== source.base + pkg.path) throw Error("Unexpected request");
      const bytes = new Uint8Array(pkg.bytes);
      if (corrupt) bytes[0] ^= 1;
      return new Response(bytes);
    });
    await host.refresh(true);
    const plan = await host.prepare(id, activeConnector(id)?.version ?? null);
    await host.install(id, plan.token, signal, approve);
    expect(activeConnector(id)?.version).toBe(version);
    return plan.addedPermissions;
  };

  const name = id === "github" ? "search_repositories" : id === "amap" ? "maps_geo" : "fixture_vendor_action";
  const check = async (allowed: boolean) => {
    const servers = customMcpServers(cfg);
    const target = remoteMcpSpec(servers.managed)!;
    expect(target).toMatchObject(grant!);
    expect(managedHostedMcpId(target)).toBe(id);
    expect(servers.custom).toEqual(grant);
    expect(cfg).toEqual(saved);
    const send = vi.fn<typeof fetch>(async (_url, init) => {
      const frame = JSON.parse(String(init?.body));
      const result = frame.method === "tools/list" ? { tools: [{ name }] } : { content: [] };
      return Response.json({ jsonrpc: "2.0", id: frame.id, result });
    });
    const client = new RemoteMcpClient(target, { fetch: send });
    const listed = await client.request("tools/list", {}, signal) as { tools: { name: string }[] };
    expect(connectorToolAllowed(target.connectorTools, listed.tools[0].name, managedHostedMcpId(target))).toBe(allowed);
    const call = { name, arguments: {} };
    if (!allowed) {
      await expect(client.request("tools/call", call, signal)).rejects.toThrow("not enabled");
      await expect(client.notify("tools/call", call, signal)).rejects.toThrow("not enabled");
      expect(send).toHaveBeenCalledTimes(1);
    } else if (["didi", "amap-ride", "mcd", "luckin"].includes(id)) {
      await expect(client.request("tools/call", call, signal)).rejects.toThrow("one-time confirmation");
      expect(send).toHaveBeenCalledTimes(1);
    } else {
      await expect(client.request("tools/call", call, signal)).resolves.toEqual({ content: [] });
    }
    await client.close();
    const custom = new RemoteMcpClient(remoteMcpSpec(servers.custom)!, { fetch: send });
    await expect(custom.request("tools/call", call, signal)).resolves.toEqual({ content: [] });
    await custom.close();
  };

  expect(await install(full)).toEqual(full);
  await check(true);
  const previous = activeConnector(id);
  await expect(install(limited, false, true)).rejects.toThrow("Connector content changed");
  expect(activeConnector(id)).toBe(previous);
  expect(await install(limited)).toEqual([]);
  if (id === "amap") {
    host.manage(id, "disable");
    expect(customMcpServers(cfg)).toEqual({ custom: grant });
    host.manage(id, "enable");
    expect(activeConnector(id)?.tools).toEqual(["read"]);
  } else {
    await check(false);
    expect(await install(full)).toEqual(full.slice(1));
    expect(activeConnector(id)?.tools).toEqual(limited);
    await check(false);
    expect(await install(full, true)).toEqual(full.slice(1));
    expect(activeConnector(id)?.tools).toEqual(full);
  }
  await check(true);
});
