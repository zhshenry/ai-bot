import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  evaluateCapabilityAvailability,
  isolatedBrowserProfileKey,
  resolveAccountPermission,
  validateAppCapabilityOperations,
  validateConnectorCapabilities,
  type CapabilityDeclaration,
} from "../../shared/app-capabilities.ts";
import { profileDir, profileKind } from "../browser/chrome/profile.ts";
import { panePartition } from "../browser/pane/backend.ts";
import { validateDynamicPackageCapabilities, type DynamicPackage } from "./app-catalog.ts";
import {
  capabilityPolicyDigest,
  deriveLegacyDynamicCapabilities,
  resolveLegacyConnectorCapabilities,
  sharedBrowserProfileKeyForAccount,
} from "./legacy-capabilities.ts";

describe("REL028 P1: capability declarations, legacy compatibility, and unified availability", () => {
  it("rejects unowned tools, duplicate capability ids, undeclared skill requirements, and cross-connector operation conflicts", () => {
    const caps: CapabilityDeclaration[] = [
      { id: "mail.search", name: "查询邮件", description: "搜索邮件", operation: "read", confirmation: "inherit", tools: ["search_mail"] },
    ];
    expect(() => validateConnectorCapabilities(caps, ["search_mail"])).not.toThrow();
    expect(() => validateConnectorCapabilities(caps, ["search_mail", "delete_mail"])).toThrow(/not owned/);
    expect(() => validateConnectorCapabilities([...caps, caps[0]!], ["search_mail"])).toThrow(/Duplicate/);

    const conflictingWeb: CapabilityDeclaration[] = [
      { id: "mail.search", name: "查询邮件", description: "网页查询邮件", operation: "write", confirmation: "inherit" },
    ];
    expect(() => validateAppCapabilityOperations([caps, conflictingWeb])).toThrow(/Conflicting operation/);

    const badSkillPkg: DynamicPackage = {
      id: "demo-web",
      version: "1.0.0",
      type: "web",
      config: { url: "https://demo.invalid/app", account: "#a", query: "#q" },
      capabilities: caps,
      attachedSkills: [
        { id: "bad-guide", name: "Bad", description: "Needs missing cap", path: "skills/bad/SKILL.md", requiresCapabilities: ["mail.send"] },
      ],
    };
    expect(() => validateDynamicPackageCapabilities(badSkillPkg)).toThrow(/undeclared capability/);
  });

  it("maps legacy native connectors cleanly and falls back deterministically for unmapped connectors", () => {
    const wbCaps = resolveLegacyConnectorCapabilities("workbuddy-desktop");
    expect(wbCaps.map(c => c.id)).toEqual(["workbuddy.checkin", "workbuddy.session.read", "workbuddy.session.control"]);
    expect(wbCaps.find(c => c.id === "workbuddy.checkin")?.runtimeDependencies).toBeUndefined();
    expect(wbCaps.find(c => c.id === "workbuddy.session.control")?.runtimeDependencies).toEqual(["desktop-running"]);

    const didiCaps = resolveLegacyConnectorCapabilities("didi", ["read", "write"]);
    expect(didiCaps.find(c => c.id === "didi.write")).toMatchObject({ operation: "transaction", confirmation: "always" });

    const legacyWebReadOnly = deriveLegacyDynamicCapabilities({
      type: "web",
      config: { url: "https://ro.invalid/app", account: "#a", query: "#q" },
    });
    expect(legacyWebReadOnly.map(c => c.id)).toEqual(["web.read"]);

    const legacyWebWritable = deriveLegacyDynamicCapabilities({
      type: "web",
      config: { url: "https://rw.invalid/app", account: "#a", query: "#q", fields: { f: "#f" }, submit: "#s", success: "#ok" },
    });
    expect(legacyWebWritable.map(c => c.id)).toEqual(["web.read", "web.fill", "web.submit"]);
  });

  it("enforces Vault readOnly strictly above connector-reported account permissions", () => {
    const writeCap: CapabilityDeclaration = {
      id: "expense.draft", name: "创建草稿", description: "写入报销草稿", operation: "write", confirmation: "inherit",
    };
    const readCap: CapabilityDeclaration = {
      id: "expense.search", name: "查询报销", description: "读取报销", operation: "read", confirmation: "inherit",
    };
    const vaultReadOnlyInstance = {
      readOnly: true,
      accountPermissions: { "expense.draft": "allowed" as const, "expense.search": "allowed" as const },
    };
    expect(resolveAccountPermission(vaultReadOnlyInstance, writeCap)).toBe("denied");
    expect(resolveAccountPermission(vaultReadOnlyInstance, readCap)).toBe("allowed");
    expect(resolveAccountPermission({ readOnly: false }, writeCap)).toBe("unknown");
  });

  it("evaluates 3-axis state, restricted Bots, and Fail-Closed unknown runtime dependencies", () => {
    const cap: CapabilityDeclaration = {
      id: "desktop.window", name: "操作桌面窗口", description: "控制窗口", operation: "write", confirmation: "inherit",
      runtimeDependencies: ["desktop-running", "vendor:unknown-future-dep"],
    };
    const base = {
      installState: "installed" as const,
      enabled: true,
      connectionState: "connected" as const,
      capability: cap,
      instance: { status: "valid" as const, accountLabel: "Alice", readOnly: false },
      grant: { capabilities: { "desktop.window": true }, suspended: false },
    };

    // Fail-Closed: unrecognized dependency must make capability unavailable!
    const failClosed = evaluateCapabilityAvailability({
      ...base,
      checkDependency: dep => (dep === "desktop-running" ? { ok: true } : undefined),
    });
    expect(failClosed).toMatchObject({ installed: true, enabled: true, connected: true, authorized: true, dependenciesReady: false, available: false });

    // Restricted external Bot cannot use write capability even if grant flag was somehow true
    const restricted = evaluateCapabilityAvailability({
      ...base,
      capability: { ...cap, runtimeDependencies: [] },
      botRestricted: true,
    });
    expect(restricted).toMatchObject({ authorized: false, available: false });

    // Suspended (disabled connector) preserves grant but evaluates unavailable
    const suspended = evaluateCapabilityAvailability({
      ...base,
      enabled: false,
      grant: { capabilities: { "desktop.window": true }, suspended: true },
      capability: { ...cap, runtimeDependencies: [] },
    });
    expect(suspended).toMatchObject({ installed: true, enabled: false, available: false });
  });

  it("separates policy-significant capability changes from cosmetic description changes", () => {
    const base: CapabilityDeclaration = {
      id: "mail.manage", name: "管理邮件", description: "保存草稿", operation: "write", confirmation: "required",
      tools: ["save_draft"],
    };
    const cosmeticOnly: CapabilityDeclaration = { ...base, name: "邮件管理", description: "优化后的中文说明" };
    const toolExpanded: CapabilityDeclaration = { ...base, tools: ["save_draft", "delete_mail"] };
    const confirmationDowngraded: CapabilityDeclaration = { ...base, confirmation: "inherit" };

    expect(capabilityPolicyDigest(cosmeticOnly)).toBe(capabilityPolicyDigest(base));
    expect(capabilityPolicyDigest(toolExpanded)).not.toBe(capabilityPolicyDigest(base));
    expect(capabilityPolicyDigest(confirmationDowngraded)).not.toBe(capabilityPolicyDigest(base));
  });

  it("generates distinct Chrome & Pane partitions for same Bot, same App, and multiple accounts", context => {
    const dataDir = mkdtempSync(join(tmpdir(), "rel028-partitions-"));
    context.onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));

    const keyAcc1 = isolatedBrowserProfileKey("bot-admin", "expense-web", "inst-account-zhangsan");
    const keyAcc2 = isolatedBrowserProfileKey("bot-admin", "expense-web", "inst-account-lisi");
    const keyOtherBot = isolatedBrowserProfileKey("bot-dev", "expense-web", "inst-account-zhangsan");
    const keyShared = sharedBrowserProfileKeyForAccount("expense-web", "zhangsan");

    expect(profileKind(keyAcc1)).toBe("bot");
    expect(profileKind(keyAcc2)).toBe("bot");
    expect(profileKind(keyShared)).toBe("shared");

    const chromeDirs = new Set([
      profileDir(dataDir, keyAcc1),
      profileDir(dataDir, keyAcc2),
      profileDir(dataDir, keyOtherBot),
      profileDir(dataDir, keyShared),
    ]);
    expect(chromeDirs.size).toBe(4);

    const paneParts = new Set([
      panePartition(dataDir, keyAcc1),
      panePartition(dataDir, keyAcc2),
      panePartition(dataDir, keyOtherBot),
      panePartition(dataDir, keyShared),
    ]);
    expect(paneParts.size).toBe(4);
  });
});
