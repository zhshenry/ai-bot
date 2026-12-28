// A finished sign-in step changes what an engine reports: the next engine list probes its CLI again.
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { localConnectorGuard } from "../desktop-apps/connector.ts";
import { createNativeCliApps } from "../native-cli-apps.ts";
import { PiAgentDriver } from "../drivers/pi-agent.ts";

import { instanceConfigs, type AppConfig } from "../config.ts";
import type { ProviderAuthenticationStart, ProviderAuthenticationStatus } from "../contracts.ts";
import { ENGINE_LIST_REUSE_MS, ProviderRegistry } from "../harness/registry.ts";
import { json, readBody } from "../harness/http.ts";
import { ProviderAuthSessions } from "../provider-auth-sessions.ts";
import type { RequestAuth } from "../request-auth.ts";
import { makeFakeDriver } from "../testing/fake-driver.ts";
import { createInstanceRoutes, type InstanceRouteDeps } from "./instances.ts";
import { dispatchRoutes } from "./table.ts";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
});

it("checks only native Codex status on the local owner's computer", async () => {
  const request = (base: string, headers = {}) => fetch(base + "/api/instances/codex/native-status", {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}",
  });
  const { base } = await serve();
  expect((await request(base)).status).toBe(409);
  expect((await request(base, { "x-forwarded-for": "192.0.2.10" })).status).toBe(403);
  expect((await request((await serve({ hostedModels: true })).base)).status).toBe(403);
  expect((await request((await serve({}, { kind: "loopback", scopes: ["client"], trust: "service" })).base)).status).toBe(403);
});

it("limits status plugin setup to local owners, connected native instances and fixed actions", async () => {
  const route = "/api/instances/codex-desktop/status-plugin";
  const request = (base: string, body: object, headers = {}) => fetch(base + route, {
    method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  });
  const { base } = await serve();
  expect((await fetch(base + route)).status).toBe(409);
  expect((await request(base, { action: "install", marketplacePath: "other" })).status).toBe(400);
  expect((await request(base, { action: "trust" })).status).toBe(400);
  expect((await request(base, { action: "install" }, { "x-forwarded-for": "192.0.2.10" })).status).toBe(403);
  expect((await request((await serve({ hostedModels: true })).base, { action: "remove" })).status).toBe(403);
  expect((await request((await serve({}, { kind: "loopback", scopes: ["client"], trust: "service" })).base, { action: "install" })).status).toBe(403);
});

