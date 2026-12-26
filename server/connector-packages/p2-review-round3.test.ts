import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { stageAppsV4 } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { dynamicPackage, type DynamicPackage } from "./app-catalog.ts";
import { AppHost, type AppBot } from "./app-host.ts";
import type { FailureFallbackDecision, LoadedCapabilityBundle } from "./app-router.ts";
import { ManagedApps } from "./managed-apps.ts";
import {
  createUnknownAppFixture,
  UNKNOWN_TEST_APP_ID,
  UNKNOWN_TEST_MCP_ID,
  UNKNOWN_TEST_ORIGINS,
  UNKNOWN_TEST_WEB_ID,
} from "./testing/unknown-app-fixture.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function setupRound3Fixture(...installIds: string[]) {
  const fixture = createUnknownAppFixture("enterprise");
  onTestFinished(() => rmSync(fixture.root, { recursive: true, force: true }));
  const initial = fixture.stage({ version: "1.0.0", changes: "Initial" });

  vi.stubEnv("AI_BOT_DESKTOP_PARENT", undefined);
  vi.stubEnv("AI_BOT_PUBLIC_CONNECTOR_SOURCE", undefined);
  vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", UNKNOWN_TEST_ORIGINS.join(","));
  vi.stubEnv("AI_BOT_PUBLIC_APP_ORIGINS", UNKNOWN_TEST_ORIGINS.join(","));
  vi.stubEnv("NO_PROXY", "*");

  const configPath = join(fixture.root, "enterprise-source.json");
  writeFileSync(configPath, JSON.stringify({
    base: fixture.source.base,
    keyId: fixture.keyId,
    publicKey: fixture.publicKey.export({ format: "pem", type: "spki" }).toString(),
  }));
  vi.stubEnv("AI_BOT_ENTERPRISE_CONNECTOR_CONFIG", configPath);

  const botDev: AppBot = { id: "bot-dev", name: "Dev Bot", profile: "bot:bot-dev" };
  const dataDir = mkdtempSync(join(tmpdir(), "rel028-p2-r3-"));
  onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));

  const createManager = () => new ManagedApps(dataDir, "0.3.0", () => [botDev]);
  const apps = createManager();
  const host = (apps as unknown as { hosts: AppHost[] }).hosts.find(h => h.kind === "enterprise")!;

  async function install(targetHost: AppHost, ...ids: string[]) {
    await targetHost.refresh(true);
    for (const id of ids) {
      await targetHost.install(id, targetHost.prepare(id).token, AbortSignal.timeout(5000));
    }
  }
  async function stage(...pkgs: DynamicPackage[]) {
    const legacy = stageCatalog({ output: fixture.output, key: fixture.privateKey, keyId: fixture.keyId, source: "enterprise", packages: [] });
    stageAppsV4({
      output: fixture.output,
      key: fixture.privateKey,
      legacy,
      allowAnyOrigin: true,
      apps: [
        { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
        {
          id: UNKNOWN_TEST_APP_ID,
          name: "Acme Travel",
          description: "Travel app",
          category: "company",
          connectors: pkgs.map(pkg => ({ id: pkg.id, type: pkg.type, format: "dynamic" as const, minHost: "0.3.0", changes: "Round-3 regression", pkg })),
        },
      ],
    });
    await install(host, ...pkgs.map(p => p.id));
  }
  function createAccount(targetHost: AppHost, id: string, accountIdentity: string) {
    return targetHost.createInstance(id, { accountIdentity, ownerBotId: botDev.id });
  }
  function grant(
    targetHost: AppHost,
    id: string,
    instanceId: string,
    capabilities: Record<string, boolean> = { "travel.search": true },
    confirmNew = false,
  ) {
    const item = targetHost.list().flatMap(a => a.sources).find(s => s.key === `${targetHost.kind}:${id}`)!;
    targetHost.setBotCapabilities(id, item.digest!, botDev, {
      instanceId,
      capabilities,
      confirmAccountSwitch: true,
      confirmNew,
    });
  }

  if (installIds.length > 0) await install(host, ...installIds);

  const makeTurn = (threadId?: string, turnId = "turn-1", browser?: (profile?: string) => Promise<never>) => ({
    bot: botDev,
    ...(threadId ? { threadId, turnId } : {}),
    valid: () => true,
    signal: AbortSignal.timeout(10000),
    notify: vi.fn(),
    takeover: vi.fn(),
    browser: browser ?? vi.fn(async () => { throw Error("browser reached"); }),
  });

  async function probe(
    manager: ManagedApps,
    threadId: string | undefined,
    opts?: { selectionId?: string; turnId?: string; key?: string; tool?: string },
  ) {
    let profile: string | undefined;
    try {
      await manager.invoke(
        {
          key: opts?.key ?? `enterprise:${UNKNOWN_TEST_WEB_ID}`,
          tool: opts?.tool ?? "query",
          input: {},
          ...(opts?.selectionId ? { selectionId: opts.selectionId } : {}),
        },
        makeTurn(threadId, opts?.turnId ?? "turn-1", async p => { profile = p; throw Error("stop-before-browser"); }),
      );
    } catch (err) {
      return { profile, reason: err instanceof Error ? err.message : String(err) };
    }
    throw Error("expected mock browser rejection");
  }

  type McpPkg = Extract<DynamicPackage, { type: "mcp" }>;
  type WebPkg = Extract<DynamicPackage, { type: "web" }>;

  return {
    fixture,
    dataDir,
    initial: { ...initial, mcpPkg: initial.mcpPkg as McpPkg, webPkg: initial.webPkg as WebPkg },
    apps,
    host,
    botDev,
    createManager,
    install,
    stage,
    createAccount,
    grant,
    makeTurn,
    probe,
  };
}

