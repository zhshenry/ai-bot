import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stageAppsV4 } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { runCatalogRenewal, type RenewalAlert } from "../../scripts/release/connector-catalog-renew.ts";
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
  UNKNOWN_TEST_WEB_ID,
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
  const dataDir = mkdtempSync(join(tmpdir(), "rel028-r5-"));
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

describe("REL028 P1 Round-5 Review Regressions (4 Findings)", () => {
  it("R5 #1: rejects stale or unbound new-capability confirmation after switching account from Alice to Bob", async () => {
    const { fx, dataDir, hostDir, source } = setupEnterpriseHost();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    const signal = AbortSignal.timeout(5000);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const d100 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;

    const bot: AppBot = { id: "bot-switch", name: "SwitchBot", profile: "bot:bot-switch" };
    const alice = host.createInstance(UNKNOWN_TEST_MCP_ID, { accountIdentity: "Alice" });
    const bob = host.createInstance(UNKNOWN_TEST_MCP_ID, { accountIdentity: "Bob" });
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d100, bot, {
      instanceId: alice.instanceId,
      capabilities: { "travel.search": true, "travel.book": false },
    });

    // Upgrade adds travel.invoice (pending confirmation while bound to Alice)
    const leg2 = stageCatalog({ output: fx.output, source: "enterprise", key: fx.privateKey, keyId: source.keyId, packages: [] });
    const upgradedMcp: DynamicPackage = {
      id: UNKNOWN_TEST_MCP_ID, version: "1.1.0", type: "mcp",
      description: "Travel MCP + invoice",
      config: {
        url: "https://travel.acme.invalid/mcp",
        tools: [
          { name: "search_trips", description: "Search" },
          { name: "create_booking", description: "Book" },
          { name: "query_invoice", description: "Query invoices" },
        ],
      },
      capabilities: [
        { id: "travel.search", name: "查询差旅", description: "查询", operation: "read", confirmation: "inherit", tools: ["search_trips"] },
        { id: "travel.book", name: "预订差旅", description: "预订", operation: "write", confirmation: "required", tools: ["create_booking"] },
        { id: "travel.invoice", name: "查询发票", description: "查询发票", operation: "read", confirmation: "inherit", tools: ["query_invoice"] },
      ],
    };
    stageAppsV4({
      output: fx.output, key: fx.privateKey, legacy: leg2, allowAnyOrigin: true,
      apps: [
        { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
        { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel", category: "company",
          connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "Add invoice", pkg: upgradedMcp }] },
      ],
    });
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const d110 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;

    // Switch bound account from Alice -> Bob BEFORE submitting Alice's confirmation dialog
    host.switchBotInstance(UNKNOWN_TEST_MCP_ID, bot.id, bob.instanceId);
    const managed = new ManagedApps(dataDir, "0.3.0", () => [bot]);

    // 1a: Submitting confirmation WITHOUT instanceId (legacy or capabilities route) MUST return HTTP 409!
    await routeCall(managed, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      digest: d110,
      bot: bot.id,
      confirmedCapabilityIds: ["travel.invoice"],
    }, 409);
    await routeCall(managed, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      digest: d110,
      bot: bot.id,
      capabilities: { "travel.invoice": true },
      confirmedCapabilityIds: ["travel.invoice"],
    }, 409);

    // 1b: Submitting stale Alice instanceId (legacy OR capabilities route) MUST return HTTP 409!
    await routeCall(managed, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      digest: d110,
      bot: bot.id,
      instanceId: alice.instanceId,
      confirmedCapabilityIds: ["travel.invoice"],
    }, 409);
    await routeCall(managed, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      digest: d110,
      bot: bot.id,
      instanceId: alice.instanceId,
      capabilities: { "travel.invoice": true },
      confirmedCapabilityIds: ["travel.invoice"],
    }, 409);

    // Direct AppHost confirmation omitting instanceId MUST ALSO throw!
    expect(() => host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d110, bot, {
      capabilities: { "travel.invoice": true },
      confirmedCapabilityIds: ["travel.invoice"],
    })).toThrow(/instanceId/i);
    expect(() => host.manage(UNKNOWN_TEST_MCP_ID, d110, "authorize", bot, "", undefined, ["travel.invoice"]))
      .toThrow(/instanceId/i);

    // Bob MUST NOT have received travel.invoice!
    const reloaded = new AppHost(hostDir, source);
    expect(reloaded.getBotGrant(bot.id, UNKNOWN_TEST_MCP_ID)?.instanceId).toBe(bob.instanceId);
    expect(reloaded.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.invoice", bot).authorized).toBe(false);

    // 1c: Fresh confirmation explicitly bound to Bob's current instanceId succeeds (HTTP 200)!
    await routeCall(managed, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      digest: d110,
      bot: bot.id,
      instanceId: bob.instanceId,
      confirmedCapabilityIds: ["travel.invoice"],
    }, 200);
    expect(new AppHost(hostDir, source).evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.invoice", bot).available).toBe(true);
  });

  it("R5 #2: Web partial capability confirmation preserves existing fill=true and submit=false regardless of write flag", async () => {
    const { fx, dataDir, hostDir, source } = setupEnterpriseHost();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    const signal = AbortSignal.timeout(5000);
    await host.install(UNKNOWN_TEST_WEB_ID, host.prepare(UNKNOWN_TEST_WEB_ID).token, signal);
    const d100 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    const bot: AppBot = { id: "bot-web-partial", name: "WebPartialBot", profile: "bot:bot-web-partial" };
    const alice = host.createInstance(UNKNOWN_TEST_WEB_ID, { accountIdentity: "Alice", ownerBotId: bot.id });
    // Before upgrade: search=true, fill=true, submit=false!
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, d100, bot, {
      instanceId: alice.instanceId,
      capabilities: { "travel.search": true, "travel.fill": true, "travel.submit": false },
    });

    // Upgrade Web connector expanding ONLY travel.search (parameterScope widens -> ONLY travel.search needs re-review!)
    const leg2 = stageCatalog({ output: fx.output, source: "enterprise", key: fx.privateKey, keyId: source.keyId, packages: [] });
    const upgradedWeb: DynamicPackage = {
      id: UNKNOWN_TEST_WEB_ID, version: "1.1.0", type: "web",
      description: "Travel Web with expanded search",
      accountScope: "personal",
      origins: {
        business: ["https://travel.acme.invalid"],
        sso: ["https://sso.acme.invalid"],
        asset: ["https://files.acme.invalid"],
      },
      config: {
        url: "https://travel.acme.invalid/portal",
        account: "#account",
        query: "#trips",
        fields: { destination: "#dest", dates: "#dates" },
        submit: "#submit",
        success: "#receipt",
      },
      capabilities: [
        {
          id: "travel.search", name: "查询差旅记录", description: "查询全部门差旅",
          operation: "read", confirmation: "inherit",
          endpoints: ["https://travel.acme.invalid/portal"],
          actions: ["status", "query"],
          parameterScope: "department-all",
        },
        {
          id: "travel.fill", name: "填写差旅申请单", description: "在网页端填写行程字段",
          operation: "write", confirmation: "inherit",
          endpoints: ["https://travel.acme.invalid/portal"],
          actions: ["fill"],
          parameterScope: "dates,destination",
        },
        {
          id: "travel.submit", name: "提交差旅申请", description: "正式提交差旅申请进入审批",
          operation: "outbound", confirmation: "always",
          endpoints: ["https://travel.acme.invalid/portal"],
          actions: ["submit"],
        },
      ],
    };
    stageAppsV4({
      output: fx.output, key: fx.privateKey, legacy: leg2, allowAnyOrigin: true,
      apps: [
        { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
        { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel", category: "company",
          connectors: [{ id: UNKNOWN_TEST_WEB_ID, type: "web", format: "dynamic", minHost: "0.3.0", changes: "Expand web search", pkg: upgradedWeb }] },
      ],
    });
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_WEB_ID, host.prepare(UNKNOWN_TEST_WEB_ID).token, signal);
    const d110 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    // Only travel.search is pending; fill=true and submit=false were preserved
    expect(host.pendingNewCapabilities(bot.id, UNKNOWN_TEST_WEB_ID).map(c => c.id)).toEqual(["travel.search"]);
    expect(host.getBotGrant(bot.id, UNKNOWN_TEST_WEB_ID)?.capabilities).toEqual({
      "travel.search": false,
      "travel.fill": true,
      "travel.submit": false,
    });

    // 2a: Partial confirm travel.search WITHOUT write -> MUST keep fill=true AND submit=false!
    const managed = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    await routeCall(managed, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_WEB_ID}`,
      digest: d110,
      bot: bot.id,
      account: "Alice",
      instanceId: alice.instanceId,
      confirmedCapabilityIds: ["travel.search"],
    }, 200);
    expect(new AppHost(hostDir, source).getBotGrant(bot.id, UNKNOWN_TEST_WEB_ID)?.capabilities).toEqual({
      "travel.search": true,
      "travel.fill": true,
      "travel.submit": false,
    });

    // 2b: Upgrade again expanding travel.search a second time, then partial confirm WITH write: true ->
    //     MUST keep fill=true AND MUST NOT escalate submit to true!
    const leg3 = stageCatalog({ output: fx.output, source: "enterprise", key: fx.privateKey, keyId: source.keyId, packages: [] });
    const upgradedWeb2: DynamicPackage = {
      ...upgradedWeb,
      version: "1.2.0",
      capabilities: upgradedWeb.capabilities!.map(c => (c.id === "travel.search" ? { ...c, parameterScope: "company-all" } : c)),
    };
    stageAppsV4({
      output: fx.output, key: fx.privateKey, legacy: leg3, allowAnyOrigin: true,
      apps: [
        { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
        { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel", category: "company",
          connectors: [{ id: UNKNOWN_TEST_WEB_ID, type: "web", format: "dynamic", minHost: "0.3.0", changes: "Expand web search 2", pkg: upgradedWeb2 }] },
      ],
    });
    const host2 = new AppHost(hostDir, source);
    await host2.refresh(true);
    await host2.install(UNKNOWN_TEST_WEB_ID, host2.prepare(UNKNOWN_TEST_WEB_ID).token, signal);
    const d120 = host2.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    const managed2 = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    await routeCall(managed2, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_WEB_ID}`,
      digest: d120,
      bot: bot.id,
      account: "Alice",
      instanceId: alice.instanceId,
      write: true,
      confirmedCapabilityIds: ["travel.search"],
    }, 200);
    expect(new AppHost(hostDir, source).getBotGrant(bot.id, UNKNOWN_TEST_WEB_ID)?.capabilities).toEqual({
      "travel.search": true,
      "travel.fill": true,
      "travel.submit": false,
    });
  });

  it("R5 #3: persists remote-verification requirement before first pre-check so Day-22 retry without verifyRemote cannot sign or overwrite remote", async () => {
    const root = mkdtempSync(join(tmpdir(), "rel028-r5-precheck-"));
    roots.push(root);
    const localDir = join(root, "local");
    const remoteDir = join(root, "remote");
    mkdirSync(localDir, { recursive: true });
    mkdirSync(remoteDir, { recursive: true });
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const keyId = "ent-r5-precheck";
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

    // Diverged seq 2: local has 1.0.1 (0 revocations), remote has 1.0.2 (1 revocation)
    buildSeq(localDir, "1.0.0");
    const localSeq2 = buildSeq(localDir, "1.0.1");
    buildSeq(remoteDir, "1.0.0");
    const trust: PublicSource = { kind: "enterprise", keyId, key: publicKey, base: "file:///local/", platform: "win32-x64", hostVersion: "0.3.0" };
    const sha100 = readPair({ apps: readFileSync(join(remoteDir, "applications-v4.json"), "utf8"), catalog: readFileSync(join(remoteDir, "connectors-v4.json"), "utf8") }, trust)
      .entries.get(UNKNOWN_TEST_MCP_ID)!.sha256;
    buildSeq(remoteDir, "1.0.2", [sha100]);

    const remoteMap = new Map(files.map(f => [f, readFileSync(join(remoteDir, f))]));
    const stateFile = join(root, "r5-precheck-state.json");
    let publishCalls = 0;
    const alerts: RenewalAlert[] = [];

    // Day 21: FIRST remote pre-check fails with HTTP 503 -> stops cleanly AND persists pre-check requirement!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId, directory: localDir, key: privateKey, stateFile,
      now: localSeq2.issuedAt + 21 * DAY,
      publish: async () => { publishCalls++; },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async () => new Response("Service Unavailable", { status: 503 }),
      },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/503|transient/i);
    expect(publishCalls).toBe(0);
    expect(verifyCatalog(JSON.parse(readFileSync(join(localDir, "connectors.json"), "utf8")), trust).sequence).toBe(2);
    expect(existsSync(stateFile)).toBe(true);

    // Day 22: Retry omits verifyRemote -> MUST STOP before signing or publishing (even with allowUnverifiedPublish)!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId, directory: localDir, key: privateKey, stateFile,
      now: localSeq2.issuedAt + 22 * DAY,
      allowUnverifiedPublish: true,
      publish: async () => { publishCalls++; },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/verifyRemote|verify-base|remote/i);
    expect(publishCalls).toBe(0);
    // Local MUST STILL be seq 2 (NOT bumped to seq 3!)
    expect(verifyCatalog(JSON.parse(readFileSync(join(localDir, "connectors.json"), "utf8")), trust).sequence).toBe(2);

    // Day 22 with verifyRemote restored (remote back up with 1.0.2 + revocation) -> detects conflict and STILL blocks!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId, directory: localDir, key: privateKey, stateFile,
      now: localSeq2.issuedAt + 22 * DAY + 60_000,
      publish: async () => { publishCalls++; },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return new Response(new Uint8Array(remoteMap.get(name)!), { status: 200 });
        },
      },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/conflict|different|overwrite|revoked/i);
    expect(publishCalls).toBe(0);
    expect(verifyCatalog(JSON.parse(readFileSync(join(localDir, "connectors.json"), "utf8")), trust).sequence).toBe(2);

    // Fresh online publish without verifyRemote MUST ALSO be rejected, while pure local-only signing (no publish) works!
    const freshLocalDir = join(root, "fresh-local");
    mkdirSync(freshLocalDir, { recursive: true });
    const freshSeq1 = buildSeq(freshLocalDir, "1.0.0");
    await expect(runCatalogRenewal({
      source: "enterprise", keyId, directory: freshLocalDir, key: privateKey,
      stateFile: join(root, "fresh-online-state.json"),
      now: freshSeq1.issuedAt + 21 * DAY,
      publish: async () => { publishCalls++; },
    })).rejects.toThrow(/verifyRemote|verify-base/i);
    expect(publishCalls).toBe(0);

    const localOnly = await runCatalogRenewal({
      source: "enterprise", keyId, directory: freshLocalDir, key: privateKey,
      stateFile: join(root, "fresh-local-only-state.json"),
      now: freshSeq1.issuedAt + 21 * DAY,
    });
    expect(localOnly).toMatchObject({ status: "renewed", phase: "completed", nextSequence: 2, remoteVerified: false });
  });

  it("R5 #4: auto-recovers pending-publish when remote already received byte-identical signed catalogs before publish response was lost", async () => {
    const fx = createUnknownAppFixture("enterprise");
    roots.push(fx.root);
    const { legacyCatalog: seq1 } = fx.stage({ version: "1.0.0", changes: "Init" });
    const files = ["connectors.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"];
    const remoteMap = new Map(files.map(f => [f, readFileSync(join(fx.output, f))]));
    const stateFile = join(fx.root, "r5-lost-ack-state.json");
    const DAY = 86_400_000;
    let publishCalls = 0;

    // Day 21: upload ACTUALLY writes all 5 seq-2 files to remote, then crashes before returning ack!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey, stateFile,
      now: seq1.issuedAt + 21 * DAY,
      publish: async staged => {
        publishCalls++;
        for (const [k, v] of staged) remoteMap.set(k, Buffer.from(v, "utf8"));
        throw new Error("Simulated lost HTTP response after remote accepted upload");
      },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return new Response(new Uint8Array(remoteMap.get(name)!), { status: 200 });
        },
      },
    })).rejects.toThrow(/lost HTTP response/i);
    expect(publishCalls).toBe(1);
    expect(JSON.parse(readFileSync(stateFile, "utf8")).phase).toBe("pending-publish");

    // Day 22: retry verifies remote already matches staged seq 2 byte-for-byte -> completes WITHOUT re-publishing!
    const recovered = await runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey, stateFile,
      now: seq1.issuedAt + 22 * DAY,
      publish: async () => { publishCalls++; },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return new Response(new Uint8Array(remoteMap.get(name)!), { status: 200 });
        },
      },
    });
    expect(publishCalls).toBe(1);
    expect(recovered).toMatchObject({ status: "resumed-publish", phase: "completed", remoteVerified: true, nextSequence: 2 });
    expect(JSON.parse(readFileSync(stateFile, "utf8")).phase).toBe("completed");

    // Day 23: subsequent run cleanly skips as fresh and synced
    const day23 = await runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey, stateFile,
      now: seq1.issuedAt + 23 * DAY,
      publish: async () => { publishCalls++; },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return new Response(new Uint8Array(remoteMap.get(name)!), { status: 200 });
        },
      },
    });
    expect(publishCalls).toBe(1);
    expect(day23).toMatchObject({ status: "skipped-fresh", phase: "completed", remoteVerified: true, nextSequence: 2 });
  });

  it("R6 #A: stale capability confirmation cannot recreate a disconnected grant and GET /api/managed-apps preserves pending botGrants metadata", async () => {
    const { fx, dataDir, hostDir, source } = setupEnterpriseHost();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    const signal = AbortSignal.timeout(5000);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const d100 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;

    const bot: AppBot = { id: "bot-disc", name: "DiscBot", profile: "bot:bot-disc" };
    const { instanceId } = host.createInstance(UNKNOWN_TEST_MCP_ID, { accountIdentity: "Alice", ownerBotId: bot.id });
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d100, bot, { instanceId, capabilities: { "travel.search": true } });

    // Upgrade expands travel.search (the bot's ONLY granted capability) -> pending re-review
    fx.stage({ version: "1.1.0", expandSearchTools: true, includeCancelCap: true, changes: "Expand search" });
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const d110 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;

    // P5 readiness check: GET /api/managed-apps keeps connected=false & tools uncallable, while exposing pending instance via botGrants
    const managed = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    const listed = await routeCall<{
      apps: Array<{ sources: Array<{ key: string; connected: boolean; botGrants?: Array<{ botId: string; instanceId: string; pendingCapabilities: string[] }> }> }>;
    }>(managed);
    const row = listed.apps.flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!;
    expect(row.connected).toBe(false);
    expect(row.botGrants).toEqual([expect.objectContaining({
      botId: bot.id,
      instanceId,
      pendingCapabilities: expect.arrayContaining(["travel.search", "travel.cancel"]),
    })]);

    // Disconnect FIRST, then submit stale confirmation (both capabilities route & legacy route) -> MUST return HTTP 409!
    await routeCall(managed, { action: "disconnect", key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, digest: d110, bot: bot.id }, 200);
    await routeCall(managed, {
      action: "authorize", key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, digest: d110, bot: bot.id, instanceId,
      capabilities: { "travel.search": true }, confirmedCapabilityIds: ["travel.search"],
    }, 409);
    await routeCall(managed, {
      action: "authorize", key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, digest: d110, bot: bot.id, instanceId,
      confirmedCapabilityIds: ["travel.search"],
    }, 409);

    const after = new AppHost(hostDir, source);
    expect(after.getBotGrant(bot.id, UNKNOWN_TEST_MCP_ID)).toBeUndefined();
    expect(after.active(bot)).toHaveLength(0);
  });

  it("R6 #B: confirming a pending Web capability must not act as login for an expired account (and rejects already-confirmed replay)", async () => {
    const { fx, dataDir, hostDir, source } = setupEnterpriseHost();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    const signal = AbortSignal.timeout(5000);
    await host.install(UNKNOWN_TEST_WEB_ID, host.prepare(UNKNOWN_TEST_WEB_ID).token, signal);
    const d100 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    const bot: AppBot = { id: "bot-web-exp", name: "WebExpBot", profile: "bot:bot-web-exp" };
    const { instanceId } = host.createInstance(UNKNOWN_TEST_WEB_ID, { accountIdentity: "Alice", ownerBotId: bot.id });
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, d100, bot, { instanceId, capabilities: { "travel.search": true } });

    const { webPkg } = fx.stage({ version: "1.0.1", changes: "Noop" });
    const expandedWeb: DynamicPackage = {
      ...webPkg,
      version: "1.1.0",
      capabilities: webPkg.capabilities!.map(c => (c.id === "travel.search" ? { ...c, resourceScope: "all-trips" } : c)),
    };
    const leg = stageCatalog({ output: fx.output, source: "enterprise", key: fx.privateKey, keyId: source.keyId, packages: [] });
    stageAppsV4({
      output: fx.output, key: fx.privateKey, legacy: leg, allowAnyOrigin: true,
      apps: [
        { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
        { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel", category: "company",
          connectors: [{ id: UNKNOWN_TEST_WEB_ID, type: "web", format: "dynamic", minHost: "0.3.0", changes: "Expand search", pkg: expandedWeb }] },
      ],
    });
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_WEB_ID, host.prepare(UNKNOWN_TEST_WEB_ID).token, signal);
    const d110 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    // Account expires BEFORE confirmation is submitted
    host.setInstanceStatus(instanceId, "expired");
    const managed = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    await routeCall(managed, {
      action: "authorize", key: `enterprise:${UNKNOWN_TEST_WEB_ID}`, digest: d110, bot: bot.id, instanceId,
      confirmedCapabilityIds: ["travel.search"],
    }, 409);
    await routeCall(managed, {
      action: "authorize", key: `enterprise:${UNKNOWN_TEST_WEB_ID}`, digest: d110, bot: bot.id, instanceId,
      account: "Alice", confirmedCapabilityIds: ["travel.search"],
    }, 409);
    const afterExpired = new AppHost(hostDir, source);
    expect(afterExpired.listInstances(UNKNOWN_TEST_WEB_ID).find(i => i.instanceId === instanceId)?.status).toBe("expired");
    expect(afterExpired.pendingNewCapabilities(bot.id, UNKNOWN_TEST_WEB_ID).map(c => c.id)).toEqual(["travel.search"]);
    expect(afterExpired.active(bot)).toHaveLength(0);

    // After explicit re-login (valid again), confirming once succeeds and replaying the same non-pending confirmation returns 409
    afterExpired.setInstanceStatus(instanceId, "valid");
    const managed2 = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    await routeCall(managed2, {
      action: "authorize", key: `enterprise:${UNKNOWN_TEST_WEB_ID}`, digest: d110, bot: bot.id, instanceId,
      confirmedCapabilityIds: ["travel.search"],
    }, 200);
    await routeCall(managed2, {
      action: "authorize", key: `enterprise:${UNKNOWN_TEST_WEB_ID}`, digest: d110, bot: bot.id, instanceId,
      confirmedCapabilityIds: ["travel.search"],
    }, 409);
  });

  it("R6 #C/#C2/#D: unifies resumed offline-export consent, online-verification latching on 503, and synced readback recovery", async () => {
    const DAY = 86_400_000;

    // C: Failed offline export retry without verifyRemote OR explicit allowUnverifiedPublish MUST block
    const fxC = createUnknownAppFixture("enterprise");
    roots.push(fxC.root);
    const { legacyCatalog: seqC } = fxC.stage({ version: "1.0.0", changes: "Init" });
    const stateC = join(fxC.root, "state-c.json");
    const cfgC = (day: number) => ({
      source: "enterprise" as const, keyId: fxC.source.keyId, key: fxC.privateKey,
      directory: fxC.output, stateFile: stateC, now: seqC.issuedAt + day * DAY,
    });
    await expect(runCatalogRenewal({
      ...cfgC(21), allowUnverifiedPublish: true, publish: async () => { throw new Error("offline export failed"); },
    })).rejects.toThrow(/offline export failed/);
    let callsC = 0;
    await expect(runCatalogRenewal({ ...cfgC(22), publish: async () => { callsC++; } })).rejects.toThrow(/verifyRemote|verify-base/i);
    expect(callsC).toBe(0);
    expect(JSON.parse(readFileSync(stateC, "utf8")).phase).toBe("pending-publish");
    await runCatalogRenewal({ ...cfgC(22), allowUnverifiedPublish: true, publish: async () => { callsC++; } });
    expect(callsC).toBe(1);

    // C2: Resumed offline batch that enters online verifyRemote and hits 503 MUST permanently latch requiresRemoteVerification
    const fxC2 = createUnknownAppFixture("enterprise");
    roots.push(fxC2.root);
    const { legacyCatalog: seqC2 } = fxC2.stage({ version: "1.0.0", changes: "Init" });
    const stateC2 = join(fxC2.root, "state-c2.json");
    const cfgC2 = (day: number) => ({
      source: "enterprise" as const, keyId: fxC2.source.keyId, key: fxC2.privateKey,
      directory: fxC2.output, stateFile: stateC2, now: seqC2.issuedAt + day * DAY,
    });
    let callsC2 = 0;
    await expect(runCatalogRenewal({
      ...cfgC2(21), allowUnverifiedPublish: true, publish: async () => { throw new Error("offline export failed"); },
    })).rejects.toThrow(/offline export failed/);
    await expect(runCatalogRenewal({
      ...cfgC2(22),
      publish: async () => { callsC2++; },
      verifyRemote: { baseUrl: "https://test.invalid/", fetch: async () => new Response("Unavailable", { status: 503 }) },
    })).rejects.toThrow(/503/);
    await expect(runCatalogRenewal({
      ...cfgC2(23), allowUnverifiedPublish: true, publish: async () => { callsC2++; },
    })).rejects.toThrow(/verifyRemote|verify-base/i);
    expect(callsC2).toBe(0);
    expect(JSON.parse(readFileSync(stateC2, "utf8")).phase).toBe("pending-publish");

    // D: Pending-readback retry gets 503 on first check then verifies byte-identical files -> completes WITHOUT re-publishing!
    const fxD = createUnknownAppFixture("enterprise");
    roots.push(fxD.root);
    const { legacyCatalog: seqD } = fxD.stage({ version: "1.0.0", changes: "Init" });
    const stateD = join(fxD.root, "state-d.json");
    const names = ["connectors.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"];
    const remoteFiles = new Map(names.map(n => [n, readFileSync(join(fxD.output, n))]));
    let writesD = 0;
    let failOnce = false;
    const publishD = async (batch: ReadonlyMap<string, string>) => {
      for (const [n, text] of batch) remoteFiles.set(n, Buffer.from(text, "utf8"));
      writesD++;
      failOnce = true;
    };
    const verifyD = {
      baseUrl: "https://test.invalid/",
      fetch: async (input: string | URL | Request) => {
        if (failOnce) { failOnce = false; return new Response("Unavailable", { status: 503 }); }
        const n = new URL(String(input)).pathname.slice(1);
        return new Response(new Uint8Array(remoteFiles.get(n)!), { status: 200 });
      },
    };
    const cfgD = (day: number) => ({
      source: "enterprise" as const, keyId: fxD.source.keyId, key: fxD.privateKey,
      directory: fxD.output, stateFile: stateD, now: seqD.issuedAt + day * DAY,
      publish: publishD, verifyRemote: verifyD,
    });
    await expect(runCatalogRenewal(cfgD(21))).rejects.toThrow(/503/);
    expect(JSON.parse(readFileSync(stateD, "utf8")).phase).toBe("pending-readback");
    failOnce = true;
    const resD = await runCatalogRenewal(cfgD(22));
    expect([JSON.parse(readFileSync(stateD, "utf8")).phase, resD.remoteVerified, writesD]).toEqual(["completed", true, 1]);
  });
});
