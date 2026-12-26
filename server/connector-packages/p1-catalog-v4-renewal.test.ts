import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { stageAppsV4, type StageV4AppInput } from "../../scripts/release/connector-apps.ts";
import { renewCatalogDirectory } from "../../scripts/release/connector-catalog-renew.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { readPair } from "./app-catalog.ts";
import { AppHost } from "./app-host.ts";
import { CatalogWatermarkStore } from "./catalog-watermark.ts";
import { profile, sha256, verifyCatalog, type PublicSource } from "./format.ts";
import { connectorDirectory, ConnectorHost } from "./host.ts";
import { readOpenX } from "./openx.ts";
import { publicConnectorSource } from "./source.ts";

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

function buildMultiCatalog(kind: "public" | "enterprise") {
  const root = mkdtempSync(join(tmpdir(), `rel028-p1-cat-${kind}-`));
  roots.push(root);
  const output = join(root, "dist");
  mkdirSync(output, { recursive: true });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const keyId = kind === "public" ? "public-v1" : "enterprise-prod-v2";

  const packages = kind === "public"
    ? [
        {
          changes: "Init github",
          files: {
            "manifest.json": { id: "github", version: "1.0.0", minHost: "0.2.4", source: "public", platform: "win32-x64", api: 1, entry: "connector.json", ...profile("github") },
            "connector.json": { service: "github", transport: "http", authentication: "host" },
          },
        },
        {
          changes: "Init workbuddy-code (V2 only)",
          files: {
            "manifest.json": { id: "workbuddy-code", version: "1.0.0", minHost: "0.3.0", source: "public", platform: "win32-x64", api: 1, entry: "connector.json", ...profile("workbuddy-code") },
            "connector.json": { service: "workbuddy-code", source: "cli" },
          },
        },
      ]
    : [
        {
          changes: "Init welink",
          files: {
            "manifest.json": { id: "welink", version: "1.0.0", minHost: "0.2.4", source: "enterprise", platform: "win32-x64", api: 1, entry: "connector.json", ...profile("welink") },
            "connector.json": { service: "welink", transport: "native" },
            "adapter.js": "(_, input) => input",
          },
        },
      ];

  const legacy = stageCatalog({ output, source: kind, key: privateKey, keyId, packages, dualPublicCatalog: kind === "public" });

  // Mix legacy + dynamic MCP + standalone skill inside one V4 app!
  const mixedApps: StageV4AppInput[] = kind === "public"
    ? [
        {
          id: "github", name: "GitHub", description: "Mixed legacy + V4 skill app", category: "dev",
          connectors: [
            { id: "github", type: "mcp", format: "legacy" },
            {
              id: "github-review-skill", type: "skill", format: "dynamic", minHost: "0.3.0", changes: "V4 skill",
              pkg: {
                id: "github-review-skill", version: "1.0.0", type: "skill",
                description: "PR review methodology",
                config: { skillId: "pr-review", name: "PR Review", description: "Review PRs", content: "# PR Review" },
              },
            },
          ],
        },
        {
          id: "workbuddy", name: "WorkBuddy", description: "WorkBuddy V2 CLI", category: "local-ai",
          connectors: [{ id: "workbuddy-code", type: "cli", format: "legacy" }],
        },
      ]
    : [
        {
          id: "welink", name: "WeLink", description: "Mixed legacy CLI + V4 dynamic MCP", category: "company",
          connectors: [
            { id: "welink", type: "cli", format: "legacy" },
            {
              id: "welink-mcp", type: "mcp", format: "dynamic", minHost: "0.3.0", changes: "V4 MCP",
              pkg: {
                id: "welink-mcp", version: "1.0.0", type: "mcp",
                description: "WeLink MCP companion",
                config: { url: "https://welink.corp.invalid/mcp", tools: [{ name: "search_mail", description: "Search mail" }] },
                capabilities: [{ id: "mail.search", name: "查询邮件", description: "搜索邮件", operation: "read", confirmation: "inherit", tools: ["search_mail"] }],
              },
            },
          ],
        },
      ];

  const staged = stageAppsV4({ output, key: privateKey, legacy, apps: mixedApps, allowAnyOrigin: true });
  const source: PublicSource = {
    kind, keyId, key: publicKey,
    base: kind === "public" ? publicConnectorSource.base : "https://openx.huawei.com/fixture/",
    ...(kind === "enterprise" ? { mode: "openx" as const } : {}),
    platform: "win32-x64", hostVersion: "0.3.0",
  };
  return { root, output, privateKey, publicKey, keyId, source, legacy, staged };
}

