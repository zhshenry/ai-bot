import { generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stageAppsV4, type StageV4AppInput } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { renewCatalogDirectory, runCatalogRenewal, type RenewalAlert } from "../../scripts/release/connector-catalog-renew.ts";
import { stagePublicRelease } from "../../scripts/release/connector-publish.ts";
import { legacyPublicConnectorIds, publicConnectorIds } from "../../shared/connector-packages.ts";
import { createBrowserHost } from "../host/browser.ts";
import { chromeTarget } from "../browser/engines.ts";
import { AppHost, type AppBot } from "./app-host.ts";
import { readPair, unpack, type DynamicPackage } from "./app-catalog.ts";
import { profile, sha256, verifyCatalog, type PublicSource } from "./format.ts";
import { connectorDirectory, enterpriseSource } from "./host.ts";
import { ManagedApps } from "./managed-apps.ts";
import { readOpenX } from "./openx.ts";
import { PublicConnectorStore } from "./store.ts";
import { runWeb } from "./web.ts";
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

function setupManagedUnknownApp() {
  const fx = createUnknownAppFixture("enterprise");
  roots.push(fx.root);
  const dataDir = mkdtempSync(join(tmpdir(), "rel028-review-managed-"));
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

  fx.stage({ version: "1.0.0", changes: "Initial" });
  const source = enterpriseSource("0.3.0", configPath)!;
  const hostDir = connectorDirectory(dataDir, source.keyId);
  return { fx, dataDir, hostDir, source, configPath };
}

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

