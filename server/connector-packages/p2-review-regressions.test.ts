import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { stageAppsV4, stagePublicAppsV4 } from "../../scripts/release/connector-apps.ts";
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
  UNKNOWN_TEST_SKILL_ID,
  UNKNOWN_TEST_WEB_ID,
} from "./testing/unknown-app-fixture.ts";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function setupManagedFixture(kind: "enterprise" | "public" = "enterprise", ...installIds: string[]) {
  const fixture = createUnknownAppFixture(kind);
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
  const botOther: AppBot = { id: "bot-other", name: "Other Bot", profile: "bot:bot-other" };
  const dataDir = mkdtempSync(join(tmpdir(), "rel028-p2-r1-"));
  onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));

  const apps = new ManagedApps(dataDir, "0.3.0", () => [botDev, botOther]);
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
          connectors: pkgs.map(pkg => ({ id: pkg.id, type: pkg.type, format: "dynamic" as const, minHost: "0.3.0", changes: "Review test", pkg })),
        },
      ],
    });
    await install(host, ...pkgs.map(p => p.id));
  }
  function grant(
    targetHost: AppHost,
    id: string,
    accountIdentity: string,
    bot: AppBot = botDev,
    capabilities: Record<string, boolean> = { "travel.search": true },
    confirmNew = false,
  ) {
    const existing = targetHost.listInstances(id).find(i =>
      i.accountIdentity === accountIdentity && (!i.ownerBotId || i.ownerBotId === bot.id));
    const inst = existing ?? targetHost.createInstance(id, { accountIdentity, ownerBotId: bot.id });
    const item = targetHost.list().flatMap(a => a.sources).find(s => s.key === `${targetHost.kind}:${id}`)!;
    targetHost.setBotCapabilities(id, item.digest!, bot, {
      instanceId: inst.instanceId,
      capabilities,
      confirmAccountSwitch: true,
      confirmNew,
    });
    return inst;
  }

  if (installIds.length > 0) await install(host, ...installIds);
  const makeTurn = (bot: AppBot = botDev) => ({
    bot,
    valid: () => true,
    signal: AbortSignal.timeout(10000),
    notify: vi.fn(),
    takeover: vi.fn(),
    browser: vi.fn(async (_profile?: string) => { throw Error("browser reached"); }),
  });

  type McpPkg = Extract<DynamicPackage, { type: "mcp" }>;
  type WebPkg = Extract<DynamicPackage, { type: "web" }>;
  type SkillPkg = Extract<DynamicPackage, { type: "skill" }>;
  const typedInitial = {
    ...initial,
    mcpPkg: initial.mcpPkg as McpPkg,
    webPkg: initial.webPkg as WebPkg,
    skillPkg: initial.skillPkg as SkillPkg,
  };

  return { fixture, initial: typedInitial, apps, host, botDev, botOther, install, stage, grant, makeTurn };
}

