import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../../scripts/control-ai-bot.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { publicConnectorIds, type PublicConnectorId, type ConnectorPackageStatus, type ConnectorPlan } from "../../shared/connector-packages.ts";
import { HOSTED_MCP_ENDPOINTS } from "../../shared/hosted-mcp.ts";
import { listenForFetch } from "../testing/http-listen.ts";
import { makeTestTls } from "../testing/test-tls.ts";
import { profile, verifyCatalog } from "./format.ts";

function source(id: PublicConnectorId, version = "1.0.0") {
  const spec = profile(id);
  const config = spec.runtime === "hosted-mcp" ? { transport: "http", authentication: "host" }
    : id === "email" ? { pageLimit: 10 } : id === "tmeet" ? { meetingDataKeys: ["data", "payload"] }
    : spec.runtime === "channel" ? { replyLimit: 1200, textField: "text" }
    : { source: id.endsWith("-desktop") ? "desktop" : "cli" };
  return { files: {
    "manifest.json": { id, version, ...spec, entry: "connector.json", minHost: "0.2.4", platform: "win32-x64", api: 1, source: "public" },
    "connector.json": { service: id, ...config },
    ...(id === "email" && { "adapter.js": "(_, input) => input.limit" }),
  }, changes: "Fixture " + version };
}

it("keeps the old host catalog compatible through migration, updates and revocations", context => {
  const output = mkdtempSync(join(tmpdir(), "dual-catalog-"));
  context.onTestFinished(() => rmSync(output, { recursive: true, force: true }));
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const trust = { key: publicKey, base: "", keyId: "test", platform: "win32-x64", hostVersion: "0.3.0" };
  const options = { key: privateKey, output, keyId: trust.keyId };
  const legacy = publicConnectorIds.slice(0, 27);
  const initial = stageCatalog({ ...options, packages: legacy.map(id => source(id)) });
  const read = (file: string) => verifyCatalog(JSON.parse(readFileSync(join(output, file), "utf8")), trust);
  stageCatalog({ ...options, dualPublicCatalog: true, packages: publicConnectorIds.slice(27).map(id => source(id)) });
  expect(read("connectors.json").entries.map(item => item.manifest.id)).toEqual(legacy);
  expect(read("connectors.json").sequence).toBeGreaterThan(initial.sequence);
  expect(read("connectors-v2.json").sequence).toBeGreaterThan(read("connectors.json").sequence);
  expect(read("connectors-v2.json").entries).toHaveLength(30);
  stageCatalog({ ...options, dualPublicCatalog: true, packages: [source("github", "1.0.1")], revoke: [initial.entries[1].sha256] });
  for (const file of ["connectors.json", "connectors-v2.json"]) {
    expect(read(file).entries[0].manifest.version).toBe("1.0.1");
    expect(read(file).revoked).toContain(initial.entries[1].sha256);
  }
  expect(read("connectors-v2.json").entries).toHaveLength(29);
});