describe("Pi model connections", () => {
  async function connections(cfg: AppConfig = {}) {
    const registry = new ProviderRegistry([PiAgentDriver]);
    await registry.load(instanceConfigs(cfg));
    const fx = await serve({ cfg, registry, store: { bots: [], tasks: () => [], patchBot: () => null },
      persistProviderInstance: async (_id, instances) => { cfg.instances = instances;await registry.load(instanceConfigs(cfg)); },
      describeInstances: () => registry.describe() });
    const save = async (body: unknown) => {
      const res = await fetch(`${fx.base}/api/instances/pi-agent`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      return { status: res.status, body: await res.json() };
    };
    return { ...fx, save, cfg };
  }

  async function catalog(handler: RequestListener) {
    const server = createServer(handler);servers.push(server);
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  it("reads unsaved model IDs without saving or exposing the supplied credential", async () => {
    const requests: string[] = [];
    const origin = await catalog((req, res) => { requests.push(`${req.url}|${req.headers.authorization}`);res.setHeader("content-type", "application/json");res.end(JSON.stringify({ data: [{ id: "chat-a" }, { id: "chat-a" }, { id: "text-embedding-3-small" }, { id: "chat-b" }] })); });
    const { call, cfg } = await connections();
    const result = await call("POST", "/api/instances/pi-agent/models", { url: `${origin}/v1`, key: "fixture-discovery-secret" });
    expect(result).toEqual({ models: ["chat-a", "chat-b"] });expect(requests).toEqual(["/v1/models|Bearer fixture-discovery-secret"]);
    expect(cfg.instances).toBeUndefined();expect(JSON.stringify(result)).not.toContain("fixture-discovery-secret");
  });

  it("uses a migrated connection's saved key and keeps its original ID when edited", async () => {
    const keys: Array<string | undefined> = [];
    const origin = await catalog((req, res) => { keys.push(req.headers.authorization);res.setHeader("content-type", "application/json");res.end('{"data":[{"id":"new-model"}]}'); });
    const { call, save, cfg } = await connections({ openaiCompat: { url: `${origin}/v1`, key: "fixture-inherited-key", model: "saved-model" } });
    expect(await call("POST", "/api/instances/pi-agent/models", { instanceId: "openaiCompat", url: `${origin}/v1` })).toEqual({ models: ["new-model"] });
    expect(keys).toEqual(["Bearer fixture-inherited-key"]);expect(cfg.instances).toBeUndefined();
    expect((await save({ instanceId: "openaiCompat", displayName: "Migrated", url: `${origin}/v1`, models: ["saved-model", "new-model"] })).status).toBe(200);
    expect(cfg.instances!.openaiCompat).toMatchObject({ driver: "pi-agent", config: { models: ["saved-model", "new-model"] } });
    expect(JSON.stringify(cfg.instances)).not.toContain("fixture-inherited-key");
    expect((await call("GET", "/api/instances")).instances.find((instance: { instanceId: string }) => instance.instanceId === "openaiCompat").modelConnection.hasKey).toBe(true);
  });

  it("never sends a saved key to a changed address or follows a model-list redirect", async () => {
    let leaked = 0;
    const destination = await catalog((_req, res) => { leaked++;res.end('{"data":[{"id":"leak"}]}'); });
    const origin = await catalog((_req, res) => { res.writeHead(302, { location: `${destination}/models` });res.end(); });
    const { base, save } = await connections();
    await save({ displayName: "Fixture", url: origin, models: ["saved"], key: "fixture-secret" });
    const read = (url: string) => fetch(`${base}/api/instances/pi-agent/models`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ instanceId: "pi-agent", url }) });
    expect((await read(destination)).status).toBe(400);
    const redirect = await read(origin);expect(redirect.status).toBe(400);
    expect(await redirect.json()).toMatchObject({ errorKey: "serverError.model.discoveryFailed" });expect(leaked).toBe(0);
  });

  it("saves independent model budgets and clears a model back to automatic 128K", async () => {
    const { save, call, cfg } = await connections();
    const body = { displayName: "Budgets", url: "http://127.0.0.1:54321/v1", models: ["model-a", "model-b"], contextBudgets: { "model-a": 64_000, "model-b": 256_000 } };
    expect((await save(body)).status).toBe(200);
    let connection = (await call("GET", "/api/instances")).instances.find((item: { instanceId: string }) => item.instanceId === "pi-agent");
    expect(connection.models.options.map((item: { contextWindow: number }) => item.contextWindow)).toEqual([64_000, 256_000]);
    expect(connection.modelConnection.contextBudgets).toEqual(body.contextBudgets);
    expect((await save({ ...body, instanceId: "pi-agent", contextBudgets: { "model-b": 256_000 } })).status).toBe(200);
    connection = (await call("GET", "/api/instances")).instances.find((item: { instanceId: string }) => item.instanceId === "pi-agent");
    expect(connection.models.options.map((item: { contextWindow: number }) => item.contextWindow)).toEqual([128_000, 256_000]);
    expect((cfg.instances!["pi-agent"].config as { contextBudgets: object }).contextBudgets).toEqual({ "model-b": 256_000 });
  });

  it.each([null, [], { "model-a": 0 }, { "model-a": -1 }, { "model-a": "64000" }, { "model-a": 1.5 }, { "model-a": Number.MAX_SAFE_INTEGER + 1 }])("rejects an invalid budget map without saving: %j", async (contextBudgets) => {
    const { save, cfg } = await connections();
    expect((await save({ displayName: "Budgets", url: "http://127.0.0.1:54321/v1", models: ["model-a"], contextBudgets })).status).toBe(400);
    expect(cfg.instances).toBeUndefined();
  });

  it("permits budget-only saves during a running task while retaining other connection protections", async () => {
    const config = PiAgentDriver.decodeConfig({ url: "http://127.0.0.1:54321/v1", models: ["model-a"] });
    const cfg: AppConfig = { instances: { "pi-agent": { driver: "pi-agent", displayName: "Budgets", config } } };
    const registry = new ProviderRegistry([PiAgentDriver]);await registry.load(instanceConfigs(cfg));
    const live = registry.get("pi-agent")!, saved: unknown[] = [];
    const { call, base } = await serve({ cfg, registry,
      store: { bots: [{ id: "busy", busy: true, modelSelection: { instanceId: "pi-agent", model: "model-a" } }], tasks: () => [], patchBot: () => null } as unknown as InstanceRouteDeps["store"],
      persistProviderInstance: async (_id, instances, options) => { saved.push(options);cfg.instances = instances;live.updateModelContextBudgets!((instances["pi-agent"].config as { contextBudgets: Record<string, number> }).contextBudgets); },
    });
    const body = { instanceId: "pi-agent", displayName: "Budgets", url: config.url, models: ["model-a"], contextBudgets: { "model-a": 64_000 } };
    await call("POST", "/api/instances/pi-agent", body);
    expect(saved).toEqual([{ contextBudgetsOnly: true }]);expect(registry.get("pi-agent")).toBe(live);
    expect(live.models.options[0].contextWindow).toBe(64_000);
    const refused = await fetch(`${base}/api/instances/pi-agent`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, models: ["model-b"] }) });
    expect(refused.status).toBe(409);expect(saved).toHaveLength(1);
    await registry.dispose("pi-agent");
  });

  it("reads Anthropic models with the correct path and credential header", async () => {
    const received: unknown[] = [];
    const origin = await catalog((req, res) => { received.push([req.url, req.headers["x-api-key"], req.headers["anthropic-version"], req.headers.authorization]);res.setHeader("content-type", "application/json");res.end('{"data":[{"id":"claude-fixture"}]}'); });
    const { call } = await connections();
    expect(await call("POST", "/api/instances/pi-agent/models", { url: origin, key: "fixture-anthropic", protocol: "anthropic-messages" })).toEqual({ models: ["claude-fixture"] });
    expect(received).toEqual([["/v1/models", "fixture-anthropic", "2023-06-01", undefined]]);
  });

  it("keeps a manual list after an empty or malformed discovery response", async () => {
    const origin = await catalog((_req, res) => { res.setHeader("content-type", "application/json");res.end('{"data":[]}'); });
    const { base, save, cfg } = await connections();
    await save({ displayName: "Fixture", url: origin, models: ["manual-model"] });
    const response = await fetch(`${base}/api/instances/pi-agent/models`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ instanceId: "pi-agent", url: origin }) });
    expect(response.status).toBe(400);expect(await response.json()).toMatchObject({ errorKey: "serverError.model.discoveryEmpty" });
    expect(cfg.instances!["pi-agent"].config).toMatchObject({ models: ["manual-model"] });
  });

  it("lists configured API models and safe connection metadata without returning the saved key", async () => {
    const { save, call, cfg } = await connections();
    expect((await save({ displayName: "Fixture", url: "http://127.0.0.1:54321/v1", key: "fixture-pi-secret", models: ["model-a", "model-b"] })).status).toBe(200);
    expect((cfg.instances!["pi-agent"].config as { key: string }).key).toBe("fixture-pi-secret");
    const result = await call("GET", "/api/instances");
    expect(JSON.stringify(result)).not.toContain("fixture-pi-secret");
    expect(result.instances.find((instance: { instanceId: string }) => instance.instanceId === "pi-agent")).toMatchObject({
      driverKind: "pi-agent", models: { options: [{ id: "model-a" }, { id: "model-b" }] }, modelConnection: { hasKey: true } });
  });

  it("persists image input per model and enables undeclared models by default", async () => {
    const { save, call, cfg } = await connections();
    const body = { displayName: "Images", url: "http://127.0.0.1:54321/v1", models: ["vision", "text", "new-model"], imageInput: { vision: "supported", text: "unsupported" } };
    expect((await save(body)).status).toBe(200);
    expect(cfg.instances!["pi-agent"].config).toMatchObject({ imageInput: body.imageInput });
    const instance = (await call("GET", "/api/instances")).instances.find((row: { instanceId: string }) => row.instanceId === "pi-agent");
    expect(instance.models.options).toMatchObject([{ id: "vision", imageInput: "supported" }, { id: "text", imageInput: "unsupported" }, { id: "new-model", imageInput: "supported" }]);
    expect(instance.modelConnection.imageInput).toEqual(body.imageInput);
    expect((await save({ ...body, instanceId: "pi-agent", imageInput: { vision: "maybe" } })).status).toBe(400);
    expect((await save({ ...body, instanceId: "pi-agent", models: ["text"], imageInput: body.imageInput })).status).toBe(200);
    expect(cfg.instances!["pi-agent"].config).toMatchObject({ models: ["text"], imageInput: { text: "unsupported" } });
  });

  it.each([{ url: "http://127.0.0.1:54322/v1" }, { protocol: "anthropic-messages" }])("clears inherited image input declarations when a connection target changes: %j", async (changed) => {
    const { save, cfg } = await connections();
    const body = { displayName: "Images", url: "http://127.0.0.1:54321/v1", models: ["vision"], imageInput: { vision: "supported" } };
    await save(body);
    expect((await save({ instanceId: "pi-agent", displayName: body.displayName, url: body.url, models: body.models, ...changed })).status).toBe(200);
    expect(cfg.instances!["pi-agent"].config).not.toHaveProperty("imageInput");
  });

  it.each([null, false, [], { vision: 7 }, { vision: "maybe" }])("rejects an invalid image input declaration: %j", async (imageInput) => {
    const { save, cfg } = await connections();
    expect((await save({ displayName: "Images", url: "http://127.0.0.1:54321/v1", models: ["vision"], imageInput })).status).toBe(400);
    expect(cfg.instances).toBeUndefined();
  });

  it("preserves a blank edit's saved key and refuses to forward it to a changed address", async () => {
    const { save, cfg } = await connections(), body = { instanceId: "pi-agent", displayName: "Fixture", url: "http://127.0.0.1:54321/v1", key: "fixture-pi-secret", models: ["model-a"], contextWindow: 64000, maxTokens: 8192 };
    await save(body);
    const { key: _key, contextWindow: _contextWindow, maxTokens: _maxTokens, ...edit } = body;
    expect((await save({ ...edit, displayName: "Renamed" })).status).toBe(200);
    expect((cfg.instances!["pi-agent"].config as { key: string }).key).toBe("fixture-pi-secret");
    expect(cfg.instances!["pi-agent"].config).toMatchObject({ contextWindow: 64000, maxTokens: 8192 });
    expect((await save({ ...edit, url: "http://127.0.0.1:54322/v1" })).status).toBe(400);
    expect((cfg.instances!["pi-agent"].config as { url: string }).url).toBe(edit.url);
    expect((await save({ ...edit, url: "http://127.0.0.1:54322/v1", key: "new-fixture-key" })).status).toBe(200);
  });

  it.each([{ instanceId: "__proto__" }, { key: {} }, { models: [""] }, { protocol: "unknown" }, { url: "https://name:password@example.test/v1" }])("rejects invalid connection data without persisting it: %j", async (bad) => {
    const { save, cfg } = await connections();
    expect((await save({ displayName: "Fixture", url: "http://127.0.0.1:54321/v1", models: ["model-a"], ...bad })).status).toBe(400);
    expect(cfg.instances).toBeUndefined();
  });
});