describe("REL028 P1: public 6-file / enterprise 5-file V4 catalogs, independent anti-downgrade, and unified auto-renewal", () => {
  it("generates public 6-file (preserving V2 & seq-1) and enterprise 5-file catalogs with V4 legacy+dynamic mixing isolated from V3", () => {
    const pub = buildMultiCatalog("public");
    for (const file of ["connectors.json", "connectors-v2.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"]) {
      expect(existsSync(join(pub.output, file))).toBe(true);
    }
    const v1 = verifyCatalog(JSON.parse(readFileSync(join(pub.output, "connectors.json"), "utf8")), pub.source);
    const v2 = verifyCatalog(JSON.parse(readFileSync(join(pub.output, "connectors-v2.json"), "utf8")), pub.source);
    expect(v1.sequence).toBe(v2.sequence - 1);
    expect(v1.entries.map(e => e.manifest.id)).toEqual(["github"]);
    expect(v2.entries.map(e => e.manifest.id).sort()).toEqual(["github", "workbuddy-code"]);

    const v4 = readPair({ apps: readFileSync(join(pub.output, "applications-v4.json"), "utf8"), catalog: readFileSync(join(pub.output, "connectors-v4.json"), "utf8") }, pub.source);
    expect(v4.schema).toBe(4);
    expect(v4.apps.find(a => a.id === "github")?.connectors.map(c => c.id)).toEqual(["github", "github-review-skill"]);
    // V3 stays clean of V4-only mixed/skill entries!
    const v3 = readPair({ apps: readFileSync(join(pub.output, "applications.json"), "utf8"), catalog: readFileSync(join(pub.output, "connectors-v3.json"), "utf8") }, pub.source);
    expect(v3.entries.has("github-review-skill")).toBe(false);

    const ent = buildMultiCatalog("enterprise");
    for (const file of ["connectors.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"]) {
      expect(existsSync(join(ent.output, file))).toBe(true);
    }
    expect(existsSync(join(ent.output, "connectors-v2.json"))).toBe(false);
    const entV4 = readPair({ apps: readFileSync(join(ent.output, "applications-v4.json"), "utf8"), catalog: readFileSync(join(ent.output, "connectors-v4.json"), "utf8") }, ent.source);
    expect(entV4.apps.find(a => a.id === "welink")?.connectors.map(c => c.id)).toEqual(["welink", "welink-mcp"]);
  });

  it("enforces monotonic anti-downgrade (V2 never drops to V1, V4 never drops to V3/V2, partial V4 rejected) independently per source", async () => {
    const pub = buildMultiCatalog("public");
    const ent = buildMultiCatalog("enterprise");
    const sharedDataDir = mkdtempSync(join(tmpdir(), "rel028-dual-source-"));
    roots.push(sharedDataDir);

    // 1. Public first-run V4 404 -> V3 404 -> V2 succeeds & latches watermark = 2; then V2 404 MUST REFUSE downgrade to V1!
    let serveFiles = new Set(["connectors.json", "connectors-v2.json"]);
    vi.stubGlobal("fetch", async (url: URL) => {
      const name = url.pathname.split("/").at(-1)!;
      const isEnt = url.origin === "https://openx.huawei.com";
      if (!serveFiles.has(name)) return new Response("Not Found", { status: 404 });
      const dir = isEnt ? ent.output : pub.output;
      return new Response(new Uint8Array(readFileSync(join(dir, name))));
    });
    vi.stubEnv("NO_PROXY", "*");

    const pubDir = connectorDirectory(sharedDataDir, pub.source.keyId);
    const entDir = connectorDirectory(sharedDataDir, ent.source.keyId);
    const pubAppHost = new AppHost(pubDir, pub.source);
    await pubAppHost.refresh(true);
    expect(pubAppHost.getCatalogVersion()).toBe(2);

    // Now drop V2 -> ConnectorHost & AppHost MUST NOT fall back to V1!
    serveFiles = new Set(["connectors.json"]);
    await expect(pubAppHost.refresh(true)).rejects.toMatchObject({ problem: "catalogRollback" });
    const connHost = new ConnectorHost({ dataDir: sharedDataDir, source: pub.source, changed() {} });
    await connHost.refresh(true);
    expect((await connHost.status("github")).problem).toBe("catalogRollback");

    // 2. Partial V4 (only applications-v4.json exists) MUST be rejected without falling back to V3!
    serveFiles = new Set(["connectors.json", "connectors-v2.json", "applications.json", "connectors-v3.json", "applications-v4.json"]);
    await expect(pubAppHost.refresh(true)).rejects.toMatchObject({ problem: "catalog" });

    // 3. Public upgrades to V4 (watermark = 4), THEN Enterprise stays on V3 (dual-source independence!)
    serveFiles = new Set(["connectors.json", "connectors-v2.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"]);
    await pubAppHost.refresh(true);
    expect(pubAppHost.getCatalogVersion()).toBe(4);
    expect(new CatalogWatermarkStore(pubDir, "public").highestVersion()).toBe(4);

    // Public V4 disappears -> MUST REFUSE downgrade to V3!
    serveFiles = new Set(["connectors.json", "connectors-v2.json", "applications.json", "connectors-v3.json"]);
    await expect(pubAppHost.refresh(true)).rejects.toMatchObject({ problem: "catalogRollback" });

    // Meanwhile Enterprise in the EXACT same dataDir still smoothly loads V3 (watermark = 3), unaffected by public V4!
    const entSnapV3 = await readOpenX(ent.source, entDir, AbortSignal.timeout(5000));
    expect(entSnapV3.catalogVersion).toBe(3);
    entSnapV3.commit();
    expect(new CatalogWatermarkStore(entDir, "enterprise").highestVersion()).toBe(3);

    // Enterprise upgrades to V4 -> latches enterprise watermark = 4 -> subsequent V4 404 refuses downgrade to V3!
    serveFiles = new Set(["connectors.json", "applications.json", "connectors-v3.json", "applications-v4.json", "connectors-v4.json"]);
    const entSnapV4 = await readOpenX(ent.source, entDir, AbortSignal.timeout(5000));
    expect(entSnapV4.catalogVersion).toBe(4);
    entSnapV4.commit();
    expect(new CatalogWatermarkStore(entDir, "enterprise").highestVersion()).toBe(4);

    serveFiles = new Set(["connectors.json", "applications.json", "connectors-v3.json"]);
    await expect(readOpenX(ent.source, entDir, AbortSignal.timeout(5000))).rejects.toMatchObject({ problem: "catalogRollback" });
  });

  it("renews all active public (6 files) and enterprise (5 files) catalogs via unified tool without repackaging assets", () => {
    const pub = buildMultiCatalog("public");
    const ent = buildMultiCatalog("enterprise");
    const DAY = 86_400_000;
    const baseNow = pub.legacy.issuedAt;

    // Day 5: fresh -> skipped without modifying sequences
    const freshPub = renewCatalogDirectory({ source: "public", keyId: pub.keyId, directory: pub.output, key: pub.privateKey, now: baseNow + 5 * DAY });
    expect(freshPub).toMatchObject({ status: "skipped-fresh", alert: false, previousSequence: pub.legacy.sequence, nextSequence: pub.legacy.sequence });
    expect(freshPub.catalogsVerified).toHaveLength(6);

    // Day 24 (6 days remaining <= 7d threshold): triggers renewal AND before-renewal alert check
    const githubAssetBefore = sha256(readFileSync(join(pub.output, "github", "github-1.0.0.aibot")));
    const renewedPub = renewCatalogDirectory({ source: "public", keyId: pub.keyId, directory: pub.output, key: pub.privateKey, now: baseNow + 24 * DAY });
    expect(renewedPub).toMatchObject({ status: "renewed", alert: false, nextSequence: pub.legacy.sequence + 2 });
    expect(renewedPub.catalogsVerified.sort()).toEqual([
      "applications-v4.json", "applications.json", "connectors-v2.json", "connectors-v3.json", "connectors-v4.json", "connectors.json",
    ]);
    // Package bytes untouched (no repackaging)!
    expect(sha256(readFileSync(join(pub.output, "github", "github-1.0.0.aibot")))).toBe(githubAssetBefore);
    // V1 seq === V2 seq - 1 preserved!
    const v1After = verifyCatalog(JSON.parse(readFileSync(join(pub.output, "connectors.json"), "utf8")), pub.source);
    const v2After = verifyCatalog(JSON.parse(readFileSync(join(pub.output, "connectors-v2.json"), "utf8")), pub.source);
    expect(v1After.sequence).toBe(v2After.sequence - 1);

    // Idempotent retry immediately after renewal -> skipped-fresh!
    const retryPub = renewCatalogDirectory({ source: "public", keyId: pub.keyId, directory: pub.output, key: pub.privateKey, now: baseNow + 24 * DAY + 1000 });
    expect(retryPub.status).toBe("skipped-fresh");

    // Enterprise 5-file renewal with exact same unified tool & independent key!
    const entNow = ent.legacy.issuedAt + 21 * DAY;
    const renewedEnt = renewCatalogDirectory({ source: "enterprise", keyId: ent.keyId, directory: ent.output, key: ent.privateKey, now: entNow });
    expect(renewedEnt).toMatchObject({ status: "renewed", nextSequence: ent.legacy.sequence + 1 });
    expect(renewedEnt.catalogsVerified.sort()).toEqual([
      "applications-v4.json", "applications.json", "connectors-v3.json", "connectors-v4.json", "connectors.json",
    ]);
  });
});
