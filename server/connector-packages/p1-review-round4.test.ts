import { generateKeyPairSync } from "node:crypto";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applicationRoot, stageAppsV4, type StageV4AppInput } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { runCatalogRenewal, type RenewalAlert } from "../../scripts/release/connector-catalog-renew.ts";
import { stagePublicRelease } from "../../scripts/release/connector-publish.ts";
import { AppHost, type AppBot } from "./app-host.ts";
import { readPair, type DynamicPackage } from "./app-catalog.ts";
import { profile, verifyCatalog, type PublicSource } from "./format.ts";
import { connectorDirectory, enterpriseSource } from "./host.ts";
import { ManagedApps } from "./managed-apps.ts";
import {
  createUnknownAppFixture,
  UNKNOWN_TEST_APP_ID,
  UNKNOWN_TEST_MCP_ID,
  UNKNOWN_TEST_ORIGINS,
} from "./testing/unknown-app-fixture.ts";

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

async function routeCall<T = unknown>(apps: ManagedApps, body?: object, expected = 200): Promise<T> {
  const url = new URL("http://127.0.0.1/api/managed-apps");
  const req = new IncomingMessage(new Socket());
  Object.defineProperty(req.socket, "remoteAddress", { value: "127.0.0.1" });
  req.headers = { host: url.host, "content-type": "application/json" };
  const res = new ServerResponse(req);
  let code = 0;
  let data: unknown;
  await apps.route({
    req, res, url, method: body ? "POST" : "GET", path: url.pathname,
    auth: { kind: "loopback", scopes: ["admin"] },
    readBody: async () => body,
    json: (_, status, value) => { code = status; data = value; },
  });
  expect(code, JSON.stringify(data)).toBe(expected);
  return data as T;
}

function setupEnterpriseHost() {
  const fx = createUnknownAppFixture("enterprise");
  roots.push(fx.root);
  const dataDir = mkdtempSync(join(tmpdir(), "rel028-r4-"));
  roots.push(dataDir);
  const configPath = join(dataDir, "enterprise.json");
  writeFileSync(configPath, JSON.stringify({
    keyId: fx.source.keyId,
    publicKey: fx.publicKey.export({ format: "pem", type: "spki" }),
    base: fx.source.base,
  }));
  vi.stubEnv("AI_BOT_DESKTOP_PARENT", undefined);
  vi.stubEnv("AI_BOT_PUBLIC_CONNECTOR_SOURCE", undefined);
  vi.stubEnv("AI_BOT_ENTERPRISE_CONNECTOR_CONFIG", configPath);
  vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", UNKNOWN_TEST_ORIGINS.join(","));

  fx.stage({ version: "1.0.0", changes: "Init" });
  const source = enterpriseSource("0.3.0", configPath)!;
  const hostDir = connectorDirectory(dataDir, source.keyId);
  return { fx, dataDir, hostDir, source, configPath };
}