async function serve(extra: Partial<InstanceRouteDeps> = {}, auth: RequestAuth = { kind: "loopback", scopes: ["admin"] }) {
  const fake = makeFakeDriver();
  const registry = new ProviderRegistry([fake.driver]);
  await registry.load({ a: { driver: "fake" } });
  const sign = {
    start: { phase: "waiting", flowId: "flow-1", authorizationUrl: "https://example.test/sign-in", expiresAt: null } as ProviderAuthenticationStart,
    status: { phase: "waiting", flowId: "flow-1", authorizationUrl: null, expiresAt: null } as ProviderAuthenticationStatus,
  };
  Object.assign(registry.get("a")!, {
    startAuthentication: async () => ({ ...sign.start }),
    getAuthentication: async () => ({ ...sign.status }),
    completeAuthentication: async () => {},
    cancelAuthentication: async () => {},
    signOut: async () => {},
  });
  const deps = {
    store: { bots: [], tasks: () => [] },
    cfg: { instances: { a: { driver: "fake" } } } as unknown as AppConfig,
    registry,
    sessions: { isLive: () => true },
    providerAuthSessions: new ProviderAuthSessions(),
    hostedModels: false,
    providerConfigBusy: { get: () => false, set: () => {} },
    providerInstancesChanging: new Set<string>(),
    describeInstances: () => registry.describe({ reuse: { ms: ENGINE_LIST_REUSE_MS, changed: () => {} } }),
    threadBusy: () => false,
    botForThread: () => null,
    activeGroupTurnForBot: () => null,
    ...extra,
  } as unknown as InstanceRouteDeps;
  const routes = [createInstanceRoutes(deps)];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const handled = await dispatchRoutes(routes, {
      req, res, url, path: url.pathname, method: req.method ?? "GET",
      auth, json, readBody,
    });
    if (!handled) json(res, 404, { from: "inline routes" });
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${base}${path}`, {
      method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    expect(response.status, `${method} ${path}`).toBe(200);
    return response.json() as Promise<any>;
  };
  const probesAfterList = async () => {
    await call("GET", "/api/instances");
    return fake.probes.length;
  };
  return { sign, call, probesAfterList, base, fake, registry };
}

describe("explicit CLI application connections", () => {
  async function cliConnection(unavailable = false, auth?: RequestAuth) {
    const cfg = { instances: { claude: { driver: "claudeAgent", config: { cli: "fixture-cli" } } } } as AppConfig;
    const fake = makeFakeDriver({ kind: "claudeAgent", answer: unavailable ? { state: "unavailable", reason: "Fixture CLI missing" } : { state: "available", version: "fixture-1" } });
    const registry = new ProviderRegistry([fake.driver], { configuredApps: () => cfg.instances! });
    await registry.load(cfg.instances!);
    Object.assign(registry.get("claude")!, { nativeConfig: () => ({ directory: "fixture-config", directoryExists: true, state: "detected" }) });
    let writes = 0;
    const { base } = await serve({ cfg, registry, describeInstances: () => registry.describe(), persistProviderInstance: async (_id, instances) => { writes++;cfg.instances = instances; } }, auth);
    const patch = (body: unknown) => fetch(`${base}/api/instances/claude`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { cfg, patch, base, registry, driver: fake.driver, writes: () => writes };
  }

  it("persists only available models on connected native Codex and allows returning to CLI defaults", async () => {
    const cfg = { instances: { codex: { driver: "codex", config: { cli: "fixture-cli" } } } } as AppConfig;
    const fake = makeFakeDriver({ kind: "codex", answer: { state: "available", version: "fixture-1" } });
    const registry = new ProviderRegistry([fake.driver], { configuredApps: () => cfg.instances! });
    await registry.load(cfg.instances!);
    Object.assign(registry.get("codex")!, { nativeConfig: () => ({ directory: "fixture-config", directoryExists: true, state: "detected" }) });
    const { base } = await serve({ cfg, registry, describeInstances: () => registry.describe(),
      persistProviderInstance: async (_id, instances) => { cfg.instances = instances; } });
    const patch = (body: unknown) => fetch(`${base}/api/instances/codex`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await patch({ cliTaskModel: "codex-1" })).status).toBe(409);
    expect((await patch({ cliConnected: true })).status).toBe(200);
    expect((await patch({ cliTaskModel: "unknown" })).status).toBe(400);
    expect((await patch({ cliTaskModel: "codex-1", cli: "other" })).status).toBe(400);
    expect(cfg.instances!.codex.cliTaskModel).toBeUndefined();
    expect((await patch({ cliTaskModel: "codex-1" })).status).toBe(200);
    expect(cfg.instances!.codex.cliTaskModel).toBe("codex-1");
    expect(await registry.describe()).toEqual(expect.arrayContaining([expect.objectContaining({ nativeConfig: expect.objectContaining({ taskModel: "codex-1" }) })]));
    cfg.instances!.codex.environment = { OPENAI_API_KEY: "fixture-changed" };
    const codex = (await registry.describe()).find(item => item.instanceId === "codex")!;
    const changed = "nativeConfig" in codex ? codex.nativeConfig : undefined;
    expect(changed?.taskModelNeedsReview).toBe(true);
    expect(changed?.taskModel).toBeUndefined();
    expect(cfg.instances!.codex.cliTaskModel).toBe("codex-1");
    expect((await patch({ cliTaskModel: null })).status).toBe(200);
    expect(cfg.instances!.codex.cliTaskModel).toBeUndefined();
  });

  it("saves explicit connections and exposes the saved flag without replacing CLI settings", async () => {
    const { cfg, patch, writes } = await cliConnection();
    expect(cfg.instances!.claude.cliConnected).toBeUndefined();
    const connected = await patch({ cliConnected: true });
    expect(connected.status).toBe(200);
    const described = await connected.json() as { instances: Array<{ instanceId: string; cliConnected?: boolean }> };
    expect(described.instances.find((instance) => instance.instanceId === "claude")?.cliConnected).toBe(true);
    expect(cfg.instances!.claude).toMatchObject({ cliConnected: true, config: { cli: "fixture-cli" } });
    expect((await patch({ cliConnected: false })).status).toBe(200);
    expect(cfg.instances!.claude.cliConnected).toBe(false);expect(writes()).toBe(2);
  });

  it("revokes pending approvals on reconnect even when the CLI and account stay the same", async () => {
    const { patch, cfg, driver } = await cliConnection();
    const apps = createNativeCliApps(() => cfg.instances!, () => driver);
    expect((await patch({ cliConnected: true })).status).toBe(200);
    const original = apps.captureSource!("claude")!, desktop = localConnectorGuard("claude-desktop", "session");
    expect(original()).toBe(true);
    expect((await patch({ cliConnected: false })).status).toBe(200);
    expect((await patch({ cliConnected: true })).status).toBe(200);
    expect(original()).toBe(false);
    expect(apps.captureSource!("claude")!()).toBe(true);
    expect(desktop()).toBe(true);
  });

  it("refuses an unavailable CLI without recording a connection", async () => {
    const { cfg, patch, writes } = await cliConnection(true);
    expect((await patch({ cliConnected: true })).status).toBe(409);
    expect(cfg.instances!.claude.cliConnected).toBeUndefined();expect(writes()).toBe(0);
    expect((await patch({ cliConnected: false })).status).toBe(200);
  });

  it("does not allow service-trust callers to connect local applications", async () => {
    const { patch, writes } = await cliConnection(false, { kind: "loopback", scopes: ["admin"], trust: "service" });
    expect((await patch({ cliConnected: true })).status).toBe(403);expect(writes()).toBe(0);
  });

  it("does not connect an endpoint masquerading as a native CLI", async () => {
    const { cfg, patch, writes } = await cliConnection();
    cfg.instances!.claude.config = { endpoint: { url: "https://fixture.invalid" } };
    expect((await patch({ cliConnected: true })).status).toBe(400);expect(writes()).toBe(0);
  });

  it("requires a separate connection action after changing executable settings", async () => {
    const { cfg, patch, writes } = await cliConnection();
    expect((await patch({ cliConnected: true, cli: "other-fixture" })).status).toBe(400);
    expect(writes()).toBe(0);
    cfg.instances!.claude.cliConnected = true;
    expect((await patch({ cli: "other-fixture" })).status).toBe(200);
    expect(cfg.instances!.claude.cliConnected).toBe(false);
    expect(cfg.instances!.claude.config).toMatchObject({ cli: "other-fixture" });
  });

  it("connects and disconnects CLI and Desktop independently and rejects a path from the other source", async () => {
    const { cfg, patch, base, registry } = await cliConnection();
    const desktop = "C:/Roaming/Claude/claude-code/2.1.197/claude.exe";
    cfg.instances!["claude-desktop"] = { driver: "claudeAgent", config: { cli: desktop } };
    await registry.load(cfg.instances!);
    for (const id of ["claude", "claude-desktop"]) Object.assign(registry.get(id)!, { nativeConfig: () => ({ directory: "fixture-config", directoryExists: true, state: "detected" }) });
    const desktopPatch = (body: unknown) => fetch(`${base}/api/instances/claude-desktop`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await patch({ cliConnected: true })).status).toBe(200);
    expect((await desktopPatch({ cliConnected: true })).status).toBe(200);
    expect(cfg.instances!.claude.cliConnected).toBe(true);
    expect(cfg.instances!["claude-desktop"].cliConnected).toBe(true);
    expect((await desktopPatch({ cliConnected: false })).status).toBe(200);
    expect(cfg.instances!.claude.cliConnected).toBe(true);
    expect(cfg.instances!["claude-desktop"].cliConnected).toBe(false);
    expect((await patch({ cli: desktop })).status).toBe(400);
    expect((await desktopPatch({ cli: "C:/Tools/claude.cmd" })).status).toBe(400);
    expect(cfg.instances!["claude-desktop"].config).toEqual({ cli: desktop });
  });
});

describe("engine sign-in routes", () => {
  it("probe the engine again after a sign-in that finished at once, a device sign-in, a pasted code or a sign-out", async () => {
    const { sign, call, probesAfterList } = await serve();
    expect(await probesAfterList()).toBe(1);
    expect(await probesAfterList()).toBe(1);

    // Still waiting: nothing changed yet.
    expect((await call("POST", "/api/instances/a/auth/start", {})).auth).toMatchObject({ phase: "waiting" });
    expect((await call("GET", "/api/instances/a/auth/status?flowId=flow-1")).auth).toMatchObject({ phase: "waiting" });
    expect(await probesAfterList()).toBe(1);

    sign.status.phase = "succeeded";
    expect((await call("GET", "/api/instances/a/auth/status?flowId=flow-1")).auth).toMatchObject({ phase: "succeeded" });
    expect(await probesAfterList()).toBe(2);

    sign.start.flowId = "flow-2";
    await call("POST", "/api/instances/a/auth/start", {});
    expect(await probesAfterList()).toBe(2);
    await call("POST", "/api/instances/a/auth/complete", { flowId: "flow-2", code: "pasted-code" });
    expect(await probesAfterList()).toBe(3);

    sign.start.phase = "succeeded";
    expect((await call("POST", "/api/instances/a/auth/start", {})).auth).toMatchObject({ phase: "succeeded" });
    expect(await probesAfterList()).toBe(4);

    await call("POST", "/api/instances/a/auth/sign-out", {});
    expect(await probesAfterList()).toBe(5);
  });
});

const phoneHeaders = { "x-ai-bot-companion": "1", "x-ai-bot-companion-device": "phone-1" };

describe("browser sign-in from a paired phone", () => {
  const start = (base: string, headers: Record<string, string> = {}) =>
    fetch(`${base}/api/instances/a/auth/start`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" });

  it("is refused with the instruction to use the computer, while a code sign-in and the desktop itself are not", async () => {
    const phone: RequestAuth = { kind: "loopback", scopes: ["admin", "client"], companionDevice: "phone-1" };
    const onPhone = await serve({}, phone);
    const desktop = await serve();
    const instance = (served: typeof onPhone) => served.registry.get("a") as { authenticationMethod?: string };

    instance(onPhone).authenticationMethod = "browser";
    const refused = await start(onPhone.base);
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: string }).error).toMatch(/happens in a browser on the computer/);

    instance(onPhone).authenticationMethod = "browser-pkce";
    const pkce = await start(onPhone.base);
    expect(pkce.status).toBe(403);
    const pkceError = ((await pkce.json()) as { error: string }).error;
    expect(pkceError).toMatch(/Continue with ChatGPT on the computer/);
    expect(pkceError).not.toMatch(/hosted-app approval/);

    // A Cloud's added ChatGPT account signs in by device code (no browser callback), from any browser.
    instance(onPhone).authenticationMethod = undefined;
    expect((await start(onPhone.base)).status).toBe(200);

    instance(onPhone).authenticationMethod = "code";
    expect((await start(onPhone.base)).status).toBe(200);

    instance(desktop).authenticationMethod = "browser";
    // The standalone companion has no desktop token: its phone is plain loopback carrying only the companion's mark.
    expect((await start(desktop.base, phoneHeaders)).status).toBe(403);
    expect((await start(desktop.base)).status).toBe(200);
  });
});

describe("whose sign-in it is", () => {
  it("gives a phone its own, so it never resumes or cancels the computer's", async () => {
    const { base } = await serve();
    const start = (headers: Record<string, string> = {}) =>
      fetch(`${base}/api/instances/a/auth/start`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: "{}" });
    const cancel = (headers: Record<string, string> = {}) =>
      fetch(`${base}/api/instances/a/auth/cancel`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify({ flowId: "flow-1" }) });

    expect((await start()).status).toBe(200);
    expect((await start(phoneHeaders)).status).toBe(409);
    expect((await cancel(phoneHeaders)).status).toBe(404);
    expect((await start()).status).toBe(200);
    expect((await cancel()).status).toBe(200);
  });
});

describe("the engine list", () => {
  it("answers again from the last status read, and reads every engine again when asked for fresh", async () => {
    const { call, probesAfterList, fake } = await serve();
    expect(await probesAfterList()).toBe(1);
    expect(await probesAfterList()).toBe(1);
    await call("GET", "/api/instances?fresh=1");
    expect(fake.probes).toHaveLength(2);
    expect(await probesAfterList()).toBe(2);
  });
});

describe("whether the server can start a bot", () => {
  it("counts the engines that are available and names none of them", async () => {
    const { call } = await serve({
      describeInstances: async () => [
        { instanceId: "claude", snapshot: { state: "available" } },
        { instanceId: "codex", snapshot: { state: "needs-login" } },
        { instanceId: "custom-1", snapshot: { state: "available" } },
        { instanceId: "broken" },
      ],
    });
    expect(await call("GET", "/api/health/engines")).toEqual({ app: "ai-bot", engines: 2 });
    const none = await serve({ describeInstances: async () => [{ instanceId: "codex", snapshot: { state: "unavailable" } }] });
    expect(await none.call("GET", "/api/health/engines")).toEqual({ app: "ai-bot", engines: 0 });
  });
});

describe("an engine's check", () => {
  it("goes through the server's tested-AI record, so the welcome's test also settles the new-bot default", async () => {
    const asked: string[] = [];
    const { call } = await serve({ checkInstance: async (instance) => { asked.push(instance.instanceId); return { ok: false, error: "no answer" }; } });
    expect(await call("POST", "/api/instances/a/check", {})).toEqual({ ok: false, error: "no answer" });
    expect(asked).toEqual(["a"]);
  });
});

describe("installing an engine's own build from Settings", () => {
  async function serveInstall(options: { useCli?: string; busy?: boolean }) {
    const persisted: Array<{ instanceId: string; instances: unknown }> = [];
    const deps = {
      store: { bots: [], tasks: () => [] },
      cfg: { instances: { opencode: { driver: "opencodeGo" } } } as unknown as AppConfig,
      registry: {
        installRuntime: async () => options.useCli ? { useCli: options.useCli } : true,
        get: () => null,
        forgetSnapshots: () => {},
        refreshModels: async () => true,
        cliTarget: () => null,
      },
      sessions: { isLive: () => true },
      providerAuthSessions: new ProviderAuthSessions(),
      hostedModels: false,
      providerConfigBusy: { get: () => options.busy === true, set: () => {} },
      providerInstancesChanging: new Set<string>(),
      describeInstances: async () => [],
      persistProviderInstance: async (instanceId: string, instances: unknown) => { persisted.push({ instanceId, instances }); },
      threadBusy: () => false,
      botForThread: () => null,
      activeGroupTurnForBot: () => null,
    } as unknown as InstanceRouteDeps;
    const routes = [createInstanceRoutes(deps)];
    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", "http://localhost");
      await dispatchRoutes(routes, { req, res, url, path: url.pathname, method: req.method ?? "GET", auth: { kind: "loopback", scopes: ["admin"] }, json, readBody });
    });
    servers.push(server);
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/instances/opencode/install`, {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}",
    });
    return { status: response.status, body: await response.json() as Record<string, unknown>, persisted };
  }

  it("points the engine at the app's own copy, as Set CLI would, and says so", async () => {
    const appCopy = "/data/tools/standalone/opencode/bin/opencode";
    const { status, body, persisted } = await serveInstall({ useCli: appCopy });
    expect(status).toBe(200);
    expect(body.usingAppCopy).toBe(true);
    expect(persisted).toEqual([{ instanceId: "opencode", instances: { opencode: { driver: "opencodeGo", config: { cli: appCopy } }, "pi-agent": { driver: "pi-agent", displayName: "Pi Agent" } } }]);
  });

  it("changes nothing while provider settings are being saved", async () => {
    const { body, persisted } = await serveInstall({ useCli: "/data/tools/standalone/opencode/bin/opencode", busy: true });
    expect(body.usingAppCopy).toBeUndefined();
    expect(persisted).toEqual([]);
  });

  it("changes nothing when the CLI already starts", async () => {
    const { body, persisted } = await serveInstall({});
    expect(body.usingAppCopy).toBeUndefined();
    expect(persisted).toEqual([]);
  });
});

