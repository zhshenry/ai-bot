import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { AppHost, type AppBot } from "./app-host.ts";
import {
  AppPriorityStore,
  buildManagedAppsOverview,
  loadCapabilityExecutionBundle,
  planFailureFallback,
  renderManagedAppsPromptOverview,
  selectConnectorForCapability,
  type FailureFallbackDecision,
  type LoadedCapabilityBundle,
  type ManagedAppsOverview,
} from "./app-router.ts";
import { ManagedApps } from "./managed-apps.ts";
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

async function setupAcmeHost() {
  const fixture = createUnknownAppFixture("enterprise");
  onTestFinished(() => rmSync(fixture.root, { recursive: true, force: true }));
  vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", UNKNOWN_TEST_ORIGINS.join(","));

  fixture.stage({ version: "1.0.0", changes: "Initial acme-travel v1.0.0" });
  const dataDir = mkdtempSync(join(tmpdir(), "rel028-p2-routing-"));
  onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));

  const host = new AppHost(join(dataDir, "host"), fixture.source);
  await host.refresh(true);
  for (const id of [UNKNOWN_TEST_MCP_ID, UNKNOWN_TEST_WEB_ID, UNKNOWN_TEST_SKILL_ID]) {
    const plan = host.prepare(id);
    await host.install(id, plan.token, new AbortController().signal, () => false);
  }

  const skillStore = new ManagedSkillStore(dataDir);
  const priorityStore = new AppPriorityStore(dataDir);
  const botDev: AppBot = { id: "bot-dev", name: "Dev Bot", profile: "bot:bot-dev" };
  const botAdmin: AppBot = { id: "bot-admin", name: "Admin Bot", profile: "bot:bot-admin" };

  return { fixture, dataDir, host, skillStore, priorityStore, botDev, botAdmin };
}

