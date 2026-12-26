import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stageAppsV4, type StageV4AppInput } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { createScriptPublisher, runCatalogRenewal, type RenewalAlert } from "../../scripts/release/connector-catalog-renew.ts";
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

function setupUnknownEnterpriseHost() {
  const fx = createUnknownAppFixture("enterprise");
  roots.push(fx.root);
  const dataDir = mkdtempSync(join(tmpdir(), "rel028-r2-"));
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

describe("REL028 P1 Round-2 Review Regressions (5 Findings)", () => {
  it("R2 #1: keeps bound account locked when expired — setBotCapabilities MUST NOT auto-switch to default account or inherit grants", async () => {
    const { hostDir, source } = setupUnknownEnterpriseHost();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, AbortSignal.timeout(5000));
    const digest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;

    const botDev: AppBot = { id: "bot-dev", name: "研发助手", profile: "bot:bot-dev" };
    const alice = host.createInstance(UNKNOWN_TEST_MCP_ID, { accountIdentity: "alice", accountLabel: "Alice" });
    const bob = host.createInstance(UNKNOWN_TEST_MCP_ID, { accountIdentity: "bob", accountLabel: "Bob" });
    host.setDefaultInstance(UNKNOWN_TEST_MCP_ID, bob.instanceId);

    // Bind bot-dev to Alice with both search & book
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, digest, botDev, {
      instanceId: alice.instanceId,
      capabilities: { "travel.search": true, "travel.book": true },
    });
    expect(host.getBotGrant(botDev.id, UNKNOWN_TEST_MCP_ID)?.instanceId).toBe(alice.instanceId);

    // Alice expires!
    host.setInstanceStatus(alice.instanceId, "expired");
    expect(host.active(botDev)).toEqual([]);

    // Editing capabilities without explicit account switch MUST THROW and keep Alice bound (NEVER switch to default Bob!)
    expect(() => host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, digest, botDev, {
      capabilities: { "travel.search": true },
    })).toThrow(/expired|rebind|sign in/i);

    const grantAfter = host.getBotGrant(botDev.id, UNKNOWN_TEST_MCP_ID)!;
    expect(grantAfter.instanceId).toBe(alice.instanceId);
    expect(host.active(botDev)).toEqual([]);

    // Passing Bob's instanceId without explicit switch confirmation MUST ALSO be rejected
    expect(() => host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, digest, botDev, {
      instanceId: bob.instanceId,
      capabilities: { "travel.search": true },
    })).toThrow(/switch|confirm/i);
    expect(host.getBotGrant(botDev.id, UNKNOWN_TEST_MCP_ID)?.instanceId).toBe(alice.instanceId);

    // Explicit switchBotInstance works cleanly once user confirms switching to valid Bob
    const switched = host.switchBotInstance(UNKNOWN_TEST_MCP_ID, botDev.id, bob.instanceId);
    expect(switched.instanceId).toBe(bob.instanceId);
    expect(host.active(botDev)).toHaveLength(1);
  });

  it("R2 #2: unifies manage('authorize') with expanded-capability confirmation AND restores connected state after disconnect", async () => {
    const { fx, hostDir, source } = setupUnknownEnterpriseHost();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    const signal = AbortSignal.timeout(5000);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const d100 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;

    const bot: AppBot = { id: "bot-dev", name: "研发助手", profile: "bot:bot-dev" };
    host.manage(UNKNOWN_TEST_MCP_ID, d100, "authorize", bot);
    expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.search", bot).available).toBe(true);

    // Upgrade to v1.1.0 expanding travel.search with export_all_trips
    fx.stage({ version: "1.1.0", expandSearchTools: true, changes: "Expand search with export_all_trips" });
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const d110 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;

    expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.search", bot).authorized).toBe(false);
    expect(host.pendingNewCapabilities(bot.id, UNKNOWN_TEST_MCP_ID).map(c => c.id)).toContain("travel.search");

    // Legacy manage("authorize") WITHOUT explicit confirmation MUST REJECT and preserve pendingNewCapabilities!
    expect(() => host.manage(UNKNOWN_TEST_MCP_ID, d110, "authorize", bot)).toThrow(/explicit confirmation/i);
    expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.search", bot).authorized).toBe(false);
    expect(host.pendingNewCapabilities(bot.id, UNKNOWN_TEST_MCP_ID).map(c => c.id)).toContain("travel.search");

    // Explicit confirmNew: true with matching instanceId succeeds through manage("authorize") too
    const boundId = host.getBotGrant(bot.id, UNKNOWN_TEST_MCP_ID)!.instanceId;
    host.manage(UNKNOWN_TEST_MCP_ID, d110, "authorize", bot, "", false, true, boundId);
    expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.search", bot).available).toBe(true);

    // Global disconnect -> re-authorizing via setBotCapabilities() MUST restore connected=true (never authorized=true, connected=false!)
    host.manage(UNKNOWN_TEST_MCP_ID, d110, "disconnect");
    expect(host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)?.connectionState).toBe("disconnected");
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d110, bot, {
      capabilities: { "travel.search": true, "travel.book": false },
    });
    expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.search", bot)).toMatchObject({
      connected: true,
      authorized: true,
      available: true,
    });
    expect(host.active(bot)).toHaveLength(1);
  });

  it("R2 #3: enforces unified CapabilityAvailability (runtimeDependencies Fail-Closed) across active(), ManagedApps discovery, and invocation", async () => {
    const root = mkdtempSync(join(tmpdir(), "rel028-r2-dep-"));
    roots.push(root);
    const output = join(root, "dist");
    const dataDir = join(root, "data");
    mkdirSync(output, { recursive: true });
    mkdirSync(dataDir, { recursive: true });
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const keyId = "ent-dep-test";
    const origin = "https://travel.acme.invalid";

    const legacy = stageCatalog({
      output, source: "enterprise", key: privateKey, keyId,
      packages: [{
        changes: "Init",
        files: {
          "manifest.json": { id: "welink", version: "1.0.0", minHost: "0.2.4", source: "enterprise", platform: "win32-x64", api: 1, entry: "connector.json", ...profile("welink") },
          "connector.json": { service: "welink", transport: "native" },
          "adapter.js": "(_, input) => input",
        },
      }],
    });

    // Connector with one normal capability and one capability requiring an unknown runtimeDependency
    const depMcp: DynamicPackage = {
      id: UNKNOWN_TEST_MCP_ID,
      version: "1.0.0",
      type: "mcp",
      description: "MCP with runtime dependency",
      config: {
        url: `${origin}/mcp`,
        tools: [
          { name: "search_trips", description: "Search trips" },
          { name: "sync_quantum", description: "Needs unknown runtime" },
        ],
      },
      capabilities: [
        { id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] },
        { id: "travel.quantum", name: "Quantum", description: "Needs unknown dep", operation: "read", confirmation: "inherit", tools: ["sync_quantum"], runtimeDependencies: ["unrecognized-runtime-xyz"] },
      ],
    };
    stageAppsV4({
      output, key: privateKey, legacy, allowAnyOrigin: true,
      apps: [
        { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
        { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel", category: "company",
          connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "Init", pkg: depMcp }] },
      ],
    });

    const configPath = join(dataDir, "enterprise.json");
    writeFileSync(configPath, JSON.stringify({ keyId, publicKey: publicKey.export({ format: "pem", type: "spki" }), base: "file:///" + output.replaceAll("\\", "/") + "/" }));
    vi.stubEnv("AI_BOT_DESKTOP_PARENT", undefined);
    vi.stubEnv("AI_BOT_PUBLIC_CONNECTOR_SOURCE", undefined);
    vi.stubEnv("AI_BOT_ENTERPRISE_CONNECTOR_CONFIG", configPath);
    vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", origin);

    const source = enterpriseSource("0.3.0", configPath)!;
    const hostDir = connectorDirectory(dataDir, source.keyId);
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, AbortSignal.timeout(5000));
    const digest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    const bot: AppBot = { id: "bot-dep", name: "DepBot", profile: "bot:bot-dep" };

    // Authorize BOTH capabilities — travel.quantum has an unrecognized runtimeDependency -> MUST be Fail-Closed!
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, digest, bot, {
      capabilities: { "travel.search": true, "travel.quantum": true },
    });
    expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.quantum", bot)).toMatchObject({
      authorized: true,
      dependenciesReady: false,
      available: false,
    });

    const managed = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    const notifySpy = vi.fn();
    const abort = new AbortController();
    const turn = {
      bot, valid: () => !abort.signal.aborted, signal: abort.signal,
      notify: notifySpy, takeover: vi.fn(), browser: vi.fn(),
    };

    // Discovery MUST NOT include sync_quantum!
    const discovered = await managed.invoke({}, turn) as unknown as Array<{ key: string; tools: Array<{ name: string }> }>;
    expect(discovered).toHaveLength(1);
    expect(discovered[0]!.tools.map(t => t.name)).toEqual(["search_trips"]);

    // Invoking sync_quantum MUST FAIL BEFORE approval!
    await expect(managed.invoke({ key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, tool: "sync_quantum", input: {} }, turn)).rejects.toThrow();
    expect(notifySpy).not.toHaveBeenCalled();

    // Dynamic dependency drop DURING approval window MUST fail post-approval re-check and NEVER call fetch!
    let depOnline = true;
    const fetchSpy = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal("fetch", fetchSpy);
    const managedDynamic = new ManagedApps(dataDir, "0.3.0", () => [bot], {
      checkDependency: dep => (dep === "unrecognized-runtime-xyz" ? { ok: depOnline } : undefined),
    });
    const pendingAttempt = managedDynamic.invoke({ key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, tool: "sync_quantum", input: {} }, turn);
    const { IncomingMessage, ServerResponse } = await import("node:http");
    const { Socket } = await import("node:net");
    const callRoute = async (body?: object) => {
      const url = new URL("http://127.0.0.1/api/managed-apps");
      const req = new IncomingMessage(new Socket());
      Object.defineProperty(req.socket, "remoteAddress", { value: "127.0.0.1" });
      req.headers = { host: url.host, "content-type": "application/json" };
      const res = new ServerResponse(req);
      let data: unknown;
      await managedDynamic.route({
        req, res, url, method: body ? "POST" : "GET", path: url.pathname,
        auth: { kind: "loopback", scopes: ["admin"] }, readBody: async () => body, json: (_, _s, v) => { data = v; },
      });
      return data as { apps: Array<{ sources: Array<{ key: string; pending?: { token: string } }> }> };
    };
    const token = (await callRoute()).apps.flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)?.pending?.token;
    expect(token).toBeTruthy();
    // Dependency goes offline BEFORE owner clicks approve -> approval MUST reject execution!
    depOnline = false;
    await callRoute({ action: "answer", key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, token, approve: true });
    await expect(pendingAttempt).rejects.toThrow();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("R2 #4: retains V3 dynamic connector and original app mapping when a legacy native connector is added to the same V4 mixed app", async () => {
    const root = mkdtempSync(join(tmpdir(), "rel028-r2-mixed-v3-"));
    roots.push(root);
    const output = join(root, "dist");
    mkdirSync(output, { recursive: true });
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const keyId = "ent-mixed-v3";
    const origin = "https://travel.acme.invalid";
    vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", origin);

    // Phase 1: Pure-dynamic acme-travel (v1.0.0) + separate legacy welink
    const leg1 = stageCatalog({
      output, source: "enterprise", key: privateKey, keyId,
      packages: [{
        changes: "Init",
        files: {
          "manifest.json": { id: "welink", version: "1.0.0", minHost: "0.2.4", source: "enterprise", platform: "win32-x64", api: 1, entry: "connector.json", ...profile("welink") },
          "connector.json": { service: "welink", transport: "native" },
          "adapter.js": "(_, input) => input",
        },
      }],
    });
    const v100Mcp: DynamicPackage = {
      id: UNKNOWN_TEST_MCP_ID, version: "1.0.0", type: "mcp",
      config: { url: `${origin}/mcp`, tools: [{ name: "search_trips", description: "Search" }] },
    };
    stageAppsV4({
      output, key: privateKey, legacy: leg1, allowAnyOrigin: true,
      apps: [
        { id: "welink", name: "WeLink", description: "WeLink", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
        { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel", category: "company",
          connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "Init", pkg: v100Mcp }] },
      ],
    });

    // V3-only host installs & authorizes acme-travel-mcp under app acme-travel
    const v3HostDir = mkdtempSync(join(tmpdir(), "rel028-r2-v3host-"));
    roots.push(v3HostDir);
    const v3Source: PublicSource = {
      kind: "enterprise", keyId, key: publicKey, base: "https://v3-mixed.invalid/dist/", platform: "win32-x64", hostVersion: "0.3.0",
      company: async () => true,
    };
    vi.stubEnv("NO_PROXY", "*");
    vi.stubGlobal("fetch", async (url: URL) => {
      const rel = url.pathname.replace(/^\/dist\//, "");
      if (rel.includes("-v4.json")) return new Response("Not Found", { status: 404 });
      const target = join(output, rel);
      if (!existsSync(target)) return new Response("Not Found", { status: 404 });
      return new Response(new Uint8Array(readFileSync(target)));
    });
    const v3Host = new AppHost(v3HostDir, v3Source);
    await v3Host.refresh(true);
    await v3Host.install(UNKNOWN_TEST_MCP_ID, v3Host.prepare(UNKNOWN_TEST_MCP_ID).token, AbortSignal.timeout(5000));
    const bot: AppBot = { id: "bot-v3", profile: "bot:bot-v3" };
    const d100 = v3Host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    v3Host.manage(UNKNOWN_TEST_MCP_ID, d100, "authorize", bot);
    expect(v3Host.active(bot)).toHaveLength(1);

    // Phase 2: V4 adds native legacy connector (welink) INTO the SAME acme-travel app (mixed legacy + dynamic V4 app)!
    const leg2 = stageCatalog({ output, source: "enterprise", key: privateKey, keyId, packages: [] });
    const v110Mcp: DynamicPackage = {
      id: UNKNOWN_TEST_MCP_ID, version: "1.1.0", type: "mcp",
      description: "Acme Travel V4 MCP",
      config: { url: `${origin}/mcp`, tools: [{ name: "search_trips", description: "Search" }] },
      capabilities: [{ id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] }],
    };
    const mixedApps: StageV4AppInput[] = [
      {
        id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Mixed V4 App", category: "company",
        connectors: [
          { id: "welink", type: "cli", format: "legacy" },
          { id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "V4 mixed", pkg: v110Mcp },
        ],
      },
    ];
    stageAppsV4({ output, key: privateKey, legacy: leg2, allowAnyOrigin: true, apps: mixedApps });

    // V4 has mixed app (welink + acme-travel-mcp v1.1.0)
    const v4Parsed = readPair({ apps: readFileSync(join(output, "applications-v4.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v4.json"), "utf8") }, v3Source);
    expect(v4Parsed.apps.find(a => a.id === UNKNOWN_TEST_APP_ID)?.connectors.map(c => c.id).sort()).toEqual([UNKNOWN_TEST_MCP_ID, "welink"]);

    // V3 MUST retain acme-travel -> acme-travel-mcp v1.0.0 AND keep welink as a valid pure-legacy V3 app!
    const v3Parsed = readPair({ apps: readFileSync(join(output, "applications.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v3.json"), "utf8") }, v3Source);
    expect(v3Parsed.apps.find(a => a.id === UNKNOWN_TEST_APP_ID)?.connectors.map(c => c.id)).toEqual([UNKNOWN_TEST_MCP_ID]);
    expect(v3Parsed.entries.get(UNKNOWN_TEST_MCP_ID)?.version).toBe("1.0.0");
    expect(v3Parsed.entries.has("welink")).toBe(true);

    // V3 host refreshes -> acme-travel-mcp stays enabled AND authorization stays intact!
    await v3Host.refresh(true);
    expect(v3Host.active(bot)).toHaveLength(1);
    expect(v3Host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)?.enabled).toBe(true);
  });

  it("R2 #5: persists pending-publish / pending-readback state so retries after publish or readback failure resume without re-signing or skipping", async () => {
    const fx = createUnknownAppFixture("enterprise");
    roots.push(fx.root);
    const { legacyCatalog } = fx.stage({ version: "1.0.0", changes: "Init" });
    const DAY = 86_400_000;
    const baseNow = legacyCatalog.issuedAt;
    const alerts: RenewalAlert[] = [];

    // Mock remote storage starting with sequence 1 (old initial files)
    const seq1Files = new Map<string, string>();
    const remote = new Map<string, string>();
    for (const name of ["connectors.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"]) {
      const content = readFileSync(join(fx.output, name), "utf8");
      seq1Files.set(name, content);
      remote.set(name, content);
    }

    let publishCalls = 0;
    let shouldFailPublish = true;
    let shouldServeStaleRemote = false;

    const publishHook = async (staged: ReadonlyMap<string, string>) => {
      publishCalls++;
      if (shouldFailPublish) throw new Error("Simulated OpenX Pages push timeout");
      if (!shouldServeStaleRemote) {
        for (const [k, v] of staged) remote.set(k, v);
      }
    };
    const remoteFetch = async (input: string | URL | Request) => {
      const name = new URL(String(input)).pathname.split("/").at(-1)!;
      return new Response(remote.get(name) ?? "missing", { status: remote.has(name) ? 200 : 404 });
    };

    // Day 24: Local re-signs to sequence 2, publish FAILS -> alerts & persists pending-publish!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: baseNow + 24 * DAY,
      publish: publishHook,
      verifyRemote: { baseUrl: "https://openx.huawei.com/fixture/", fetch: remoteFetch },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/timeout/i);
    expect(publishCalls).toBe(1);
    expect(alerts.at(-1)).toMatchObject({ severity: "error", reason: "publish-failed" });
    expect(verifyCatalog(JSON.parse(readFileSync(join(fx.output, "connectors.json"), "utf8")), fx.source).sequence).toBe(2);

    // Day 25 retry (still failing publish): MUST RETRY publish (NOT skip!), and MUST NOT increment sequence past 2!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: baseNow + 25 * DAY,
      publish: publishHook,
      verifyRemote: { baseUrl: "https://openx.huawei.com/fixture/", fetch: remoteFetch },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/timeout/i);
    expect(publishCalls).toBe(2);
    expect(verifyCatalog(JSON.parse(readFileSync(join(fx.output, "connectors.json"), "utf8")), fx.source).sequence).toBe(2);

    // Day 26: publish succeeds, but remote readback still serves stale seq 1 -> transitions to pending-readback & fails with alert!
    shouldFailPublish = false;
    shouldServeStaleRemote = true;
    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: baseNow + 26 * DAY,
      publish: publishHook,
      verifyRemote: { baseUrl: "https://openx.huawei.com/fixture/", fetch: remoteFetch },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/readback/i);
    expect(publishCalls).toBe(3);
    expect(alerts.at(-1)).toMatchObject({ severity: "error", reason: "remote-readback-failed" });

    // Day 26 later: remote recovers -> retries and completes cleanly at sequence 2 with remoteVerified: true!
    shouldServeStaleRemote = false;
    const recovered = await runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: baseNow + 26 * DAY + 60_000,
      publish: publishHook,
      verifyRemote: { baseUrl: "https://openx.huawei.com/fixture/", fetch: remoteFetch },
      onAlert: a => { alerts.push(a); },
    });
    expect(recovered.remoteVerified).toBe(true);
    expect(recovered.nextSequence).toBe(2);
    expect(verifyCatalog(JSON.parse(remote.get("connectors.json")!), fx.source).sequence).toBe(2);

    // Day 27: now that publish + readback completed, subsequent check cleanly skips without republishing!
    const callsBeforeSkip = publishCalls;
    const skipped = await runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: baseNow + 27 * DAY,
      publish: publishHook,
      verifyRemote: { baseUrl: "https://openx.huawei.com/fixture/", fetch: remoteFetch },
      onAlert: a => { alerts.push(a); },
    });
    expect(skipped.status).toBe("skipped-fresh");
    expect(publishCalls).toBe(callsBeforeSkip);

    // Day 31: simulate remote rollback to genuinely behind expired seq 1 even with stateFile deleted -> checkRemoteWhenFresh heals remote!
    const stateFile = join(fx.output, ".renew-state.json");
    if (existsSync(stateFile)) rmSync(stateFile);
    for (const [name, content] of seq1Files) remote.set(name, content);
    const healed = await runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: baseNow + 31 * DAY,
      publish: publishHook,
      verifyRemote: { baseUrl: "https://openx.huawei.com/fixture/", fetch: remoteFetch },
      onAlert: a => { alerts.push(a); },
    });
    expect(healed.remoteVerified).toBe(true);
    expect(publishCalls).toBe(callsBeforeSkip + 1);

    // Automation entry hook: createScriptPublisher invokes external Node script without shell injection
    const pubMarker = join(fx.root, "publish-hook-result.json");
    const pubScript = join(fx.root, "publish-hook.mjs");
    writeFileSync(pubScript, `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(pubMarker)}, JSON.stringify({ source: process.env.AIBOT_RENEW_SOURCE, seq: process.env.AIBOT_RENEW_SEQUENCE, files: process.env.AIBOT_RENEW_FILES }));`);
    const scriptRun = await runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      stateFile: join(fx.root, "external-state.json"),
      now: baseNow + 50 * DAY,
      allowUnverifiedPublish: true,
      publish: createScriptPublisher(pubScript),
    });
    expect(scriptRun.status).toBe("renewed");
    const marker = JSON.parse(readFileSync(pubMarker, "utf8")) as { source: string; seq: string; files: string };
    expect(marker.source).toBe("enterprise");
    expect(Number(marker.seq)).toBe(scriptRun.nextSequence);
    expect(marker.files).toContain("applications-v4.json");
  });
});
