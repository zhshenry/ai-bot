import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { stageAppsV4 } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { dynamicPackage, type DynamicPackage } from "./app-catalog.ts";
import { AppHost, type AppBot } from "./app-host.ts";
import type { FailureFallbackDecision, LoadedCapabilityBundle, ManagedAppsOverview } from "./app-router.ts";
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

async function setupRound2Fixture(...installIds: string[]) {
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
  const dataDir = mkdtempSync(join(tmpdir(), "rel028-p2-r2-"));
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
          connectors: pkgs.map(pkg => ({ id: pkg.id, type: pkg.type, format: "dynamic" as const, minHost: "0.3.0", changes: "Round-2 regression", pkg })),
        },
      ],
    });
    await install(host, ...pkgs.map(p => p.id));
  }
  function createAccount(id: string, accountIdentity: string) {
    return host.createInstance(id, { accountIdentity, ownerBotId: botDev.id });
  }
  function grant(
    id: string,
    instanceId: string,
    capabilities: Record<string, boolean> = { "travel.search": true },
    confirmNew = false,
  ) {
    const item = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${id}`)!;
    host.setBotCapabilities(id, item.digest!, botDev, {
      instanceId,
      capabilities,
      confirmAccountSwitch: true,
      confirmNew,
    });
  }

  if (installIds.length > 0) await install(host, ...installIds);

  const makeTurn = (extra?: { threadId?: string; turnId?: string; browser?: (profile?: string) => Promise<never> }) => ({
    bot: botDev,
    ...(extra?.threadId ? { threadId: extra.threadId } : {}),
    ...(extra?.turnId ? { turnId: extra.turnId } : {}),
    valid: () => true,
    signal: AbortSignal.timeout(10000),
    notify: vi.fn(),
    takeover: vi.fn(),
    browser: extra?.browser ?? vi.fn(async () => { throw Error("browser reached"); }),
  });

  type McpPkg = Extract<DynamicPackage, { type: "mcp" }>;
  type WebPkg = Extract<DynamicPackage, { type: "web" }>;
  type SkillPkg = Extract<DynamicPackage, { type: "skill" }>;

  return {
    fixture,
    initial: {
      ...initial,
      mcpPkg: initial.mcpPkg as McpPkg,
      webPkg: initial.webPkg as WebPkg,
      skillPkg: initial.skillPkg as SkillPkg,
    },
    apps,
    host,
    botDev,
    createManager,
    stage,
    createAccount,
    grant,
    makeTurn,
  };
}

function stubMockMcp(onList?: () => void | Promise<void>) {
  const methods: string[] = [];
  vi.stubGlobal("fetch", async (_url: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { id?: number; method?: string };
    if (body.method) methods.push(body.method);
    if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
    if (body.method === "tools/call") throw Error("Mock MCP failure");
    if (body.method === "tools/list" && onList) await onList();
    const result = body.method === "initialize"
      ? { protocolVersion: "2025-06-18" }
      : {
          tools: [{
            name: "search_trips",
            annotations: { readOnlyHint: true },
            inputSchema: {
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

describe("REL028 P2 Round-2 review regressions", () => {
  it("R2 #1 (A1/A2/A3 + trusted turn scope): isolates per-request selections, preserves legacy discovery, and persists session bindings across restarts", async () => {
    const { apps, host, botDev, createManager, createAccount, grant, makeTurn } = await setupRound2Fixture(UNKNOWN_TEST_WEB_ID);
    const alice = createAccount(UNKNOWN_TEST_WEB_ID, "Alice");
    const bob = createAccount(UNKNOWN_TEST_WEB_ID, "Bob");
    grant(UNKNOWN_TEST_WEB_ID, alice.instanceId, { "travel.search": true, "travel.fill": true });
    const key = `enterprise:${UNKNOWN_TEST_WEB_ID}`;

    // A2: legacy {} discovery + query works, then an unrelated Step-2 load for travel.fill must not break a new legacy discovery + query.
    const listedBefore = await apps.invoke({}, makeTurn()) as unknown as Array<{ key: string; tools: string[] }>;
    expect(listedBefore.find(i => i.key === key)?.tools).toContain("query");
    let openedProfile: string | undefined;
    const probeQuery = async (opts?: { selectionId?: string; threadId?: string; turnId?: string }) => {
      openedProfile = undefined;
      try {
        await apps.invoke(
          { key, tool: "query", input: {}, ...(opts?.selectionId ? { selectionId: opts.selectionId } : {}) },
          makeTurn({
            threadId: opts?.threadId,
            turnId: opts?.turnId,
            browser: async profile => { openedProfile = profile; throw Error("stop-before-browser"); },
          }),
        );
      } catch (err) {
        return { profile: openedProfile, error: err instanceof Error ? err.message : String(err) };
      }
      throw Error("expected mock browser rejection");
    };
    expect((await probeQuery()).profile).toBe(alice.browserProfileId);

    const fillLoad = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.fill",
      explicitConnectorId: UNKNOWN_TEST_WEB_ID,
    }, makeTurn()) as LoadedCapabilityBundle;
    expect(fillLoad.webActions).toEqual(["fill"]);

    // Fresh legacy discovery supersedes prior Step-2 load and allows query on unchanged grant.
    const listedAfter = await apps.invoke({}, makeTurn()) as unknown as Array<{ key: string; tools: string[] }>;
    expect(listedAfter.find(i => i.key === key)?.tools).toContain("query");
    expect((await probeQuery()).profile).toBe(alice.browserProfileId);

    // A1: independent request loads Alice on thread-1, switches bot to Bob, loads Bob on thread-2.
    const aliceLoad = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      sessionBinding: {
        connectorId: UNKNOWN_TEST_WEB_ID,
        instanceId: alice.instanceId,
        accountIdentity: "Alice",
        sessionId: "trip-1",
      },
    }, makeTurn({ threadId: "thread-1", turnId: "turn-1" })) as LoadedCapabilityBundle;
    expect(aliceLoad.ok).toBe(true);
    expect(aliceLoad.selectionId).toBeTruthy();

    host.switchBotInstance(UNKNOWN_TEST_WEB_ID, botDev.id, bob.instanceId);
    const bobLoad = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      sessionBinding: {
        connectorId: UNKNOWN_TEST_WEB_ID,
        instanceId: bob.instanceId,
        accountIdentity: "Bob",
        sessionId: "trip-2",
      },
    }, makeTurn({ threadId: "thread-2", turnId: "turn-2" })) as LoadedCapabilityBundle;
    expect(bobLoad.ok).toBe(true);
    expect(bobLoad.selectionId).toBeTruthy();

    // Omitting selectionId on an untrusted fresh Turn must be rejected before touching Bob's browser.
    expect((await probeQuery()).profile).toBeUndefined();
    // Explicit stale Alice selectionId is rejected.
    expect((await probeQuery({ selectionId: aliceLoad.selectionId })).profile).toBeUndefined();
    // Cross-thread selectionId theft (using thread-2's Bob selectionId from thread-1) is rejected.
    expect((await probeQuery({ selectionId: bobLoad.selectionId, threadId: "thread-1", turnId: "turn-1" })).profile).toBeUndefined();
    // Trusted thread-2 turn or explicit Bob selectionId on thread-2 reaches Bob's profile.
    expect((await probeQuery({ threadId: "thread-2", turnId: "turn-2" })).profile).toBe(bob.browserProfileId);
    expect((await probeQuery({ selectionId: bobLoad.selectionId, threadId: "thread-2", turnId: "turn-2" })).profile).toBe(bob.browserProfileId);

    // A3: original session "trip-1" remains pinned to Alice even after reconstructing ManagedApps.
    const hijackReq = {
      action: "load" as const,
      source: "enterprise" as const,
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      sessionBinding: {
        connectorId: UNKNOWN_TEST_WEB_ID,
        instanceId: bob.instanceId,
        accountIdentity: "Bob",
        sessionId: "trip-1",
      },
    };
    expect((await apps.invoke(hijackReq, makeTurn()) as LoadedCapabilityBundle).ok).toBe(false);
    const restarted = createManager();
    const afterRestart = await restarted.invoke(hijackReq, makeTurn()) as LoadedCapabilityBundle;
    expect(afterRestart.ok).toBe(false);
    expect(afterRestart.selection.ok ? "" : afterRestart.selection.code).toBe("binding-unavailable");
  });

  it("R2 #2 (B1/B2): freezes original failure scope across upgrades, rejects unknown explicit selectionId, and distinguishes failed vs load-only", async () => {
    const { apps, initial, stage, createAccount, grant, makeTurn } = await setupRound2Fixture();
    const withScope = <T extends DynamicPackage>(pkg: T, version: string, resourceScope: string): T => ({
      ...pkg,
      version,
      capabilities: pkg.capabilities?.map(c => c.id === "travel.search" ? { ...c, resourceScope } : c),
    });
    await stage(
      withScope(initial.mcpPkg, "1.1.0", "assigned"),
      withScope(initial.webPkg, "1.1.0", "all-company"),
    );
    const aliceMcp = createAccount(UNKNOWN_TEST_MCP_ID, "Alice");
    grant(UNKNOWN_TEST_MCP_ID, aliceMcp.instanceId);
    grant(UNKNOWN_TEST_WEB_ID, createAccount(UNKNOWN_TEST_WEB_ID, "Alice").instanceId);

    const methods = stubMockMcp();
    const oldLoad = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      explicitConnectorId: UNKNOWN_TEST_MCP_ID,
    }, makeTurn()) as LoadedCapabilityBundle;
    expect(oldLoad.ok).toBe(true);
    expect(oldLoad.selectionId).toBeTruthy();

    // Load-only fallback decision clearly marks originExecutionFailed = false.
    const beforeFail = await apps.invoke({
      action: "fallback",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID,
      failedAccountIdentity: "Alice",
      failureKind: "timeout",
      selectionId: oldLoad.selectionId,
    }, makeTurn()) as FailureFallbackDecision;
    expect(beforeFail.allowCrossWayFallback).toBe(false);
    expect(beforeFail.originExecutionFailed).toBe(false);

    // Execute MCP search and let mock fetch fail so host records an actual execution failure.
    const execTurn = makeTurn();
    execTurn.notify.mockImplementation((k: string) => {
      (apps as unknown as { pending: Map<string, { answer(ok: boolean): void }> }).pending.get(k)?.answer(true);
    });
    await expect(apps.invoke({
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      tool: "search_trips",
      input: { tripRef: "T-001" },
      selectionId: oldLoad.selectionId,
    }, execTurn)).rejects.toThrow();
    expect(methods).toContain("tools/call");

    // Upgrade MCP from "assigned" to "all-company": P1 holds broadened scope for reconfirmation.
    await stage(
      withScope(initial.mcpPkg, "1.2.0", "all-company"),
      withScope(initial.webPkg, "1.1.0", "all-company"),
    );
    const pendingLoad = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      explicitConnectorId: UNKNOWN_TEST_MCP_ID,
    }, makeTurn()) as LoadedCapabilityBundle;
    expect(pendingLoad.ok).toBe(false);

    // Even after explicitly confirming v1.2.0 and loading it, the prior failed v1.1.0 execution remains pinned to "assigned".
    grant(UNKNOWN_TEST_MCP_ID, aliceMcp.instanceId, { "travel.search": true }, true);
    const newLoad = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      explicitConnectorId: UNKNOWN_TEST_MCP_ID,
    }, makeTurn()) as LoadedCapabilityBundle;
    expect(newLoad.ok).toBe(true);

    // B1 (with old selectionId): MUST stay denied with originExecutionFailed = true.
    const afterUpgradeById = await apps.invoke({
      action: "fallback",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID,
      failedAccountIdentity: "Alice",
      failureKind: "timeout",
      selectionId: oldLoad.selectionId,
    }, makeTurn()) as FailureFallbackDecision;
    expect(afterUpgradeById.allowCrossWayFallback).toBe(false);
    expect(afterUpgradeById.originExecutionFailed).toBe(true);

    // B1 (without selectionId after a non-executed load of v1.2.0): actual failed origin still wins over load-only origin.
    const afterUpgradeNoId = await apps.invoke({
      action: "fallback",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID,
      failedAccountIdentity: "Alice",
      failureKind: "timeout",
    }, makeTurn()) as FailureFallbackDecision;
    expect(afterUpgradeNoId.allowCrossWayFallback).toBe(false);
    expect(afterUpgradeNoId.originExecutionFailed).toBe(true);

    // B2: unknown explicit selectionId fails closed even though a valid latest selection exists.
    const unknownId = await apps.invoke({
      action: "fallback",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID,
      failedAccountIdentity: "Alice",
      failureKind: "timeout",
      selectionId: "expired-or-unknown-selection",
    }, makeTurn()) as FailureFallbackDecision;
    expect(unknownId.allowCrossWayFallback).toBe(false);
  });

  it("R2 #3 (G1/G2): revalidates connection, grant, and managed skills after async MCP tools/list", async () => {
    const { apps, host, botDev, initial, stage, createAccount, grant, makeTurn } = await setupRound2Fixture();
    const legacyMcp: Extract<DynamicPackage, { type: "mcp" }> = {
      ...initial.mcpPkg,
      version: "1.1.0",
      config: {
        ...initial.mcpPkg.config,
        tools: initial.mcpPkg.config.tools.map(({ inputSchema: _omit, ...rest }) => rest),
      },
    };
    await stage(legacyMcp);
    const alice = createAccount(UNKNOWN_TEST_MCP_ID, "Alice");
    grant(UNKNOWN_TEST_MCP_ID, alice.instanceId);
    const loadMcp = () => apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      explicitConnectorId: UNKNOWN_TEST_MCP_ID,
    }, makeTurn()) as Promise<LoadedCapabilityBundle>;

    // Control: steady grant loads live schema + skill cleanly.
    const ctrlMethods = stubMockMcp();
    const ctrl = await loadMcp();
    expect(ctrl.ok).toBe(true);
    expect(ctrlMethods).toContain("tools/list");
    expect((ctrl.tools[0]?.inputSchema as { required?: string[] } | undefined)?.required).toEqual(["tripRef"]);
    expect(ctrl.skills).toHaveLength(1);

    // G2: disabling an attached custom skill during tools/list prevents its body from being returned.
    const attached = apps.resolveManagedSkills(botDev).find(s => s.tuple.connectorId === UNKNOWN_TEST_MCP_ID)!;
    apps.skills.forkToCustomCopy(attached, "CUSTOM_BODY_DISABLED_MID_AWAIT");
    stubMockMcp(() => { apps.skills.setEnabled(attached.tuple, false); });
    const afterSkillDisable = await loadMcp();
    expect(afterSkillDisable.ok).toBe(true);
    expect(afterSkillDisable.tools).toHaveLength(1);
    expect(afterSkillDisable.skills.some(s => s.content.includes("CUSTOM_BODY_DISABLED_MID_AWAIT"))).toBe(false);
    apps.skills.setEnabled(attached.tuple, true);

    // G1a: revoking the capability during tools/list discards the entire bundle.
    stubMockMcp(() => { grant(UNKNOWN_TEST_MCP_ID, alice.instanceId, { "travel.search": false }); });
    const afterRevoke = await loadMcp();
    expect(afterRevoke.ok).toBe(false);
    expect(afterRevoke.tools).toEqual([]);
    expect(afterRevoke.skills).toEqual([]);
    expect(afterRevoke.selectionId).toBeUndefined();

    // G1b: disconnecting the connector during tools/list discards the entire bundle.
    grant(UNKNOWN_TEST_MCP_ID, alice.instanceId, { "travel.search": true });
    const item = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!;
    stubMockMcp(() => { host.manage(UNKNOWN_TEST_MCP_ID, item.digest!, "disconnect", botDev); });
    const afterDisconnect = await loadMcp();
    expect(afterDisconnect.ok).toBe(false);
    expect(afterDisconnect.tools).toEqual([]);
    expect(afterDisconnect.skills).toEqual([]);
    expect(afterDisconnect.selectionId).toBeUndefined();
  });

  it("R2 #4 (D): exposes opaque pure-skill skillId and description in Step-1 discovery without leaking body or 5-tuple", async () => {
    const { apps, botDev, initial, stage, makeTurn } = await setupRound2Fixture();
    const opaqueId = "policy-note-q7";
    await stage({
      ...initial.skillPkg,
      version: "1.1.0",
      config: {
        ...initial.skillPkg.config,
        skillId: opaqueId,
        name: "差旅合规政策审查",
        content: "---\nname: policy-note\ndescription: Compliance checklist\n---\nSECRET_POLICY_BODY_STEP2_ONLY",
      },
    });

    const overview = await apps.invoke({ action: "overview" }, makeTurn()) as ManagedAppsOverview;
    const promptText = apps.promptOverview(botDev);
    const appSummary = overview.apps.find(a => a.appId === UNKNOWN_TEST_APP_ID)!;
    expect(appSummary.managedSkills).toHaveLength(1);
    const discovered = appSummary.managedSkills[0]!;
    expect(discovered.injectable).toBe(true);
    expect(discovered.skillId).toBe(opaqueId);
    expect(discovered.description.length).toBeGreaterThan(0);
    expect(promptText).toContain(opaqueId);
    expect(promptText).not.toContain("SECRET_POLICY_BODY_STEP2_ONLY");
    expect(promptText).not.toContain("/_app/");

    // Load strictly using the identifier discovered from overview (never reading fixture config).
    const loaded = await apps.invoke({
      action: "load-skill",
      source: appSummary.source,
      appId: appSummary.appId,
      skillId: discovered.skillId,
    }, makeTurn()) as LoadedCapabilityBundle;
    expect(loaded.ok).toBe(true);
    expect(loaded.skills.some(s => s.content.includes("SECRET_POLICY_BODY_STEP2_ONLY"))).toBe(true);
  });

  it("R2 #5 (G3): preserves local $defs/$ref definitions through signing and Step-2, and rejects dangling or unsupported schemas", async () => {
    const { apps, initial, stage, createAccount, grant, makeTurn } = await setupRound2Fixture();
    const withSchema = (inputSchema: Record<string, unknown>, version = "1.1.0") => ({
      ...initial.mcpPkg,
      version,
      config: {
        ...initial.mcpPkg.config,
        tools: initial.mcpPkg.config.tools.map(t => t.name === "search_trips" ? { ...t, inputSchema } : t),
      },
    });
    type McpPkg = Extract<DynamicPackage, { type: "mcp" }>;

    // Valid local $defs and definitions survive schema parsing, .aibot packaging, and Step-2 load intact.
    const validSchema = {
      type: "object",
      properties: {
        tripRef: { $ref: "#/$defs/TripId" },
        range: { $ref: "#/definitions/DateRange" },
      },
      required: ["tripRef"],
      additionalProperties: false,
      $defs: { TripId: { type: "string", pattern: "^T-[0-9]+$" } },
      definitions: { DateRange: { type: "object", properties: { from: { type: "string" } } } },
    };
    const validPkg = withSchema(validSchema, "1.1.0") as McpPkg;
    expect(dynamicPackage.safeParse(validPkg).success).toBe(true);
    await stage(validPkg);
    grant(UNKNOWN_TEST_MCP_ID, createAccount(UNKNOWN_TEST_MCP_ID, "Alice").instanceId);

    const bundle = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      explicitConnectorId: UNKNOWN_TEST_MCP_ID,
    }, makeTurn()) as LoadedCapabilityBundle;
    expect(bundle.ok).toBe(true);
    expect(bundle.tools[0]?.inputSchema).toEqual(validSchema);

    // Unsupported or broken declarations MUST be rejected explicitly rather than silently stripped.
    expect(dynamicPackage.safeParse(withSchema({
      type: "object",
      properties: { tripRef: { $ref: "#/$defs/MissingDef" } },
      $defs: { TripId: { type: "string" } },
    })).success).toBe(false);
    expect(dynamicPackage.safeParse(withSchema({
      type: "object",
      properties: { tripRef: { $ref: "https://example.invalid/schema.json#/$defs/TripId" } },
    })).success).toBe(false);
    expect(dynamicPackage.safeParse(withSchema({
      type: "object",
      properties: { tripRef: { $dynamicRef: "#TripId" } },
    })).success).toBe(false);
    expect(dynamicPackage.safeParse(withSchema({
      type: "object",
      oneOf: [{ required: ["a"] }, { required: ["b"] }],
    })).success).toBe(false);
  });
});
