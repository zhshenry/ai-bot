import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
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

async function setupRound4Fixture(...installIds: string[]) {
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
  const dataDir = mkdtempSync(join(tmpdir(), "rel028-p2-r4-"));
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
          connectors: pkgs.map(pkg => ({ id: pkg.id, type: pkg.type, format: "dynamic" as const, minHost: "0.3.0", changes: "Round-4 regression", pkg })),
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

  const makeTurn = (threadId = "A", turnId = "turn-1") => ({
    bot: botDev,
    threadId,
    turnId,
    valid: () => true,
    signal: AbortSignal.timeout(10000),
    notify: vi.fn(),
    takeover: vi.fn(),
    browser: vi.fn(async () => { throw Error("browser reached"); }),
  });

  type McpPkg = Extract<DynamicPackage, { type: "mcp" }>;
  type WebPkg = Extract<DynamicPackage, { type: "web" }>;

  return {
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
  };
}

function stubMockMcp(getSchema?: () => Record<string, unknown>) {
  vi.stubGlobal("fetch", async (_url: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { id?: number; method?: string };
    if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (body.method === "tools/call") throw Error("Mock MCP failure");
    const result = body.method === "initialize"
      ? { protocolVersion: "2025-06-18" }
      : {
          tools: [{
            name: "search_trips",
            annotations: { readOnlyHint: true },
            inputSchema: getSchema ? getSchema() : {
              type: "object",
              properties: { tripRef: { type: "string" } },
              required: ["tripRef"],
            },
          }],
        };
    return Response.json({ jsonrpc: "2.0", id: body.id, result });
  });
}

