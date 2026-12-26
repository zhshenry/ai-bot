import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { stageAppsV4, type StageV4AppInput } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import {
  APP_LEVEL_SKILL_CONNECTOR,
  formatManagedSkillKey,
  parseManagedSkillKey,
} from "../../shared/app-skills.ts";
import { validateApplicationPackages, type DynamicPackage } from "./app-catalog.ts";
import { AppHost, type AppBot } from "./app-host.ts";
import { profile, type PublicSource } from "./format.ts";
import { ManagedSkillStore } from "./managed-skills.ts";
import {
  createUnknownAppFixture,
  UNKNOWN_TEST_APP_ID,
  UNKNOWN_TEST_MCP_ID,
  UNKNOWN_TEST_ORIGINS,
  UNKNOWN_TEST_SKILL_ID,
  UNKNOWN_TEST_WEB_ID,
} from "./testing/unknown-app-fixture.ts";

afterEach(() => {
  vi.unstubAllEnvs();
});

function createCustomSourceFixture(kind: "public" | "enterprise", apps: StageV4AppInput[], legacyId: "github" | "welink") {
  const root = mkdtempSync(join(tmpdir(), `rel028-p2-skills-${kind}-`));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const output = join(root, "dist");
  mkdirSync(output, { recursive: true });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const keyId = `${kind}-p2-skills-test`;
  const legacyCatalog = stageCatalog({
    output,
    source: kind,
    key: privateKey,
    keyId,
    dualPublicCatalog: kind === "public",
    packages: [{
      changes: "Legacy baseline",
      files: legacyId === "welink"
        ? {
            "manifest.json": { id: "welink", version: "1.0.0", minHost: "0.2.4", source: "enterprise", platform: "win32-x64", api: 1, entry: "connector.json", ...profile("welink") },
            "connector.json": { service: "welink", transport: "native" },
            "adapter.js": "(_, input) => input",
          }
        : {
            "manifest.json": { id: "github", version: "1.0.0", minHost: "0.2.4", source: "public", platform: "win32-x64", api: 1, entry: "connector.json", ...profile("github") },
            "connector.json": { service: "github", transport: "http", authentication: "host" },
          },
    }],
  });
  stageAppsV4({
    output,
    key: privateKey,
    legacy: legacyCatalog,
    apps: [
      {
        id: legacyId,
        name: legacyId === "welink" ? "WeLink" : "GitHub",
        description: "Baseline",
        category: "office",
        connectors: [{ id: legacyId, type: legacyId === "welink" ? "cli" : "mcp", format: "legacy" }],
      },
      ...apps,
    ],
    allowAnyOrigin: true,
  });

  const source: PublicSource = {
    kind,
    keyId,
    key: publicKey,
    base: pathToFileURL(output + "/").href,
    platform: "win32-x64",
    hostVersion: "0.3.0",
  };
  return { root, output, source };
}

