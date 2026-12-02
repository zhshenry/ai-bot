import { describe, expect, it } from "vitest";
import { createWorkspaceAccess, describeEdition, editionForMembers, editionForSettings, editionStatus, entitled, hostedWorkspaceConfigured, licenseWarning, loadEnterpriseLayer, sharedWorkspaceFullAccessConfigured } from "./deployment-policy.ts";
import { SessionRegistry } from "./sessions.ts";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

describe("local deployment policy", () => {
  it.each(["admin", "billing", "sso", "whitelabel", "unknown"])("does not restore a retired %s entitlement", async feature => {
    await loadEnterpriseLayer({ dir: "must-not-load", licenseKey: "legacy-key" });
    expect(entitled(feature)).toBe(false);
    expect(editionStatus()).toEqual({ edition: "oss", features: [] });
  });
  it("does not create an enterprise access adapter or enable shared Full access", () => {
    const env = { AI_BOT_ADMIN_URL: "https://admin.example.test", AI_BOT_PUBLIC_URL: "https://workspace.example.test", AI_BOT_ADMIN_WORKSPACE: "acme", AI_BOT_ADMIN_MEMBERSHIP: "portal", AI_BOT_SHARED_WORKSPACE_FULL_ACCESS: "1" };
    expect(createWorkspaceAccess({ env, sessions: new SessionRegistry({ file: join(tmpdir(), "ai-bot-policy-" + randomUUID() + ".json") }), cookieName: "fixture", closeSessionStreams: () => {} })).toBeNull();
    expect(sharedWorkspaceFullAccessConfigured(env)).toBe(false);
    expect(hostedWorkspaceConfigured(env)).toBe(true);
    expect(hostedWorkspaceConfigured({ AI_BOT_ADMIN_URL: "" })).toBe(true);
    expect(hostedWorkspaceConfigured({})).toBe(false);
  });
  it("does not publish legacy license information", () => {
    const legacy = { edition: "enterprise" as const, customer: "Stored customer", features: ["admin"], expiresAt: "2020-01-01", notice: "legacy notice" };
    expect(editionForMembers(legacy)).toEqual({ edition: "oss", features: [] });
    expect(editionForSettings(legacy)).toEqual({ edition: "oss", features: [] });
    expect(licenseWarning(legacy)).toBeNull();
    expect(describeEdition(editionStatus())).toBe("AI Bot local edition");
  });
});
