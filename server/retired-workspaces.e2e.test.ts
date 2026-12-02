import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { remoteWorkspaceRetirement } from "../shared/retired-workspaces.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
const history = JSON.stringify({ version: 1, desktops: [{ id: "old-desktop", name: "Archived computer" }] });

beforeAll(async () => {
  fixture = await launchVerificationServer({});
  writeFileSync(join(fixture.info.dataDir, "shared-computers.json"), history);
}, 90_000);
afterAll(async () => { await fixture?.close(); });

it.each(remoteWorkspaceRetirement.paths)("retires %s for reads and mutations without changing history", async path => {
  for (const method of ["GET", "POST", "PATCH", "DELETE"]) {
    const response = await fetch(`${fixture.info.url}${path}/saved-id`, {
      method, headers: { origin: fixture.info.url, "content-type": "application/json" },
      ...(method === "GET" ? {} : { body: JSON.stringify({ enabled: true }) }),
    });
    expect(response.status, `${method} ${path}`).toBe(410);
    expect(await response.json()).toMatchObject({ code: remoteWorkspaceRetirement.code });
  }
  expect(readFileSync(join(fixture.info.dataDir, "shared-computers.json"), "utf8")).toBe(history);
});

it.each([
  ["GET", "/api/sync/changes?cursor=0&waitMs=0"], ["GET", "/api/sync/trash"], ["POST", "/api/cloud-send/start"],
  ["POST", "/api/cloud/power/sleep"], ["POST", "/api/cloud/pairing"], ["GET", "/api/team/members"],
])("refuses the former hosted workflow %s %s on the local server", async (method, path) => {
  const response = await fetch(fixture.info.url + path, { method, headers: { origin: fixture.info.url } });
  expect(response.status).toBe(410);
  expect(await response.json()).toMatchObject({ code: remoteWorkspaceRetirement.code });
  expect(readFileSync(join(fixture.info.dataDir, "shared-computers.json"), "utf8")).toBe(history);
});

it("keeps the local Bot and configuration available", async () => {
  for (const path of ["/api/bots", "/api/config"]) {
    const response = await fetch(`${fixture.info.url}${path}`);
    expect(response.status, path).toBe(200);
  }
});

it.each(remoteWorkspaceRetirement.localAuthenticationPaths)("refuses remote access to the local authentication route %s", async path => {
  const response = await fetch(`${fixture.info.url}${path}`, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.9" }, body: "{}" });
  expect(response.status).toBe(403);
  expect(await response.json()).toMatchObject({ code: remoteWorkspaceRetirement.code });
});
