import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { launchVerificationServer } from "../../scripts/control-ai-bot.ts";
import { stageCatalog } from "../../scripts/release/connector-catalog.ts";
import { profile, sha256, verifyCatalog } from "./format.ts";
import { enterpriseSource } from "./host.ts";
import { ManagedApps } from "./managed-apps.ts";

const origin = "https://orders.example.invalid";
const web = "enterprise:orders-web";
const mcp = "enterprise:orders-mcp";
const bot = { id: "bot-1", profile: "profile-1", name: "Example" };
const lookup = { key: mcp, tool: "lookup", input: { id: 42 } };
const version = "0.3.0";

function publish(root: string) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const keyId = "enterprise-test";
  const config = join(root, "source.json");
  const output = join(root, "dist");
  writeFileSync(config, JSON.stringify({ base: "./dist/", keyId, publicKey: publicKey.export({ format: "pem", type: "spki" }) }));
  const { entries: [legacy] } = stageCatalog({ key: privateKey, keyId, output, source: "enterprise", packages: [{
    changes: "Initial", files: {
      "manifest.json": { id: "welink", version, minHost: "0.2.4", source: "enterprise", platform: "win32-x64",
        api: 1, entry: "connector.json", ...profile("welink") },
      "connector.json": { service: "welink", transport: "native" }, "adapter.js": "(_, input) => input",
    },
  }] });
  const signature = (data: Buffer) => sign(null, data, privateKey).toString("base64");
  const signed = (data: object) => {
    const body = JSON.stringify(data);
    return JSON.stringify({ body, signature: signature(Buffer.from(body)) });
  };
  const links = [
    { id: "orders-web", type: "web", config: { url: origin + "/orders", query: "#list", account: "#account",
      fields: { title: "#title" }, submit: "#submit", success: "#receipt" } },
    { id: "orders-mcp", type: "mcp", config: { url: origin + "/mcp", tools: [{ name: "lookup", description: "Find order" }] } },
  ];
  const entries = links.map(link => {
    const data = gzipSync(JSON.stringify({ ...link, version }));
    mkdirSync(join(output, link.id));
    writeFileSync(join(output, link.id, link.id + "-" + version + ".aibot"), data);
    return { id: link.id, version, minHost: version, changes: "Initial", format: "dynamic", bytes: data.length,
      sha256: sha256(data), signature: signature(data) };
  });
  const header = { schema: 3, sequence: 1, source: "enterprise", keyId, issuedAt: Date.now(), expiresAt: Date.now() + 600000 };
  const catalog = signed({ ...header, revoked: [], entries: [...entries, { id: "welink", version, minHost: "0.2.4",
    changes: "Initial", format: "legacy", bytes: legacy.bytes, sha256: legacy.sha256, signature: legacy.signature }] });
  writeFileSync(join(output, "connectors-v3.json"), catalog);
  writeFileSync(join(output, "applications.json"), signed({ ...header, catalogSha256: sha256(Buffer.from(catalog)), apps: [
    { id: "welink", name: "WeLink", description: "", category: "office", connectors: [{ id: "welink", type: "cli" }] },
    { id: "orders", name: "Orders", description: "Fixture", category: "office", connectors: links.map(({ id, type }) => ({ id, type })) },
  ] }));
  return { config, output, pem: publicKey.export({ format: "pem", type: "spki" }).toString() };
}

interface Source {
  key: string;
  digest: string;
  connected: boolean;
  pending?: { token: string; summary: string };
}
interface List { apps: { id: string; sources: Source[] }[]; offline?: boolean }

