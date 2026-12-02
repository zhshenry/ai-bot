import { describe, expect, it } from "vitest";
import { instanceConfigs, persistableInstanceConfigs, type AppConfig } from "./config.ts";
import { BUILT_IN_DRIVERS, PROVIDER_DRIVERS } from "./drivers/builtIn.ts";
import { PASS, type RouteContext } from "./routes/table.ts";
import { retiredEngineRoutes } from "./routes/retired-engines.ts";

describe("retired Antigravity integration", () => {
  it("keeps saved accounts intact while excluding every alias from the running fleet", () => {
    const cfg: AppConfig = { instances: {
      google: { driver: "antigravityAgent", config: { cli: "C:\\old\\agy.exe" }, environment: { TEST_SAVED_VALUE: "kept" }, hidden: true },
      another: { driver: "antigravityAgent" },
      claude: { driver: "claudeAgent" },
    } };
    const before = structuredClone(cfg);
    expect(instanceConfigs(cfg)).not.toHaveProperty("google");
    expect(instanceConfigs(cfg)).not.toHaveProperty("another");
    expect(instanceConfigs(cfg).claude?.driver).toBe("claudeAgent");
    expect(persistableInstanceConfigs(cfg).google).toEqual(before.instances!.google);
    expect(persistableInstanceConfigs(cfg).another).toEqual(before.instances!.another);
    expect(cfg).toEqual(before);
    expect([...BUILT_IN_DRIVERS, ...PROVIDER_DRIVERS].map(driver => driver.driverKind)).not.toContain("antigravityAgent");
  });

  it.each(["/api/instances/antigravity-accounts", "/api/instances/google/leftover-files", "/api/instances/google/leftover-files/remove"])("refuses the old endpoint %s without using credentials or touching files", async path => {
    const replies: unknown[][] = [];
    await retiredEngineRoutes({ path, res: {} as RouteContext["res"], json: (...args: unknown[]) => { replies.push(args); } } as RouteContext);
    expect(replies).toHaveLength(1);
    expect(replies[0]?.slice(1)).toEqual([410, expect.objectContaining({ code: "engine_retired" })]);
  });

  it.each(["/api/instances", "/api/instances/claude-accounts", "/api/instances/chatgpt-accounts", "/api/instances/claude/auth/start"])("preserves the supported endpoint %s", async path => {
    expect(await retiredEngineRoutes({ path } as RouteContext)).toBe(PASS);
  });
});