describe("REL028 P2 Round-4 review regressions", () => {
  it("R4 #1 (A): refuses to commit session binding when primary or backup write fails, and completes both writes on retry", async () => {
    const { apps, host, botDev, dataDir, createManager, createAccount, grant, makeTurn } = await setupRound4Fixture(UNKNOWN_TEST_WEB_ID);
    const alice = createAccount(host, UNKNOWN_TEST_WEB_ID, "Alice");
    const bob = createAccount(host, UNKNOWN_TEST_WEB_ID, "Bob");
    grant(host, UNKNOWN_TEST_WEB_ID, alice.instanceId);

    const reqFor = (inst: typeof alice, sessionId: string) => ({
      action: "load" as const,
      source: "enterprise" as const,
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      sessionBinding: {
        connectorId: UNKNOWN_TEST_WEB_ID,
        instanceId: inst.instanceId,
        accountIdentity: inst.accountIdentity,
        sessionId,
      },
    });

    const primaryFile = join(dataDir, "managed-app-sessions.json");
    const backupFile = join(dataDir, "managed-app-sessions.json.bak");

    // Case 1: Primary write temporarily blocked -> throws, then retry persists both files and rejects Bob after restart.
    mkdirSync(primaryFile);
    try {
      await expect(apps.invoke(reqFor(alice, "trip-a"), makeTurn("A"))).rejects.toThrow();
    } finally {
      renameSync(primaryFile, `${primaryFile}.blocker`);
    }
    const retriedA = await apps.invoke(reqFor(alice, "trip-a"), makeTurn("A")) as LoadedCapabilityBundle;
    expect(retriedA.ok).toBe(true);
    expect(existsSync(primaryFile) && readFileSync(primaryFile, "utf8").includes("trip-a")).toBe(true);
    expect(existsSync(backupFile) && readFileSync(backupFile, "utf8").includes("trip-a")).toBe(true);

    // Case 2: Backup write temporarily blocked -> throws and stays dirty, then retry completes both copies.
    rmSync(backupFile, { force: true });
    mkdirSync(backupFile);
    try {
      await expect(apps.invoke(reqFor(alice, "trip-b"), makeTurn("A"))).rejects.toThrow();
    } finally {
      renameSync(backupFile, `${backupFile}.blocker`);
    }
    const retriedB = await apps.invoke(reqFor(alice, "trip-b"), makeTurn("A")) as LoadedCapabilityBundle;
    expect(retriedB.ok).toBe(true);
    expect(readFileSync(primaryFile, "utf8")).toContain("trip-b");
    expect(readFileSync(backupFile, "utf8")).toContain("trip-b");

    host.switchBotInstance(UNKNOWN_TEST_WEB_ID, botDev.id, bob.instanceId);
    const restarted = createManager();
    expect((await restarted.invoke(reqFor(bob, "trip-a"), makeTurn("A", "turn-2")) as LoadedCapabilityBundle).ok).toBe(false);
    expect((await restarted.invoke(reqFor(bob, "trip-b"), makeTurn("A", "turn-2")) as LoadedCapabilityBundle).ok).toBe(false);

    // Case 3 (Final review A1/A2): Backup replacement fails leaving stale valid backup, then service restarts BEFORE retry;
    // startup must detect primary/backup divergence, repair the stale backup, and protect both sessions even if primary later corrupts.
    host.switchBotInstance(UNKNOWN_TEST_WEB_ID, botDev.id, alice.instanceId);
    renameSync(backupFile, `${backupFile}.previous`);
    mkdirSync(backupFile);
    try {
      await expect(apps.invoke(reqFor(alice, "trip-c"), makeTurn("A"))).rejects.toThrow();
    } finally {
      renameSync(backupFile, `${backupFile}.blocker2`);
      renameSync(`${backupFile}.previous`, backupFile);
    }
    expect(readFileSync(primaryFile, "utf8")).toContain("trip-c");
    expect(readFileSync(backupFile, "utf8")).not.toContain("trip-c");

    const restartedBeforeRetry = createManager();
    const retriedC = await restartedBeforeRetry.invoke(reqFor(alice, "trip-c"), makeTurn("A")) as LoadedCapabilityBundle;
    expect(retriedC.ok).toBe(true);
    expect(readFileSync(backupFile, "utf8")).toContain("trip-c");

    const restartedHost = (restartedBeforeRetry as unknown as { hosts: AppHost[] }).hosts.find(h => h.kind === "enterprise")!;
    restartedHost.switchBotInstance(UNKNOWN_TEST_WEB_ID, botDev.id, bob.instanceId);
    writeFileSync(primaryFile, '{"version":1,"bindings":');
    const recoveredFromBackup = createManager();
    expect((await recoveredFromBackup.invoke(reqFor(bob, "trip-a"), makeTurn("A", "turn-3")) as LoadedCapabilityBundle).ok).toBe(false);
    expect((await recoveredFromBackup.invoke(reqFor(bob, "trip-c"), makeTurn("A", "turn-3")) as LoadedCapabilityBundle).ok).toBe(false);
  });

  it("R4 #2 (B): detects conflicting failures inside the same turn while allowing identical-scope repeat failures", async () => {
    const { apps, host, initial, stage, createAccount, grant, makeTurn } = await setupRound4Fixture();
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
    stubMockMcp();

    const failRead = async (threadId: string, turnId = "turn-1") => {
      const choice = await apps.invoke({
        action: "load",
        source: "enterprise",
        appId: UNKNOWN_TEST_APP_ID,
        capabilityId: "travel.search",
        explicitConnectorId: UNKNOWN_TEST_MCP_ID,
      }, makeTurn(threadId, turnId)) as LoadedCapabilityBundle;
      expect(choice.ok).toBe(true);
      const t = makeTurn(threadId, turnId);
      t.notify.mockImplementation((k: string) => {
        (apps as unknown as { pending: Map<string, { answer(ok: boolean): void }> }).pending.get(k)?.answer(true);
      });
      await expect(apps.invoke({
        key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
        tool: "search_trips",
        input: { tripRef: "r4" },
        selectionId: choice.selectionId,
      }, t)).rejects.toThrow();
      return choice.selectionId!;
    };
    const advice = (threadId: string, selectionId?: string, turnId = "turn-1") => apps.invoke({
      action: "fallback",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID,
      failedAccountIdentity: "Alice",
      failureKind: "timeout",
      ...(selectionId ? { selectionId } : {}),
    }, makeTurn(threadId, turnId)) as Promise<FailureFallbackDecision>;

    // Repeat identical-scope failures in the same turn remain unambiguous.
    const first = await failRead("A", "turn-1");
    await failRead("A", "turn-1");
    const sameScope = await advice("A", undefined, "turn-1");
    expect(sameScope.allowCrossWayFallback).toBe(false);
    expect(sameScope.reason).not.toMatch(/Multiple conflicting/);

    // Upgrade MCP to all-company and fail again in the SAME turn -> current turn AND next turn must both report ambiguity when selectionId is omitted.
    await stage(withScope(initial.mcpPkg, "1.2.0", "all-company"), webPkg);
    grant(host, UNKNOWN_TEST_MCP_ID, mcpInst.instanceId, { "travel.search": true }, true);
    const second = await failRead("A", "turn-1");

    expect((await advice("A", first, "turn-1")).allowCrossWayFallback).toBe(false);
    expect((await advice("A", second, "turn-1")).allowCrossWayFallback).toBe(true);
    const currentOmitted = await advice("A", undefined, "turn-1");
    expect(currentOmitted.allowCrossWayFallback).toBe(false);
    expect(currentOmitted.reason).toMatch(/selectionId/);
    const nextOmitted = await advice("A", undefined, "turn-2");
    expect(nextOmitted.allowCrossWayFallback).toBe(false);
    expect(nextOmitted.reason).toMatch(/selectionId/);
  });

  it("R4 #3 (C): rejects cross-source ambiguity before availability filtering when enterprise source is disabled", async () => {
    const { apps, host, install, createAccount, grant, makeTurn } = await setupRound4Fixture(UNKNOWN_TEST_WEB_ID);
    const alice = createAccount(host, UNKNOWN_TEST_WEB_ID, "Alice");
    grant(host, UNKNOWN_TEST_WEB_ID, alice.instanceId);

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

    const entItem = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!;
    host.manage(UNKNOWN_TEST_WEB_ID, entItem.digest!, "disable");

    const baseReq = { action: "load" as const, appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search" };
    // Unqualified auto-selection, explicitConnectorId, and explicitType all fail closed uniformly.
    expect((await apps.invoke(baseReq, makeTurn("A")) as LoadedCapabilityBundle).ok).toBe(false);
    expect((await apps.invoke({ ...baseReq, explicitConnectorId: UNKNOWN_TEST_WEB_ID }, makeTurn("A")) as LoadedCapabilityBundle).ok).toBe(false);
    expect((await apps.invoke({ ...baseReq, explicitType: "web" }, makeTurn("A")) as LoadedCapabilityBundle).ok).toBe(false);
    // Explicit source selection still respects each source accurately.
    expect((await apps.invoke({ ...baseReq, source: "enterprise" }, makeTurn("A")) as LoadedCapabilityBundle).ok).toBe(false);
    const pubExplicit = await apps.invoke({ ...baseReq, source: "public" }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(pubExplicit.ok).toBe(true);
    expect(pubExplicit.selection.ok && pubExplicit.selection.selected.accountIdentity).toBe("Bob");
  });

  it("R4 #4 (D1/D2): preserves business parameter names like definitions/$defs while rejecting real nested schema definitions and malformed $ref", async () => {
    const { apps, host, initial, stage, createAccount, grant, makeTurn } = await setupRound4Fixture();
    const withSchema = (inputSchema: Record<string, unknown>) => ({
      ...initial.mcpPkg,
      version: "1.1.0",
      config: {
        ...initial.mcpPkg.config,
        tools: initial.mcpPkg.config.tools.map(t => t.name === "search_trips" ? { ...t, inputSchema } : t),
      },
    });

    const definitionsArg = {
      type: "object",
      properties: { definitions: { type: "string" }, $defs: { type: "string" } },
      required: ["definitions"],
    };
    const nestedDefinitionsArg = {
      type: "object",
      properties: { payload: { type: "object", properties: { definitions: { type: "string" } } } },
    };
    expect(dynamicPackage.safeParse(withSchema(definitionsArg)).success).toBe(true);
    expect(dynamicPackage.safeParse(withSchema(nestedDefinitionsArg)).success).toBe(true);

    // Real nested schema keywords and malformed references remain rejected.
    expect(dynamicPackage.safeParse(withSchema({
      type: "object",
      properties: { ref: { type: "string", $defs: { X: { type: "string" } } } },
    })).success).toBe(false);
    expect(dynamicPackage.safeParse(withSchema({
      type: "object",
      properties: { ref: { type: "object", definitions: { X: { type: "string" } } } },
    })).success).toBe(false);
    expect(dynamicPackage.safeParse(withSchema({
      type: "object",
      properties: { ref: { $ref: null } },
    })).success).toBe(false);

    // Live MCP tools/list inspection preserves business parameter named definitions too.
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
    const liveSchema = { type: "object", properties: { definitions: { type: "string" } }, required: ["definitions"] };
    stubMockMcp(() => liveSchema);
    const loaded = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      explicitConnectorId: UNKNOWN_TEST_MCP_ID,
    }, makeTurn("A")) as LoadedCapabilityBundle;
    expect(loaded.ok).toBe(true);
    expect(loaded.tools[0]?.inputSchema).toEqual(liveSchema);
  });
});
