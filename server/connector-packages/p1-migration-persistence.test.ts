import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stageAppsV4, type StageV4AppInput } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { checkinProblem } from "../checkin-recovery.ts";
import { WorkBuddyApi, workBuddyRequest } from "../desktop-apps/workbuddy-api.ts";
import { WorkBuddyConnection } from "../desktop-apps/workbuddy-connection.ts";
import type { StoredMcpServer } from "../mcp-registry.ts";
import { RoutineAppActions } from "../routine-app-actions.ts";
import type { Routine, RoutineRun } from "../routines.ts";
import { startFakeWorkBuddy } from "../testing/fake-workbuddy.ts";
import { VaultStore } from "../vault-store.ts";
import { AppHost } from "./app-host.ts";
import { loadAndMigrateAppHostState } from "./app-host-state.ts";
import { profile, sha256, type PublicSource } from "./format.ts";

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function buildLegacyV3OnDiskFixture(kind: "enterprise" | "public" = "enterprise") {
  const root = mkdtempSync(join(tmpdir(), `rel028-p1-migrate-${kind}-`));
  roots.push(root);
  const output = join(root, "dist");
  const hostDir = join(root, "host");
  mkdirSync(output, { recursive: true });
  mkdirSync(hostDir, { recursive: true });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const keyId = `${kind}-migrate-test`;
  const origin = "https://orders.corp.invalid";
  const sig = (buf: Buffer) => sign(null, buf, privateKey).toString("base64");
  const seal = (obj: object) => { const body = JSON.stringify(obj); return JSON.stringify({ body, signature: sig(Buffer.from(body)) }); };

  const legacyPkg = stageCatalog({
    output, source: kind, key: privateKey, keyId,
    dualPublicCatalog: kind === "public",
    packages: [{
      changes: "Init",
      files: kind === "enterprise"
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

  const webPkgObj = {
    id: "orders-web", version: "1.0.0", type: "web" as const,
    config: { url: origin + "/orders", account: "#account", query: "#list", fields: { title: "#title" }, submit: "#submit", success: "#receipt" },
  };
  const mcpPkgObj = {
    id: "orders-mcp", version: "1.0.0", type: "mcp" as const,
    config: { url: origin + "/mcp", tools: [{ name: "lookup", description: "Lookup" }, { name: "health", description: "Health" }] },
  };
  const webBytes = gzipSync(Buffer.from(JSON.stringify(webPkgObj)));
  const mcpBytes = gzipSync(Buffer.from(JSON.stringify(mcpPkgObj)));
  mkdirSync(join(output, "orders-web"), { recursive: true });
  mkdirSync(join(output, "orders-mcp"), { recursive: true });
  writeFileSync(join(output, "orders-web", "orders-web-1.0.0.aibot"), webBytes);
  writeFileSync(join(output, "orders-mcp", "orders-mcp-1.0.0.aibot"), mcpBytes);

  const webEntry = { id: "orders-web", version: "1.0.0", minHost: "0.3.0", changes: "Init", format: "dynamic" as const, bytes: webBytes.length, sha256: sha256(webBytes), signature: sig(webBytes) };
  const mcpEntry = { id: "orders-mcp", version: "1.0.0", minHost: "0.3.0", changes: "Init", format: "dynamic" as const, bytes: mcpBytes.length, sha256: sha256(mcpBytes), signature: sig(mcpBytes) };
  const legacyId = kind === "enterprise" ? "welink" : "github";
  const legacyEntry = legacyPkg.entries[0]!;
  const header = { schema: 3 as const, sequence: legacyPkg.sequence, source: kind, keyId, issuedAt: Date.now() - 1000, expiresAt: Date.now() + 600_000 };
  const catalogText = seal({
    ...header, revoked: [],
    entries: [
      webEntry,
      mcpEntry,
      { id: legacyId, version: legacyEntry.manifest.version, minHost: legacyEntry.manifest.minHost, changes: legacyEntry.changes, format: "legacy", bytes: legacyEntry.bytes, sha256: legacyEntry.sha256, signature: legacyEntry.signature },
    ],
  });
  const appsText = seal({
    ...header, catalogSha256: sha256(Buffer.from(catalogText)),
    apps: [
      { id: legacyId, name: legacyId, description: "", category: "office", connectors: [{ id: legacyId, type: kind === "enterprise" ? "cli" : "mcp" }] },
      { id: "orders", name: "Orders", description: "Legacy V3 Orders", category: "company", connectors: [{ id: "orders-web", type: "web" }, { id: "orders-mcp", type: "mcp" }] },
    ],
  });
  writeFileSync(join(output, "connectors-v3.json"), catalogText);
  writeFileSync(join(output, "applications.json"), appsText);

  // Authentic V3 on-disk `<kind>-apps.json` written BEFORE REL028 (no storageVersion, single item.grant)!
  const webGrantUuid = "11111111-1111-4111-8111-111111111111";
  const mcpGrantUuid = "22222222-2222-4222-8222-222222222222";
  const legacyDiskState = {
    pair: { apps: appsText, catalog: catalogText },
    installed: [
      {
        appId: "orders", name: "Orders", type: "web", entry: webEntry,
        data: webBytes.toString("base64"), enabled: true,
        grant: { bot: "bot-owner", account: "Ada", write: true, profile: "bot:bot-owner", instance: webGrantUuid },
      },
      {
        appId: "orders", name: "Orders", type: "mcp", entry: mcpEntry,
        data: mcpBytes.toString("base64"), enabled: true,
        grant: { bot: "bot-owner", account: "Ada", write: false, profile: "bot:bot-owner", instance: mcpGrantUuid },
      },
    ],
    history: [webEntry, mcpEntry],
  };
  const diskFile = join(hostDir, `${kind}-apps.json`);
  writeFileSync(diskFile, JSON.stringify(legacyDiskState));

  const source: PublicSource = {
    kind, keyId, key: publicKey,
    base: pathToFileURL(output + "/").href,
    platform: "win32-x64", hostVersion: "0.3.0",
  };
  return { root, output, hostDir, diskFile, source, privateKey, origin, webGrantUuid, mcpGrantUuid, legacyId };
}

describe("REL028 P1: real V3->V4 persistence migration, crash recovery, strict old-version bounds, and WorkBuddy routine continuity", () => {
  it("migrates real V3 storage strictly within old-version capabilities, preserves legacy browser login profile, recovers from crash, and is idempotent across restarts", async () => {
    const f = buildLegacyV3OnDiskFixture("enterprise");
    vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", f.origin);
    const rawV3Copy = readFileSync(f.diskFile, "utf8");

    // 1. Crash/interrupt recovery test: simulate corrupted main file while .v3-backup is intact!
    writeFileSync(`${f.diskFile}.v3-backup`, rawV3Copy);
    writeFileSync(f.diskFile, "{truncated-by-power-loss");
    const recovered = loadAndMigrateAppHostState(f.diskFile, f.source)!;
    expect(recovered.migrated).toBe(true);
    expect(recovered.recoveredFromBackup).toBe(true);
    expect(existsSync(`${f.diskFile}.v3-backup`)).toBe(false);

    // 2. Idempotent re-migration & process restart persistence!
    const afterFirstMigration = readFileSync(f.diskFile, "utf8");
    const secondLoad = loadAndMigrateAppHostState(f.diskFile, f.source)!;
    expect(secondLoad.migrated).toBe(false);
    expect(secondLoad.recoveredFromBackup).toBe(false);
    expect(readFileSync(f.diskFile, "utf8")).toBe(afterFirstMigration);

    // Verify strict Bot isolation & legacy browser profile preservation (bot:bot-owner preserved without forcing re-login!)
    const host = new AppHost(f.hostDir, f.source);
    const botOwner = { id: "bot-owner", profile: "bot:bot-owner" };
    const botOther = { id: "bot-other", profile: "bot:bot-other" };
    expect(host.active(botOther)).toEqual([]);
    const activeOwner = host.active(botOwner);
    expect(activeOwner).toHaveLength(2);

    const webActive = activeOwner.find(a => a.key === "enterprise:orders-web")!;
    expect(webActive.instance.browserProfileId).toBe("bot:bot-owner");
    expect(webActive.instance.legacyProfileMigrated).toBe(true);
    expect(webActive.instance.authorizationRevision).toBe(f.webGrantUuid);
    expect(webActive.authorizedCapabilities.sort()).toEqual(["web.fill", "web.read", "web.submit"]);

    // 3. Same Bot + Same Web App + 2nd & 3rd accounts MUST get distinct isolated browserProfileIds (never colliding with legacy or each other!)
    const instAcc2 = host.createInstance("orders-web", { accountIdentity: "Bob", ownerBotId: "bot-owner" });
    const instAcc3 = host.createInstance("orders-web", { accountIdentity: "Carol", ownerBotId: "bot-owner" });
    expect(new Set([webActive.instance.browserProfileId, instAcc2.browserProfileId, instAcc3.browserProfileId]).size).toBe(3);

    // 4. STRICT OLD-VERSION CAPABILITY BOUND (User Req #1):
    // Upgrade orders-web to v1.1.0 adding a BRAND NEW write/outbound capability "web.cancel"!
    // Even though legacy V3 grant had `write: true`, "web.cancel" MUST default FALSE and appear in pendingNewCapabilities!
    const nextLegacy = stageCatalog({ output: f.output, source: "enterprise", key: f.privateKey, keyId: f.source.keyId, packages: [] });
    const v110Apps: StageV4AppInput[] = [
      { id: f.legacyId, name: f.legacyId, description: "", category: "office", connectors: [{ id: f.legacyId, type: "cli", format: "legacy" }] },
      {
        id: "orders", name: "Orders", description: "V4 Orders", category: "company",
        connectors: [
          {
            id: "orders-web", type: "web", format: "dynamic", minHost: "0.3.0", changes: "Add cancel capability",
            pkg: {
              id: "orders-web", version: "1.1.0", type: "web",
              description: "Orders Web v1.1.0",
              config: { url: f.origin + "/orders", account: "#account", query: "#list", fields: { title: "#title" }, submit: "#submit", success: "#receipt" },
              capabilities: [
                { id: "web.read", name: "查询页面信息", description: "读取", operation: "read", confirmation: "inherit", endpoints: [f.origin + "/orders"], actions: ["status", "query"] },
                { id: "web.fill", name: "填写表单字段", description: "填单", operation: "write", confirmation: "inherit", endpoints: [f.origin + "/orders"], actions: ["fill"], parameterScope: "title" },
                { id: "web.submit", name: "提交表单", description: "提交", operation: "outbound", confirmation: "always", endpoints: [f.origin + "/orders"], actions: ["submit"], parameterScope: "title" },
                { id: "web.cancel", name: "撤回订单", description: "新增撤回能力", operation: "outbound", confirmation: "always", endpoints: [f.origin + "/orders/cancel"], actions: ["cancel"] },
              ],
            },
          },
          {
            id: "orders-mcp", type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "Expand lookup tools only",
            pkg: {
              id: "orders-mcp", version: "1.1.0", type: "mcp",
              description: "Orders MCP v1.1.0",
              config: { url: f.origin + "/mcp", tools: [{ name: "lookup", description: "Lookup" }, { name: "export_all", description: "Export all" }, { name: "health", description: "Health" }] },
              capabilities: [
                { id: "mcp.lookup", name: "lookup", description: "Expanded with export_all", operation: "read", confirmation: "inherit", tools: ["lookup", "export_all"] },
                { id: "mcp.health", name: "health", description: "Health", operation: "read", confirmation: "inherit", tools: ["health"] },
              ],
            },
          },
        ],
      },
    ];
    stageAppsV4({ output: f.output, key: f.privateKey, legacy: nextLegacy, apps: v110Apps, allowAnyOrigin: true });
    await host.refresh(true);
    expect(host.getCatalogVersion()).toBe(4);

    // Install ONLY orders-web v1.1.0 (single-connector independent update: orders-mcp stays at v1.0.0!)
    const webReconcile = await host.install("orders-web", host.prepare("orders-web").token, AbortSignal.timeout(5000));
    expect(webReconcile[0]).toMatchObject({ botId: "bot-owner", newlyAdded: ["web.cancel"] });
    expect(webReconcile[0]!.preserved.sort()).toEqual(["web.fill", "web.read", "web.submit"]);
    expect(host.getBotGrant("bot-owner", "orders-web")?.capabilities["web.cancel"]).toBe(false);
    expect(host.pendingNewCapabilities("bot-owner", "orders-web").map(c => c.id)).toEqual(["web.cancel"]);
    // Attempting to grant web.cancel without confirmNew: true MUST fail!
    const webV110Digest = host.list()[0]!.sources.find(s => s.key === "enterprise:orders-web")!.digest!;
    expect(() => host.setBotCapabilities("orders-web", webV110Digest, botOwner, { capabilities: { "web.cancel": true } })).toThrow(/explicit confirmation/);
    // Sibling connector orders-mcp is untouched at v1.0.0!
    expect(host.list()[0]!.sources.find(s => s.key === "enterprise:orders-mcp")?.version).toBe("1.0.0");

    // Now install orders-mcp v1.1.0: ONLY mcp.lookup expanded -> ONLY mcp.lookup revoked; mcp.health PRESERVED!
    const mcpReconcile = await host.install("orders-mcp", host.prepare("orders-mcp").token, AbortSignal.timeout(5000));
    expect(mcpReconcile[0]).toMatchObject({ botId: "bot-owner", needsReReview: ["mcp.lookup"], preserved: ["mcp.health"] });
    expect(host.getBotGrant("bot-owner", "orders-mcp")?.capabilities["mcp.lookup"]).toBe(false);
    expect(host.getBotGrant("bot-owner", "orders-mcp")?.capabilities["mcp.health"]).toBe(true);

    // 5. Simulate full process restart -> V4 state, locked instances, and pending new capabilities survive intact!
    const restarted = new AppHost(f.hostDir, f.source);
    expect(restarted.getCatalogVersion()).toBe(4);
    expect(restarted.pendingNewCapabilities("bot-owner", "orders-web").map(c => c.id)).toEqual(["web.cancel"]);
    expect(restarted.getBotGrant("bot-owner", "orders-mcp")?.capabilities["mcp.health"]).toBe(true);

    // 6. Default account switch NEVER drifts existing Bot; expired switch target ABORTS cleanly!
    restarted.setDefaultInstance("orders-web", instAcc2.instanceId);
    expect(restarted.getBotGrant("bot-owner", "orders-web")?.instanceId).toBe(webActive.instance.instanceId);
    restarted.setInstanceStatus(instAcc2.instanceId, "expired");
    expect(() => restarted.switchBotInstance("orders-web", "bot-owner", instAcc2.instanceId)).toThrow(/expired/);
    expect(restarted.getBotGrant("bot-owner", "orders-web")?.instanceId).toBe(webActive.instance.instanceId);

    // 7. In-place repair preserves valid grants; uninstall clears grants & reinstall NEVER auto-restores!
    const repairPlan = restarted.prepare("orders-web");
    await restarted.repair("orders-web", repairPlan.token, AbortSignal.timeout(5000));
    expect(restarted.getBotGrant("bot-owner", "orders-web")?.capabilities["web.submit"]).toBe(true);

    restarted.manage("orders-web", webV110Digest, "uninstall");
    expect(restarted.getBotGrant("bot-owner", "orders-web")).toBeUndefined();
    await restarted.install("orders-web", restarted.prepare("orders-web").token, AbortSignal.timeout(5000));
    expect(restarted.getBotGrant("bot-owner", "orders-web")).toBeUndefined();
  });

  it("preserves real WorkBuddy routine authorization across same-account refresh and flags disconnect/account changes", async context => {
    const provider = await startFakeWorkBuddy();
    const wbDir = mkdtempSync(join(tmpdir(), "rel028-p1-wb-"));
    roots.push(wbDir);
    context.onTestFinished(() => provider.close());

    const servers: Record<string, StoredMcpServer> = {};
    const vault = new VaultStore({ dataDir: wbDir });
    const config = {
      add(name: string, value: StoredMcpServer) { servers[name] = value; return { status: 201, body: {} }; },
      replace(name: string, value: StoredMcpServer) { servers[name] = value; return { status: 200, body: {} }; },
      remove(name: string) { delete servers[name]; return { status: 200, body: {} }; },
    };
    const conn = new WorkBuddyConnection({
      supported: true, dataDir: wbDir, vault,
      server: () => servers.workbuddy, config,
      api: new WorkBuddyApi(workBuddyRequest(provider.origin), Date.now, undefined, provider.origin),
    });
    context.onTestFinished(() => conn.close());

    const login = async () => {
      provider.state.approved = true;
      await conn.authorize(randomUUID());
      await expect.poll(async () => (await conn.status()).connected).toBe(true);
    };
    await login();
    const initialAuthRev = conn.actionTarget().connectionRevision;
    const initialLiveRev = conn.revision()!;

    const checkinBot = { id: "bot-checkin-chicken", mcpServers: ["workbuddy"] };
    const actions = new RoutineAppActions({
      dataDir: wbDir, vault, connection: () => conn,
      bot: id => (id === checkinBot.id ? checkinBot : null),
    });
    const routine: Routine = {
      id: "rt-wb-p1", name: "每日签到", prompt: "", botId: checkinBot.id, target: "bot", runOn: "maus",
      enabled: true, durationMinutes: 5, schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, nextRunAt: Date.now() + 60_000,
      createdAt: Date.now(), updatedAt: Date.now(),
      appAction: actions.prepare(checkinBot.id, "app-checkin", "workbuddy-desktop"),
    };
    routine.appAction = actions.authorize(routine);
    const run: RoutineRun = {
      id: "run-p1", routineId: routine.id, routineName: routine.name, target: "bot", botId: checkinBot.id,
      runOn: "maus", scheduledFor: Date.now(), status: "running", manual: false, createdAt: Date.now(),
      appAction: routine.appAction,
    };

    const isLinked = () => Boolean(servers.workbuddy);
    expect(checkinProblem(actions, run, routine, isLinked)).toBeNull();
    const res = await actions.execute(run, () => routine, new AbortController().signal, () => {});
    expect(res).toMatchObject({ status: "succeeded", reward: 100 });

    // Same-account refresh preserves authorizationRevision -> routine stays authorized without re-confirm!
    await login();
    expect(conn.revision()).not.toBe(initialLiveRev);
    expect(conn.actionTarget().connectionRevision).toBe(initialAuthRev);
    expect(checkinProblem(actions, run, routine, isLinked)).toBeNull();

    // Active disconnect -> checkin-reconnect; reconnect rotates authorizationRevision -> checkin-review
    await conn.disconnect();
    expect(checkinProblem(actions, run, routine, isLinked)).toBe("checkin-reconnect");
    await login();
    expect(conn.actionTarget().connectionRevision).not.toBe(initialAuthRev);
    expect(checkinProblem(actions, run, routine, isLinked)).toBe("checkin-review");

    // Different account -> checkin-account
    provider.state.account = "wb-different-account";
    await conn.disconnect();
    await login();
    expect(checkinProblem(actions, run, routine, isLinked)).toBe("checkin-account");
  });
});