describe("legacy forms after model-connection migration", () => {
  it("keeps legacy model-list writes in sync with Pi and refuses the retired reply-wait setting", async () => {
    const cfg: AppConfig = { instances: { "openai-compat-fixture": { driver: "openai-compat", config: { url: "http://127.0.0.1:54321/v1", key: "fixture-key", managedModels: ["saved-model"] } } } };
    const persisted: unknown[] = [];
    const { base, call } = await serve({ cfg, persistProviderInstance: async (_id, instances) => { persisted.push(instances);cfg.instances = instances; } });
    await call("PATCH", "/api/instances/openai-compat-fixture", { models: ["replacement"] });
    expect(cfg.instances!["openai-compat-fixture"]).toMatchObject({ driver: "pi-agent", config: { models: ["replacement"], managedModels: ["replacement"] } });
    const res = await fetch(base + "/api/instances/openai-compat-fixture", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ replyWaitMinutes: 20 }) });
    expect(res.status).toBe(400);expect(persisted).toHaveLength(1);
  });

  it("preserves reply-wait support for API engines outside this migration", async () => {
    const cfg: AppConfig = { instances: { openai: { driver: "openai-compat", config: { url: "http://127.0.0.1:54321/v1", key: "fixture-key" } } } };
    const { call } = await serve({ cfg, persistProviderInstance: async (_id, instances) => { cfg.instances = instances; } });
    await call("PATCH", "/api/instances/openai", { replyWaitMinutes: 20 });
    expect(cfg.instances!.openai.config).toMatchObject({ replyWaitMinutes: 20 });
    await call("PATCH", "/api/instances/openai", { replyWaitMinutes: null });
    expect(cfg.instances!.openai.config).not.toHaveProperty("replyWaitMinutes");
  });
});

