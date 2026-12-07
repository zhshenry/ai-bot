import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer } from "../../scripts/control-ai-bot.ts";
import { DESKTOP_APPS, type DesktopAppDiscovery } from "../../shared/desktop-apps.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
let configBefore: string;
beforeAll(async () => {
  fixture = await launchVerificationServer({});
  const base = join(fixture.info.dataDir, "AppData", "Local", "Programs", "WorkBuddy", "versions", "5.12.2");
  mkdirSync(base, { recursive: true }); writeFileSync(join(base, "WorkBuddy-app.exe"), "fixture: must never execute");
  mkdirSync(join(base, "resources")); writeFileSync(join(base, "resources", "app.asar"), "owned application fixture");
  configBefore = readFileSync(join(fixture.info.dataDir, "config.json"), "utf8");
}, 90_000);
afterAll(async () => { await fixture?.close(); });

it.each(DESKTOP_APPS)("serves read-only installation evidence for $name from an isolated home", async app => {
  const response = await fetch(`${fixture.info.url}/api/desktop-apps/${app.id}`);
  expect(response.status).toBe(200); expect(response.headers.get("cache-control")).toBe("no-store");
  const value = await response.json() as DesktopAppDiscovery;
  expect(Object.keys(value).sort()).toEqual(["id", "installations", "supported"]);
  if (process.platform === "win32" && app.id === "workbuddy-desktop") expect(value.installations).toEqual([{ executable: join(fixture.info.dataDir, "AppData", "Local", "Programs", "WorkBuddy", "versions", "5.12.2", "WorkBuddy-app.exe"), version: "5.12.2", versionSource: "directory" }]);
  else expect(value.installations).toEqual([]);
  expect(readFileSync(join(fixture.info.dataDir, "config.json"), "utf8")).toBe(configBefore);
});

it.each(["POST", "PATCH", "DELETE"])("refuses %s instead of saving a connection or dispatching a task", async method => {
  const url = `${fixture.info.url}/api/desktop-apps/workbuddy-desktop`;
  const response = method === "POST"
    ? await fetch(url, { method: "POST", headers: { origin: fixture.info.url, "content-type": "application/json" }, body: JSON.stringify({ account: "fixture", connected: true }) })
    : await fetch(url, { method, headers: { origin: fixture.info.url } });
  expect(response.status).toBe(405);
  expect(readFileSync(join(fixture.info.dataDir, "config.json"), "utf8")).toBe(configBefore);
});

it("never accepts an arbitrary installation ID or path", async () => {
  const response = await fetch(`${fixture.info.url}/api/desktop-apps/qoder-work-cn`);
  expect(response.status).toBe(404);
});