function stubMockMcp(listSchema?: Record<string, unknown>) {
  const methods: string[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { id?: number; method?: string };
    if (body.method) methods.push(body.method);
    if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (body.method === "tools/call") throw Error("Mock MCP failure");
    const result = body.method === "initialize"
      ? { protocolVersion: "2025-06-18" }
      : {
          tools: [{
            name: "search_trips",
            annotations: { readOnlyHint: true },
            inputSchema: listSchema ?? {
              type: "object",
              properties: { tripRef: { type: "string" } },
              required: ["tripRef"],
            },
          }],
        };
    return Response.json({ jsonrpc: "2.0", id: body.id, result });
  });
  return methods;
}

describe("REL028 P2 Round-3 review regressions", () => {
  it("R3 #1 (A1/A2/A3): isolates legacy discovery and Step-2 selections per trusted thread while honoring same-turn legacy rediscovery", async () => {
    const { apps, host, botDev, createAccount, grant, makeTurn, probe } = await setupRound3Fixture(UNKNOWN_TEST_WEB_ID);
    const alice = createAccount(host, UNKNOWN_TEST_WEB_ID, "Alice");
    const bob = createAccount(host, UNKNOWN_TEST_WEB_ID, "Bob");
    grant(host, UNKNOWN_TEST_WEB_ID, alice.instanceId, { "travel.search": true, "travel.fill": true });

    // A2: Thread A legacy discovery is unaffected by Thread B's Step-2 fill selection while account is unchanged.
    await apps.invoke({}, makeTurn("A"));
    expect((await probe(apps, "A")).profile).toBe(alice.browserProfileId);
    const fillOnB = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.fill",
      explicitConnectorId: UNKNOWN_TEST_WEB_ID,
    }, makeTurn("B")) as LoadedCapabilityBundle;
    expect(fillOnB.webActions).toEqual(["fill"]);
    expect((await probe(apps, "A")).profile).toBe(alice.browserProfileId);

    // A3: Same thread & turn Step-2 fill followed by legacy {} rediscovery allows query without selectionId,
    // while explicitly passing fill's selectionId still rejects query.
    const fillOnA = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.fill",
      explicitConnectorId: UNKNOWN_TEST_WEB_ID,
    }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(fillOnA.selectionId).toBeTruthy();
    await apps.invoke({}, makeTurn("A"));
    expect((await probe(apps, "A")).profile).toBe(alice.browserProfileId);
    expect((await probe(apps, "A", { selectionId: fillOnA.selectionId })).profile).toBeUndefined();

    // A1: Switching to Bob + Thread B Step-2 load + Thread B legacy {} rediscovery must NEVER retarget Thread A to Bob.
    host.switchBotInstance(UNKNOWN_TEST_WEB_ID, botDev.id, bob.instanceId);
    const bobLoad = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      explicitConnectorId: UNKNOWN_TEST_WEB_ID,
    }, makeTurn("B")) as LoadedCapabilityBundle;
    expect(bobLoad.selection.ok && bobLoad.selection.selected.accountIdentity).toBe("Bob");
    expect((await probe(apps, "A")).profile).toBeUndefined();
    await apps.invoke({}, makeTurn("B"));
    expect((await probe(apps, "B")).profile).toBe(bob.browserProfileId);
    expect((await probe(apps, "A")).profile).toBeUndefined();
  });

  it("R3 #2 (B1/B3): enforces session account/connector/source locks even when explicitConnectorId or explicitType is supplied", async () => {
    const { apps, host, botDev, install, createAccount, grant, makeTurn, probe } = await setupRound3Fixture(UNKNOWN_TEST_MCP_ID, UNKNOWN_TEST_WEB_ID);
    const alice = createAccount(host, UNKNOWN_TEST_WEB_ID, "Alice");
    const bob = createAccount(host, UNKNOWN_TEST_WEB_ID, "Bob");
    grant(host, UNKNOWN_TEST_WEB_ID, alice.instanceId);
    grant(host, UNKNOWN_TEST_MCP_ID, createAccount(host, UNKNOWN_TEST_MCP_ID, "Alice").instanceId);

    const sessionReq = {
      action: "load" as const,
      source: "enterprise" as const,
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      sessionBinding: {
        connectorId: UNKNOWN_TEST_WEB_ID,
        instanceId: alice.instanceId,
        accountIdentity: "Alice",
        sessionId: "trip-1",
      },
    };

    // Valid combined explicit + sessionBinding succeeds on Alice and preserves sessionId.
    const bound = await apps.invoke({ ...sessionReq, explicitType: "web" }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(bound.ok).toBe(true);
    expect(bound.selection.ok && bound.selection.selected.accountIdentity).toBe("Alice");
    expect(bound.selection.ok && bound.selection.selected.sessionId).toBe("trip-1");

    // Conflicting explicit connector/type against pinned session is rejected.
    const conflictConn = await apps.invoke({ ...sessionReq, explicitConnectorId: UNKNOWN_TEST_MCP_ID }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(conflictConn.ok).toBe(false);
    const conflictType = await apps.invoke({ ...sessionReq, explicitType: "mcp" }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(conflictType.ok).toBe(false);

    // B3: Adding same-ID public app with omitted source refuses ambiguous routing (both explicitConnectorId and explicitType).
    const pubFixture = createUnknownAppFixture("public");
    onTestFinished(() => rmSync(pubFixture.root, { recursive: true, force: true }));
    pubFixture.stage({ version: "1.0.0", changes: "Public" });
    vi.stubGlobal("fetch", async (url: unknown) => {
      const href = new URL(String(url)).href;
      if (!href.startsWith(pubFixture.source.base)) throw Error("offline");
      return new Response(new Uint8Array(pubFixture.readDist(href.slice(pubFixture.source.base.length))));
    });
    const pubHost = new AppHost(join(pubFixture.root, "public"), pubFixture.source);
    await install(pubHost, UNKNOWN_TEST_WEB_ID);
    const pubBob = createAccount(pubHost, UNKNOWN_TEST_WEB_ID, "Bob");
    grant(pubHost, UNKNOWN_TEST_WEB_ID, pubBob.instanceId);
    (apps as unknown as { hosts: AppHost[] }).hosts = [pubHost, host];

    const noSource = { ...sessionReq, source: undefined };
    const ambigConn = await apps.invoke({ ...noSource, explicitConnectorId: UNKNOWN_TEST_WEB_ID }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(ambigConn.ok).toBe(false);
    const ambigType = await apps.invoke({ ...noSource, explicitType: "web" }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(ambigType.ok).toBe(false);
    const ambigExplicitOnly = await apps.invoke({
      action: "load",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      explicitConnectorId: UNKNOWN_TEST_WEB_ID,
    }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(ambigExplicitOnly.ok).toBe(false);

    // B1: After switching enterprise Web to Bob, both explicitConnectorId and explicitType reject Alice's pinned session.
    (apps as unknown as { hosts: AppHost[] }).hosts = [host];
    host.switchBotInstance(UNKNOWN_TEST_WEB_ID, botDev.id, bob.instanceId);
    const afterSwitchConn = await apps.invoke({ ...sessionReq, explicitConnectorId: UNKNOWN_TEST_WEB_ID }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(afterSwitchConn.ok).toBe(false);
    const afterSwitchType = await apps.invoke({ ...sessionReq, explicitType: "web" }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(afterSwitchType.ok).toBe(false);
    expect((await probe(apps, "A", { selectionId: bound.selectionId })).profile).toBeUndefined();
  });

  it("R3 #3 (C1/C2): isolates fallback origins and explicit selectionIds per trusted thread and fails closed for uninvolved threads", async () => {
    const { apps, host, initial, stage, createAccount, grant, makeTurn } = await setupRound3Fixture();
    const withScope = <T extends DynamicPackage>(pkg: T, version: string, resourceScope: string): T => ({
      ...pkg,
      version,
      capabilities: pkg.capabilities?.map(c => c.id === "travel.search" ? { ...c, resourceScope } : c),
    });
    const webPkg = withScope(initial.webPkg, "1.1.0", "all-company");
    await stage(withScope(initial.mcpPkg, "1.1.0", "assigned"), webPkg);
    const mcpInst = createAccount(host, UNKNOWN_TEST_MCP_ID, "Alice");
    grant(host, UNKNOWN_TEST_MCP_ID, mcpInst.instanceId);
    grant(host, UNKNOWN_TEST_WEB_ID, createAccount(host, UNKNOWN_TEST_WEB_ID, "Alice").instanceId);

    const methods = stubMockMcp();
    const failOn = async (threadId: string) => {
      const choice = await apps.invoke({
        action: "load",
        source: "enterprise",
        appId: UNKNOWN_TEST_APP_ID,
        capabilityId: "travel.search",
        explicitConnectorId: UNKNOWN_TEST_MCP_ID,
      }, makeTurn(threadId)) as LoadedCapabilityBundle;
      expect(choice.ok).toBe(true);
      const t = makeTurn(threadId);
      t.notify.mockImplementation((k: string) => {
        (apps as unknown as { pending: Map<string, { answer(ok: boolean): void }> }).pending.get(k)?.answer(true);
      });
      await expect(apps.invoke({
        key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
        tool: "search_trips",
        input: { tripRef: "r3" },
        selectionId: choice.selectionId,
      }, t)).rejects.toThrow();
      return choice.selectionId!;
    };

    const selA = await failOn("A");
    await stage(withScope(initial.mcpPkg, "1.2.0", "all-company"), webPkg);
    grant(host, UNKNOWN_TEST_MCP_ID, mcpInst.instanceId, { "travel.search": true }, true);
    const selB = await failOn("B");
    expect(methods.filter(m => m === "tools/call")).toHaveLength(2);

    const askFallback = (threadId?: string, selectionId?: string) => apps.invoke({
      action: "fallback",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID,
      failedAccountIdentity: "Alice",
      failureKind: "timeout",
      ...(selectionId ? { selectionId } : {}),
    }, makeTurn(threadId)) as Promise<FailureFallbackDecision>;

    // Own IDs and own omitted-ID threads each keep their own scope.
    expect((await askFallback("A", selA)).allowCrossWayFallback).toBe(false);
    expect((await askFallback("B", selB)).allowCrossWayFallback).toBe(true);
    expect((await askFallback("A")).allowCrossWayFallback).toBe(false);
    expect((await askFallback("B")).allowCrossWayFallback).toBe(true);

    // C2: Thread A cannot borrow Thread B's selectionId; unscoped caller cannot borrow Thread B's selectionId either.
    expect((await askFallback("A", selB)).allowCrossWayFallback).toBe(false);
    expect((await askFallback(undefined, selB)).allowCrossWayFallback).toBe(false);

    // Uninvolved Thread C with no recorded failure fails closed instead of inheriting current upgraded metadata.
    expect((await askFallback("C")).allowCrossWayFallback).toBe(false);

    // Same thread A on a second turn fails with upgraded all-company scope: turn-1 stays assigned, turn-2 is all-company, turn-3 fails closed as ambiguous.
    const failOnTurn = async (threadId: string, turnId: string) => {
      const choice = await apps.invoke({
        action: "load",
        source: "enterprise",
        appId: UNKNOWN_TEST_APP_ID,
        capabilityId: "travel.search",
        explicitConnectorId: UNKNOWN_TEST_MCP_ID,
      }, makeTurn(threadId, turnId)) as LoadedCapabilityBundle;
      const t = makeTurn(threadId, turnId);
      t.notify.mockImplementation((k: string) => {
        (apps as unknown as { pending: Map<string, { answer(ok: boolean): void }> }).pending.get(k)?.answer(true);
      });
      await expect(apps.invoke({
        key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
        tool: "search_trips",
        input: { tripRef: "r3-turn2" },
        selectionId: choice.selectionId,
      }, t)).rejects.toThrow();
    };
    await failOnTurn("A", "turn-2");
    const askOnTurn = (threadId: string, turnId: string) => apps.invoke({
      action: "fallback",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID,
      failedAccountIdentity: "Alice",
      failureKind: "timeout",
    }, makeTurn(threadId, turnId)) as Promise<FailureFallbackDecision>;
    expect((await askOnTurn("A", "turn-1")).allowCrossWayFallback).toBe(false);
    expect((await askOnTurn("A", "turn-2")).allowCrossWayFallback).toBe(true);
    expect((await askOnTurn("A", "turn-3")).allowCrossWayFallback).toBe(false);
  });

  it("R3 #4 (B2): recovers damaged session registry from backup and fails closed on unrecoverable corruption while keeping new chats working", async () => {
    const { apps, host, botDev, dataDir, createManager, createAccount, grant, makeTurn } = await setupRound3Fixture(UNKNOWN_TEST_WEB_ID);
    const alice = createAccount(host, UNKNOWN_TEST_WEB_ID, "Alice");
    const bob = createAccount(host, UNKNOWN_TEST_WEB_ID, "Bob");
    grant(host, UNKNOWN_TEST_WEB_ID, alice.instanceId);

    const reqFor = (inst: typeof alice) => ({
      action: "load" as const,
      source: "enterprise" as const,
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      sessionBinding: {
        connectorId: UNKNOWN_TEST_WEB_ID,
        instanceId: inst.instanceId,
        accountIdentity: inst.accountIdentity,
        sessionId: "trip-1",
      },
    });

    expect((await apps.invoke(reqFor(alice), makeTurn("A")) as LoadedCapabilityBundle).ok).toBe(true);
    host.switchBotInstance(UNKNOWN_TEST_WEB_ID, botDev.id, bob.instanceId);

    const primaryFile = join(dataDir, "managed-app-sessions.json");
    const backupFile = join(dataDir, "managed-app-sessions.json.bak");
    const corruptFile = join(dataDir, "managed-app-sessions.json.corrupt");

    // Case 1: Primary truncated while backup is intact -> preserves .corrupt and recovers Alice binding from .bak.
    writeFileSync(primaryFile, '{"version":1,"bindings":');
    const recovered = createManager();
    expect(existsSync(corruptFile)).toBe(true);
    expect((await recovered.invoke(reqFor(bob), makeTurn("A")) as LoadedCapabilityBundle).ok).toBe(false);

    // Case 2: Both primary and backup are damaged -> fails closed for resuming sessionId, ordinary new chat still works.
    writeFileSync(primaryFile, '{"version":1,"bindings":');
    writeFileSync(backupFile, "corrupted-backup");
    const degraded = createManager();
    expect((await degraded.invoke(reqFor(bob), makeTurn("A")) as LoadedCapabilityBundle).ok).toBe(false);
    const ordinary = await degraded.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      explicitConnectorId: UNKNOWN_TEST_WEB_ID,
    }, makeTurn("NEW")) as LoadedCapabilityBundle;
    expect(ordinary.ok).toBe(true);
    expect(ordinary.selection.ok && ordinary.selection.selected.accountIdentity).toBe("Bob");
  });

  it("R3 #5 (E1): rejects non-string $ref/$id and nested $defs in both signed packages and live MCP tools/list", async () => {
    const { apps, host, initial, stage, createAccount, grant, makeTurn } = await setupRound3Fixture();
    const withSchema = (inputSchema: Record<string, unknown>) => ({
      ...initial.mcpPkg,
      version: "1.1.0",
      config: {
        ...initial.mcpPkg.config,
        tools: initial.mcpPkg.config.tools.map(t => t.name === "search_trips" ? { ...t, inputSchema } : t),
      },
    });

    expect(dynamicPackage.safeParse(withSchema({ type: "object", properties: { tripRef: { $ref: null } } })).success).toBe(false);
    expect(dynamicPackage.safeParse(withSchema({ type: "object", properties: { tripRef: { $ref: 123 } } })).success).toBe(false);
    expect(dynamicPackage.safeParse(withSchema({ type: "object", properties: { tripRef: { $ref: {} } } })).success).toBe(false);
    expect(dynamicPackage.safeParse(withSchema({ type: "object", properties: { tripRef: { $id: null } } })).success).toBe(false);
    expect(dynamicPackage.safeParse(withSchema({
      type: "object",
      properties: { tripRef: { $defs: { X: { type: "string" } }, type: "string" } },
    })).success).toBe(false);

    // Live MCP tools/list also drops malformed $ref: null via the exact same schema validator.
    const legacyMcp: Extract<DynamicPackage, { type: "mcp" }> = {
      ...initial.mcpPkg,
      version: "1.1.0",
      config: {
        ...initial.mcpPkg.config,
        tools: initial.mcpPkg.config.tools.map(({ inputSchema: _omit, ...rest }) => rest),
      },
    };
    await stage(legacyMcp);
    grant(host, UNKNOWN_TEST_MCP_ID, createAccount(host, UNKNOWN_TEST_MCP_ID, "Alice").instanceId);
    stubMockMcp({ type: "object", properties: { tripRef: { $ref: null } }, required: ["tripRef"] });
    const bundle = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      explicitConnectorId: UNKNOWN_TEST_MCP_ID,
    }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(bundle.ok).toBe(true);
    expect(bundle.tools[0]?.inputSchema).toBeUndefined();
  });
});