describe("hiding a provider", () => {
  it("hides a built-in provider, lists it apart, refuses while a bot uses it, and unhides", async () => {
    const persisted: Array<Record<string, { driver: string; hidden?: boolean }>> = [];
    const cfg = { instances: { a: { driver: "fake" }, hermes: { driver: "fake", displayName: "Hermes" } } };
    const bots = [{ id: "pen", modelSelection: { instanceId: "a", model: "m" } }];
    const { call, base } = await serve({
      cfg: cfg as unknown as AppConfig,
      store: { bots, tasks: () => [] } as never,
      persistProviderInstance: async (_id: string, instances: typeof persisted[number]) => {
        persisted.push(structuredClone(instances));
        (cfg as { instances: unknown }).instances = instances;
      },
    });
    const status = async (id: string, body: unknown) => (await fetch(`${base}/api/instances/${id}`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    })).status;
    expect(await status("a", { hidden: true })).toBe(409);
    await call("PATCH", "/api/instances/hermes", { hidden: true });
    expect(persisted.at(-1)!.hermes).toMatchObject({ driver: "fake", hidden: true });
    expect((await call("GET", "/api/instances/hidden")).instances).toEqual([{ instanceId: "hermes", driverKind: "fake", displayName: "Hermes" }]);
    await call("PATCH", "/api/instances/hermes", { hidden: false });
    expect(persisted.at(-1)!.hermes).not.toHaveProperty("hidden");
    expect((await call("GET", "/api/instances/hidden")).instances).toEqual([]);
  });
});