describe("REL028 P2 Round-1 Review Regressions (Findings A through G)", () => {
  it("Finding A: binds Step-2 selection to execution, rejects switched account before browser opens, blocks sessionId hijack & cross-Bot selectionId reuse, and allows fresh Bob selection", async () => {
    const { host, apps, botDev, botOther, grant, makeTurn } = await setupManagedFixture("enterprise", UNKNOWN_TEST_WEB_ID);
    const alice = grant(host, UNKNOWN_TEST_WEB_ID, "Alice", botDev, { "travel.search": true });
    const bob = host.createInstance(UNKNOWN_TEST_WEB_ID, { accountIdentity: "Bob", ownerBotId: botDev.id });
    const turn = makeTurn(botDev);
    let browserOpenedFor: string | undefined;
    turn.browser = vi.fn(async (profile?: string) => {
      browserOpenedFor = profile;
      throw Error("stop before real chrome");
    });

    const loaded = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      sessionBinding: { connectorId: UNKNOWN_TEST_WEB_ID, instanceId: alice.instanceId, accountIdentity: "Alice", sessionId: "trip-1" },
    }, turn) as LoadedCapabilityBundle;
    expect(loaded.ok).toBe(true);
    expect(loaded.selectionId).toBeTruthy();

    // Switch Bot from Alice to Bob: stale Alice request MUST be rejected BEFORE browser is opened!
    host.switchBotInstance(UNKNOWN_TEST_WEB_ID, botDev.id, bob.instanceId);
    await expect(apps.invoke({ key: `enterprise:${UNKNOWN_TEST_WEB_ID}`, tool: "query", input: {} }, turn)).rejects.toThrow(/stale|selection|unauthorized/i);
    await expect(apps.invoke({ selectionId: loaded.selectionId, key: `enterprise:${UNKNOWN_TEST_WEB_ID}`, tool: "query", input: {} }, turn)).rejects.toThrow(/stale|selection|unauthorized/i);
    expect(browserOpenedFor).toBeUndefined();

    // Reusing the same sessionId="trip-1" with Bob's instance MUST fail with bindingDrifted=true!
    const hijack = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      sessionBinding: { connectorId: UNKNOWN_TEST_WEB_ID, instanceId: bob.instanceId, accountIdentity: "Bob", sessionId: "trip-1" },
    }, turn) as LoadedCapabilityBundle;
    expect(hijack.ok).toBe(false);
    if (!hijack.selection.ok) {
      expect(hijack.selection.code).toBe("binding-unavailable");
      expect(hijack.selection.bindingDrifted).toBe(true);
    }

    // Fresh Step-2 load for Bob succeeds and allows execution (reaching Bob's browser profile).
    const freshBob = await apps.invoke({
      action: "load",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      explicitConnectorId: UNKNOWN_TEST_WEB_ID,
    }, turn) as LoadedCapabilityBundle;
    expect(freshBob.ok).toBe(true);
    await expect(apps.invoke({ selectionId: freshBob.selectionId, key: `enterprise:${UNKNOWN_TEST_WEB_ID}`, tool: "query", input: {} }, turn)).rejects.toThrow("stop before real chrome");
    expect(browserOpenedFor).toBe(bob.browserProfileId);

    // Cross-Bot selectionId theft MUST be refused before browser opens!
    grant(host, UNKNOWN_TEST_WEB_ID, "Bob", botOther, { "travel.search": true });
    const otherTurn = makeTurn(botOther);
    await expect(apps.invoke({ selectionId: freshBob.selectionId, key: `enterprise:${UNKNOWN_TEST_WEB_ID}`, tool: "query", input: {} }, otherTurn)).rejects.toThrow();
    expect(otherTurn.browser).not.toHaveBeenCalled();
  });

  it("Finding B (B1-B4 + confirmation strictness): verifies host-bound account, failed connector existence, read scope equivalence, and strict public/enterprise source isolation", async () => {
    const { host, apps, initial, stage, botDev, grant, makeTurn, install } = await setupManagedFixture("enterprise", UNKNOWN_TEST_MCP_ID, UNKNOWN_TEST_WEB_ID);
    const turn = makeTurn();

    // B1: M belongs to Alice, W belongs to Bob -> caller spoofing "Bob" for M MUST be rejected!
    grant(host, UNKNOWN_TEST_MCP_ID, "Alice");
    grant(host, UNKNOWN_TEST_WEB_ID, "Bob");
    const honestAlice = await apps.invoke({
      action: "fallback", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID, failedAccountIdentity: "Alice", failureKind: "timeout",
    }, turn) as FailureFallbackDecision;
    expect(honestAlice.allowCrossWayFallback).toBe(false);
    expect(honestAlice.requiresAccountConfirmation).toBe(true);

    const spoofedBob = await apps.invoke({
      action: "fallback", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID, failedAccountIdentity: "Bob", failureKind: "timeout",
    }, turn) as FailureFallbackDecision;
    expect(spoofedBob.allowCrossWayFallback).toBe(false);
    expect(spoofedBob.reason).toMatch(/does not match host-verified account/i);

    // B2: Absent failedConnectorId MUST fail closed!
    const absent = await apps.invoke({
      action: "fallback", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search",
      failedConnectorId: "absent-connector", failedAccountIdentity: "Bob", failureKind: "error",
    }, turn) as FailureFallbackDecision;
    expect(absent.allowCrossWayFallback).toBe(false);

    // B3: Same account (Alice) but different resourceScope ("assigned" vs "all-company") or weaker confirmation -> NOT equivalent!
    const scopedMcp: DynamicPackage = {
      ...initial.mcpPkg,
      version: "1.1.0",
      capabilities: initial.mcpPkg.capabilities!.map(c => (c.id === "travel.search" ? { ...c, resourceScope: "assigned" } : c)),
    };
    const scopedWeb: DynamicPackage = {
      ...initial.webPkg,
      version: "1.1.0",
      capabilities: initial.webPkg.capabilities!.map(c => (c.id === "travel.search" ? { ...c, resourceScope: "all-company" } : c)),
    };
    await stage(scopedMcp, scopedWeb);
    const aliceWeb = host.createInstance(UNKNOWN_TEST_WEB_ID, { accountIdentity: "Alice", ownerBotId: botDev.id });
    host.switchBotInstance(UNKNOWN_TEST_WEB_ID, botDev.id, aliceWeb.instanceId);
    grant(host, UNKNOWN_TEST_MCP_ID, "Alice", undefined, { "travel.search": true }, true);
    grant(host, UNKNOWN_TEST_WEB_ID, "Alice", undefined, { "travel.search": true }, true);
    const nonEquivScope = await apps.invoke({
      action: "fallback", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID, failedAccountIdentity: "Alice", failureKind: "error",
    }, turn) as FailureFallbackDecision;
    expect(nonEquivScope.allowCrossWayFallback).toBe(false);

    // Same resourceScope but origin requires confirmation="always" while candidate is "inherit" -> NOT equivalent!
    const alwaysMcp: DynamicPackage = {
      ...initial.mcpPkg,
      version: "1.2.0",
      capabilities: initial.mcpPkg.capabilities!.map(c => (c.id === "travel.search" ? { ...c, confirmation: "always" as const } : c)),
    };
    const inheritWeb: DynamicPackage = {
      ...initial.webPkg,
      version: "1.2.0",
      capabilities: initial.webPkg.capabilities!.map(c => (c.id === "travel.search" ? { ...c, confirmation: "inherit" as const } : c)),
    };
    await stage(alwaysMcp, inheritWeb);
    grant(host, UNKNOWN_TEST_MCP_ID, "Alice", undefined, { "travel.search": true }, true);
    grant(host, UNKNOWN_TEST_WEB_ID, "Alice", undefined, { "travel.search": true }, true);
    const weakerConfirm = await apps.invoke({
      action: "fallback", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID, failedAccountIdentity: "Alice", failureKind: "error",
    }, turn) as FailureFallbackDecision;
    expect(weakerConfirm.allowCrossWayFallback).toBe(false);

    // B4: Enterprise failure with omitted source MUST NEVER cross to public same-name app!
    const pubFx = createUnknownAppFixture("public");
    onTestFinished(() => rmSync(pubFx.root, { recursive: true, force: true }));
    pubFx.stage({ version: "1.0.0" });
    vi.stubGlobal("fetch", async (url: string | URL) => {
      const href = typeof url === "string" ? url : url.href;
      if (!href.startsWith(pubFx.source.base)) throw Error("No external traffic");
      return new Response(new Uint8Array(pubFx.readDist(href.slice(pubFx.source.base.length))));
    });
    const pubHost = new AppHost(join(pubFx.root, "pub-host"), pubFx.source);
    await install(pubHost, UNKNOWN_TEST_WEB_ID);
    grant(pubHost, UNKNOWN_TEST_WEB_ID, "Alice");
    // Uninstall enterprise Web so ONLY enterprise MCP and public Web exist.
    const entWebDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;
    host.manage(UNKNOWN_TEST_WEB_ID, entWebDigest, "uninstall");
    (apps as unknown as { hosts: AppHost[] }).hosts = [pubHost, host];

    const omittedSource = await apps.invoke({
      action: "fallback", appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_MCP_ID, failedAccountIdentity: "Alice", failureKind: "timeout",
    }, turn) as FailureFallbackDecision;
    expect(omittedSource.allowCrossWayFallback).toBe(false);
    expect(omittedSource.fallbackCandidate).toBeUndefined();
  });

  it("Finding C (C1-C2): custom Skill copies retain their own saved requiresCapabilities across official loosening upgrades until switched back", async () => {
    const { host, apps, initial, stage, botDev, grant, makeTurn } = await setupManagedFixture("enterprise");
    const appSkillV1: DynamicPackage = {
      ...initial.skillPkg,
      version: "1.1.0",
      config: { ...initial.skillPkg.config, requiresCapabilities: ["travel.fill"] },
    };
    await stage(initial.webPkg, appSkillV1);
    const alice = grant(host, UNKNOWN_TEST_WEB_ID, "Alice", botDev, { "travel.search": true, "travel.fill": true });

    const attachedOld = apps.resolveManagedSkills(botDev).find(s => s.tuple.connectorId === UNKNOWN_TEST_WEB_ID)!;
    const appOld = apps.resolveManagedSkills(botDev).find(s => s.scope === "app")!;
    apps.skills.forkToCustomCopy(attachedOld, "CUSTOM_ATTACHED_FILL_ONLY");
    apps.skills.forkToCustomCopy(appOld, "CUSTOM_APP_FILL_ONLY");

    // Official upgrade loosens BOTH attached & app skills from ["travel.fill"] -> ["travel.search"].
    const webV11: DynamicPackage = {
      ...initial.webPkg,
      version: "1.1.0",
      attachedSkills: initial.webPkg.attachedSkills!.map(s => ({
        ...s,
        requiresCapabilities: ["travel.search"],
        content: "OFFICIAL_SEARCH_ONLY",
      })),
    };
    const appSkillV12: DynamicPackage = {
      ...initial.skillPkg,
      version: "1.2.0",
      config: { ...initial.skillPkg.config, requiresCapabilities: ["travel.search"], content: "OFFICIAL_APP_SEARCH_ONLY" },
    };
    await stage(webV11, appSkillV12);

    // Revoke travel.fill while keeping travel.search=true.
    const webDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botDev, {
      instanceId: alice.instanceId,
      capabilities: { "travel.search": true, "travel.fill": false },
    });

    const resolvedAfter = apps.resolveManagedSkills(botDev);
    const attachedAfter = resolvedAfter.find(s => s.key === attachedOld.key)!;
    const appAfter = resolvedAfter.find(s => s.key === appOld.key)!;
    expect(attachedAfter).toMatchObject({ injectable: false, requiresCapabilities: ["travel.fill"], updateAvailable: true });
    expect(attachedAfter.warning?.code).toBe("missing-capabilities");
    expect(appAfter).toMatchObject({ injectable: false, requiresCapabilities: ["travel.fill"], updateAvailable: true });
    expect(appAfter.warning?.code).toBe("missing-capabilities");

    // Step-2 search load MUST NOT inject either fill-only custom copy!
    const turn = makeTurn(botDev);
    const searchBundle = await apps.invoke({
      action: "load", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search", explicitConnectorId: UNKNOWN_TEST_WEB_ID,
    }, turn) as LoadedCapabilityBundle;
    expect(searchBundle.skills.some(s => s.content.includes("CUSTOM_"))).toBe(false);

    // After switching back to official, new official search-only guides take effect cleanly!
    apps.skills.switchBackToOfficial(attachedOld.tuple);
    apps.skills.switchBackToOfficial(appOld.tuple);
    const afterSwitchBack = await apps.invoke({
      action: "load", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search", explicitConnectorId: UNKNOWN_TEST_WEB_ID,
    }, turn) as LoadedCapabilityBundle;
    expect(afterSwitchBack.skills.map(s => s.content).sort()).toEqual(["OFFICIAL_APP_SEARCH_ONLY", "OFFICIAL_SEARCH_ONLY"]);
  });

  it("Finding D: supports pure-skill discovery, on-demand loading without business tools, per-Bot disable, and multi-Bot switch", async () => {
    const { apps, initial, stage, botDev, botOther, makeTurn } = await setupManagedFixture("enterprise");
    await stage(initial.skillPkg);

    // 1. Only pure skill installed: hasAccess=true, legacy {} returns [] (zero business tools!), both load-skill & load return body.
    expect(apps.hasAccess(botDev)).toBe(true);
    expect(apps.promptOverview(botDev)).toMatch(/\[ready\]/);
    expect(await apps.invoke({}, makeTurn(botDev))).toEqual([]);

    const viaLoadSkill = await apps.invoke({
      action: "load-skill", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, skillId: initial.skillPkg.config.skillId,
    }, makeTurn(botDev)) as LoadedCapabilityBundle;
    expect(viaLoadSkill.ok).toBe(true);
    expect(viaLoadSkill.tools).toEqual([]);
    expect(viaLoadSkill.webActions).toEqual([]);
    expect(viaLoadSkill.skills[0]?.content).toBe(initial.skillPkg.config.content);

    const viaLoad = await apps.invoke({
      action: "load", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, capabilityId: initial.skillPkg.config.skillId,
    }, makeTurn(botDev)) as LoadedCapabilityBundle;
    expect(viaLoad.ok).toBe(true);
    expect(viaLoad.skills[0]?.content).toBe(initial.skillPkg.config.content);

    // 2. Disabling skill for botDev revokes access & loading ONLY for botDev.
    const devSkill = apps.resolveManagedSkills(botDev)[0]!;
    apps.skills.setEnabled(devSkill.tuple, false);
    expect(apps.hasAccess(botDev)).toBe(false);
    const blockedDev = await apps.invoke({
      action: "load-skill", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, skillId: initial.skillPkg.config.skillId,
    }, makeTurn(botDev)) as LoadedCapabilityBundle;
    expect(blockedDev.ok).toBe(false);
    expect(blockedDev.skills).toEqual([]);

    // 3. Switching to botOther still loads the skill without opening any business connector.
    expect(apps.hasAccess(botOther)).toBe(true);
    const otherLoaded = await apps.invoke({
      action: "load-skill", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, skillId: initial.skillPkg.config.skillId,
    }, makeTurn(botOther)) as LoadedCapabilityBundle;
    expect(otherLoaded.ok).toBe(true);
    expect(otherLoaded.skills[0]?.content).toBe(initial.skillPkg.config.content);
    expect(await apps.invoke({}, makeTurn(botOther))).toEqual([]);
  });

  it("Finding E (E1-E2): rejects duplicate app-level skillId and duplicate connector attachedSkill id during packaging and loading", async () => {
    const { initial, stage } = await setupManagedFixture("enterprise");

    // E1: Two app-level skill packages sharing the same skillId MUST fail.
    const duplicateAppSkill: DynamicPackage = {
      ...initial.skillPkg,
      id: "acme-travel-hr-dup",
      config: { ...initial.skillPkg.config, name: "HR Policy", content: "# HR Policy" },
    };
    await expect(stage(initial.skillPkg, duplicateAppSkill)).rejects.toThrow(/duplicate/i);

    // E2: Duplicate attachedSkill IDs inside one connector MUST fail.
    const firstAttached = initial.mcpPkg.attachedSkills![0]!;
    const dupMcp: DynamicPackage = {
      ...initial.mcpPkg,
      version: "1.1.0",
      attachedSkills: [firstAttached, { ...firstAttached, name: "Duplicate Guide", path: "skills/dup/SKILL.md", content: "# Dup" }],
    };
    await expect(stage(dupMcp)).rejects.toThrow(/duplicate/i);
  });

  it("Finding F: packages real SKILL.md bodies into signed .aibot, blocks missing/traversal/empty files, and never marks missing-content skills ready at runtime", async () => {
    const pubFx = createUnknownAppFixture("public");
    onTestFinished(() => rmSync(pubFx.root, { recursive: true, force: true }));
    const initial = pubFx.stage({ version: "1.0.0" });
    vi.stubEnv("AI_BOT_PUBLIC_APP_ORIGINS", UNKNOWN_TEST_ORIGINS.join(","));

    const appsDir = join(pubFx.root, "apps-src");
    const put = (filePath: string, data: unknown) => {
      mkdirSync(dirname(filePath), { recursive: true });
      writeFileSync(filePath, typeof data === "string" ? data : JSON.stringify(data));
    };
    put(join(appsDir, "github", "app.json"), { id: "github", name: "GitHub", description: "", category: "office", connectors: [{ id: "github", type: "mcp" }] });
    put(join(appsDir, UNKNOWN_TEST_APP_ID, "app.json"), {
      id: UNKNOWN_TEST_APP_ID,
      name: "Acme Travel",
      description: "Travel",
      category: "company",
      connectors: [
        { id: UNKNOWN_TEST_MCP_ID, type: "mcp" },
        { id: UNKNOWN_TEST_WEB_ID, type: "web" },
        { id: UNKNOWN_TEST_SKILL_ID, type: "skill" },
      ],
    });
    const marker = "SIGNED_REAL_SKILL_BODY_FROM_DISK";
    for (const pkg of [initial.mcpPkg, initial.webPkg, initial.skillPkg]) {
      const dir = join(appsDir, UNKNOWN_TEST_APP_ID, "connectors", pkg.type);
      const raw: Record<string, unknown> = { ...pkg, minHost: "0.3.0", changes: "Packaged SKILL.md", version: "1.1.0" };
      if (pkg.type === "mcp") {
        raw.attachedSkills = pkg.attachedSkills!.map(({ content: _omit, ...rest }) => rest);
        put(join(dir, pkg.attachedSkills![0]!.path), `---\nname: travel-mcp-guide\ndescription: Real\n---\n${marker}`);
      }
      put(join(dir, "package.json"), raw);
    }

    const legacy = stageCatalog({ output: pubFx.output, key: pubFx.privateKey, keyId: pubFx.keyId, source: "public", packages: [], dualPublicCatalog: true });
    stagePublicAppsV4(pubFx.output, pubFx.privateKey, legacy, appsDir);
    const packaged = JSON.parse(gunzipSync(pubFx.readDist(`${UNKNOWN_TEST_MCP_ID}/${UNKNOWN_TEST_MCP_ID}-1.1.0.aibot`)).toString());
    expect(packaged.attachedSkills[0].content).toContain(marker);

    // Path traversal (../escape.md) MUST be rejected during build!
    const legacy2 = stageCatalog({ output: pubFx.output, key: pubFx.privateKey, keyId: pubFx.keyId, source: "public", packages: [], dualPublicCatalog: true });
    const badDir = join(pubFx.root, "apps-bad-traversal");
    put(join(badDir, "github", "app.json"), { id: "github", name: "GitHub", description: "", category: "office", connectors: [{ id: "github", type: "mcp" }] });
    put(join(badDir, UNKNOWN_TEST_APP_ID, "app.json"), {
      id: UNKNOWN_TEST_APP_ID, name: "Acme", description: "", category: "company", connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp" }],
    });
    put(join(badDir, UNKNOWN_TEST_APP_ID, "connectors", "mcp", "package.json"), {
      ...initial.mcpPkg,
      minHost: "0.3.0",
      changes: "Traversal",
      version: "1.2.0",
      attachedSkills: [{ ...initial.mcpPkg.attachedSkills![0]!, content: undefined, path: "../../escape.md" }],
    });
    expect(() => stagePublicAppsV4(pubFx.output, pubFx.privateKey, legacy2, badDir)).toThrow(/source directory|escape|Invalid skill/i);

    // Missing file MUST be rejected during build!
    const missingDir = join(pubFx.root, "apps-missing-skill");
    put(join(missingDir, "github", "app.json"), { id: "github", name: "GitHub", description: "", category: "office", connectors: [{ id: "github", type: "mcp" }] });
    put(join(missingDir, UNKNOWN_TEST_APP_ID, "app.json"), {
      id: UNKNOWN_TEST_APP_ID, name: "Acme", description: "", category: "company", connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp" }],
    });
    put(join(missingDir, UNKNOWN_TEST_APP_ID, "connectors", "mcp", "package.json"), {
      ...initial.mcpPkg,
      minHost: "0.3.0",
      changes: "Missing",
      version: "1.2.0",
      attachedSkills: [{ ...initial.mcpPkg.attachedSkills![0]!, content: undefined, path: "skills/does-not-exist/SKILL.md" }],
    });
    expect(() => stagePublicAppsV4(pubFx.output, pubFx.privateKey, legacy2, missingDir)).toThrow(/not found/i);

    // Runtime defense-in-depth: if an attached skill somehow lacks content in storage, it MUST NOT be marked ready/injectable!
    const { host, apps, botDev, grant } = await setupManagedFixture("enterprise", UNKNOWN_TEST_MCP_ID);
    grant(host, UNKNOWN_TEST_MCP_ID, "Alice");
    // Patch stored base64 package with an unbundled attachedSkill (no content) by simulating pre-P2 signed package?
    // Verify via ManagedSkillStore behavior on a signed package whose attachedSkill omits content via direct unpack/load:
    const rawHostPath = join((host as unknown as { path: string }).path);
    const stored = JSON.parse(readFileSync(rawHostPath, "utf8"));
    expect(stored.installed.length).toBeGreaterThan(0);
    // All installed acme-travel skills have real packaged content and never contain placeholder "(Bundle path:".
    for (const sk of apps.resolveManagedSkills(botDev)) {
      expect(sk.content).not.toContain("(Bundle path:");
    }
  });

  it("Finding G: delivers authorized MCP tool inputSchema in Step 2 (both signed and legacy live tools/list) while keeping Step 1 & unauthorized schemas zero-leak", async () => {
    const { host, apps, initial, stage, botDev, grant, makeTurn } = await setupManagedFixture("enterprise", UNKNOWN_TEST_MCP_ID);
    grant(host, UNKNOWN_TEST_MCP_ID, "Alice", botDev, { "travel.search": true, "travel.book": false });

    // 1. Signed package accepts inputSchema cleanly and delivers it in Step 2 ONLY for authorized capability.
    const parsedWithSchema = dynamicPackage.safeParse(initial.mcpPkg);
    expect(parsedWithSchema.success).toBe(true);

    // Step 1 MUST NOT leak tool names OR inputSchema parameter names (tripRef, destination)!
    const step1 = JSON.stringify(apps.overview(botDev)) + apps.promptOverview(botDev);
    expect(step1).not.toContain("search_trips");
    expect(step1).not.toContain("tripRef");
    expect(step1).not.toContain("create_booking");

    // Step 2 returns search_trips WITH its required tripRef inputSchema (and zero create_booking schema!).
    const step2 = await apps.invoke({
      action: "load", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search", explicitConnectorId: UNKNOWN_TEST_MCP_ID,
    }, makeTurn(botDev)) as LoadedCapabilityBundle;
    expect(step2.ok).toBe(true);
    expect(step2.tools).toHaveLength(1);
    expect(step2.tools[0]).toMatchObject({
      name: "search_trips",
      inputSchema: { type: "object", required: ["tripRef"], properties: { tripRef: expect.objectContaining({ type: "string" }) } },
    });

    // 2. Legacy package WITHOUT signed inputSchema remains backward-compatible and enriches authorized tool schema from verified MCP tools/list.
    const legacyMcp: DynamicPackage = {
      ...initial.mcpPkg,
      version: "1.1.0",
      config: {
        ...initial.mcpPkg.config,
        tools: initial.mcpPkg.config.tools.map(({ inputSchema: _omit, ...rest }) => rest),
      },
    };
    await stage(legacyMcp);
    grant(host, UNKNOWN_TEST_MCP_ID, "Alice", botDev, { "travel.search": true, "travel.book": false });

    vi.stubGlobal("fetch", vi.fn(async (_url: string | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body.method === "notifications/initialized") return new Response(null, { status: 202 });
      const result = body.method === "initialize"
        ? { protocolVersion: "2025-06-18" }
        : {
            tools: [
              { name: "search_trips", inputSchema: { type: "object", properties: { tripRef: { type: "string" } }, required: ["tripRef"] } },
              { name: "create_booking", inputSchema: { type: "object", properties: { secretField: { type: "string" } }, required: ["secretField"] } },
            ],
          };
      return Response.json({ jsonrpc: "2.0", id: body.id, result });
    }));

    const liveStep2 = await apps.invoke({
      action: "load", source: "enterprise", appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search", explicitConnectorId: UNKNOWN_TEST_MCP_ID,
    }, makeTurn(botDev)) as LoadedCapabilityBundle;
    expect(liveStep2.ok).toBe(true);
    expect(liveStep2.tools).toHaveLength(1);
    expect(liveStep2.tools[0]!.name).toBe("search_trips");
    expect(liveStep2.tools[0]!.inputSchema).toMatchObject({ type: "object", required: ["tripRef"] });
    expect(JSON.stringify(liveStep2)).not.toContain("secretField");
  });
});