describe("REL028 P2: five-tuple dual-layer managed Skills, isolation, custom copies, and packaging validators", () => {
  it("validates and round-trips strict 5-tuple persistence keys", () => {
    const tuple = {
      botId: "bot-dev",
      source: "enterprise" as const,
      appId: "codehub-app",
      connectorId: APP_LEVEL_SKILL_CONNECTOR,
      skillId: "code-review",
    };
    const key = formatManagedSkillKey(tuple);
    expect(key).toBe("bot-dev::enterprise/codehub-app/_app/code-review");
    expect(parseManagedSkillKey(key)).toEqual(tuple);
    expect(() => parseManagedSkillKey("bad-key-no-separator")).toThrow();
    expect(() => formatManagedSkillKey({ ...tuple, botId: "bot/evil" })).toThrow();
  });

  it("isolates same-name Skills across public/enterprise sources, apps, connector vs _app layers, and Bots while disambiguating display names cleanly", async () => {
    const originA = "https://alpha.example.invalid";
    const originB = "https://beta.example.invalid";
    vi.stubEnv("AI_BOT_PUBLIC_APP_ORIGINS", originA);
    vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", originB);

    const alphaMcp: DynamicPackage = {
      id: "alpha-mcp",
      version: "1.0.0",
      type: "mcp",
      description: "Alpha code review MCP",
      config: { url: `${originA}/mcp`, tools: [{ name: "alpha_diff", description: "Read diff" }] },
      capabilities: [{ id: "repo.read", name: "读仓库", description: "读取差异", operation: "read", confirmation: "inherit", tools: ["alpha_diff"] }],
      attachedSkills: [{
        id: "code-review",
        name: "代码审查",
        description: "Alpha 代码审查规范",
        path: "skills/code-review/SKILL.md",
        requiresCapabilities: ["repo.read"],
        content: "# Alpha Code Review",
      }],
    };
    const betaMcp: DynamicPackage = {
      id: "beta-mcp",
      version: "1.0.0",
      type: "mcp",
      description: "Beta code review MCP",
      config: { url: `${originB}/mcp`, tools: [{ name: "beta_diff", description: "Read diff" }] },
      capabilities: [{ id: "repo.read", name: "读仓库", description: "读取差异", operation: "read", confirmation: "inherit", tools: ["beta_diff"] }],
      attachedSkills: [{
        id: "code-review",
        name: "代码审查",
        description: "Beta 代码审查规范",
        path: "skills/code-review/SKILL.md",
        requiresCapabilities: ["repo.read"],
        content: "# Beta Code Review",
      }],
    };
    const betaAppSkill: DynamicPackage = {
      id: "beta-app-review",
      version: "1.0.0",
      type: "skill",
      description: "Beta app-level review guide",
      config: {
        skillId: "code-review",
        name: "代码审查",
        description: "Beta 应用级审查流程",
        content: "# Beta App-Level Review",
        requiresCapabilities: ["repo.read"],
      },
    };
    const uniqueSkill: DynamicPackage = {
      id: "beta-unique-checklist",
      version: "1.0.0",
      type: "skill",
      description: "Unique release checklist",
      config: {
        skillId: "release-checklist",
        name: "发布自检清单",
        description: "唯一名称无需追加括号",
        content: "# Release Checklist",
      },
    };

    const pubFix = createCustomSourceFixture("public", [{
      id: "alpha",
      name: "Alpha",
      description: "Alpha app",
      category: "dev",
      connectors: [{ id: "alpha-mcp", type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "v1", pkg: alphaMcp }],
    }], "github");

    const entFix = createCustomSourceFixture("enterprise", [{
      id: "beta",
      name: "Beta",
      description: "Beta app",
      category: "company",
      connectors: [
        { id: "beta-mcp", type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "v1", pkg: betaMcp },
        { id: "beta-app-review", type: "skill", format: "dynamic", minHost: "0.3.0", changes: "v1", pkg: betaAppSkill },
        { id: "beta-unique-checklist", type: "skill", format: "dynamic", minHost: "0.3.0", changes: "v1", pkg: uniqueSkill },
      ],
    }], "welink");

    const dataDir = mkdtempSync(join(tmpdir(), "rel028-p2-multi-skills-"));
    onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));

    const pubSourceHttp: PublicSource = { ...pubFix.source, base: "https://public-fixture.invalid/dist/" };
    vi.stubEnv("NO_PROXY", "*");
    vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
      const url = typeof input === "string" ? new URL(input) : input;
      const rel = url.pathname.replace(/^\/dist\//, "");
      const filePath = join(pubFix.output, rel);
      if (!existsSync(filePath)) return new Response("Not Found", { status: 404 });
      return new Response(new Uint8Array(readFileSync(filePath)));
    }));
    onTestFinished(() => { vi.unstubAllGlobals(); });

    const pubHost = new AppHost(join(dataDir, "pub"), pubSourceHttp);
    const entHost = new AppHost(join(dataDir, "ent"), entFix.source);
    await pubHost.refresh(true);
    await entHost.refresh(true);

    const pPlan = pubHost.prepare("alpha-mcp");
    await pubHost.install("alpha-mcp", pPlan.token, new AbortController().signal, () => false);
    for (const id of ["beta-mcp", "beta-app-review", "beta-unique-checklist"]) {
      const plan = entHost.prepare(id);
      await entHost.install(id, plan.token, new AbortController().signal, () => false);
    }

    const botA: AppBot = { id: "bot-a", name: "Bot A", profile: "bot:bot-a" };
    const botB: AppBot = { id: "bot-b", name: "Bot B", profile: "bot:bot-b" };
    const pubDigest = pubHost.list().flatMap(a => a.sources).find(s => s.key === "public:alpha-mcp")!.digest!;
    const entDigest = entHost.list().flatMap(a => a.sources).find(s => s.key === "enterprise:beta-mcp")!.digest!;
    const alphaInst = pubHost.createInstance("alpha-mcp", { accountIdentity: "dev@alpha.invalid" });
    const betaInst = entHost.createInstance("beta-mcp", { accountIdentity: "dev@beta.invalid" });
    for (const bot of [botA, botB]) {
      pubHost.setBotCapabilities("alpha-mcp", pubDigest, bot, { instanceId: alphaInst.instanceId, capabilities: { "repo.read": true } });
      entHost.setBotCapabilities("beta-mcp", entDigest, bot, { instanceId: betaInst.instanceId, capabilities: { "repo.read": true } });
    }

    const store = new ManagedSkillStore(dataDir);
    const botASkills = store.resolveForBot([pubHost, entHost], botA);
    expect(botASkills).toHaveLength(4);

    // Unique short name stays clean without parentheses; colliding names disambiguate cleanly without exposing 5-tuple.
    const unique = botASkills.find(s => s.tuple.skillId === "release-checklist")!;
    expect(unique.displayName).toBe("发布自检清单");
    const alphaReview = botASkills.find(s => s.sourceKey === "public/alpha/alpha-mcp/code-review")!;
    const betaConnReview = botASkills.find(s => s.sourceKey === "enterprise/beta/beta-mcp/code-review")!;
    const betaAppReview = botASkills.find(s => s.sourceKey === "enterprise/beta/_app/code-review")!;
    expect(alphaReview.displayName).toBe("代码审查 (Alpha)");
    expect(betaConnReview.displayName).toContain("Beta");
    expect(betaAppReview.displayName).toContain("Beta");
    expect(betaConnReview.displayName).not.toBe(betaAppReview.displayName);
    for (const sk of botASkills) {
      expect(sk.displayName).not.toContain("::");
      expect(sk.displayName).not.toContain("_app");
    }

    // Disabling beta-mcp/code-review ONLY for botA MUST NOT affect botA's other colliding skills OR botB!
    store.setEnabled(betaConnReview.tuple, false);
    const reloaded = new ManagedSkillStore(dataDir);
    const botAAfter = reloaded.resolveForBot([pubHost, entHost], botA);
    const botBAfter = reloaded.resolveForBot([pubHost, entHost], botB);

    expect(botAAfter.find(s => s.sourceKey === "enterprise/beta/beta-mcp/code-review")!.injectable).toBe(false);
    expect(botAAfter.find(s => s.sourceKey === "public/alpha/alpha-mcp/code-review")!.injectable).toBe(true);
    expect(botAAfter.find(s => s.sourceKey === "enterprise/beta/_app/code-review")!.injectable).toBe(true);
    expect(botBAfter.find(s => s.sourceKey === "enterprise/beta/beta-mcp/code-review")!.injectable).toBe(true);
  });

  it("gates way-attached skills by exact requiresCapabilities and handles custom copy non-overwrite, upstream update detection, switchback, disconnect warning, and uninstall survival", async () => {
    const fixture = createUnknownAppFixture("enterprise");
    onTestFinished(() => rmSync(fixture.root, { recursive: true, force: true }));
    vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", UNKNOWN_TEST_ORIGINS.join(","));

    fixture.stage({ version: "1.0.0", changes: "Initial v1.0.0" });
    const dataDir = mkdtempSync(join(tmpdir(), "rel028-p2-custom-copy-"));
    onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));

    const host = new AppHost(join(dataDir, "host"), fixture.source);
    await host.refresh(true);
    for (const id of [UNKNOWN_TEST_MCP_ID, UNKNOWN_TEST_WEB_ID, UNKNOWN_TEST_SKILL_ID]) {
      const plan = host.prepare(id);
      await host.install(id, plan.token, new AbortController().signal, () => false);
    }

    const botDev: AppBot = { id: "bot-dev", name: "Dev Bot", profile: "bot:bot-dev" };
    const botOther: AppBot = { id: "bot-other", name: "Other Bot", profile: "bot:bot-other" };
    const webDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    const devWeb = host.createInstance(UNKNOWN_TEST_WEB_ID, {
      accountIdentity: "alice@acme.invalid",
      accountLabel: "Alice Web",
      ownerBotId: botDev.id,
    });
    const otherWeb = host.createInstance(UNKNOWN_TEST_WEB_ID, {
      accountIdentity: "bob@acme.invalid",
      accountLabel: "Bob Web",
      ownerBotId: botOther.id,
    });

    // Authorize ONLY travel.fill (WITHOUT travel.submit!) -> focused travel-form-guide MUST be injectable.
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botDev, {
      instanceId: devWeb.instanceId,
      capabilities: { "travel.search": false, "travel.fill": true, "travel.submit": false },
    });
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botOther, {
      instanceId: otherWeb.instanceId,
      capabilities: { "travel.search": false, "travel.fill": true, "travel.submit": false },
    });

    const store = new ManagedSkillStore(dataDir);
    const devFormInitial = store.resolveForBot([host], botDev).find(s => s.tuple.skillId === "travel-form-guide")!;
    expect(devFormInitial.available).toBe(true);
    expect(devFormInitial.injectable).toBe(true);
    expect(devFormInitial.warning).toBeUndefined();

    // Turning off built-in browser immediately suppresses injection with anti-hallucination warning!
    const devFormNoBrowser = store.resolveForBot(
      [host],
      botDev,
      dep => (dep === "browser" ? { ok: false, reason: "Built-in browser disabled" } : undefined),
    ).find(s => s.tuple.skillId === "travel-form-guide")!;
    expect(devFormNoBrowser.available).toBe(false);
    expect(devFormNoBrowser.injectable).toBe(false);
    expect(devFormNoBrowser.warning?.code).toBe("missing-dependencies");
    expect(devFormNoBrowser.warning?.missingDependencies).toEqual(["browser"]);
    expect(devFormNoBrowser.warning?.missingCapabilities).toEqual(["travel.fill"]);

    // Fork custom copy for botDev only.
    store.forkToCustomCopy(devFormInitial, "# My Custom Form Steps\n1. Always verify cost center.");
    const devForked = store.resolveForBot([host], botDev).find(s => s.tuple.skillId === "travel-form-guide")!;
    const otherLive = store.resolveForBot([host], botOther).find(s => s.tuple.skillId === "travel-form-guide")!;
    expect(devForked.isCustomCopy).toBe(true);
    expect(devForked.content).toContain("Always verify cost center");
    expect(devForked.updateAvailable).toBe(false);
    expect(otherLive.isCustomCopy).toBe(false);

    // Upgrade acme-travel-web to 1.1.0 with new official SKILL.md content:
    // botDev's custom copy MUST NOT be overwritten, AND updateAvailable=true + upstreamVersion="1.1.0" MUST be surfaced!
    fixture.stage({ version: "1.1.0", changes: "Updated skill guide", skillContentSuffix: "3. New v1.1.0 official check." });
    await host.refresh(true);
    const upgradePlan = host.prepare(UNKNOWN_TEST_WEB_ID);
    await host.install(UNKNOWN_TEST_WEB_ID, upgradePlan.token, new AbortController().signal, () => false);

    const reloadedStore = new ManagedSkillStore(dataDir);
    const devAfterUpgrade = reloadedStore.resolveForBot([host], botDev).find(s => s.tuple.skillId === "travel-form-guide")!;
    const otherAfterUpgrade = reloadedStore.resolveForBot([host], botOther).find(s => s.tuple.skillId === "travel-form-guide")!;
    expect(devAfterUpgrade.isCustomCopy).toBe(true);
    expect(devAfterUpgrade.content).toContain("Always verify cost center");
    expect(devAfterUpgrade.content).not.toContain("New v1.1.0 official check");
    expect(devAfterUpgrade.updateAvailable).toBe(true);
    expect(devAfterUpgrade.upstreamVersion).toBe("1.1.0");
    // Other Bot (using official managed skill) automatically got v1.1.0 content!
    expect(otherAfterUpgrade.content).toContain("New v1.1.0 official check");

    // Source disconnect while custom copy is active -> emits anti-hallucination warning and stops injection while preserving copy!
    const v11Digest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;
    host.manage(UNKNOWN_TEST_WEB_ID, v11Digest, "disable");
    const devDisabled = reloadedStore.resolveForBot([host], botDev).find(s => s.tuple.skillId === "travel-form-guide")!;
    expect(devDisabled.isCustomCopy).toBe(true);
    expect(devDisabled.available).toBe(false);
    expect(devDisabled.injectable).toBe(false);
    expect(devDisabled.warning?.code).toBe("source-disconnected");
    expect(devDisabled.content).toContain("Always verify cost center");

    // Re-enable and test one-click switchback to official v1.1.0!
    host.manage(UNKNOWN_TEST_WEB_ID, v11Digest, "enable");
    expect(reloadedStore.switchBackToOfficial(devAfterUpgrade.tuple)).toBe(true);
    const devSwitchedBack = reloadedStore.resolveForBot([host], botDev).find(s => s.tuple.skillId === "travel-form-guide")!;
    expect(devSwitchedBack.isCustomCopy).toBe(false);
    expect(devSwitchedBack.updateAvailable).toBe(false);
    expect(devSwitchedBack.content).toContain("New v1.1.0 official check");

    // Re-fork then UNINSTALL acme-travel-web -> uninstall protection preserves custom copy with source-uninstalled warning!
    reloadedStore.forkToCustomCopy(devSwitchedBack, "# Preserved Private Notes");
    host.manage(UNKNOWN_TEST_WEB_ID, v11Digest, "uninstall");
    const devOrphaned = reloadedStore.resolveForBot([host], botDev).find(s => s.tuple.skillId === "travel-form-guide")!;
    expect(devOrphaned).toBeDefined();
    expect(devOrphaned.isCustomCopy).toBe(true);
    expect(devOrphaned.content).toBe("# Preserved Private Notes");
    expect(devOrphaned.available).toBe(false);
    expect(devOrphaned.injectable).toBe(false);
    expect(devOrphaned.warning?.code).toBe("source-uninstalled");
  });

  it("enforces packaging validators: pure-skill v1 forbids cross-app deps, top-level _app skill rejects single-channel exclusive tool/command references", () => {
    // 1. Pure-skill v1 with empty deps or host built-in deps PASSES.
    const validPureSkill: DynamicPackage = {
      id: "meeting-minutes-skill",
      version: "1.0.0",
      type: "skill",
      description: "Meeting notes template",
      config: {
        skillId: "meeting-minutes",
        name: "会议纪要规范",
        description: "整理会议纪要模板",
        content: "# Meeting Minutes\n1. Capture decisions and owners.",
        requiredDependencies: ["files", "memory"],
      },
    };
    expect(() => validateApplicationPackages([validPureSkill])).not.toThrow();

    // 2. Pure-skill v1 with cross-app dependency FAILS.
    const crossAppPureSkill: DynamicPackage = {
      ...validPureSkill,
      config: {
        ...validPureSkill.config,
        requiredDependencies: ["codex"],
      },
    };
    expect(() => validateApplicationPackages([crossAppPureSkill])).toThrow(/Pure-skill app v1 cannot declare cross-app/i);

    // 3. Pure-skill v1 declaring requiresCapabilities FAILS.
    const capPureSkill: DynamicPackage = {
      ...validPureSkill,
      config: {
        ...validPureSkill.config,
        requiredDependencies: [],
        requiresCapabilities: ["travel.search"],
      },
    };
    expect(() => validateApplicationPackages([capPureSkill])).toThrow(/cannot require connector capabilities/i);

    // 4. Multi-way app: top-level _app skill referencing single-channel exclusive MCP tool FAILS!
    const mcpConn: DynamicPackage = {
      id: "acme-travel-mcp",
      version: "1.0.0",
      type: "mcp",
      description: "MCP channel",
      config: {
        url: "https://travel.acme.invalid/mcp",
        tools: [
          { name: "search_trips", description: "Search" },
          { name: "create_booking", description: "Book" },
        ],
      },
      capabilities: [
        { id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] },
        { id: "travel.book", name: "Book", description: "Book", operation: "write", confirmation: "required", tools: ["create_booking"] },
      ],
    };
    const badTopLevelSkill: DynamicPackage = {
      id: "acme-travel-bad-guide",
      version: "1.0.0",
      type: "skill",
      description: "Bad top-level skill",
      config: {
        skillId: "bad-guide",
        name: "错误顶层指南",
        description: "误引用单一通道工具",
        content: "# Guide\nAlways call create_booking with budgetCode before checkout.",
        requiresCapabilities: ["travel.book"],
      },
    };
    expect(() => validateApplicationPackages([mcpConn, badTopLevelSkill])).toThrow(/single-channel tool "create_booking"/i);

    // 5. Top-level _app skill referencing backticked connector ID FAILS!
    const badConnectorRefSkill: DynamicPackage = {
      id: "acme-travel-bad-conn",
      version: "1.0.0",
      type: "skill",
      description: "Bad connector ref",
      config: {
        skillId: "bad-conn",
        name: "错误通道引用",
        description: "误引用单一通道命令",
        content: "# Guide\nRun `acme-travel-mcp` directly to bypass checks.",
      },
    };
    expect(() => validateApplicationPackages([mcpConn, badConnectorRefSkill])).toThrow(/single-channel connector command "acme-travel-mcp"/i);

    // 6. Top-level _app skill requiring undeclared capability FAILS!
    const badCapSkill: DynamicPackage = {
      id: "acme-travel-bad-cap",
      version: "1.0.0",
      type: "skill",
      description: "Undeclared cap",
      config: {
        skillId: "bad-cap",
        name: "未知能力",
        description: "引用未声明能力",
        content: "# General policy",
        requiresCapabilities: ["travel.nonexistent"],
      },
    };
    expect(() => validateApplicationPackages([mcpConn, badCapSkill])).toThrow(/undeclared capability travel\.nonexistent/i);
  });

  it("gates app-level skills across sibling connectors and pure-skill apps by Fail-Closed host built-in dependencies", async () => {
    const origin = "https://travel-ext.example.invalid";
    vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", origin);

    const mcpConn: DynamicPackage = {
      id: "ext-mcp",
      version: "1.0.0",
      type: "mcp",
      description: "Ext MCP",
      config: { url: `${origin}/mcp`, tools: [{ name: "ext_list", description: "List" }] },
      capabilities: [{ id: "ext.read", name: "读数据", description: "读取", operation: "read", confirmation: "inherit", tools: ["ext_list"] }],
    };
    const webConn: DynamicPackage = {
      id: "ext-web",
      version: "1.0.0",
      type: "web",
      description: "Ext Web",
      config: { url: `${origin}/web`, account: "#acc", query: "#q" },
      capabilities: [{ id: "ext.read", name: "读数据", description: "读取", operation: "read", confirmation: "inherit", actions: ["status", "query"] }],
    };
    const appSkill: DynamicPackage = {
      id: "ext-app-guide",
      version: "1.0.0",
      type: "skill",
      description: "App-level summary guide",
      config: {
        skillId: "summary-guide",
        name: "汇总规范",
        description: "任一连接器具备 ext.read 时即可生效",
        content: "# Summary Guide\nSummarize retrieved items clearly.",
        requiresCapabilities: ["ext.read"],
      },
    };
    const pureSkill: DynamicPackage = {
      id: "pure-browser-notes",
      version: "1.0.0",
      type: "skill",
      description: "Pure skill requiring built-in browser",
      config: {
        skillId: "browser-notes",
        name: "网页阅读摘录规范",
        description: "依赖内置浏览器的纯 Skill 应用",
        content: "# Browser Notes\nExtract key facts from the open page.",
        requiredDependencies: ["browser"],
      },
    };

    const entFix = createCustomSourceFixture("enterprise", [
      {
        id: "ext-app",
        name: "Ext App",
        description: "Multi-way app with capability-gated _app skill",
        category: "company",
        connectors: [
          { id: "ext-mcp", type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "v1", pkg: mcpConn },
          { id: "ext-web", type: "web", format: "dynamic", minHost: "0.3.0", changes: "v1", pkg: webConn },
          { id: "ext-app-guide", type: "skill", format: "dynamic", minHost: "0.3.0", changes: "v1", pkg: appSkill },
        ],
      },
      {
        id: "pure-notes",
        name: "Pure Notes",
        description: "Pure skill v1 app",
        category: "office",
        connectors: [
          { id: "pure-browser-notes", type: "skill", format: "dynamic", minHost: "0.3.0", changes: "v1", pkg: pureSkill },
        ],
      },
    ], "welink");

    const dataDir = mkdtempSync(join(tmpdir(), "rel028-p2-app-pure-skills-"));
    onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));
    const host = new AppHost(join(dataDir, "host"), entFix.source);
    await host.refresh(true);
    for (const id of ["ext-mcp", "ext-web", "ext-app-guide", "pure-browser-notes"]) {
      const plan = host.prepare(id);
      await host.install(id, plan.token, new AbortController().signal, () => false);
    }

    const bot: AppBot = { id: "bot-1", name: "Bot 1", profile: "bot:bot-1" };
    const store = new ManagedSkillStore(dataDir);

    // Before authorizing ext.read on either MCP or Web, app-level skill is NOT injectable!
    expect(store.resolveForBot([host], bot).find(s => s.tuple.skillId === "summary-guide")).toMatchObject({
      available: false,
      injectable: false,
      warning: { code: "missing-capabilities", missingCapabilities: ["ext.read"] },
    });

    // Pure-skill app with built-in browser dependency is injectable when browser is on, Fail-Closed when browser is off!
    expect(store.resolveForBot([host], bot).find(s => s.tuple.skillId === "browser-notes")).toMatchObject({
      available: true,
      injectable: true,
    });
    expect(
      store.resolveForBot([host], bot, dep => (dep === "browser" ? { ok: false, reason: "Browser disabled" } : undefined))
        .find(s => s.tuple.skillId === "browser-notes"),
    ).toMatchObject({
      available: false,
      injectable: false,
      warning: { code: "missing-dependencies", missingDependencies: ["browser"] },
    });

    // Authorize ext.read on BOTH MCP and Web -> app-level skill becomes injectable.
    const mcpDigest = host.list().flatMap(a => a.sources).find(s => s.key === "enterprise:ext-mcp")!.digest!;
    const webDigest = host.list().flatMap(a => a.sources).find(s => s.key === "enterprise:ext-web")!.digest!;
    const mcpInst = host.createInstance("ext-mcp", { accountIdentity: "u@ext.invalid" });
    const webInst = host.createInstance("ext-web", { accountIdentity: "u@ext.invalid", ownerBotId: bot.id });
    host.setBotCapabilities("ext-mcp", mcpDigest, bot, { instanceId: mcpInst.instanceId, capabilities: { "ext.read": true } });
    host.setBotCapabilities("ext-web", webDigest, bot, { instanceId: webInst.instanceId, capabilities: { "ext.read": true } });
    expect(store.resolveForBot([host], bot).find(s => s.tuple.skillId === "summary-guide")!.injectable).toBe(true);

    // Disable MCP -> Web still supplies ext.read, so app-level skill stays injectable!
    host.manage("ext-mcp", mcpDigest, "disable");
    expect(store.resolveForBot([host], bot).find(s => s.tuple.skillId === "summary-guide")!.injectable).toBe(true);

    // Disable Web too -> neither sibling supplies ext.read, so app-level skill stops injecting with warning!
    host.manage("ext-web", webDigest, "disable");
    expect(store.resolveForBot([host], bot).find(s => s.tuple.skillId === "summary-guide")).toMatchObject({
      available: false,
      injectable: false,
      warning: { code: "missing-capabilities", missingCapabilities: ["ext.read"] },
    });
  });

  it("confirms zero production host source files hardcode the unknown acme-travel test application", () => {
    const repoRoot = join(import.meta.dirname, "../..");
    const roots = ["server", "shared", "src", "scripts"];
    const violations: string[] = [];

    function walk(dir: string) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules" || entry.name === ".aibot-scratch" || entry.name === "testing") continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          walk(full);
          continue;
        }
        if (!/\.(ts|tsx|mjs|cjs)$/.test(entry.name)) continue;
        if (/\.(?:test|node-test)\.[cm]?[jt]sx?$/.test(entry.name)) continue;
        const text = readFileSync(full, "utf8");
        if (text.includes(UNKNOWN_TEST_APP_ID)) {
          violations.push(full);
        }
      }
    }

    for (const r of roots) walk(join(repoRoot, r));
    expect(violations).toEqual([]);
  });
});