describe("looking for Ollama", () => {
  it("answers what one address said, and refuses an address that is not one", async () => {
    const ollama = createServer((request, response) => {
      response.setHeader("content-type", "application/json");
      if (request.url === "/api/tags") return response.end(JSON.stringify({ models: [{ name: "qwen3:4b", size: 2_500_000_000, details: { parameter_size: "4.0B" } }] }));
      if (request.url === "/api/version") return response.end(JSON.stringify({ version: "0.12.6" }));
      response.statusCode = 404;
      response.end("{}");
    });
    servers.push(ollama);
    await new Promise<void>((ready) => ollama.listen(0, "127.0.0.1", ready));
    const address = `http://127.0.0.1:${(ollama.address() as AddressInfo).port}`;
    const { call, base } = await serve();
    expect(await call("GET", `/api/instances/ollama?url=${encodeURIComponent(`${address}/v1`)}`)).toEqual({
      status: { state: "ready", url: address, version: "0.12.6", models: [{ name: "qwen3:4b", bytes: 2_500_000_000, parameters: "4.0B" }] },
    });
    const refused = await fetch(`${base}/api/instances/ollama?url=${encodeURIComponent("ftp://127.0.0.1:11434")}`);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: "Enter an http or https address, such as http://127.0.0.1:11434." });
  });

  it("is only for the owner: a shared server's bot shell or a hosted workspace can't make this server ask an address", async () => {
    const shell = await serve({}, { kind: "loopback", scopes: ["admin"], trust: "service" });
    expect((await fetch(`${shell.base}/api/instances/ollama?url=${encodeURIComponent("http://127.0.0.1:9")}`)).status).toBe(403);
    const hosted = await serve({ hostedModels: true });
    expect((await fetch(`${hosted.base}/api/instances/ollama`)).status).toBe(403);
  });
});