describe("REL028 P2: complete description separation, deterministic 5-step routing, failure redline, and two-step loading", () => {
  it("separates complete natural-language descriptions from authorized scope with zero leaked tool schemas or SKILL bodies in Step 1", async () => {
    const { host, skillStore, priorityStore, botDev } = await setupAcmeHost();

    // Authorize ONLY travel.search on MCP (travel.book remains unauthorized; Web remains unauthorized).
    const mcpDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    const aliceMcp = host.createInstance(UNKNOWN_TEST_MCP_ID, { accountIdentity: "alice@acme.invalid", accountLabel: "Alice MCP" });
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest, botDev, {
      instanceId: aliceMcp.instanceId,
      capabilities: { "travel.search": true, "travel.book": false },
    });

    const overview = buildManagedAppsOverview([host], botDev, skillStore, priorityStore);
    expect(overview.instruction).toMatch(/ONLY execute capabilities listed under authorizedCapabilities/i);
    expect(overview.instruction).toMatch(/do NOT claim the app does not support it/i);

    const app = overview.apps.find(a => a.appId === UNKNOWN_TEST_APP_ID)!;
    expect(app).toBeDefined();
    expect(app.name).toBe("Acme Travel");
    expect(app.description).toContain("Enterprise travel query");

    const mcpEntry = app.connectors.find(c => c.connectorId === UNKNOWN_TEST_MCP_ID)!;
    const webEntry = app.connectors.find(c => c.connectorId === UNKNOWN_TEST_WEB_ID)!;

    // Complete natural-language descriptions remain intact even for unauthorized features and connectors.
    expect(mcpEntry.description).toContain("查询差旅");
    expect(mcpEntry.description).toContain("创建预订草稿");
    expect(webEntry.description).toContain("网页版办理差旅填单与提交");

    // Only 1 connector is currently available -> routingHint MUST be omitted on both!
    expect(mcpEntry.routingHint).toBeUndefined();
    expect(webEntry.routingHint).toBeUndefined();

    // Authorized vs unauthorized split is exact.
    expect(mcpEntry.authorizedCapabilities.map(c => c.id)).toEqual(["travel.search"]);
    expect(mcpEntry.unauthorizedCapabilities.map(c => c.id)).toEqual(["travel.book"]);
    expect(mcpEntry.unauthorizedCapabilities[0]!.reason).toContain("not authorized");
    expect(webEntry.authorizedCapabilities).toEqual([]);
    expect(webEntry.unauthorizedCapabilities.map(c => c.id)).toEqual(["travel.search", "travel.fill", "travel.submit"]);

    // Step 1 serialized JSON & prompt text MUST contain zero tool names/schemas and zero SKILL.md bodies.
    const serialized = JSON.stringify(overview);
    expect(serialized).not.toContain("search_trips");
    expect(serialized).not.toContain("create_booking");
    expect(serialized).not.toContain("Filter itineraries by employee account scope");
    expect(serialized).not.toContain("Populate destination and dates strictly");
    expect(serialized).not.toContain("Check hotel cap before booking");

    const promptText = renderManagedAppsPromptOverview(overview);
    expect(promptText).toContain("Acme Travel");
    expect(promptText).toContain("travel.search(read)");
    expect(promptText).toContain("travel.book");
    expect(promptText).not.toContain("search_trips");
    expect(promptText).not.toContain("create_booking");
    expect(promptText).not.toContain("Filter itineraries by employee account scope");

    // Empty overview yields 0 bytes (zero prompt budget impact when no managed apps are installed).
    expect(renderManagedAppsPromptOverview({ instruction: overview.instruction, apps: [] })).toBe("");
    // Byte bound enforcement (REL015).
    const bounded = renderManagedAppsPromptOverview(overview, 280);
    expect(Buffer.byteLength(bounded, "utf8")).toBeLessThanOrEqual(280);

    // Once a second connector also becomes available, routingHint appears automatically!
    const webDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;
    const aliceWeb = host.createInstance(UNKNOWN_TEST_WEB_ID, {
      accountIdentity: "alice@acme.invalid",
      accountLabel: "Alice Web",
      ownerBotId: botDev.id,
    });
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botDev, {
      instanceId: aliceWeb.instanceId,
      capabilities: { "travel.search": true, "travel.fill": false, "travel.submit": false },
    });
    const dualOverview = buildManagedAppsOverview([host], botDev, skillStore, priorityStore);
    const dualApp = dualOverview.apps.find(a => a.appId === UNKNOWN_TEST_APP_ID)!;
    expect(dualApp.connectors.find(c => c.connectorId === UNKNOWN_TEST_MCP_ID)!.routingHint).toContain("MCP");
    expect(dualApp.connectors.find(c => c.connectorId === UNKNOWN_TEST_WEB_ID)!.routingHint).toContain("网页版");
  });

  it("enforces deterministic 5-step selection: explicit refusal, session/routine binding lock, availability filter, upgrade-safe local priority, and narrower-permission host fallback", async () => {
    const { fixture, host, priorityStore, botDev } = await setupAcmeHost();
    const mcpDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    const webDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    const aliceMcp = host.createInstance(UNKNOWN_TEST_MCP_ID, { accountIdentity: "alice@acme.invalid", accountLabel: "Alice MCP" });
    const aliceWeb = host.createInstance(UNKNOWN_TEST_WEB_ID, {
      accountIdentity: "alice@acme.invalid",
      accountLabel: "Alice Web",
      ownerBotId: botDev.id,
    });

    // Grant MCP both read+write (1 non-read granted); grant Web ONLY read (0 non-read granted).
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest, botDev, {
      instanceId: aliceMcp.instanceId,
      capabilities: { "travel.search": true, "travel.book": true },
    });
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botDev, {
      instanceId: aliceWeb.instanceId,
      capabilities: { "travel.search": true, "travel.fill": false, "travel.submit": false },
    });

    // Factory default local priority is empty.
    expect(priorityStore.getPriority("enterprise", UNKNOWN_TEST_APP_ID)).toEqual([]);

    // Step 5 host fallback (no local priority, no model preference):
    // Web has narrower permission scope (0 non-read granted vs MCP's 1 non-read granted), so Web wins!
    // Proves host fallback does NOT hardcode MCP unconditionally.
    const fallbackPick = selectConnectorForCapability(
      [host],
      botDev,
      { appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search" },
      priorityStore,
    );
    expect(fallbackPick.ok).toBe(true);
    if (fallbackPick.ok) {
      expect(fallbackPick.decidedBy).toBe("host-fallback");
      expect(fallbackPick.selected.connectorId).toBe(UNKNOWN_TEST_WEB_ID);
      expect(fallbackPick.routingHints).toHaveLength(2);
    }

    // Step 5 with model routingHint choice (preferredConnectorId) honors the model's choice.
    const hintedPick = selectConnectorForCapability(
      [host],
      botDev,
      { appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search", preferredConnectorId: UNKNOWN_TEST_MCP_ID },
      priorityStore,
    );
    expect(hintedPick.ok).toBe(true);
    if (hintedPick.ok) {
      expect(hintedPick.decidedBy).toBe("routing-hint");
      expect(hintedPick.selected.connectorId).toBe(UNKNOWN_TEST_MCP_ID);
    }

    // Step 4: User sets local priority [MCP, Web] -> MCP wins deterministically.
    priorityStore.setPriority("enterprise", UNKNOWN_TEST_APP_ID, [UNKNOWN_TEST_MCP_ID, UNKNOWN_TEST_WEB_ID]);
    const priorityPick = selectConnectorForCapability(
      [host],
      botDev,
      { appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search" },
      priorityStore,
    );
    expect(priorityPick.ok).toBe(true);
    if (priorityPick.ok) {
      expect(priorityPick.decidedBy).toBe("user-priority");
      expect(priorityPick.selected.connectorId).toBe(UNKNOWN_TEST_MCP_ID);
    }

    // Compatible app/connector upgrade (1.0.0 -> 1.0.1) MUST NOT overwrite user's local priority!
    fixture.stage({ version: "1.0.1", changes: "Docs polish", descriptionSuffix: "v1.0.1" });
    await host.refresh(true);
    const planMcp = host.prepare(UNKNOWN_TEST_MCP_ID);
    await host.install(UNKNOWN_TEST_MCP_ID, planMcp.token, new AbortController().signal, () => false);
    expect(priorityStore.getPriority("enterprise", UNKNOWN_TEST_APP_ID)).toEqual([UNKNOWN_TEST_MCP_ID, UNKNOWN_TEST_WEB_ID]);

    // Step 1: Explicit user way overrides local priority when available.
    const explicitWeb = selectConnectorForCapability(
      [host],
      botDev,
      { appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search", explicitType: "web" },
      priorityStore,
    );
    expect(explicitWeb.ok).toBe(true);
    if (explicitWeb.ok) {
      expect(explicitWeb.decidedBy).toBe("explicit");
      expect(explicitWeb.selected.connectorId).toBe(UNKNOWN_TEST_WEB_ID);
    }

    // Step 1: Explicit user way MUST refuse (NEVER silently substitute MCP!) when browser dependency is unavailable.
    const explicitBlocked = selectConnectorForCapability(
      [host],
      botDev,
      { appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search", explicitType: "web" },
      priorityStore,
      dep => (dep === "browser" ? { ok: false, reason: "Built-in browser is turned off" } : undefined),
    );
    expect(explicitBlocked.ok).toBe(false);
    if (!explicitBlocked.ok) {
      expect(explicitBlocked.code).toBe("explicit-unavailable");
      expect(explicitBlocked.reason).toContain("Built-in browser is turned off");
      expect(explicitBlocked.appSupportsCapability).toBe(true);
    }

    // Step 2: Session/routine binding pins Web over local priority [MCP, Web].
    const pinnedOk = selectConnectorForCapability(
      [host],
      botDev,
      {
        appId: UNKNOWN_TEST_APP_ID,
        capabilityId: "travel.search",
        sessionBinding: {
          connectorId: UNKNOWN_TEST_WEB_ID,
          instanceId: aliceWeb.instanceId,
          accountIdentity: "alice@acme.invalid",
          sessionId: "routine-run-1",
        },
      },
      priorityStore,
    );
    expect(pinnedOk.ok).toBe(true);
    if (pinnedOk.ok) {
      expect(pinnedOk.decidedBy).toBe("session-binding");
      expect(pinnedOk.selected.connectorId).toBe(UNKNOWN_TEST_WEB_ID);
    }

    // Step 2: Account drift on session/routine binding MUST refuse (never cross-account silent switch).
    const pinnedDrift = selectConnectorForCapability(
      [host],
      botDev,
      {
        appId: UNKNOWN_TEST_APP_ID,
        capabilityId: "travel.search",
        sessionBinding: {
          connectorId: UNKNOWN_TEST_WEB_ID,
          instanceId: aliceWeb.instanceId,
          accountIdentity: "bob@acme.invalid",
        },
      },
      priorityStore,
    );
    expect(pinnedDrift.ok).toBe(false);
    if (!pinnedDrift.ok) {
      expect(pinnedDrift.code).toBe("binding-unavailable");
      expect(pinnedDrift.bindingDrifted).toBe(true);
    }

    // Step 3: When browser is off (only MCP available), routingHints is omitted and MCP is sole candidate.
    const onlyMcp = selectConnectorForCapability(
      [host],
      botDev,
      { appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search" },
      priorityStore,
      dep => (dep === "browser" ? { ok: false, reason: "Browser off" } : undefined),
    );
    expect(onlyMcp.ok).toBe(true);
    if (onlyMcp.ok) {
      expect(onlyMcp.decidedBy).toBe("only-available");
      expect(onlyMcp.selected.connectorId).toBe(UNKNOWN_TEST_MCP_ID);
      expect(onlyMcp.routingHints).toEqual([]);
    }
  });

  it("enforces failure-fallback redline: same-account read only with provenance, cross-account requires confirmation, write/outbound never retry/switch", async () => {
    const { host, priorityStore, botDev } = await setupAcmeHost();
    const mcpDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    const webDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    const aliceMcp = host.createInstance(UNKNOWN_TEST_MCP_ID, { accountIdentity: "alice@acme.invalid", accountLabel: "Alice MCP" });
    const aliceWeb = host.createInstance(UNKNOWN_TEST_WEB_ID, {
      accountIdentity: "alice@acme.invalid",
      accountLabel: "Alice Web",
      ownerBotId: botDev.id,
    });
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest, botDev, {
      instanceId: aliceMcp.instanceId,
      capabilities: { "travel.search": true, "travel.book": true },
    });
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botDev, {
      instanceId: aliceWeb.instanceId,
      capabilities: { "travel.search": true, "travel.fill": true, "travel.submit": true },
    });

    // 1. Read failure on MCP with same-account Web available -> allowed with explicit provenance note.
    const readSameAccount = planFailureFallback(
      [host],
      botDev,
      {
        appId: UNKNOWN_TEST_APP_ID,
        capabilityId: "travel.search",
        failedConnectorId: UNKNOWN_TEST_MCP_ID,
        failedAccountIdentity: "alice@acme.invalid",
        failureKind: "error",
        errorMessage: "503 upstream",
      },
      priorityStore,
    );
    expect(readSameAccount.operation).toBe("read");
    expect(readSameAccount.allowRetry).toBe(false);
    expect(readSameAccount.allowCrossWayFallback).toBe(true);
    expect(readSameAccount.fallbackCandidate?.connectorId).toBe(UNKNOWN_TEST_WEB_ID);
    expect(readSameAccount.fallbackCandidate?.accountIdentity).toBe("alice@acme.invalid");
    expect(readSameAccount.fallbackCandidate?.provenanceNote).toContain(UNKNOWN_TEST_MCP_ID);
    expect(readSameAccount.fallbackCandidate?.provenanceNote).toContain(UNKNOWN_TEST_WEB_ID);

    // 2. Write failure/timeout -> NEVER retry or switch ways; uncertain/timeout allows ONLY same-account read-only verification!
    const writeTimeout = planFailureFallback(
      [host],
      botDev,
      {
        appId: UNKNOWN_TEST_APP_ID,
        capabilityId: "travel.book",
        failedConnectorId: UNKNOWN_TEST_MCP_ID,
        failedAccountIdentity: "alice@acme.invalid",
        failureKind: "timeout",
      },
      priorityStore,
    );
    expect(writeTimeout.operation).toBe("write");
    expect(writeTimeout.allowRetry).toBe(false);
    expect(writeTimeout.allowCrossWayFallback).toBe(false);
    expect(writeTimeout.fallbackCandidate).toBeUndefined();
    expect(writeTimeout.verifyAction).toBe("same-account-read-only-check");
    expect(writeTimeout.readOnlyVerifyCandidates?.map(c => c.capabilityId)).toEqual(["travel.search", "travel.search"]);
    expect(writeTimeout.readOnlyVerifyCandidates?.every(c => c.accountIdentity === "alice@acme.invalid")).toBe(true);

    // 3. Outbound uncertain -> NEVER retry or switch ways; same-account read-only verification only.
    const outboundUncertain = planFailureFallback(
      [host],
      botDev,
      {
        appId: UNKNOWN_TEST_APP_ID,
        capabilityId: "travel.submit",
        failedConnectorId: UNKNOWN_TEST_WEB_ID,
        failedAccountIdentity: "alice@acme.invalid",
        failureKind: "uncertain",
      },
      priorityStore,
    );
    expect(outboundUncertain.operation).toBe("outbound");
    expect(outboundUncertain.allowRetry).toBe(false);
    expect(outboundUncertain.allowCrossWayFallback).toBe(false);
    expect(outboundUncertain.verifyAction).toBe("same-account-read-only-check");

    // 4. Switch Web to Bob's account -> Read fallback from Alice's MCP MUST NOT silently switch to Bob!
    const bobWeb = host.createInstance(UNKNOWN_TEST_WEB_ID, {
      accountIdentity: "bob@acme.invalid",
      accountLabel: "Bob Web",
      ownerBotId: botDev.id,
    });
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botDev, {
      instanceId: bobWeb.instanceId,
      confirmAccountSwitch: true,
      capabilities: { "travel.search": true, "travel.fill": false, "travel.submit": false },
    });
    const readCrossAccount = planFailureFallback(
      [host],
      botDev,
      {
        appId: UNKNOWN_TEST_APP_ID,
        capabilityId: "travel.search",
        failedConnectorId: UNKNOWN_TEST_MCP_ID,
        failedAccountIdentity: "alice@acme.invalid",
        failureKind: "error",
      },
      priorityStore,
    );
    expect(readCrossAccount.allowCrossWayFallback).toBe(false);
    expect(readCrossAccount.requiresAccountConfirmation).toBe(true);
    expect(readCrossAccount.differentAccountCandidates).toEqual([
      { connectorId: UNKNOWN_TEST_WEB_ID, accountIdentity: "bob@acme.invalid", accountLabel: "Bob Web" },
    ]);
  });

  it("loads ONLY selected capability tools and effective enabled Skills in Step 2 (never leaking unauthorized or sibling schemas)", async () => {
    const { host, skillStore, priorityStore, botDev } = await setupAcmeHost();
    const mcpDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    const webDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    const aliceMcp = host.createInstance(UNKNOWN_TEST_MCP_ID, { accountIdentity: "alice@acme.invalid", accountLabel: "Alice MCP" });
    const aliceWeb = host.createInstance(UNKNOWN_TEST_WEB_ID, {
      accountIdentity: "alice@acme.invalid",
      accountLabel: "Alice Web",
      ownerBotId: botDev.id,
    });

    // Authorize travel.search + travel.book on MCP, and ONLY travel.fill on Web (NO travel.submit!).
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest, botDev, {
      instanceId: aliceMcp.instanceId,
      capabilities: { "travel.search": true, "travel.book": true },
    });
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, botDev, {
      instanceId: aliceWeb.instanceId,
      capabilities: { "travel.search": false, "travel.fill": true, "travel.submit": false },
    });

    // Step 2 for travel.search -> ONLY search_trips + MCP attached skill + app policy skill (NO create_booking, NO web form skill!).
    const searchBundle = loadCapabilityExecutionBundle(
      [host],
      botDev,
      { appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.search" },
      skillStore,
      priorityStore,
    );
    expect(searchBundle.ok).toBe(true);
    expect(searchBundle.tools.map(t => t.name)).toEqual(["search_trips"]);
    expect(searchBundle.skills.map(s => s.displayName).sort()).toEqual(["差旅 MCP 查询指南", "差旅合规政策审查"]);
    expect(searchBundle.skills.find(s => s.displayName === "差旅 MCP 查询指南")!.content).toContain("Filter itineraries");

    // Step 2 for travel.fill -> ONLY webActions=["fill"] + fields (NO "submit"!) + web form skill + app policy skill (NO MCP skill!).
    const fillBundle = loadCapabilityExecutionBundle(
      [host],
      botDev,
      { appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.fill" },
      skillStore,
      priorityStore,
    );
    expect(fillBundle.ok).toBe(true);
    expect(fillBundle.webActions).toEqual(["fill"]);
    expect(fillBundle.fields).toEqual(["destination", "dates"]);
    expect(fillBundle.skills.map(s => s.displayName).sort()).toEqual(["差旅合规政策审查", "差旅网页填单指南"]);

    // Step 2 for unauthorized travel.submit -> rejected cleanly with zero tools and zero skills!
    const submitBundle = loadCapabilityExecutionBundle(
      [host],
      botDev,
      { appId: UNKNOWN_TEST_APP_ID, capabilityId: "travel.submit" },
      skillStore,
      priorityStore,
    );
    expect(submitBundle.ok).toBe(false);
    expect(submitBundle.tools).toEqual([]);
    expect(submitBundle.webActions).toEqual([]);
    expect(submitBundle.skills).toEqual([]);
    if (!submitBundle.selection.ok) {
      expect(submitBundle.selection.appSupportsCapability).toBe(true);
      expect(submitBundle.selection.code).toBe("no-available-connector");
    }
  });

  it("wires Step-1 overview, Step-2 load, fallback, and local priority end-to-end through ManagedApps invoke and HTTP route", async () => {
    const fixture = createUnknownAppFixture("enterprise");
    onTestFinished(() => rmSync(fixture.root, { recursive: true, force: true }));
    fixture.stage({ version: "1.0.0", changes: "Initial" });

    const dataDir = mkdtempSync(join(tmpdir(), "rel028-p2-managed-apps-"));
    onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));
    const configPath = join(fixture.root, "enterprise-source.json");
    writeFileSync(configPath, JSON.stringify({
      base: "./dist/",
      keyId: fixture.keyId,
      publicKey: fixture.publicKey.export({ format: "pem", type: "spki" }).toString(),
    }));

    vi.stubEnv("AI_BOT_DESKTOP_PARENT", undefined);
    vi.stubEnv("AI_BOT_PUBLIC_CONNECTOR_SOURCE", undefined);
    vi.stubEnv("AI_BOT_ENTERPRISE_CONNECTOR_CONFIG", configPath);
    vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", UNKNOWN_TEST_ORIGINS.join(","));

    const bots: AppBot[] = [{ id: "bot-main", name: "Main Bot", profile: "bot:bot-main" }];
    const managed = new ManagedApps(dataDir, "0.3.0", () => bots);
    const url = new URL("http://127.0.0.1/api/managed-apps");
    async function callRoute<T = Record<string, unknown>>(body?: object, expected = 200): Promise<T> {
      const req = new IncomingMessage(new Socket());
      Object.defineProperty(req.socket, "remoteAddress", { value: "127.0.0.1" });
      req.headers = { host: url.host, "content-type": "application/json" };
      const res = new ServerResponse(req);
      let status = 0;
      let payload: unknown;
      await managed.route({
        req,
        res,
        url,
        method: body ? "POST" : "GET",
        path: url.pathname,
        auth: { kind: "loopback", scopes: ["admin"] },
        readBody: async () => body,
        json: (_, code, data) => { status = code; payload = data; },
      });
      expect(status, JSON.stringify(payload)).toBe(expected);
      return payload as T;
    }

    await callRoute({ action: "refresh" });
    for (const id of [UNKNOWN_TEST_MCP_ID, UNKNOWN_TEST_WEB_ID, UNKNOWN_TEST_SKILL_ID]) {
      const key = `enterprise:${id}`;
      const { token } = await callRoute<{ token: string }>({ action: "prepare", key });
      await callRoute({ action: "install", key, token });
    }
    const list = await callRoute<{ apps: Array<{ sources: Array<{ key: string; digest: string }> }> }>();
    const mcpDigest = list.apps.flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest;
    const webDigest = list.apps.flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest;

    const { instance: mcpInst } = await callRoute<{ instance: { instanceId: string } }>({
      action: "create-instance",
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      accountIdentity: "alice@acme.invalid",
      accountLabel: "Alice MCP",
    });
    const { instance: webInst } = await callRoute<{ instance: { instanceId: string } }>({
      action: "create-instance",
      key: `enterprise:${UNKNOWN_TEST_WEB_ID}`,
      accountIdentity: "alice@acme.invalid",
      accountLabel: "Alice Web",
      ownerBotId: bots[0]!.id,
    });

    await callRoute({
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      digest: mcpDigest,
      bot: bots[0]!.id,
      instanceId: mcpInst.instanceId,
      capabilities: { "travel.search": true, "travel.book": false },
    });
    await callRoute({
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_WEB_ID}`,
      digest: webDigest,
      bot: bots[0]!.id,
      instanceId: webInst.instanceId,
      capabilities: { "travel.search": true, "travel.fill": false, "travel.submit": false },
    });

    await callRoute({
      action: "set-priority",
      source: "enterprise",
      appId: UNKNOWN_TEST_APP_ID,
      connectorIds: [UNKNOWN_TEST_WEB_ID, UNKNOWN_TEST_MCP_ID],
    });

    const abort = new AbortController();
    onTestFinished(() => abort.abort());
    const turn = {
      bot: bots[0]!,
      valid: () => !abort.signal.aborted,
      signal: abort.signal,
      browser: vi.fn(),
      takeover: vi.fn(),
      notify: vi.fn(),
    };

    // Backward-compatible legacy discovery still works.
    const legacyList = await managed.invoke({}, turn) as Array<{ key: string }>;
    expect(legacyList.map(x => x.key).sort()).toEqual([
      `enterprise:${UNKNOWN_TEST_MCP_ID}`,
      `enterprise:${UNKNOWN_TEST_WEB_ID}`,
    ]);

    // Step 1 overview via managed_app tool.
    const step1 = await managed.invoke({ action: "overview" }, turn) as ManagedAppsOverview;
    expect(step1.apps[0]!.appId).toBe(UNKNOWN_TEST_APP_ID);
    expect(step1.apps[0]!.userPriority).toEqual([UNKNOWN_TEST_WEB_ID, UNKNOWN_TEST_MCP_ID]);

    // Step 2 load via managed_app tool respects persisted local priority (picks Web).
    const step2 = await managed.invoke({
      action: "load",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
    }, turn) as LoadedCapabilityBundle;
    expect(step2.ok).toBe(true);
    expect(step2.selection.ok).toBe(true);
    if (step2.selection.ok) {
      expect(step2.selection.decidedBy).toBe("user-priority");
      expect(step2.selection.selected.connectorId).toBe(UNKNOWN_TEST_WEB_ID);
    }
    expect(step2.webActions).toEqual(["status", "query"]);

    // Fallback check via managed_app tool.
    const fallback = await managed.invoke({
      action: "fallback",
      appId: UNKNOWN_TEST_APP_ID,
      capabilityId: "travel.search",
      failedConnectorId: UNKNOWN_TEST_WEB_ID,
      failedAccountIdentity: "alice@acme.invalid",
      failureKind: "error",
    }, turn) as FailureFallbackDecision;
    expect(fallback.allowCrossWayFallback).toBe(true);
    expect(fallback.fallbackCandidate?.connectorId).toBe(UNKNOWN_TEST_MCP_ID);

    // Managed skill HTTP routes: list -> toggle off -> fork -> update copy -> switch back to official.
    const listed = await callRoute<{ skills: Array<{ tuple: { botId: string; source: "enterprise"; appId: string; connectorId: string; skillId: string }; injectable: boolean; isCustomCopy: boolean }> }>({
      action: "list-skills",
      bot: bots[0]!.id,
    });
    const mcpSkill = listed.skills.find(s => s.tuple.skillId === "travel-mcp-guide")!;
    expect(mcpSkill.injectable).toBe(true);
    await callRoute({ action: "set-skill-enabled", tuple: mcpSkill.tuple, enabled: false });
    const afterOff = await callRoute<{ skills: Array<{ tuple: { skillId: string }; injectable: boolean }> }>({
      action: "list-skills",
      bot: bots[0]!.id,
    });
    expect(afterOff.skills.find(s => s.tuple.skillId === "travel-mcp-guide")!.injectable).toBe(false);
    await callRoute({ action: "set-skill-enabled", tuple: mcpSkill.tuple, enabled: true });
    await callRoute({ action: "fork-skill", tuple: mcpSkill.tuple, content: "# Custom MCP Guide" });
    await callRoute({ action: "update-skill-copy", tuple: mcpSkill.tuple, content: "# Custom MCP Guide v2" });
    const afterFork = await callRoute<{ skills: Array<{ tuple: { skillId: string }; isCustomCopy: boolean; content: string }> }>({
      action: "list-skills",
      bot: bots[0]!.id,
    });
    expect(afterFork.skills.find(s => s.tuple.skillId === "travel-mcp-guide")).toMatchObject({
      isCustomCopy: true,
      content: "# Custom MCP Guide v2",
    });
    await callRoute({ action: "switch-skill-official", tuple: mcpSkill.tuple });
    const afterBack = await callRoute<{ skills: Array<{ tuple: { skillId: string }; isCustomCopy: boolean }> }>({
      action: "list-skills",
      bot: bots[0]!.id,
    });
    expect(afterBack.skills.find(s => s.tuple.skillId === "travel-mcp-guide")!.isCustomCopy).toBe(false);
  });
});