describe("REL028 P1 Round-4 Sequential Review Regressions (4 Findings)", () => {
  it("R4 #1: blocks Day-21 renewal when remote has same-seq divergence (newer version/revocation), refuses all-404 auto-publish, and enforces persisted verifyRemote across 503 retries", async () => {
    const root = mkdtempSync(join(tmpdir(), "rel028-r4-renew-"));
    roots.push(root);
    const localDir = join(root, "local");
    const remoteDir = join(root, "remote");
    mkdirSync(localDir, { recursive: true });
    mkdirSync(remoteDir, { recursive: true });
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const keyId = "ent-r4-renew";
    const origin = "https://travel.acme.invalid";
    const files = ["connectors.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"];
    const DAY = 86_400_000;

    const buildSeq = (dir: string, version: string, revoke: string[] = []) => {
      const leg = stageCatalog({
        output: dir, source: "enterprise", key: privateKey, keyId, revoke,
        packages: existsSync(join(dir, "connectors.json"))
          ? []
          : [{
              changes: "Init",
              files: {
                "manifest.json": { id: "welink", version: "1.0.0", minHost: "0.2.4", source: "enterprise", platform: "win32-x64", api: 1, entry: "connector.json", ...profile("welink") },
                "connector.json": { service: "welink", transport: "native" },
                "adapter.js": "(_, input) => input",
              },
            }],
      });
      const mcpPkg: DynamicPackage = {
        id: UNKNOWN_TEST_MCP_ID, version, type: "mcp",
        description: `MCP ${version}`,
        config: { url: `${origin}/mcp`, tools: [{ name: "search_trips", description: "Search" }] },
        capabilities: [{ id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] }],
      };
      stageAppsV4({
        output: dir, key: privateKey, legacy: leg, allowAnyOrigin: true, revoke,
        apps: [
          { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
          { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel", category: "company",
            connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: version, pkg: mcpPkg }] },
        ],
      });
      return leg;
    };

    // Both local and remote start at seq 1 (1.0.0), then diverge at seq 2:
    // Local seq 2 has 1.0.1 (0 revocations), Remote seq 2 has 1.0.2 (1 revocation of 1.0.0)!
    buildSeq(localDir, "1.0.0");
    const localSeq2 = buildSeq(localDir, "1.0.1");
    buildSeq(remoteDir, "1.0.0");
    const trust: PublicSource = { kind: "enterprise", keyId, key: publicKey, base: "file:///local/", platform: "win32-x64", hostVersion: "0.3.0" };
    const sha100 = readPair({ apps: readFileSync(join(remoteDir, "applications-v4.json"), "utf8"), catalog: readFileSync(join(remoteDir, "connectors-v4.json"), "utf8") }, trust)
      .entries.get(UNKNOWN_TEST_MCP_ID)!.sha256;
    buildSeq(remoteDir, "1.0.2", [sha100]);

    const remoteMap = new Map(files.map(f => [f, readFileSync(join(remoteDir, f))]));
    let publishCalls = 0;
    const alerts: RenewalAlert[] = [];

    // 1a: Day 21 (renewal due!) -> MUST detect pre-renewal seq 2 conflict BEFORE signing seq 3, MUST NOT modify local or publish!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId, directory: localDir, key: privateKey,
      now: localSeq2.issuedAt + 21 * DAY,
      publish: async () => { publishCalls++; },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return new Response(new Uint8Array(remoteMap.get(name)!), { status: 200 });
        },
      },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/conflict|different|overwrite|ahead|revoked/i);
    expect(publishCalls).toBe(0);
    // Local MUST STILL be at seq 2 (not bumped to seq 3!)
    expect(verifyCatalog(JSON.parse(readFileSync(join(localDir, "connectors.json"), "utf8")), trust).sequence).toBe(2);

    // 1b: Remote returns ALL 404 -> default maintenance mode MUST REFUSE auto-publishing!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId, directory: localDir, key: privateKey,
      now: localSeq2.issuedAt + 2 * DAY,
      publish: async () => { publishCalls++; },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async () => new Response("Not Found", { status: 404 }),
      },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/404|empty|initial/i);
    expect(publishCalls).toBe(0);

    // 1c: Sync remote to local seq 2 -> Day 21 renewal blocked by HTTP 503 during publish ->
    //     Retry WITHOUT verifyRemote MUST REFUSE to publish or mark completed!
    const syncedRemote = new Map(files.map(f => [f, readFileSync(join(localDir, f))]));
    let return503 = false;
    let calls503 = 0;
    const stateFile = join(root, "r4-state.json");
    // Pre-renewal check passes (remote == local seq 2), then flip to 503 right before publish!
    let fetchCount = 0;
    await expect(runCatalogRenewal({
      source: "enterprise", keyId, directory: localDir, key: privateKey, stateFile,
      now: localSeq2.issuedAt + 21 * DAY,
      publish: async () => { calls503++; },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          fetchCount++;
          if (fetchCount > files.length || return503) return new Response("Unavailable", { status: 503 });
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return new Response(new Uint8Array(syncedRemote.get(name)!), { status: 200 });
        },
      },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/503|transient/i);
    expect(calls503).toBe(0);
    expect(JSON.parse(readFileSync(stateFile, "utf8")).phase).toBe("pending-publish");

    // Retry omitting verifyRemote -> MUST REFUSE to publish & keep pending-publish (NEVER mark completed!)
    return503 = true;
    await expect(runCatalogRenewal({
      source: "enterprise", keyId, directory: localDir, key: privateKey, stateFile,
      now: localSeq2.issuedAt + 21 * DAY + 60_000,
      publish: async () => { calls503++; },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/verifyRemote|verify-base|remote/i);
    expect(calls503).toBe(0);
    expect(JSON.parse(readFileSync(stateFile, "utf8")).phase).toBe("pending-publish");

    // 1d: Next-day retry WITH verifyRemote restored -> publishes seq 3 cleanly & verifies readback!
    return503 = false;
    fetchCount = 0;
    const recovered = await runCatalogRenewal({
      source: "enterprise", keyId, directory: localDir, key: privateKey, stateFile,
      now: localSeq2.issuedAt + 22 * DAY,
      publish: async staged => {
        calls503++;
        for (const [k, v] of staged) syncedRemote.set(k, Buffer.from(v, "utf8"));
      },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return new Response(new Uint8Array(syncedRemote.get(name)!), { status: 200 });
        },
      },
      onAlert: a => { alerts.push(a); },
    });
    expect(calls503).toBe(1);
    expect(recovered).toMatchObject({ status: "resumed-publish", phase: "completed", remoteVerified: true, nextSequence: 3 });

    // 1e: Explicit allowInitialPublish=true permits first-time deployment to an empty (all-404) remote
    const emptyRemote = new Map<string, Buffer>();
    const initialDeploy = await runCatalogRenewal({
      source: "enterprise", keyId, directory: localDir, key: privateKey,
      stateFile: join(root, "r4-initial-state.json"),
      now: localSeq2.issuedAt + 22 * DAY + 60_000,
      allowInitialPublish: true,
      publish: async staged => { for (const [k, v] of staged) emptyRemote.set(k, Buffer.from(v, "utf8")); },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return emptyRemote.has(name)
            ? new Response(new Uint8Array(emptyRemote.get(name)!), { status: 200 })
            : new Response("Not Found", { status: 404 });
        },
      },
    });
    expect(initialDeploy).toMatchObject({ phase: "completed", remoteVerified: true, nextSequence: 3 });
  });

  it("R4 #2: MCP empty-account reconnect via /api/managed-apps preserves bound Alice instance, Vault readOnly, and explicit capability denials; rejects empty reconnect when expired", async () => {
    const { dataDir, hostDir, source } = setupEnterpriseHost();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, AbortSignal.timeout(5000));
    const digest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;

    const bot: AppBot = { id: "bot-mcp-ro", name: "McpRoBot", profile: "bot:bot-mcp-ro" };
    const alice = host.createInstance(UNKNOWN_TEST_MCP_ID, {
      accountIdentity: "Alice",
      vaultCredentialId: "vault-mcp-alice",
      readOnly: true,
    });
    // Explicitly deny travel.search as well as travel.book
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, digest, bot, {
      instanceId: alice.instanceId,
      capabilities: { "travel.search": false, "travel.book": false },
    });

    const managed = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    // 2a: Reconnect via /api/managed-apps with empty account (as current MCP UI sends!)
    await routeCall(managed, { action: "authorize", key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, digest, bot: bot.id, account: "" });

    const reloaded = new AppHost(hostDir, source);
    const grantAfter = reloaded.getBotGrant(bot.id, UNKNOWN_TEST_MCP_ID)!;
    expect(grantAfter.instanceId).toBe(alice.instanceId);
    const instAfter = reloaded.listInstances(UNKNOWN_TEST_MCP_ID).find(i => i.instanceId === alice.instanceId)!;
    expect(instAfter.accountIdentity).toBe("Alice");
    expect(instAfter.vaultCredentialId).toBe("vault-mcp-alice");
    expect(instAfter.readOnly).toBe(true);
    // Explicit denial of travel.search MUST NOT be overwritten to true!
    expect(grantAfter.capabilities["travel.search"]).toBe(false);
    const abort = new AbortController();
    expect(await managed.invoke({}, {
      bot, valid: () => !abort.signal.aborted, signal: abort.signal,
      notify: vi.fn(), takeover: vi.fn(), browser: vi.fn(),
    })).toEqual([]);

    // 2b: Alice expires -> empty-account reconnect MUST fail (HTTP 409) instead of silently creating default instance!
    reloaded.setInstanceStatus(alice.instanceId, "expired");
    const managed2 = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    await routeCall(managed2, { action: "authorize", key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, digest, bot: bot.id, account: "" }, 409);
    const afterExpiredAttempt = new AppHost(hostDir, source);
    expect(afterExpiredAttempt.getBotGrant(bot.id, UNKNOWN_TEST_MCP_ID)?.instanceId).toBe(alice.instanceId);
    expect(afterExpiredAttempt.listInstances(UNKNOWN_TEST_MCP_ID)).toHaveLength(1);

    // 2c: Explicit same-account re-login ("Alice") reactivates bound instance while preserving Vault readOnly and capability choices,
    //     and enabling travel.search exposes ONLY search_trips (never create_booking)!
    await routeCall(managed2, { action: "authorize", key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, digest, bot: bot.id, account: "Alice" });
    await routeCall(managed2, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      digest,
      bot: bot.id,
      capabilities: { "travel.search": true, "travel.book": true },
    });
    const afterRelogin = new AppHost(hostDir, source);
    const reloginInst = afterRelogin.listInstances(UNKNOWN_TEST_MCP_ID).find(i => i.instanceId === alice.instanceId)!;
    expect(reloginInst).toMatchObject({ status: "valid", vaultCredentialId: "vault-mcp-alice", readOnly: true });
    expect(afterRelogin.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.search", bot).available).toBe(true);
    expect(afterRelogin.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.book", bot).available).toBe(false);
    const managed3 = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    const discovered = await managed3.invoke({}, {
      bot, valid: () => !abort.signal.aborted, signal: abort.signal,
      notify: vi.fn(), takeover: vi.fn(), browser: vi.fn(),
    }) as unknown as Array<{ key: string; tools: Array<{ name: string }> }>;
    expect(discovered[0]?.tools.map(t => t.name)).toEqual(["search_trips"]);
    await expect(managed3.invoke({ key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, tool: "create_booking", input: {} }, {
      bot, valid: () => !abort.signal.aborted, signal: abort.signal,
      notify: vi.fn(), takeover: vi.fn(), browser: vi.fn(),
    })).rejects.toThrow(/Unauthorized/i);
  });

  it("R4 #3: official stagePublicRelease handles revoke-only V4 sha256 AND subsequent github-only update without resurrecting V3 0.9.0 into V4", async () => {
    const root = mkdtempSync(join(tmpdir(), "rel028-r4-pub-revoke-"));
    roots.push(root);
    const appsRoot = join(root, "apps");
    const output = join(root, "dist");
    mkdirSync(appsRoot, { recursive: true });
    mkdirSync(output, { recursive: true });
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const keyId = "pub-r4-test";
    const origin = "https://travel.acme.invalid";
    vi.stubEnv("AI_BOT_PUBLIC_APP_ORIGINS", origin);

    // Copy real github public connector into isolated appsRoot + add acme-travel dynamic MCP
    cpSync(join(applicationRoot, "github"), join(appsRoot, "github"), { recursive: true });
    const travelMcpDir = join(appsRoot, UNKNOWN_TEST_APP_ID, "connectors", "mcp");
    mkdirSync(travelMcpDir, { recursive: true });
    writeFileSync(join(appsRoot, UNKNOWN_TEST_APP_ID, "app.json"), JSON.stringify({
      id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Public Travel", category: "company",
      connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp" }],
    }));

    const writeTravelPkg = (pkg: Record<string, unknown>) => {
      writeFileSync(join(travelMcpDir, "package.json"), JSON.stringify(pkg));
    };

    // Step 1: Publish V3-compatible 0.9.0 + github
    writeTravelPkg({
      id: UNKNOWN_TEST_MCP_ID, version: "0.9.0", minHost: "0.3.0", changes: "Init 0.9.0", type: "mcp",
      config: { url: `${origin}/mcp`, tools: [{ name: "search_trips", description: "Search" }] },
    });
    stagePublicRelease({ output, key: privateKey, keyId, root: appsRoot, allowPartialInitial: true });

    // Step 2: Upgrade acme-travel-mcp to V4-only 1.0.0
    writeTravelPkg({
      id: UNKNOWN_TEST_MCP_ID, version: "1.0.0", minHost: "0.3.0", changes: "V4 1.0.0", type: "mcp",
      description: "V4 Travel MCP",
      config: { url: `${origin}/mcp`, tools: [{ name: "search_trips", description: "Search" }] },
      capabilities: [{ id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] }],
    });
    stagePublicRelease({ output, key: privateKey, keyId, root: appsRoot, selected: [UNKNOWN_TEST_MCP_ID], allowPartialInitial: true });

    const trust: PublicSource = {
      kind: "public", keyId, key: publicKey, base: "https://pub-r4.invalid/dist/", platform: "win32-x64", hostVersion: "0.3.0",
    };
    const v4Before = readPair({ apps: readFileSync(join(output, "applications-v4.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v4.json"), "utf8") }, trust);
    const v4Sha100 = v4Before.entries.get(UNKNOWN_TEST_MCP_ID)!.sha256;

    // Spin up BOTH a V4 client (sees 1.0.0) and a V3-only client (installs & authorizes 0.9.0)
    const v4HostDir = mkdtempSync(join(tmpdir(), "rel028-r4-v4host-"));
    const v3HostDir = mkdtempSync(join(tmpdir(), "rel028-r4-v3host-"));
    roots.push(v4HostDir, v3HostDir);
    vi.stubEnv("NO_PROXY", "*");
    let hideV4 = false;
    vi.stubGlobal("fetch", async (url: URL) => {
      const rel = url.pathname.replace(/^\/dist\//, "");
      if (hideV4 && rel.includes("-v4.json")) return new Response("Not Found", { status: 404 });
      const target = join(output, rel);
      if (!existsSync(target)) return new Response("Not Found", { status: 404 });
      return new Response(new Uint8Array(readFileSync(target)));
    });

    const v4Host = new AppHost(v4HostDir, trust);
    await v4Host.refresh(true);
    expect(v4Host.getCatalogVersion()).toBe(4);
    hideV4 = true;
    const v3Host = new AppHost(v3HostDir, trust);
    await v3Host.refresh(true);
    expect(v3Host.getCatalogVersion()).toBe(3);
    await v3Host.install(UNKNOWN_TEST_MCP_ID, v3Host.prepare(UNKNOWN_TEST_MCP_ID).token, AbortSignal.timeout(5000));
    const botV3: AppBot = { id: "bot-v3", profile: "bot:bot-v3" };
    v3Host.manage(UNKNOWN_TEST_MCP_ID, v3Host.list().flatMap(a => a.sources)[0]!.digest!, "authorize", botV3);
    hideV4 = false;

    // Step 3: Revoke ONLY V4 1.0.0 sha256 WITHOUT passing connector IDs -> MUST succeed!
    stagePublicRelease({ output, key: privateKey, keyId, root: appsRoot, revoke: [v4Sha100], allowPartialInitial: true });
    const v4AfterRevoke = readPair({ apps: readFileSync(join(output, "applications-v4.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v4.json"), "utf8") }, trust);
    const v3AfterRevoke = readPair({ apps: readFileSync(join(output, "applications.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v3.json"), "utf8") }, trust);
    expect(v4AfterRevoke.entries.has(UNKNOWN_TEST_MCP_ID)).toBe(false);
    expect(v3AfterRevoke.entries.get(UNKNOWN_TEST_MCP_ID)?.version).toBe("0.9.0");

    // Step 4: Subsequently update ONLY github -> MUST NOT resurrect 0.9.0 into V4!
    const ghPkgPath = join(appsRoot, "github", "connectors", "mcp", "package.json");
    const ghPkg = JSON.parse(readFileSync(ghPkgPath, "utf8"));
    ghPkg.files["manifest.json"].version = "9.9.9";
    ghPkg.changes = "Bump github";
    writeFileSync(ghPkgPath, JSON.stringify(ghPkg));
    stagePublicRelease({ output, key: privateKey, keyId, root: appsRoot, selected: ["github"], allowPartialInitial: true });

    const v4AfterGithub = readPair({ apps: readFileSync(join(output, "applications-v4.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v4.json"), "utf8") }, trust);
    const v3AfterGithub = readPair({ apps: readFileSync(join(output, "applications.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v3.json"), "utf8") }, trust);
    expect(v4AfterGithub.entries.has(UNKNOWN_TEST_MCP_ID)).toBe(false);
    expect(v3AfterGithub.entries.get(UNKNOWN_TEST_MCP_ID)?.version).toBe("0.9.0");

    // V4 host (which already saw 1.0.0) refreshes cleanly with ZERO "Immutable version" error!
    await v4Host.refresh(true);
    // V3 host refreshes cleanly and keeps 0.9.0 enabled + authorized!
    hideV4 = true;
    await v3Host.refresh(true);
    expect(v3Host.active(botV3)).toHaveLength(1);

    // Step 5: Attempting to publish a downgraded 0.9.5 (below revoked V4 1.0.0) MUST be rejected,
    //         while publishing a fixed 1.0.1 succeeds for V4 AND keeps 0.9.0 intact for V3!
    hideV4 = false;
    writeTravelPkg({
      id: UNKNOWN_TEST_MCP_ID, version: "0.9.5", minHost: "0.3.0", changes: "Downgrade attempt", type: "mcp",
      description: "Downgrade",
      config: { url: `${origin}/mcp`, tools: [{ name: "search_trips", description: "Search" }] },
      capabilities: [{ id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] }],
    });
    expect(() => stagePublicRelease({ output, key: privateKey, keyId, root: appsRoot, selected: [UNKNOWN_TEST_MCP_ID], allowPartialInitial: true }))
      .toThrow(/Immutable application version/i);

    writeTravelPkg({
      id: UNKNOWN_TEST_MCP_ID, version: "1.0.1", minHost: "0.3.0", changes: "Fixed V4 1.0.1", type: "mcp",
      description: "Fixed V4 1.0.1",
      config: { url: `${origin}/mcp`, tools: [{ name: "search_trips", description: "Search" }] },
      capabilities: [{ id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] }],
    });
    stagePublicRelease({ output, key: privateKey, keyId, root: appsRoot, selected: [UNKNOWN_TEST_MCP_ID], allowPartialInitial: true });
    await v4Host.refresh(true);
    expect(v4Host.list().flatMap(a => a.sources).find(s => s.key === `public:${UNKNOWN_TEST_MCP_ID}`)?.available).toBe("1.0.1");
    hideV4 = true;
    await v3Host.refresh(true);
    expect(v3Host.active(botV3)).toHaveLength(1);
  });

  it("R4 #4: /api/managed-apps supports partial confirmation of newly added read capabilities without auto-granting unconfirmed siblings", async () => {
    const { fx, dataDir, hostDir, source } = setupEnterpriseHost();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    const signal = AbortSignal.timeout(5000);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const d100 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    const bot: AppBot = { id: "bot-api-partial", name: "PartialApiBot", profile: "bot:bot-api-partial" };
    host.manage(UNKNOWN_TEST_MCP_ID, d100, "authorize", bot);

    // Upgrade connector adding TWO brand-new READ capabilities: travel.invoice and travel.budget
    const leg2 = stageCatalog({ output: fx.output, source: "enterprise", key: fx.privateKey, keyId: source.keyId, packages: [] });
    const upgradedMcp: DynamicPackage = {
      id: UNKNOWN_TEST_MCP_ID, version: "1.1.0", type: "mcp",
      description: "Travel MCP with invoice + budget",
      config: {
        url: "https://travel.acme.invalid/mcp",
        tools: [
          { name: "search_trips", description: "Search trips" },
          { name: "create_booking", description: "Create booking" },
          { name: "query_invoice", description: "Query invoices" },
          { name: "query_budget", description: "Query department budget" },
        ],
      },
      capabilities: [
        { id: "travel.search", name: "查询差旅记录", description: "查询", operation: "read", confirmation: "inherit", tools: ["search_trips"] },
        { id: "travel.book", name: "创建差旅预订草稿", description: "预订", operation: "write", confirmation: "required", tools: ["create_booking"] },
        { id: "travel.invoice", name: "查询发票", description: "查询发票", operation: "read", confirmation: "inherit", tools: ["query_invoice"] },
        { id: "travel.budget", name: "查询预算", description: "查询预算", operation: "read", confirmation: "inherit", tools: ["query_budget"] },
      ],
    };
    const apps2: StageV4AppInput[] = [
      { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
      { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel", category: "company",
        connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "Add invoice + budget", pkg: upgradedMcp }] },
    ];
    stageAppsV4({ output: fx.output, key: fx.privateKey, legacy: leg2, allowAnyOrigin: true, apps: apps2 });
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const d110 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    expect(host.pendingNewCapabilities(bot.id, UNKNOWN_TEST_MCP_ID).map(c => c.id).sort()).toEqual(["travel.budget", "travel.invoice"]);

    const boundInstanceId = host.getBotGrant(bot.id, UNKNOWN_TEST_MCP_ID)!.instanceId;
    const managed = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    // Confirm ONLY travel.invoice via /api/managed-apps (NOT travel.budget!)
    await routeCall(managed, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      digest: d110,
      bot: bot.id,
      instanceId: boundInstanceId,
      confirmedCapabilityIds: ["travel.invoice"],
    });

    const reloaded = new AppHost(hostDir, source);
    expect(reloaded.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.invoice", bot).available).toBe(true);
    expect(reloaded.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.budget", bot).authorized).toBe(false);
    expect(reloaded.pendingNewCapabilities(bot.id, UNKNOWN_TEST_MCP_ID).map(c => c.id)).toEqual(["travel.budget"]);

    // Attempting to enable travel.budget via explicit capabilities map WITHOUT confirming it -> HTTP 409!
    await routeCall(managed, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      digest: d110,
      bot: bot.id,
      instanceId: boundInstanceId,
      capabilities: { "travel.budget": true },
    }, 409);

    // Explicit capabilities + confirmedCapabilityIds -> HTTP 200 and enables travel.budget!
    await routeCall(managed, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      digest: d110,
      bot: bot.id,
      instanceId: boundInstanceId,
      capabilities: { "travel.budget": true },
      confirmedCapabilityIds: ["travel.budget"],
    });
    expect(new AppHost(hostDir, source).evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.budget", bot).available).toBe(true);
  });
});