describe("REL028 P1 Review Regressions (Findings #1-#7)", () => {
  it("Finding #1: enforces capability-level authorization in ManagedApps discovery, pre-approval, and post-approval execution", async () => {
    const { dataDir, hostDir, source } = setupManagedUnknownApp();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    const signal = AbortSignal.timeout(5000);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const mcpDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;

    const botRo: AppBot = { id: "bot-ro", name: "ReadOnlyBot", profile: "bot:bot-ro" };
    const botNormal: AppBot = { id: "bot-normal", name: "NormalBot", profile: "bot:bot-normal" };

    // Vault readOnly account where connector claims travel.book is allowed -> Vault readOnly MUST win!
    const roInst = host.createInstance(UNKNOWN_TEST_MCP_ID, {
      accountIdentity: "vault-ro",
      readOnly: true,
      accountPermissions: { "travel.search": "allowed", "travel.book": "allowed" },
    });
    const normalInst = host.createInstance(UNKNOWN_TEST_MCP_ID, { accountIdentity: "zhangsan" });

    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest, botRo, {
      instanceId: roInst.instanceId,
      capabilities: { "travel.search": true, "travel.book": true },
    });
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest, botNormal, {
      instanceId: normalInst.instanceId,
      capabilities: { "travel.search": true, "travel.book": false },
    });

    const fetchMock = vi.fn<typeof globalThis.fetch>();
    vi.stubGlobal("fetch", fetchMock);

    const managed = new ManagedApps(dataDir, "0.3.0", () => [botRo, botNormal]);
    const notifyRo = vi.fn();
    const abort = new AbortController();
    const turnRo = {
      bot: botRo,
      valid: () => !abort.signal.aborted,
      signal: abort.signal,
      notify: notifyRo,
      takeover: vi.fn(),
      browser: vi.fn(),
    };

    // 1. Discovery MUST expose ONLY search_trips (never create_booking)!
    const discoveredRo = await managed.invoke({}, turnRo) as unknown as Array<{ key: string; tools: Array<{ name: string }> }>;
    expect(discoveredRo).toHaveLength(1);
    expect(discoveredRo[0]!.tools.map(t => t.name)).toEqual(["search_trips"]);

    // 2. Attempting to invoke unauthorized write tool MUST fail IMMEDIATELY without entering approval!
    await expect(managed.invoke({ key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, tool: "create_booking", input: {} }, turnRo)).rejects.toThrow();
    expect(notifyRo).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    // 3. Normal account where only travel.search is granted (travel.book=false)
    const notifyNormal = vi.fn();
    const turnNormal = { ...turnRo, bot: botNormal, notify: notifyNormal };
    const discoveredNormal = await managed.invoke({}, turnNormal) as unknown as Array<{ key: string; tools: Array<{ name: string }> }>;
    expect(discoveredNormal[0]!.tools.map(t => t.name)).toEqual(["search_trips"]);
    await expect(managed.invoke({ key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, tool: "create_booking", input: {} }, turnNormal)).rejects.toThrow();
    expect(notifyNormal).not.toHaveBeenCalled();

    // 4. Mid-approval revocation: invoke search_trips -> enters pending -> disable+re-enable before approving -> MUST REJECT without calling fetch!
    const pendingCall = managed.invoke({ key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, tool: "search_trips", input: {} }, turnNormal);
    const listed = await routeCall<{ apps: Array<{ sources: Array<{ key: string; pending?: { token: string } }> }> }>(managed);
    const pendingToken = listed.apps.flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)?.pending?.token;
    expect(pendingToken).toBeTruthy();

    // Disable & immediately re-enable via route -> pending approval MUST be rejected and never execute!
    await routeCall(managed, { action: "disable", key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, digest: mcpDigest });
    await routeCall(managed, { action: "enable", key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, digest: mcpDigest });
    await routeCall(managed, { action: "answer", key: `enterprise:${UNKNOWN_TEST_MCP_ID}`, token: pendingToken, approve: true }, 409);
    await expect(pendingCall).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Finding #2: preserves fine-grained Web capability boundaries (query only vs query + fill WITHOUT submit)", async () => {
    const { dataDir, hostDir, source } = setupManagedUnknownApp();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    const signal = AbortSignal.timeout(5000);
    await host.install(UNKNOWN_TEST_WEB_ID, host.prepare(UNKNOWN_TEST_WEB_ID).token, signal);
    const webDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    const botFillOnly: AppBot = { id: "bot-fill", name: "FillBot", profile: "bot:bot-fill" };
    const botReadOnly: AppBot = { id: "bot-read", name: "ReadBot", profile: "bot:bot-read" };
    const webInstFill = host.createInstance(UNKNOWN_TEST_WEB_ID, { accountIdentity: "alice", ownerBotId: botFillOnly.id });
    const webInstRead = host.createInstance(UNKNOWN_TEST_WEB_ID, { accountIdentity: "bob", ownerBotId: botReadOnly.id });

    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botFillOnly, {
      instanceId: webInstFill.instanceId,
      capabilities: { "travel.search": true, "travel.fill": true, "travel.submit": false },
    });
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botReadOnly, {
      instanceId: webInstRead.instanceId,
      capabilities: { "travel.search": true, "travel.fill": false, "travel.submit": false },
    });

    const managed = new ManagedApps(dataDir, "0.3.0", () => [botFillOnly, botReadOnly]);
    const browserSpy = vi.fn(async () => ({ target: { key: webInstFill.browserProfileId!, session: webInstFill.browserProfileId! }, browser: { agentRpc: vi.fn() } }));
    const notifySpy = vi.fn();
    const abort = new AbortController();
    const turnFill = {
      bot: botFillOnly, valid: () => !abort.signal.aborted, signal: abort.signal,
      notify: notifySpy, takeover: vi.fn(), browser: browserSpy,
    };

    // Query + fill WITHOUT submit: discovery MUST return ["status", "query", "fill"] — NEVER "submit"!
    const discoveredFill = await managed.invoke({}, turnFill) as unknown as Array<{ key: string; tools: string[]; fields?: string[] }>;
    expect(discoveredFill).toHaveLength(1);
    expect(discoveredFill[0]!.tools).toEqual(["status", "query", "fill"]);
    expect(discoveredFill[0]!.fields).toEqual(["destination", "dates"]);

    // Invoking submit MUST fail BEFORE touching browser or opening approval!
    await expect(managed.invoke({
      key: `enterprise:${UNKNOWN_TEST_WEB_ID}`,
      tool: "submit",
      input: { values: { destination: "Shanghai", dates: "2026-12-30" } },
    }, turnFill)).rejects.toThrow();
    expect(browserSpy).not.toHaveBeenCalled();
    expect(notifySpy).not.toHaveBeenCalled();

    // Query-only Bot: discovery MUST return ["status", "query"] and fields: undefined; fill MUST reject!
    const turnRead = { ...turnFill, bot: botReadOnly };
    const discoveredRead = await managed.invoke({}, turnRead) as unknown as Array<{ key: string; tools: string[]; fields?: string[] }>;
    expect(discoveredRead[0]!.tools).toEqual(["status", "query"]);
    expect(discoveredRead[0]!.fields).toBeUndefined();
    await expect(managed.invoke({
      key: `enterprise:${UNKNOWN_TEST_WEB_ID}`,
      tool: "fill",
      input: { values: { destination: "Shanghai", dates: "2026-12-30" } },
    }, turnRead)).rejects.toThrow();
    expect(browserSpy).not.toHaveBeenCalled();

    // Direct runWeb also enforces fine-grained actions when provided
    const directDenied = await runWeb(
      {
        browser: { agentRpc: vi.fn() },
        target: { key: "bot:test", session: "bot:test" },
        grant: () => ({ url: "https://travel.acme.invalid/portal", account: "alice", write: false, actions: ["status", "query", "fill"] }),
        approve: vi.fn(async () => true),
      },
      {
        url: "https://travel.acme.invalid/portal",
        account: "#account",
        query: "#trips",
        fields: { destination: "#dest", dates: "#dates" },
        submit: "#submit",
        success: "#receipt",
      },
      { action: "submit", values: { destination: "Shanghai", dates: "2026-12-30" } },
    );
    expect(directDenied).toEqual({ status: "denied" });
  });

  it("Finding #3: wires per-instance browser partitions, enforces ownerBotId isolation, and rejects invalid instanceId", async () => {
    const { dataDir, hostDir, source } = setupManagedUnknownApp();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    const signal = AbortSignal.timeout(5000);
    await host.install(UNKNOWN_TEST_WEB_ID, host.prepare(UNKNOWN_TEST_WEB_ID).token, signal);
    const webDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    const botDev: AppBot = { id: "dev", name: "Dev", profile: "bot:dev" };
    const botOther: AppBot = { id: "other", name: "Other", profile: "bot:other" };

    // 3a: Newly created isolated instance MUST be discoverable via host.active() and ManagedApps!
    const instA = host.createInstance(UNKNOWN_TEST_WEB_ID, { accountIdentity: "acct-a", ownerBotId: botDev.id });
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botDev, {
      instanceId: instA.instanceId,
      capabilities: { "travel.search": true, "travel.fill": false, "travel.submit": false },
    });
    expect(host.active(botDev)).toHaveLength(1);
    expect(host.active(botDev)[0]!.instance.browserProfileId).toBe(instA.browserProfileId);

    // ManagedApps passes the EXACT isolated browserProfileId to turn.browser()!
    const managed = new ManagedApps(dataDir, "0.3.0", () => [botDev, botOther]);
    const requestedProfiles: Array<string | undefined> = [];
    const abort = new AbortController();
    const turnDev = {
      bot: botDev,
      valid: () => !abort.signal.aborted,
      signal: abort.signal,
      notify: vi.fn(),
      takeover: vi.fn(),
      browser: vi.fn(async (profileKey?: string) => {
        requestedProfiles.push(profileKey);
        return {
          target: { key: profileKey ?? botDev.profile, session: profileKey ?? botDev.profile },
          browser: {
            agentRpc: vi.fn(async (_t, _m, params: { name: string }) => ({
              content: [{ type: "text" as const, text: params.name === "agent_browser_status"
                ? JSON.stringify({ tab: "t1", url: "https://travel.acme.invalid/portal", heldByPerson: false })
                : JSON.stringify({ status: "ready" }) }],
            })),
          },
        };
      }),
    };
    const res = await managed.invoke({ key: `enterprise:${UNKNOWN_TEST_WEB_ID}`, tool: "status", input: {} }, turnDev);
    expect(res).toEqual({ status: "ready" });
    expect(requestedProfiles).toEqual([instA.browserProfileId]);

    // 3b: Legacy authorize endpoint for two different accounts MUST assign DISTINCT instance-level browserProfileIds (NEVER reusing "bot:dev"!)
    host.manage(UNKNOWN_TEST_WEB_ID, webDigest, "authorize", botDev, "acct-b", false);
    const profileB = host.active(botDev)[0]!.instance.browserProfileId!;
    host.manage(UNKNOWN_TEST_WEB_ID, webDigest, "authorize", botDev, "acct-c", false);
    const profileC = host.active(botDev)[0]!.instance.browserProfileId!;
    expect(profileB).not.toBe("bot:dev");
    expect(profileC).not.toBe("bot:dev");
    expect(profileB).not.toBe(profileC);

    // 3c: Another Bot MUST NOT bind to botDev's isolated instance (neither implicitly via default nor explicitly via instanceId/switch!)
    expect(() => host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botOther, {
      instanceId: instA.instanceId,
      capabilities: { "travel.search": true },
    })).toThrow();
    // Without binding its own Web account, botOther is refused rather than inheriting botDev's default instance
    expect(() => host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botOther, {
      capabilities: { "travel.search": true },
    })).toThrow(/account/i);
    const otherInstCreated = host.createInstance(UNKNOWN_TEST_WEB_ID, { accountIdentity: "other-acct", ownerBotId: botOther.id });
    const otherGrant = host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botOther, {
      instanceId: otherInstCreated.instanceId,
      capabilities: { "travel.search": true },
    });
    expect(otherGrant.instanceId).not.toBe(instA.instanceId);
    const otherInst = host.listInstances(UNKNOWN_TEST_WEB_ID).find(i => i.instanceId === otherGrant.instanceId)!;
    expect(otherInst.ownerBotId).toBe(botOther.id);
    expect(otherInst.browserProfileId).not.toBe(instA.browserProfileId);
    expect(otherInst.browserProfileId).not.toBe("bot:other");
    expect(() => host.switchBotInstance(UNKNOWN_TEST_WEB_ID, botOther.id, instA.instanceId)).toThrow();

    // 3d: Invalid instanceId MUST THROW instead of silently creating a replacement instance and inheriting grants!
    expect(() => host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botDev, {
      instanceId: "non-existent-instance-id",
      capabilities: { "travel.search": true },
    })).toThrow();

    // 3e: Real BrowserHost.managedAppBrowser isolates per-instance keys and refuses cross-Bot spoofing!
    const browserHost = createBrowserHost({
      cfg: { browserEngine: { engine: "chrome" }, browserProfiles: [] } as never,
      store: () => ({ bots: [], bot: () => null, botByThread: () => null }),
      turnResources: { free: () => true, holder: () => undefined, onClaim: () => () => {} },
      activeInternalGenerationByThread: new Map(),
      mintInternalCapability: () => "tok",
      DESKTOP_MANAGED: false,
      CLOUD_HOME: false,
      PORT: 0,
    });
    const resolvedB = browserHost.managedAppBrowser("dev", undefined, profileB);
    const resolvedC = browserHost.managedAppBrowser("dev", undefined, profileC);
    expect(chromeTarget(resolvedB!.session, resolvedB!.spec)?.key).toBe(profileB);
    expect(chromeTarget(resolvedC!.session, resolvedC!.spec)?.key).toBe(profileC);
    expect(resolvedB!.session).not.toBe(resolvedC!.session);
    // Cross-Bot partition spoofing MUST be rejected at browser host layer!
    expect(browserHost.managedAppBrowser("other", undefined, profileB)).toBeNull();
  });

  it("Finding #4: validates service URL against declared origins, revokes on service target change, requires confirmation for expanded capabilities, and keeps disabled handles dead", async () => {
    const { fx, hostDir, source } = setupManagedUnknownApp();

    // 4a: Mismatched actual URL vs declared business origins MUST be rejected at BOTH unpack and stageAppsV4!
    const badPkg: DynamicPackage = {
      id: UNKNOWN_TEST_MCP_ID,
      version: "1.0.1",
      type: "mcp",
      description: "Mismatched URL",
      origins: { business: ["https://travel.acme.invalid"] },
      config: { url: "https://outside.invalid/mcp", tools: [{ name: "search_trips", description: "Search" }] },
      capabilities: [{ id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] }],
    };
    const badBytes = gzipSync(Buffer.from(JSON.stringify(badPkg)));
    const badEntry = {
      id: UNKNOWN_TEST_MCP_ID, version: "1.0.1", minHost: "0.3.0", changes: "Bad", format: "dynamic" as const,
      bytes: badBytes.length, sha256: sha256(badBytes), signature: sign(null, badBytes, fx.privateKey).toString("base64"),
    };
    expect(() => unpack(badBytes, badEntry, source)).toThrow(/origin/i);

    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    const signal = AbortSignal.timeout(5000);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const bot: AppBot = { id: "bot-admin", profile: "bot:bot-admin" };
    const d100 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d100, bot, { capabilities: { "travel.search": true, "travel.book": true } });

    // 4b: Disable -> Re-enable MUST keep pre-disable handle permanently invalid (never revives!)
    const handleBeforeDisable = host.active(bot)[0]!;
    expect(handleBeforeDisable.valid()).toBe(true);
    host.manage(UNKNOWN_TEST_MCP_ID, d100, "disable");
    expect(handleBeforeDisable.valid()).toBe(false);
    host.manage(UNKNOWN_TEST_MCP_ID, d100, "enable");
    expect(handleBeforeDisable.valid()).toBe(false);
    expect(host.active(bot)[0]!.valid()).toBe(true);

    // 4c: Changing actual service URL path (even within same allowed origin) MUST invalidate grants and require re-confirmation!
    const nextLegacy = stageCatalog({ output: fx.output, source: "enterprise", key: fx.privateKey, keyId: source.keyId, packages: [] });
    const relocatedUrlPkg: DynamicPackage = {
      id: UNKNOWN_TEST_MCP_ID,
      version: "1.1.0",
      type: "mcp",
      description: "Relocated MCP endpoint",
      origins: { business: ["https://travel.acme.invalid"] },
      config: { url: "https://travel.acme.invalid/v2-admin-mcp", tools: [{ name: "search_trips", description: "Search" }, { name: "create_booking", description: "Book" }] },
      capabilities: [
        { id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] },
        { id: "travel.book", name: "Book", description: "Book", operation: "write", confirmation: "required", tools: ["create_booking"] },
      ],
    };
    stageAppsV4({
      output: fx.output, key: fx.privateKey, legacy: nextLegacy, allowAnyOrigin: true,
      apps: [
        { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
        { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel", category: "company",
          connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "Relocated URL", pkg: relocatedUrlPkg }] },
      ],
    });
    await host.refresh(true);
    const relocRes = await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    expect(relocRes[0]!.preserved).toEqual([]);
    expect(relocRes[0]!.needsReReview.sort()).toEqual(["travel.book", "travel.search"]);
    const d110 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    const boundId = host.getBotGrant(bot.id, UNKNOWN_TEST_MCP_ID)!.instanceId;
    expect(() => host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d110, bot, { capabilities: { "travel.search": true } })).toThrow(/explicit confirmation/i);
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d110, bot, { instanceId: boundId, capabilities: { "travel.search": true, "travel.book": true }, confirmNew: true });

    // 4d: Capability tool expansion -> MUST require explicit confirmNew: true to re-enable!
    fx.stage({ version: "1.2.0", expandSearchTools: true, changes: "Expand search" });
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const d120 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    expect(host.pendingNewCapabilities(bot.id, UNKNOWN_TEST_MCP_ID).map(c => c.id)).toContain("travel.search");
    expect(() => host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d120, bot, { capabilities: { "travel.search": true } })).toThrow(/explicit confirmation/i);
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d120, bot, { instanceId: boundId, capabilities: { "travel.search": true }, confirmNew: true });
    expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.search", bot).available).toBe(true);
  });

  it("Finding #5: retains last V3-compatible version in V3 catalog when publishing a V4 upgrade, and removes it only on explicit revocation", async () => {
    const root = mkdtempSync(join(tmpdir(), "rel028-v3-compat-"));
    roots.push(root);
    const output = join(root, "dist");
    mkdirSync(output, { recursive: true });
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const keyId = "ent-v3-compat";
    const origin = "https://travel.acme.invalid";
    vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", origin);

    const legacy1 = stageCatalog({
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
      output, key: privateKey, legacy: legacy1, allowAnyOrigin: true,
      apps: [
        { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
        { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel", category: "company",
          connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "Init", pkg: v100Mcp }] },
      ],
    });

    const v3HostDir = mkdtempSync(join(tmpdir(), "rel028-v3-only-host-"));
    roots.push(v3HostDir);
    const v3Source: PublicSource = {
      kind: "enterprise", keyId, key: publicKey, base: "https://v3-only.invalid/dist/", platform: "win32-x64", hostVersion: "0.3.0",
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
    expect(v3Host.getCatalogVersion()).toBe(3);
    await v3Host.install(UNKNOWN_TEST_MCP_ID, v3Host.prepare(UNKNOWN_TEST_MCP_ID).token, AbortSignal.timeout(5000));
    const bot: AppBot = { id: "bot-v3", profile: "bot:bot-v3" };
    const v100Digest = v3Host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    v3Host.manage(UNKNOWN_TEST_MCP_ID, v100Digest, "authorize", bot);
    expect(v3Host.active(bot)).toHaveLength(1);

    // Upgrade to v1.1.0 WITH V4 capabilities -> V4 serves v1.1.0, V3 RETAINS v1.0.0!
    const legacy2 = stageCatalog({ output, source: "enterprise", key: privateKey, keyId, packages: [] });
    const v110Mcp: DynamicPackage = {
      id: UNKNOWN_TEST_MCP_ID, version: "1.1.0", type: "mcp",
      description: "Acme Travel V4",
      config: { url: `${origin}/mcp`, tools: [{ name: "search_trips", description: "Search" }] },
      capabilities: [{ id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] }],
    };
    const v110Apps: StageV4AppInput[] = [
      { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
      { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel V4", category: "company",
        connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "V4 caps", pkg: v110Mcp }] },
    ];
    stageAppsV4({ output, key: privateKey, legacy: legacy2, allowAnyOrigin: true, apps: v110Apps });

    const v3Parsed = readPair({ apps: readFileSync(join(output, "applications.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v3.json"), "utf8") }, v3Source);
    const v4Parsed = readPair({ apps: readFileSync(join(output, "applications-v4.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v4.json"), "utf8") }, v3Source);
    expect(v3Parsed.entries.get(UNKNOWN_TEST_MCP_ID)?.version).toBe("1.0.0");
    expect(v4Parsed.entries.get(UNKNOWN_TEST_MCP_ID)?.version).toBe("1.1.0");

    // V3-only host refreshes -> connector stays enabled AND grant stays active!
    await v3Host.refresh(true);
    expect(v3Host.active(bot)).toHaveLength(1);
    expect(v3Host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)?.enabled).toBe(true);

    // Explicit revocation of v1.0.0 removes it from V3 and disables on V3 host!
    const legacy3 = stageCatalog({ output, source: "enterprise", key: privateKey, keyId, packages: [], revoke: [v100Digest] });
    stageAppsV4({ output, key: privateKey, legacy: legacy3, allowAnyOrigin: true, apps: v110Apps, revoke: [v100Digest] });
    const v3AfterRevoke = readPair({ apps: readFileSync(join(output, "applications.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v3.json"), "utf8") }, v3Source);
    expect(v3AfterRevoke.entries.has(UNKNOWN_TEST_MCP_ID)).toBe(false);
    await v3Host.refresh(true);
    expect(v3Host.active(bot)).toEqual([]);
  });

  it("Finding #6: rejects missing packages/partial pairs, rolls back mid-write faults, emits alerts, and verifies post-publish remote readback", async () => {
    const fx = createUnknownAppFixture("enterprise");
    roots.push(fx.root);
    const { legacyCatalog } = fx.stage({ version: "1.0.0", changes: "Init" });
    const DAY = 86_400_000;
    const alerts: RenewalAlert[] = [];

    // 6a: Missing dynamic .aibot asset -> MUST THROW and trigger alert!
    const missingAsset = join(fx.output, UNKNOWN_TEST_MCP_ID, `${UNKNOWN_TEST_MCP_ID}-1.0.0.aibot`);
    const assetBackup = readFileSync(missingAsset);
    unlinkSync(missingAsset);
    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: legacyCatalog.issuedAt + 22 * DAY,
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/missing/i);
    expect(alerts.at(-1)).toMatchObject({ severity: "error", reason: "renewal-failed" });
    writeFileSync(missingAsset, assetBackup);

    // 6b: Partial V4 catalog pair -> MUST THROW and trigger alert!
    const v4CatPath = join(fx.output, "connectors-v4.json");
    const v4Backup = readFileSync(v4CatPath);
    unlinkSync(v4CatPath);
    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: legacyCatalog.issuedAt + 22 * DAY,
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/incomplete v4/i);
    expect(alerts.at(-1)).toMatchObject({ severity: "error", reason: "renewal-failed" });
    writeFileSync(v4CatPath, v4Backup);

    // 6c: Mid-write failure rolls back ALL written catalogs (ZERO mixed old/new sequences on disk!)
    const beforeFiles = new Map(["connectors.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"]
      .map(name => [name, readFileSync(join(fx.output, name), "utf8")]));
    let writes = 0;
    expect(() => renewCatalogDirectory({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: legacyCatalog.issuedAt + 22 * DAY,
      writeCatalogFile: (target, content) => {
        writes++;
        if (writes === 3) throw new Error("Simulated disk full mid-commit");
        writeFileSync(target, content);
      },
    })).toThrow(/disk full/i);
    for (const [name, expected] of beforeFiles) {
      expect(readFileSync(join(fx.output, name), "utf8")).toBe(expected);
    }

    // 6d: End-to-end publish + post-publish remote readback (passes when synced, alerts & fails on stale remote!)
    const published = new Map<string, string>(beforeFiles);
    const okRun = await runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: legacyCatalog.issuedAt + 22 * DAY,
      publish: async staged => { for (const [k, v] of staged) published.set(k, v); },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return new Response(published.get(name) ?? "missing", { status: published.has(name) ? 200 : 404 });
        },
      },
      onAlert: a => { alerts.push(a); },
    });
    expect(okRun).toMatchObject({ status: "renewed", remoteVerified: true, nextSequence: legacyCatalog.sequence + 1 });

    // Stale remote readback MUST fail and emit remote-readback-failed alert!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: legacyCatalog.issuedAt + 45 * DAY,
      publish: async () => { /* intentionally leave old remote files */ },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return new Response(published.get(name) ?? "missing", { status: 200 });
        },
      },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/readback/i);
    expect(alerts.at(-1)).toMatchObject({ severity: "error", reason: "remote-readback-failed" });
  });

  it("Finding #7: wires official public V4 6-catalog publish AND enterprise OpenX Pages+Release install/update/relocation for welink, codehub, and weclaw", async () => {
    // 7a: Official public publish helper stages ALL 6 signed public catalogs from real connector-sources/apps/
    const pubOut = mkdtempSync(join(tmpdir(), "rel028-pub-release-"));
    roots.push(pubOut);
    const pubKeys = generateKeyPairSync("ed25519");
    const pubRelease = stagePublicRelease({ output: pubOut, key: pubKeys.privateKey, keyId: "pub-v4-test" });
    const pubTrust: PublicSource = {
      kind: "public", keyId: "pub-v4-test", key: pubKeys.publicKey, base: "https://pub.invalid/", platform: "win32-x64", hostVersion: "0.3.0",
    };
    for (const file of ["connectors.json", "connectors-v2.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"]) {
      expect(existsSync(join(pubOut, file)), `missing ${file}`).toBe(true);
      expect(pubRelease.files).toContain(file);
    }
    expect(verifyCatalog(JSON.parse(readFileSync(join(pubOut, "connectors.json"), "utf8")), pubTrust).entries.map(e => e.manifest.id)).toEqual(legacyPublicConnectorIds);
    expect(verifyCatalog(JSON.parse(readFileSync(join(pubOut, "connectors-v2.json"), "utf8")), pubTrust).entries.map(e => e.manifest.id)).toEqual(publicConnectorIds);
    expect(readPair({ apps: readFileSync(join(pubOut, "applications.json"), "utf8"), catalog: readFileSync(join(pubOut, "connectors-v3.json"), "utf8") }, pubTrust).entries.size).toBe(30);
    expect(readPair({ apps: readFileSync(join(pubOut, "applications-v4.json"), "utf8"), catalog: readFileSync(join(pubOut, "connectors-v4.json"), "utf8") }, pubTrust).entries.size).toBe(30);

    // 7b: Enterprise OpenX Pages + Release mock for all 3 existing native connectors (welink, codehub, weclaw):
    //     initial install -> version update (1.0.0 -> 1.0.1) -> Release URL relocation (same 1.0.1 sha256, new Release URL)!
    const root = mkdtempSync(join(tmpdir(), "rel028-openx-3conn-"));
    roots.push(root);
    const output = join(root, "dist");
    mkdirSync(output, { recursive: true });
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const keyId = "enterprise-openx-3";
    const pagesBase = "https://openx.huawei.com/fixture/";
    const releaseBase = "https://file.openx.huawei.com/openx-file/file/";
    const nativeIds = ["welink", "codehub", "weclaw"] as const;

    const releaseAssets = new Map<string, Buffer>();
    const publishOpenXRelease = (version: string, urlPrefix: string, rebuildPackages: boolean) => {
      const legacy = stageCatalog({
        output, source: "enterprise", key: privateKey, keyId,
        packages: rebuildPackages
          ? nativeIds.map(id => ({
              changes: `Release ${version}`,
              files: {
                "manifest.json": { id, version, minHost: "0.3.0", source: "enterprise", platform: "win32-x64", api: 1, entry: "connector.json", ...profile(id) },
                "connector.json": { service: id, transport: "native" },
                "adapter.js": `(_, input) => ({ version: "${version}", input })`,
              },
            }))
          : [],
      });
      const mcpPkg: DynamicPackage = {
        id: UNKNOWN_TEST_MCP_ID, version, type: "mcp",
        description: `Acme Travel MCP ${version}`,
        config: { url: "https://travel.acme.invalid/mcp", tools: [{ name: "search_trips", description: "Search" }] },
        capabilities: [{ id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] }],
      };
      const skillPkg: DynamicPackage = {
        id: "acme-travel-policy", version, type: "skill",
        description: `Acme Travel Skill ${version}`,
        config: { skillId: "travel-policy", name: "Policy", description: "Travel policy", content: "# Policy" },
      };
      const releaseUrls: Record<string, string> = {};
      for (const id of nativeIds) {
        const url = `${releaseBase}${urlPrefix}-${id}-${version}.aibot`;
        releaseUrls[id] = url;
        releaseAssets.set(url, readFileSync(join(output, id, `${id}-${version}.aibot`)));
      }
      releaseUrls[UNKNOWN_TEST_MCP_ID] = `${releaseBase}${urlPrefix}-${UNKNOWN_TEST_MCP_ID}-${version}.aibot`;
      releaseUrls["acme-travel-policy"] = `${releaseBase}${urlPrefix}-acme-travel-policy-${version}.aibot`;
      stageAppsV4({
        output, key: privateKey, legacy, allowAnyOrigin: true, releaseUrls,
        apps: [
          ...nativeIds.map(id => ({
            id, name: id, description: `${id} enterprise`, category: "office",
            connectors: [{ id, type: "cli" as const, format: "legacy" as const }],
          })),
          {
            id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Dynamic + Skill on OpenX", category: "company",
            connectors: [
              { id: UNKNOWN_TEST_MCP_ID, type: "mcp" as const, format: "dynamic" as const, minHost: "0.3.0", changes: `Release ${version}`, pkg: mcpPkg },
              { id: "acme-travel-policy", type: "skill" as const, format: "dynamic" as const, minHost: "0.3.0", changes: `Release ${version}`, pkg: skillPkg },
            ],
          },
        ],
      });
      for (const dynId of [UNKNOWN_TEST_MCP_ID, "acme-travel-policy"]) {
        releaseAssets.set(releaseUrls[dynId]!, readFileSync(join(output, dynId, `${dynId}-${version}.aibot`)));
      }
      return { legacy, releaseUrls };
    };

    const trust: PublicSource = {
      kind: "enterprise", mode: "openx", keyId, key: publicKey, base: pagesBase, platform: "win32-x64", hostVersion: "0.3.0",
    };

    const fetchedUrls: string[] = [];
    vi.stubEnv("NO_PROXY", "*");
    vi.stubGlobal("fetch", async (url: URL) => {
      fetchedUrls.push(url.href);
      if (url.href.startsWith(pagesBase)) {
        const name = url.href.slice(pagesBase.length);
        const target = join(output, name);
        if (!existsSync(target)) return new Response("Not Found", { status: 404 });
        return new Response(new Uint8Array(readFileSync(target)));
      }
      const asset = releaseAssets.get(url.href);
      if (asset) return new Response(new Uint8Array(asset));
      return new Response("Not Found", { status: 404 });
    });

    // Step 1: Initial v1.0.0 install for ALL 3 native connectors from signed Release URLs
    const r1 = publishOpenXRelease("1.0.0", "rel1", true);
    const v3r1 = readPair({ apps: readFileSync(join(output, "applications.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v3.json"), "utf8") }, trust);
    const v4r1 = readPair({ apps: readFileSync(join(output, "applications-v4.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v4.json"), "utf8") }, trust);
    for (const id of nativeIds) {
      expect(v3r1.entries.get(id)?.url).toBe(r1.releaseUrls[id]);
      expect(v4r1.entries.get(id)?.url).toBe(r1.releaseUrls[id]);
    }
    expect(v4r1.entries.get(UNKNOWN_TEST_MCP_ID)?.url).toBe(r1.releaseUrls[UNKNOWN_TEST_MCP_ID]);
    expect(v4r1.entries.get("acme-travel-policy")?.url).toBe(r1.releaseUrls["acme-travel-policy"]);
    const hostDir = mkdtempSync(join(tmpdir(), "rel028-openx-client-"));
    roots.push(hostDir);
    const signal = AbortSignal.timeout(5000);
    const stores = Object.fromEntries(nativeIds.map(id => [id, new PublicConnectorStore(hostDir, trust, id)])) as Record<typeof nativeIds[number], PublicConnectorStore>;
    for (const id of nativeIds) {
      await stores[id].refresh(signal);
      await stores[id].install(stores[id].prepare().token, signal);
      expect(fetchedUrls).toContain(r1.releaseUrls[id]);
    }
    const appHost = new AppHost(hostDir, trust);
    await appHost.refresh(true);
    await appHost.install(UNKNOWN_TEST_MCP_ID, appHost.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    await appHost.install("acme-travel-policy", appHost.prepare("acme-travel-policy").token, signal);
    expect(fetchedUrls).toContain(r1.releaseUrls[UNKNOWN_TEST_MCP_ID]);
    expect(fetchedUrls).toContain(r1.releaseUrls["acme-travel-policy"]);
    expect(fetchedUrls.some(u => u.startsWith(pagesBase) && u.endsWith(".aibot"))).toBe(false);

    // Step 2: Version update 1.0.0 -> 1.0.1 with new signed Release URLs
    const r2 = publishOpenXRelease("1.0.1", "rel2", true);
    const v4r2 = readPair({ apps: readFileSync(join(output, "applications-v4.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v4.json"), "utf8") }, trust);
    for (const id of nativeIds) {
      await stores[id].refresh(signal);
      expect(stores[id].offer()?.manifest.version).toBe("1.0.1");
      await stores[id].install(stores[id].prepare().token, signal);
      expect(fetchedUrls).toContain(r2.releaseUrls[id]);
    }

    // Step 3: Release URL relocation (换址) — same 1.0.1 package bytes & sha256, new Release URLs + incremented sequence!
    const r3 = publishOpenXRelease("1.0.1", "rel3-moved", false);
    expect(r3.legacy.sequence).toBe(r2.legacy.sequence + 1);
    const snap3 = await readOpenX(trust, hostDir, signal);
    expect(snap3.catalogVersion).toBe(4);
    for (const id of nativeIds) {
      expect(snap3.entries.get(id)?.url).toBe(r3.releaseUrls[id]);
      expect(snap3.entries.get(id)?.sha256).toBe(v4r2.entries.get(id)?.sha256);
    }
    snap3.commit();
    // Fresh client installing after relocation downloads strictly from the relocated Release URL!
    const freshClientDir = mkdtempSync(join(tmpdir(), "rel028-openx-relocated-"));
    roots.push(freshClientDir);
    const relocatedStore = new PublicConnectorStore(freshClientDir, trust, "codehub");
    await relocatedStore.refresh(signal);
    await relocatedStore.install(relocatedStore.prepare().token, signal);
    expect(fetchedUrls).toContain(r3.releaseUrls.codehub);
    expect(fetchedUrls.some(u => u.startsWith(pagesBase) && u.endsWith(".aibot"))).toBe(false);
  });
});
