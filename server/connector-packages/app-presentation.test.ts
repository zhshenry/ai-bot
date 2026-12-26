import { rmSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { join } from "node:path";
import { expect, it, vi, onTestFinished } from "vitest";
import { AppHost } from "./app-host.ts";
import { ManagedApps } from "./managed-apps.ts";
import { createUnknownAppFixture, UNKNOWN_TEST_MCP_ID, UNKNOWN_TEST_WEB_ID, UNKNOWN_TEST_ORIGINS } from "./testing/unknown-app-fixture.ts";
import { businessRows, connection, grantRequests, preset, targets, type Source } from "../../src/lib/managed-permissions.ts";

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


async function fixture() {
  const fx = createUnknownAppFixture();
  fx.stage({ version: "1.0.0" });
  onTestFinished(() => { vi.unstubAllEnvs(); rmSync(fx.root, { recursive: true, force: true }); });
  vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", UNKNOWN_TEST_ORIGINS.join(","));
  const dir = join(fx.root, "bot");
  const host = new AppHost(dir, fx.source);
  const bot = { id: "one", profile: "bot:one" };
  const apps = new ManagedApps(dir, "0.3.0", () => [bot, { id: "two", profile: "bot:two", restricted: true }]);
  Object.assign(apps, { hosts: [host] });
  await host.refresh();
  const mcp = UNKNOWN_TEST_MCP_ID;
  const web = UNKNOWN_TEST_WEB_ID;
  const row = (id = mcp) => host.list()[0]!.sources.find(s => s.key === "enterprise:" + id)!;
  const install = async (id: string, enabled: boolean) => {
    const key = row(id).key;
    const plan = await routeCall<{ token: string; origins: string[] }>(apps, { key, action: "prepare" });
    expect(plan.origins.length).toBeGreaterThan(0);
    await routeCall(apps, { action: "install", key, token: plan.token });
    const inst = host.createInstance(id, { ownerBotId: bot.id, accountIdentity: "Alice" });
    host.setBotCapabilities(id, row(id).digest!, bot, { instanceId: inst.instanceId, capabilities: { "travel.search": enabled } });
    return inst;
  };
  const alice = await install(mcp, true);
  await install(web, false);
  const appId = host.list()[0]!.id;
  const view = async () => (await routeCall<{ apps: { sources: Source[] }[] }>(apps)).apps[0]!.sources;
  return { fx, host, bot, apps, row, alice, mcp, web, appId, view };
}

it("keeps half-selected same-account rows, splits accounts, and validates the original binding at submission", async () => {
  const { host, bot, apps, row, alice, mcp, appId, view } = await fixture();
  const rows = async () => (await view()).flatMap(s => targets(connection(s, bot)));
  const grouped = businessRows(await rows()).find(r => r[0]?.cap.id === "travel.search")!;
  expect(grouped).toHaveLength(2);
  expect(grouped.filter(i => i.granted)).toHaveLength(1);
  expect(preset(await rows())).toBe("custom");
  const requests = grantRequests(appId, grouped.map(item => ({ item, grant: true })));
  expect(requests).toHaveLength(1);
  await routeCall(apps, requests[0]);
  expect(preset(await rows())).toBe("read");
  const old = (await rows()).find(i => i.cap.id === "travel.book")!;
  const stale = grantRequests(appId, [{ item: old, grant: true }])[0];
  const bob = host.createInstance(mcp, { accountIdentity: "Bob", readOnly: true });
  const request = { action: "bind-account", appId, bot: bot.id, key: row().key, digest: row().digest,
    expectedGrant: old.binding!.grantInstance, instanceId: bob.instanceId, accountIdentity: "Bob" };
  await routeCall(apps, { ...request, action: "set-default" });
  expect(host.getBotGrant(bot.id, mcp)?.instanceId).toBe(alice.instanceId);
  host.setInstanceStatus(bob.instanceId, "expired");
  await routeCall(apps, request, 409);
  expect(host.getBotGrant(bot.id, mcp)?.instanceId).toBe(alice.instanceId);
  host.setInstanceStatus(bob.instanceId, "valid");
  await routeCall(apps, request);
  await routeCall(apps, stale, 409);
  expect(businessRows(await rows()).filter(r => r[0]?.cap.id === "travel.search")).toHaveLength(2);
  expect((await rows()).find(i => i.cap.id === "travel.book")?.permitted).toBe(false);
  expect(await rows()).not.toEqual([]);
  expect(connection(row() as Source, { id: "two", restricted: true }).valid.map(i => i.instanceId)).not.toContain(alice.instanceId);
});

it("refreshes metadata without downloading and binds batch install to the reviewed impact", async () => {
  const { fx, host, apps, row } = await fixture();
  const preview = vi.spyOn(host, "preview");
  fx.stage({ version: "1.0.1" });
  await routeCall(apps, { action: "refresh", manual: true });
  await routeCall(apps, { action: "refresh" });
  expect(row()).toMatchObject({ version: "1.0.0", available: "1.0.1", update: true, connected: true });
  expect(preview).not.toHaveBeenCalled();
  const input = { key: row().key, digest: row().digest, batch: true };
  const plan = await routeCall<{ token: string }>(apps, { ...input, action: "prepare", reauthorize: true });
  expect(plan).toMatchObject({ reauthorize: false, addedCapabilities: [] });
  expect(preview).toHaveBeenCalledTimes(1);
  await routeCall(apps, { ...input, action: "install", token: plan.token, reauthorize: true }, 409);
  await routeCall(apps, { ...input, action: "install", token: plan.token, reauthorize: false });
  expect(row()).toMatchObject({ version: "1.0.1", update: false, connected: true });
});

it("previews a safe update, distinguishes new rights from changed ones and confirms only the selected target", async () => {
  const { fx, host, bot, apps, row, mcp, appId } = await fixture();
  const refresh = async () => {
    await routeCall(apps, { action: "refresh", manual: true });
    await routeCall(apps, { action: "prepare", key: row().key, digest: row().digest, batch: true, reauthorize: true });
  };
  fx.stage({ version: "1.0.1" });
  await refresh();
  expect(row()).toMatchObject({ reauthorize: false, addedCapabilities: [] });
  fx.stage({ version: "1.1.0", includeCancelCap: true, expandSearchTools: true });
  await refresh();
  expect(row()).toMatchObject({ reauthorize: true, addedCapabilities: ["取消已确认行程"] });
  await host.install(mcp, host.prepare(mcp).token, AbortSignal.timeout(5000));
  const item = targets(connection(row() as Source, bot)).find(i => i.cap.id === "travel.search")!;
  expect(item.pending).toBe(true);
  const request = grantRequests(appId, [{ item, grant: true }])[0]!;
  await routeCall(apps, { ...request, appId: appId + "-invalid" }, 409);
  await routeCall(apps, request);
  expect(host.pendingNewCapabilities(bot.id, mcp).map(c => c.id)).toEqual(["travel.cancel"]);
  expect(host.getBotGrant(bot.id, mcp)?.capabilities["travel.search"]).toBe(true);
});
