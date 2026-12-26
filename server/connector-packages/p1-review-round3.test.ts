import { execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stageAppsV4, type StageV4AppInput } from "../../scripts/release/connector-apps.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import {
  renewCatalogDirectory,
  runCatalogRenewal,
  type RenewalAlert,
} from "../../scripts/release/connector-catalog-renew.ts";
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

function setupUnknownEnterpriseHost() {
  const fx = createUnknownAppFixture("enterprise");
  roots.push(fx.root);
  const dataDir = mkdtempSync(join(tmpdir(), "rel028-r3-"));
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

describe("REL028 P1 Round-3 Review Regressions (7 Findings + Raw-Byte BOM Check)", () => {
  it("R3 #1: legacy /api/managed-apps authorize preserves existing instance, vaultCredentialId, and readOnly ceiling after expiry", async () => {
    const { dataDir, hostDir, source } = setupUnknownEnterpriseHost();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_WEB_ID, host.prepare(UNKNOWN_TEST_WEB_ID).token, AbortSignal.timeout(5000));
    const webDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

    const bot: AppBot = { id: "bot-alice", name: "AliceBot", profile: "bot:bot-alice" };
    const aliceInst = host.createInstance(UNKNOWN_TEST_WEB_ID, {
      accountIdentity: "Alice",
      accountLabel: "Alice Vault RO",
      vaultCredentialId: "vault-cred-alice-ro",
      readOnly: true,
      ownerBotId: bot.id,
    });
    host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, bot, {
      instanceId: aliceInst.instanceId,
      capabilities: { "travel.search": true, "travel.fill": false, "travel.submit": false },
    });

    // Expire Alice's instance, then re-authorize via legacy /api/managed-apps route with write: true!
    host.setInstanceStatus(aliceInst.instanceId, "expired");
    const managed = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    await routeCall(managed, {
      action: "authorize",
      key: `enterprise:${UNKNOWN_TEST_WEB_ID}`,
      digest: webDigest,
      bot: bot.id,
      account: "Alice",
      write: true,
    });

    // Reload host from disk: MUST preserve exact original instanceId, vaultCredentialId, readOnly=true, and NEVER expose fill/submit!
    const reloaded = new AppHost(hostDir, source);
    const grantAfter = reloaded.getBotGrant(bot.id, UNKNOWN_TEST_WEB_ID)!;
    expect(grantAfter.instanceId).toBe(aliceInst.instanceId);
    const instAfter = reloaded.listInstances(UNKNOWN_TEST_WEB_ID).find(i => i.instanceId === grantAfter.instanceId)!;
    expect(instAfter.vaultCredentialId).toBe("vault-cred-alice-ro");
    expect(instAfter.readOnly).toBe(true);
    expect(instAfter.browserProfileId).toBe(aliceInst.browserProfileId);

    const abort = new AbortController();
    const discovered = await managed.invoke({}, {
      bot, valid: () => !abort.signal.aborted, signal: abort.signal,
      notify: vi.fn(), takeover: vi.fn(), browser: vi.fn(),
    }) as unknown as Array<{ key: string; tools: string[] }>;
    expect(discovered).toHaveLength(1);
    expect(discovered[0]!.tools).toEqual(["status", "query"]);
  });

  it("R3 #2: confirming one expanded/new capability keeps other unconfirmed capabilities pending and guarded", async () => {
    const { fx, hostDir, source } = setupUnknownEnterpriseHost();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    const signal = AbortSignal.timeout(5000);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const d100 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    const bot: AppBot = { id: "bot-partial", profile: "bot:bot-partial" };
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d100, bot, { capabilities: { "travel.search": true, "travel.book": false } });

    // Upgrade to v1.1.0: BOTH expands travel.search AND adds brand-new travel.cancel!
    fx.stage({ version: "1.1.0", expandSearchTools: true, includeCancelCap: true, changes: "Expand search + add cancel" });
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
    const d110 = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;

    expect(host.pendingNewCapabilities(bot.id, UNKNOWN_TEST_MCP_ID).map(c => c.id).sort()).toEqual(["travel.cancel", "travel.search"]);

    // Confirm ONLY travel.search (leaving travel.cancel unchecked!)
    const boundId = host.getBotGrant(bot.id, UNKNOWN_TEST_MCP_ID)!.instanceId;
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d110, bot, {
      instanceId: boundId,
      capabilities: { "travel.search": true, "travel.cancel": false },
      confirmNew: true,
    });
    expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.search", bot).available).toBe(true);
    expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.cancel", bot).authorized).toBe(false);

    // travel.cancel MUST STILL be pending, and enabling it without explicit confirmation MUST STILL THROW!
    expect(host.pendingNewCapabilities(bot.id, UNKNOWN_TEST_MCP_ID).map(c => c.id)).toEqual(["travel.cancel"]);
    expect(() => host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d110, bot, {
      capabilities: { "travel.cancel": true },
    })).toThrow(/explicit confirmation/i);

    // Explicitly confirming via confirmedCapabilityIds grants ONLY the confirmed capability
    host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, d110, bot, {
      instanceId: boundId,
      capabilities: { "travel.cancel": true },
      confirmedCapabilityIds: ["travel.cancel"],
    });
    expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.cancel", bot).available).toBe(true);
    expect(host.pendingNewCapabilities(bot.id, UNKNOWN_TEST_MCP_ID)).toEqual([]);
  });

  it("R3 #3: refuses auto-publishing when remote sequence is newer, same-seq differs, signature is invalid, or remote returns 503", async () => {
    const fx = createUnknownAppFixture("enterprise");
    roots.push(fx.root);
    const { legacyCatalog: seq1 } = fx.stage({ version: "1.0.0", changes: "Seq 1" });
    const DAY = 86_400_000;
    const files = ["connectors.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"];
    const seq1Snapshot = new Map(files.map(f => [f, readFileSync(join(fx.output, f))]));

    // Build a newer valid remote sequence 2 using the same key in a separate directory
    const remoteDir = mkdtempSync(join(tmpdir(), "rel028-r3-remote-"));
    roots.push(remoteDir);
    for (const f of files) writeFileSync(join(remoteDir, f), seq1Snapshot.get(f)!);
    mkdirSync(join(remoteDir, "welink"), { recursive: true });
    writeFileSync(join(remoteDir, "welink", "welink-1.0.0.aibot"), readFileSync(join(fx.output, "welink", "welink-1.0.0.aibot")));
    for (const id of [UNKNOWN_TEST_MCP_ID, UNKNOWN_TEST_WEB_ID, "acme-travel-policy"]) {
      mkdirSync(join(remoteDir, id), { recursive: true });
      writeFileSync(join(remoteDir, id, `${id}-1.0.0.aibot`), readFileSync(join(fx.output, id, `${id}-1.0.0.aibot`)));
    }
    renewCatalogDirectory({
      source: "enterprise", keyId: fx.source.keyId, directory: remoteDir, key: fx.privateKey, now: seq1.issuedAt + 2 * DAY, force: true,
    });
    const seq2Remote = new Map(files.map(f => [f, readFileSync(join(remoteDir, f))]));

    let publishCalls = 0;
    const publishSpy = async () => { publishCalls++; };
    const alerts: RenewalAlert[] = [];

    // 3a: Remote is ahead (seq 2 > local seq 1) -> MUST REFUSE to publish and emit alert!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: seq1.issuedAt + 3 * DAY,
      publish: publishSpy,
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return new Response(new Uint8Array(seq2Remote.get(name)!), { status: 200 });
        },
      },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/newer|ahead|overwrite/i);
    expect(publishCalls).toBe(0);
    expect(alerts.at(-1)).toMatchObject({ severity: "error", reason: "remote-ahead-conflict" });

    // 3b: Remote returns HTTP 503 -> MUST NOT publish!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: seq1.issuedAt + 3 * DAY,
      publish: publishSpy,
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async () => new Response("Service Unavailable", { status: 503 }),
      },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/503|transient|unavailable/i);
    expect(publishCalls).toBe(0);

    // 3c: Remote returns corrupted/invalid signature -> MUST NOT auto-publish!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: seq1.issuedAt + 3 * DAY,
      publish: publishSpy,
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          const raw = JSON.parse(seq1Snapshot.get(name)!.toString("utf8"));
          raw.signature = Buffer.alloc(64).toString("base64");
          return new Response(JSON.stringify(raw), { status: 200 });
        },
      },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/signature|invalid/i);
    expect(publishCalls).toBe(0);

    // 3d: Remote has SAME sequence 1 (valid signature) with different raw bytes -> MUST STOP & alert (refuse to overwrite)!
    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: seq1.issuedAt + 3 * DAY,
      publish: publishSpy,
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          const buf = name === "connectors.json" ? Buffer.concat([seq1Snapshot.get(name)!, Buffer.from(" ")]) : seq1Snapshot.get(name)!;
          return new Response(new Uint8Array(buf), { status: 200 });
        },
      },
      onAlert: a => { alerts.push(a); },
    })).rejects.toThrow(/same sequence|different bytes/i);
    expect(publishCalls).toBe(0);
    expect(alerts.at(-1)).toMatchObject({ severity: "error", reason: "remote-conflict" });
  });

  it("R3 #4: refuses renewing mixed-batch local catalogs where V3 is seq 2 (v1.0.1) and V4 is stale seq 1 (v1.0.0)", () => {
    const fx = createUnknownAppFixture("enterprise");
    roots.push(fx.root);
    fx.stage({ version: "1.0.0", changes: "v1.0.0" });
    // Save stale V4 seq 1 pair
    const staleAppsV4 = readFileSync(join(fx.output, "applications-v4.json"));
    const staleCatV4 = readFileSync(join(fx.output, "connectors-v4.json"));

    // Stage seq 2 (v1.0.1) so connectors.json + V3 are seq 2, then overwrite V4 back to valid seq 1!
    const { legacyCatalog: seq2 } = fx.stage({ version: "1.0.1", changes: "v1.0.1" });
    writeFileSync(join(fx.output, "applications-v4.json"), staleAppsV4);
    writeFileSync(join(fx.output, "connectors-v4.json"), staleCatV4);

    // Every individual file has a valid signature, yet batch sequences are mixed (V3=2, V4=1) -> MUST REJECT!
    expect(() => renewCatalogDirectory({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: seq2.issuedAt + 22 * 86_400_000,
    })).toThrow(/mixed|batch|sequence|mismatch/i);
  });

  it("R3 #5: revoking a V4 new version (1.0.0) preserves an unrevoked V3 compatible version (0.9.0) for V3 clients", async () => {
    const root = mkdtempSync(join(tmpdir(), "rel028-r3-v4revoke-"));
    roots.push(root);
    const output = join(root, "dist");
    mkdirSync(output, { recursive: true });
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const keyId = "ent-v4-revoke";
    const origin = "https://travel.acme.invalid";
    vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", origin);

    // Publish V3-compatible 0.9.0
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
    const v090Mcp: DynamicPackage = {
      id: UNKNOWN_TEST_MCP_ID, version: "0.9.0", type: "mcp",
      config: { url: `${origin}/mcp`, tools: [{ name: "search_trips", description: "Search" }] },
    };
    stageAppsV4({
      output, key: privateKey, legacy: leg1, allowAnyOrigin: true,
      apps: [
        { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli", format: "legacy" }] },
        { id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Travel", category: "company",
          connectors: [{ id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "0.9.0", pkg: v090Mcp }] },
      ],
    });

    // V3 host installs & authorizes 0.9.0
    const v3HostDir = mkdtempSync(join(tmpdir(), "rel028-r3-v3host-"));
    roots.push(v3HostDir);
    const trust: PublicSource = {
      kind: "enterprise", keyId, key: publicKey, base: "https://v3-revoke.invalid/dist/", platform: "win32-x64", hostVersion: "0.3.0",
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
    const v3Host = new AppHost(v3HostDir, trust);
    await v3Host.refresh(true);
    await v3Host.install(UNKNOWN_TEST_MCP_ID, v3Host.prepare(UNKNOWN_TEST_MCP_ID).token, AbortSignal.timeout(5000));
    const bot: AppBot = { id: "bot-v3", profile: "bot:bot-v3" };
    const d090 = v3Host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
    v3Host.manage(UNKNOWN_TEST_MCP_ID, d090, "authorize", bot);

    // Publish V4 1.0.0 (mixed with welink)
    const leg2 = stageCatalog({ output, source: "enterprise", key: privateKey, keyId, packages: [] });
    const v100Mcp: DynamicPackage = {
      id: UNKNOWN_TEST_MCP_ID, version: "1.0.0", type: "mcp",
      description: "V4 1.0.0",
      config: { url: `${origin}/mcp`, tools: [{ name: "search_trips", description: "Search" }] },
      capabilities: [{ id: "travel.search", name: "Search", description: "Search", operation: "read", confirmation: "inherit", tools: ["search_trips"] }],
    };
    const v4AppsInput: StageV4AppInput[] = [
      {
        id: UNKNOWN_TEST_APP_ID, name: "Acme Travel", description: "Mixed V4", category: "company",
        connectors: [
          { id: "welink", type: "cli", format: "legacy" },
          { id: UNKNOWN_TEST_MCP_ID, type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "V4 1.0.0", pkg: v100Mcp },
        ],
      },
    ];
    stageAppsV4({ output, key: privateKey, legacy: leg2, allowAnyOrigin: true, apps: v4AppsInput });
    const v4Before = readPair({ apps: readFileSync(join(output, "applications-v4.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v4.json"), "utf8") }, trust);
    const v4Sha100 = v4Before.entries.get(UNKNOWN_TEST_MCP_ID)!.sha256;
    expect(v4Sha100).not.toBe(d090);

    // Revoke ONLY V4 1.0.0 sha256 (0.9.0 is NOT revoked!)
    const leg3 = stageCatalog({ output, source: "enterprise", key: privateKey, keyId, packages: [], revoke: [v4Sha100] });
    stageAppsV4({ output, key: privateKey, legacy: leg3, allowAnyOrigin: true, apps: v4AppsInput, revoke: [v4Sha100] });

    // V4 removes revoked 1.0.0, while V3 RETAINS unrevoked 0.9.0 and V3 host keeps enabled + grant intact!
    const v4After = readPair({ apps: readFileSync(join(output, "applications-v4.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v4.json"), "utf8") }, trust);
    const v3After = readPair({ apps: readFileSync(join(output, "applications.json"), "utf8"), catalog: readFileSync(join(output, "connectors-v3.json"), "utf8") }, trust);
    expect(v4After.entries.has(UNKNOWN_TEST_MCP_ID)).toBe(false);
    expect(v3After.entries.get(UNKNOWN_TEST_MCP_ID)?.version).toBe("0.9.0");
    await v3Host.refresh(true);
    expect(v3Host.active(bot)).toHaveLength(1);
    expect(v3Host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_MCP_ID}`)?.enabled).toBe(true);
  });

  it("R3 #6: real renewal CLI preserves pending-publish when re-run without --publish-script, then publishes once script is restored", () => {
    const fx = createUnknownAppFixture("enterprise");
    roots.push(fx.root);
    fx.stage({ version: "1.0.0", changes: "Init" });
    const keyPath = join(fx.root, "key.pem");
    writeFileSync(keyPath, fx.privateKey.export({ format: "pem", type: "pkcs8" }));
    const stateFile = join(fx.root, "renew-state.json");
    const markerFile = join(fx.root, "publish-count.txt");
    const failScript = join(fx.root, "fail-pub.mjs");
    const okScript = join(fx.root, "ok-pub.mjs");
    writeFileSync(failScript, `process.exit(1);`);
    writeFileSync(okScript, `import { appendFileSync } from "node:fs"; appendFileSync(${JSON.stringify(markerFile)}, process.env.AIBOT_RENEW_SEQUENCE + "\\n");`);

    const cliScript = resolve(import.meta.dirname, "../../scripts/release/connector-catalog-renew.ts");
    const runCli = (extraArgs: string[]) => execFileSync(process.execPath, [
      cliScript,
      "--source", "enterprise",
      "--dir", fx.output,
      "--key", keyPath,
      "--key-id", fx.source.keyId,
      "--state-file", stateFile,
      ...extraArgs,
    ], { encoding: "utf8", windowsHide: true });

    // Run 1: --force with failing publish script -> fails & leaves pending-publish!
    expect(() => runCli(["--force", "--allow-unverified-publish", "--publish-script", failScript])).toThrow();
    expect(JSON.parse(readFileSync(stateFile, "utf8")).phase).toBe("pending-publish");
    expect(verifyCatalog(JSON.parse(readFileSync(join(fx.output, "connectors.json"), "utf8")), fx.source).sequence).toBe(2);

    // Run 2: run WITHOUT --publish-script -> MUST NOT mark completed; MUST preserve pending-publish and exit non-zero!
    expect(() => runCli([])).toThrow();
    expect(JSON.parse(readFileSync(stateFile, "utf8")).phase).toBe("pending-publish");

    // Run 3: restore working --publish-script -> actually executes publish ONCE for sequence 2 and marks completed!
    const out3 = JSON.parse(runCli(["--allow-unverified-publish", "--publish-script", okScript])) as { phase: string; nextSequence: number };
    expect(out3.phase).toBe("completed");
    expect(out3.nextSequence).toBe(2);
    expect(readFileSync(markerFile, "utf8").trim().split("\n")).toEqual(["2"]);
  });

  it("R3 #7: Web connector without an explicit bound account identity never claims available or exposes unusable tools", async () => {
    const { dataDir, hostDir, source } = setupUnknownEnterpriseHost();
    const host = new AppHost(hostDir, source);
    await host.refresh(true);
    await host.install(UNKNOWN_TEST_WEB_ID, host.prepare(UNKNOWN_TEST_WEB_ID).token, AbortSignal.timeout(5000));
    const webDigest = host.list().flatMap(a => a.sources).find(s => s.key === `enterprise:${UNKNOWN_TEST_WEB_ID}`)!.digest!;
    const bot: AppBot = { id: "bot-no-acct", name: "NoAcct", profile: "bot:bot-no-acct" };

    // Attempting to grant capabilities on a Web connector with no explicit account instance MUST fail instead of creating fake "default"
    expect(() => host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest, bot, {
      capabilities: { "travel.search": true },
    })).toThrow(/account/i);

    expect(host.evaluateCapability(UNKNOWN_TEST_WEB_ID, "travel.search", bot).available).toBe(false);
    const managed = new ManagedApps(dataDir, "0.3.0", () => [bot]);
    const abort = new AbortController();
    const discovered = await managed.invoke({}, {
      bot, valid: () => !abort.signal.aborted, signal: abort.signal,
      notify: vi.fn(), takeover: vi.fn(), browser: vi.fn(),
    });
    expect(discovered).toEqual([]);
  });

  it("R3 #8 (raw bytes): remote readback rejects a 3-byte UTF-8 BOM prefix on remote catalog responses", async () => {
    const fx = createUnknownAppFixture("enterprise");
    roots.push(fx.root);
    const { legacyCatalog } = fx.stage({ version: "1.0.0", changes: "Init" });
    const published = new Map<string, Buffer>(
      ["connectors.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"]
        .map(f => [f, readFileSync(join(fx.output, f))]),
    );
    const bom = Buffer.from([0xef, 0xbb, 0xbf]);

    await expect(runCatalogRenewal({
      source: "enterprise", keyId: fx.source.keyId, directory: fx.output, key: fx.privateKey,
      now: legacyCatalog.issuedAt + 22 * 86_400_000,
      publish: async staged => {
        for (const [k, v] of staged) published.set(k, Buffer.concat([bom, Buffer.from(v, "utf8")]));
      },
      verifyRemote: {
        baseUrl: "https://openx.huawei.com/fixture/",
        fetch: async (input: string | URL | Request) => {
          const name = new URL(String(input)).pathname.split("/").at(-1)!;
          return new Response(new Uint8Array(published.get(name)!), { status: 200 });
        },
      },
    })).rejects.toThrow(/utf-8 bom/i);
  });
});
