import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AppHost } from "./app-host.ts";
import {
  createUnknownAppFixture,
  UNKNOWN_TEST_APP_ID,
  UNKNOWN_TEST_MCP_ID,
  UNKNOWN_TEST_ORIGINS,
  UNKNOWN_TEST_SKILL_ID,
  UNKNOWN_TEST_WEB_ID,
} from "./testing/unknown-app-fixture.ts";

const roots: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

describe("REL028 North-Star Benchmark: Zero-Host-Code Unknown Test App (acme-travel)", () => {
  it("has zero references to acme-travel anywhere in AI Bot host source code", () => {
    const repoRoot = join(import.meta.dirname, "../..");
    const files = execFileSync("git", ["ls-files", "server", "shared", "src", "scripts/release"], { cwd: repoRoot, encoding: "utf8" })
      .split("\n")
      .filter(f => /\.(ts|tsx|mjs|js)$/.test(f) && !f.includes(".test.") && !f.includes("/testing/"));
    const hits = files.filter(f => existsSync(join(repoRoot, f)) && readFileSync(join(repoRoot, f), "utf8").includes(UNKNOWN_TEST_APP_ID));
    expect(hits, "Host code must never hardcode unknown test apps").toEqual([]);
  });

  it.each(["enterprise", "public"] as const)(
    "discovers, installs, authorizes (multi-Bot + multi-account + Vault readOnly), upgrades, diffs, revokes, and uninstalls unknown app on %s V4 catalog",
    async kind => {
      const fx = createUnknownAppFixture(kind);
      roots.push(fx.root);
      const hostDir = mkdtempSync(join(tmpdir(), `rel028-unknown-host-${kind}-`));
      roots.push(hostDir);

      if (kind === "enterprise") {
        vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", UNKNOWN_TEST_ORIGINS.join(","));
      } else {
        vi.stubEnv("AI_BOT_PUBLIC_APP_ORIGINS", UNKNOWN_TEST_ORIGINS.join(","));
        vi.stubEnv("NO_PROXY", "*");
        vi.stubGlobal("fetch", async (url: URL) => {
          const rel = url.pathname.replace(/^\/dist\//, "");
          const target = join(fx.output, rel);
          if (!existsSync(target)) return new Response("Not Found", { status: 404 });
          return new Response(new Uint8Array(readFileSync(target)));
        });
      }

      // 1. Stage v1.0.0 and discover completely unknown app via V4 catalog
      fx.stage({ version: "1.0.0", changes: "Initial Acme Travel release" });
      const host = new AppHost(hostDir, fx.source);
      await host.refresh(true);
      expect(host.getCatalogVersion()).toBe(4);

      const appRow = host.list().find(a => a.id === `${kind}:${UNKNOWN_TEST_APP_ID}`);
      expect(appRow).toBeDefined();
      expect(appRow!.name).toBe("Acme Travel");
      expect(appRow!.sources.map(s => s.key).sort()).toEqual([
        `${kind}:${UNKNOWN_TEST_MCP_ID}`,
        `${kind}:${UNKNOWN_TEST_SKILL_ID}`,
        `${kind}:${UNKNOWN_TEST_WEB_ID}`,
      ]);

      // 2. Independently install MCP, Web, and app-level Skill connectors
      const signal = AbortSignal.timeout(5000);
      await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
      await host.install(UNKNOWN_TEST_WEB_ID, host.prepare(UNKNOWN_TEST_WEB_ID).token, signal);
      await host.install(UNKNOWN_TEST_SKILL_ID, host.prepare(UNKNOWN_TEST_SKILL_ID).token, signal);

      const sources = host.list().find(a => a.id === `${kind}:${UNKNOWN_TEST_APP_ID}`)!.sources;
      const mcpDigest100 = sources.find(s => s.key === `${kind}:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
      const webDigest100 = sources.find(s => s.key === `${kind}:${UNKNOWN_TEST_WEB_ID}`)!.digest!;

      // 3. Multi-Bot + Multi-Account + Vault readOnly + Isolated Browser Partitions!
      const botDev = { id: "bot-dev", profile: "bot:bot-dev" };
      const botAdmin = { id: "bot-admin", profile: "bot:bot-admin" };
      const botFinance = { id: "bot-finance", profile: "bot:bot-finance" };
      const botWechat = { id: "bot-wechat", profile: "bot:bot-wechat", restricted: true };

      const mcpNormalInst = host.createInstance(UNKNOWN_TEST_MCP_ID, { accountIdentity: "zhangsan", accountLabel: "张三" });
      const mcpVaultRoInst = host.createInstance(UNKNOWN_TEST_MCP_ID, {
        accountIdentity: "finance-ro", accountLabel: "财务只读 Key",
        readOnly: true,
        // Even if connector claims travel.book is allowed, Vault readOnly MUST win!
        accountPermissions: { "travel.search": "allowed", "travel.book": "allowed" },
      });

      // Same Bot (bot-admin) + Same App (acme-travel-web) + TWO distinct accounts -> strictly distinct browserProfileIds!
      const webAdminAcctA = host.createInstance(UNKNOWN_TEST_WEB_ID, { accountIdentity: "zhangsan-corp", ownerBotId: botAdmin.id });
      const webAdminAcctB = host.createInstance(UNKNOWN_TEST_WEB_ID, { accountIdentity: "zhangsan-personal", ownerBotId: botAdmin.id });
      expect(webAdminAcctA.browserProfileId).not.toBe(webAdminAcctB.browserProfileId);

      host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest100, botDev, {
        instanceId: mcpNormalInst.instanceId,
        capabilities: { "travel.search": true, "travel.book": false },
      });
      host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest100, botAdmin, {
        instanceId: mcpNormalInst.instanceId,
        capabilities: { "travel.search": true, "travel.book": true },
      });
      host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest100, botFinance, {
        instanceId: mcpVaultRoInst.instanceId,
        capabilities: { "travel.search": true, "travel.book": true },
      });
      host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest100, botWechat, {
        instanceId: mcpNormalInst.instanceId,
        capabilities: { "travel.search": true, "travel.book": true },
      });
      host.setBotCapabilities(UNKNOWN_TEST_WEB_ID, webDigest100, botAdmin, {
        instanceId: webAdminAcctA.instanceId,
        capabilities: { "travel.search": true, "travel.fill": true, "travel.submit": true },
      });

      // Verify exact capability availability across all 4 Bots
      expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.search", botDev).available).toBe(true);
      expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.book", botDev).available).toBe(false);
      expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.book", botAdmin).available).toBe(true);
      expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.book", botFinance)).toMatchObject({ accountPermission: "denied", available: false });
      expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.book", botWechat)).toMatchObject({ authorized: false, available: false });
      expect(host.evaluateCapability(UNKNOWN_TEST_WEB_ID, "travel.submit", botAdmin, dep => ({ ok: dep === "browser" })).available).toBe(true);
      expect(host.evaluateCapability(UNKNOWN_TEST_WEB_ID, "travel.submit", botAdmin, () => ({ ok: false, reason: "Browser off" })).available).toBe(false);

      // 4. Compatible v1.0.1 patch (description only) -> preserves ALL grants & grantInstance!
      const adminMcpGrantBefore = host.getBotGrant(botAdmin.id, UNKNOWN_TEST_MCP_ID)!.grantInstance;
      fx.stage({ version: "1.0.1", descriptionSuffix: "bugfix", changes: "Description polish" });
      await host.refresh(true);
      const patchRes = await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
      expect(patchRes.find(r => r.botId === botAdmin.id)?.preserved.sort()).toEqual(["travel.book", "travel.search"]);
      expect(host.getBotGrant(botAdmin.id, UNKNOWN_TEST_MCP_ID)!.grantInstance).toBe(adminMcpGrantBefore);
      // Web stays untouched at 1.0.0!
      expect(host.list().find(a => a.id === `${kind}:${UNKNOWN_TEST_APP_ID}`)!.sources.find(s => s.key === `${kind}:${UNKNOWN_TEST_WEB_ID}`)!.version).toBe("1.0.0");

      // 5. v1.1.0 adds travel.cancel -> defaults OFF, requires explicit confirmNew: true!
      fx.stage({ version: "1.1.0", includeCancelCap: true, changes: "Add travel.cancel" });
      await host.refresh(true);
      await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
      expect(host.pendingNewCapabilities(botAdmin.id, UNKNOWN_TEST_MCP_ID).map(c => c.id)).toEqual(["travel.cancel"]);
      const mcpDigest110 = host.list().find(a => a.id === `${kind}:${UNKNOWN_TEST_APP_ID}`)!.sources.find(s => s.key === `${kind}:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
      expect(() => host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest110, botAdmin, { capabilities: { "travel.cancel": true } })).toThrow(/explicit confirmation/);
      const adminInstId = host.getBotGrant(botAdmin.id, UNKNOWN_TEST_MCP_ID)!.instanceId;
      host.setBotCapabilities(UNKNOWN_TEST_MCP_ID, mcpDigest110, botAdmin, { instanceId: adminInstId, capabilities: { "travel.cancel": true }, confirmNew: true });
      expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.cancel", botAdmin).available).toBe(true);
      expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.cancel", botDev).available).toBe(false);

      // 6. v1.2.0 expands ONLY travel.search tools -> ONLY travel.search revoked; travel.book & travel.cancel PRESERVED!
      fx.stage({ version: "1.2.0", includeCancelCap: true, expandSearchTools: true, changes: "Expand search with export_all_trips" });
      await host.refresh(true);
      const expRes = await host.install(UNKNOWN_TEST_MCP_ID, host.prepare(UNKNOWN_TEST_MCP_ID).token, signal);
      expect(expRes.find(r => r.botId === botAdmin.id)).toMatchObject({
        needsReReview: ["travel.search"],
        preserved: expect.arrayContaining(["travel.book", "travel.cancel"]),
      });
      expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.search", botAdmin).available).toBe(false);
      expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.book", botAdmin).available).toBe(true);

      // 7. V4 Revocation disables package and refuses re-enable; uninstall leaves sibling Web untouched!
      const mcpDigest120 = host.list().find(a => a.id === `${kind}:${UNKNOWN_TEST_APP_ID}`)!.sources.find(s => s.key === `${kind}:${UNKNOWN_TEST_MCP_ID}`)!.digest!;
      fx.stage({ version: "1.2.0", includeCancelCap: true, expandSearchTools: true, revoke: [mcpDigest120], changes: "Revoke MCP" });
      await host.refresh(true);
      expect(host.evaluateCapability(UNKNOWN_TEST_MCP_ID, "travel.book", botAdmin).available).toBe(false);
      expect(() => host.manage(UNKNOWN_TEST_MCP_ID, mcpDigest120, "enable")).toThrow();
      host.manage(UNKNOWN_TEST_MCP_ID, mcpDigest120, "uninstall");
      expect(host.evaluateCapability(UNKNOWN_TEST_WEB_ID, "travel.submit", botAdmin, dep => ({ ok: dep === "browser" })).available).toBe(true);
    },
  );
});