it("installs all public packages through the isolated owner API and keeps MCP identities distinct", async context => {
  const root = mkdtempSync(join(tmpdir(), "connector-api-"));
  context.onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const tls = makeTestTls(root);
  if (!tls) return context.skip("OpenSSL is required for loopback HTTPS");
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const options = { key: privateKey, keyId: "test", output: join(root, "assets") };
  const first = stageCatalog({ ...options, packages: publicConnectorIds.map(id => source(id)) });
  expect(first.entries).toHaveLength(30);
  const bodies: string[] = [];
  let catalogs = 0;
  let corrupt = false;
  let damaged = false;
  const server = createServer(tls, (req, res) => {
    if (req.headers.authorization || req.headers.cookie) return res.writeHead(403).end();
    const path = req.url!.slice(1);
    if (path === "connectors.json") catalogs++;
    if (path !== "connectors.json") {
      if (!/^[a-z-]+\/[a-z-]+-\d+\.\d+\.\d+\.aibot$/.test(path)) return res.writeHead(404).end();
      bodies.push(path);
    }
    if (damaged && path !== "connectors.json") return res.end("private.proxy.invalid");
    const bytes = readFileSync(join(options.output, path));
    if (corrupt && path === "connectors.json") {
      const signed = JSON.parse(bytes.toString());
      return res.end(JSON.stringify({ ...signed, body: signed.body + " " }));
    }
    res.end(bytes);
  });
  await listenForFetch(server);
  context.onTestFinished(() => { server.closeAllConnections(); server.close(); });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Missing fixture port");
  const base = "https://127.0.0.1:" + addr.port + "/";
  const fixture = await launchVerificationServer({ ...process.env, AI_BOT_TEST_OFFICE_ORIGIN: "http://127.0.0.1:" + addr.port },
    undefined, undefined, undefined, undefined, undefined, [], undefined, undefined,
    { base, publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(), cert: tls.cert });
  context.onTestFinished(() => fixture.close());
  const origin = fixture.info.url;
  async function api(path: string, body?: unknown, status = 200) {
    const response = await fetch(origin + "/api/" + path, { method: body ? "POST" : "GET",
      headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json() as ConnectorPackageStatus & ConnectorPlan & {
      connectorPackages?: boolean;
      servers: { name: string; connectorId?: string; connectorRevision?: string }[];
    };
    expect(response.status, path + " " + JSON.stringify(result).slice(0, 170)).toBe(status);
    return result;
  }
  const github = "connector-packages/github";
  expect((await api("mcp/servers")).connectorPackages).toBe(true);
  expect(await api(github + "/local")).toMatchObject({ configured: true });
  await api(github + "/local", { action: "refresh" }, 405);
  expect(catalogs).toBe(0);
  await api(github);
  expect(catalogs).toBe(1);
  const offers = "connector-packages?includeAvailable=1&source=public";
  expect(await api("connector-packages")).toEqual({ packages: {} });
  expect(await api(offers)).toMatchObject({ packages: { "codeai-desktop": { available: { version: "1.0.0" }, removed: false } } });
  expect(await api("connector-packages?includeAvailable=1&source=enterprise&refresh=1")).toEqual({ packages: {} });
  await api("connector-packages?source=unknown", undefined, 400);
  expect(catalogs).toBe(1);
  await api(offers + "&refresh=1");
  expect(catalogs).toBe(2);
  await api(github, { action: "prepare", expectedVersion: "1.0.0" }, 409);
  const old = { name: "github", type: "http", url: HOSTED_MCP_ENDPOINTS.github, enabled: false };
  await api("mcp/servers", old, 201);
  const pending = await api(github, { action: "prepare" });
  await api(github, { action: "cancel", token: pending.token });
  await api(github, { action: "install", token: pending.token }, 409);
  expect(bodies).toHaveLength(0);
  for (const id of publicConnectorIds) {
    const path = "connector-packages/" + id;
    const plan = await api(path, { action: "prepare", expectedVersion: null });
    const result = await api(path, { action: "install", token: plan.token });
    expect(result.installed).toEqual({ version: "1.0.0", enabled: true, revoked: false });
  }
  const before = catalogs;
  expect((await api(github + "/local")).installed?.version).toBe("1.0.0");
  expect(catalogs).toBe(before);
  expect(new Set(bodies).size).toBe(30);
  expect(bodies).toHaveLength(30);
  await api("mcp/servers", { ...old, name: "github-2", connectorId: "github" }, 201);
  await api("mcp/servers", { ...old, name: "conflict", connectorId: "gmail" }, 409);
  const rows = (await api("mcp/servers")).servers;
  expect(rows.find((r: { name: string }) => r.name === "github")).not.toHaveProperty("connectorId");
  expect(rows.find(r => r.name === "github-2")?.connectorId).toBe("github");
  const gmail = { name: "mail", type: "http", url: HOSTED_MCP_ENDPOINTS.gmail, enabled: false,
    oauth: { clientId: "fixture", clientSecret: "synthetic-secret", scopes: ["mail"] } };
  await api("mcp/servers", gmail, 201);
  const connectorRevision = (await api("mcp/servers")).servers.find(s => s.name === "mail")?.connectorRevision;
  expect(connectorRevision).toBeTruthy();
  await api("mcp/servers/mail/connector", { connectorId: "gmail", connectorRevision: rows[0].connectorRevision }, 409);
  const result = await api("mcp/servers/mail/connector", { connectorId: "gmail", connectorRevision });
  expect(result.servers.find((r: { name: string }) => r.name === "mail")).toMatchObject({
    enabled: false, connectorId: "gmail", oauth: { clientId: "fixture", clientSecretConfigured: true },
  });
  expect(JSON.stringify(result)).not.toContain("synthetic-secret");
  const next = stageCatalog({ ...options, packages: [source("github", "1.0.1")] });
  expect(next.entries).toHaveLength(30);
  expect((await api(github, { action: "refresh" })).installed?.version).toBe("1.0.0");
  await api(github, { action: "prepare", expectedVersion: null }, 409);
  await api(github, { action: "prepare", expectedVersion: "0.9.0" }, 409);
  const plan = await api(github, { action: "prepare", expectedVersion: "1.0.0" });
  expect((await api(github, { action: "install", token: plan.token })).installed?.version).toBe("1.0.1");
  expect((await api(github, { action: "disable" })).installed?.enabled).toBe(false);
  await api(github, { action: "prepare", expectedVersion: "1.0.1" }, 409);
  expect((await api(github, { action: "enable" })).installed?.enabled).toBe(true);
  expect((await api(github, { action: "uninstall" })).removed).toBe(true);
  await api(github, { action: "prepare", expectedVersion: null }, 409);
  expect(await api(offers)).toMatchObject({ packages: { github: { removed: true } } });
  expect((await api("mcp/servers")).servers).toHaveLength(rows.length + 1);
  const hash = next.entries.find(entry => entry.manifest.id === "gmail")!.sha256;
  stageCatalog({ ...options, packages: [], revoke: [hash] });
  expect((await api("connector-packages/gmail", { action: "refresh" })).installed?.revoked).toBe(true);
  await api("connector-packages/welink", undefined, 404);
  corrupt = true;
  expect(await api(github, { action: "refresh" })).toMatchObject({ offline: true, problem: "signature" });
  expect(await api(github + "/local")).toMatchObject({ problem: "signature" });
  expect(await api(github, { action: "prepare" }, 409)).toMatchObject({ problem: "signature" });
  corrupt = false;
  const retry = await api(github, { action: "prepare" });
  expect((await api(github + "/local")).problem).toBeUndefined();
  damaged = true;
  const failure = await api(github, { action: "install", token: retry.token }, 409);
  expect(failure.problem).toBe("integrity");
  expect(JSON.stringify(failure)).not.toContain("private.proxy.invalid");
}, 120000);