it("serves signed dynamic apps alongside existing packages in an isolated owner process", async () => {
  const root = mkdtempSync(join(tmpdir(), "managed-host-"));
  const { output, pem } = publish(root);
  const server = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, undefined,
    [], undefined, undefined, undefined, { directory: output, publicKey: pem });
  onTestFinished(async () => { await server.close(); rmSync(root, { recursive: true, force: true }); });
  const origin = server.info.url;
  async function request(body?: object, path = "managed-apps") {
    const response = await fetch(origin + "/api/" + path, { method: body ? "POST" : "GET",
      headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
    expect(response.status).toBe(200);
    return response.json() as Promise<List & { token?: string; packages?: unknown }>;
  }
  expect((await request()).apps).toEqual([]);
  expect((await request({ action: "refresh" })).apps.map(app => app.id)).toEqual(["enterprise:orders"]);
  const plan = await request({ action: "prepare", key: web });
  expect(plan.token).toBeTruthy();
  await request({ action: "install", key: web, token: plan.token });
  const installed = (await request()).apps[0].sources[0];
  expect(installed).toMatchObject({ key: web, connected: false, enabled: true });
  await request({ action: "uninstall", key: web, digest: installed.digest });
  expect((await request(undefined, "connector-packages")).packages).toEqual({});
}, 90000);

async function fixture() {
  const root = mkdtempSync(join(tmpdir(), "managed-apps-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  const { config, output } = publish(root);
  vi.stubEnv("AI_BOT_DESKTOP_PARENT", undefined);
  vi.stubEnv("AI_BOT_PUBLIC_CONNECTOR_SOURCE", undefined);
  vi.stubEnv("AI_BOT_ENTERPRISE_CONNECTOR_CONFIG", config);
  vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", origin);
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const bots = [{ ...bot }];
  const open = () => new ManagedApps(root, version, () => bots);
  const apps = open();
  const url = new URL("http://127.0.0.1/api/managed-apps");
  async function route<T = unknown>(body?: object, expected = 200, headers = {}): Promise<T> {
    const req = new IncomingMessage(new Socket());
    Object.defineProperty(req.socket, "remoteAddress", { value: "127.0.0.1" });
    req.headers = { host: url.host, "content-type": "application/json", ...headers };
    const res = new ServerResponse(req);
    let code = 0;
    let data: unknown;
    await apps.route({ req, res, url, method: body ? "POST" : "GET", path: url.pathname, auth: { kind: "loopback", scopes: ["admin"] },
      readBody: async () => body, json: (_, status, value) => { code = status; data = value; } });
    expect(code, JSON.stringify(data)).toBe(expected);
    expect(res.getHeader("cache-control")).toBe("no-store");
    return data as T;
  }
  const initial = await route<List>({ action: "refresh" });
  expect(initial.offline).toBe(false);
  const current = async (key: string) => (await route<List>()).apps.flatMap(app => app.sources).find(source => source.key === key)!;
  const install = async (key: string) => {
    const { token } = await route<{ token: string }>({ key, action: "prepare" });
    await route({ key, action: "install", token });
    await route({ key, action: "install", token }, 409);
    return (await current(key)).digest;
  };
  const abort = new AbortController();
  onTestFinished(() => abort.abort());
  const turn = { bot: bots[0], valid: () => !abort.signal.aborted, signal: abort.signal, notify: vi.fn(), takeover: vi.fn(),
    browser: vi.fn(async () => ({ target: { key: bot.profile, session: "test" }, browser: { agentRpc: vi.fn() } })) };
  return { initial, current, open, apps, install, turn, abort, route, fetch, output };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("keeps the signed legacy package separate from two methods of one app and scopes grants to the browser profile", async () => {
  const { initial, apps, install, turn, route, open, output, fetch, current } = await fixture();
  expect(initial.apps.map(a => a.id)).toEqual(["enterprise:orders"]);
  expect(initial.apps[0].sources.map(s => s.key)).toEqual([web, mcp]);
  await route({ action: "prepare", key: "enterprise:welink" }, 409);
  await route(undefined, 403, { "x-ai-bot-companion": "1" });
  await route({ action: "refresh" }, 403, { "x-forwarded-for": "127.0.0.1" });
  const digest = await install(web);
  await install(mcp);
  expect(await apps.invoke({}, turn)).toEqual([]);
  const authorize = { key: web, digest, action: "authorize", bot: bot.id };
  await route(authorize, 409);
  await route({ ...authorize, account: "Ada" });
  expect(await open().invoke({}, turn)).toMatchObject([{ key: web, tools: ["status", "query"] }]);
  await expect(apps.invoke({ key: web, tool: "fill", input: { values: { title: "Example" } } }, turn)).rejects.toThrow();
  await route({ ...authorize, account: "Ada", write: true });
  expect(await apps.invoke({}, turn)).toMatchObject([{ key: web, fields: ["title"], tools: ["status", "query", "fill", "submit"] }]);
  expect(await apps.invoke({}, { ...turn, bot: { ...bot, id: "other" } })).toEqual([]);
  turn.bot.profile = "changed";
  expect((await current(web)).connected).toBe(false);
  expect(await apps.invoke({}, turn)).toEqual([]);
  turn.bot.profile = bot.profile;
  expect((await current(web)).connected).toBe(true);
  vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", "https://other.invalid");
  expect(await apps.invoke({}, turn)).toEqual([]);
  expect(turn.browser).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  const legacy = verifyCatalog(JSON.parse(readFileSync(join(output, "connectors.json"), "utf8")), enterpriseSource(version)!);
  expect(legacy.entries.map(item => item.manifest.id)).toEqual(["welink"]);
});

it("runs a discovered read only after one owner answer, refusing expired, replaced or cancelled approvals", async () => {
  const { apps, install, current, turn, abort, route, fetch } = await fixture();
  const key = mcp;
  const digest = await install(key);
  const grant = { action: "authorize", key, digest, bot: bot.id };
  await route(grant);
  fetch.mockImplementation(async (target, options) => {
    if (target !== origin + "/mcp" || options?.credentials !== "omit") throw new Error("Unexpected destination");
    const { method, id } = JSON.parse(String(options.body));
    if (method === "notifications/initialized") return new Response(null, { status: 202 });
    const result = method === "initialize" ? { protocolVersion: "2025-06-18" }
      : method === "tools/list" ? { tools: [{ name: "lookup", annotations: { readOnlyHint: true } }] }
      : { content: [{ type: "text", text: "Order 42" }] };
    return Response.json({ jsonrpc: "2.0", id, result });
  });
  const pending = async () => {
    const attempt = apps.invoke(lookup, turn);
    const check = expect(attempt).rejects.toThrow();
    const { token } = (await current(key)).pending!;
    return { check, answer: { key, token, action: "answer", approve: true } };
  };
  await route({ action: "prepare", key, batch: true, digest, reauthorize: true }, 409);
  const cancelled = await pending();
  expect(await route({ action: "prepare", key }, 409)).toMatchObject({ problem: "inUse" });
  expect(await route({ action: "install", key, token: "stale" }, 409)).toMatchObject({ problem: "inUse" });
  await route({ ...cancelled.answer, approve: false });
  await cancelled.check;
  const replaced = await pending();
  await route(grant);
  await replaced.check;
  await route(replaced.answer, 409);
  const result = apps.invoke(lookup, turn);
  const { token, summary } = (await current(key)).pending!;
  expect(JSON.parse(summary)).toMatchObject({ key, tool: "lookup", input: { id: 42 }, url: origin + "/mcp" });
  await route({ key, action: "answer", token: cancelled.answer.token, approve: true }, 409);
  expect(fetch).not.toHaveBeenCalled();
  const answer = { key, action: "answer", token, approve: true };
  await route(answer);
  expect(await result).toBe("Order 42");
  await route(answer, 409);
  const expired = await pending();
  abort.abort();
  await expired.check;
  await route(expired.answer, 409);
  await expect(apps.invoke(lookup, turn)).rejects.toThrow();
  expect(fetch.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).method))
    .toEqual(["initialize", "notifications/initialized", "tools/list", "tools/call"]);
  await route({ action: "disable", key, digest });
  expect((await current(key)).connected).toBe(false);
  await route({ action: "enable", key, digest });
  expect((await current(key)).connected).toBe(true);
  await route({ action: "disconnect", key, digest });
  expect((await current(key)).connected).toBe(false);
});
