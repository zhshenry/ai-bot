import { describe, expect, it } from "vitest";
import { assertLocalWorkspaceEnvironment, remoteWorkspaceRetirement, retiredWorkspacePath } from "./retired-workspaces.ts";

describe("local workspace boundary", () => {
  it.each(remoteWorkspaceRetirement.environmentKeys)("refuses the retired %s boot mode", key => {
    expect(() => assertLocalWorkspaceEnvironment({ [key]: "saved-value" })).toThrow(/no longer available/);
  });

  it("allows the local app, CLI integrations, webhooks and computer providers", () => {
    expect(() => assertLocalWorkspaceEnvironment({ AI_BOT_DATA_DIR: "fixture", AI_BOT_BOAT_API_KEY: "fixture", AI_BOT_PUBLIC_URL: "https://webhook.example" })).not.toThrow();
    for (const path of ["/api/teams/import", "/api/teams/export", "/api/team-library", "/api/team-map", "/api/account-memory", "/api/bots/b1/cloud-computer", "/api/local-computer", "/api/browser-profiles", "/api/webhooks", "/api/backup"]) {
      expect(retiredWorkspacePath(path), path).toBe(false);
    }
  });

  it.each(remoteWorkspaceRetirement.paths)("refuses %s and its child routes", path => {
    expect(retiredWorkspacePath(path)).toBe(true);
    expect(retiredWorkspacePath(`${path}/saved-id`)).toBe(true);
    expect(retiredWorkspacePath(`${path}-unrelated`)).toBe(false);
  });
});
