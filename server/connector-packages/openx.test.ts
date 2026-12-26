import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { buildConnector } from "../../scripts/release/connector-package.ts";
import { ConnectorHost, enterpriseSource } from "./host.ts";
import { activeConnector, switchConnector } from "./runtime.ts";
import { sha256, profile } from "./format.ts";
import { PublicConnectorStore } from "./store.ts";
import { AppHost } from "./app-host.ts";
import { readPair } from "./app-catalog.ts";
import { releaseUrl } from "./openx-url.ts";
import { readOpenX } from "./openx.ts";
import { CatalogRefresh } from "./catalog-refresh.ts";
import { builtInEnterprise, enterprisePreset } from "./source.ts";
import { enterpriseFetch } from "./download.ts";
import { listenForFetch } from "../testing/http-listen.ts";

const pages = "https://openx.huawei.com/fixture/";
const file = "https://file.openx.huawei.com/openx-file/file/";
const signal = new AbortController().signal;
const roots: string[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture(keyId = "fixture") {
  const dir = mkdtempSync(join(tmpdir(), "pages-test-"));
  roots.push(dir);
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const config = join(dir, "enterprise.json");
  writeFileSync(config, JSON.stringify({ mode: "openx", base: pages, keyId, publicKey: publicKey.export({ format: "pem", type: "spki" }) }));
  const source = { ...enterpriseSource("0.3.0", config)!, platform: "win32-x64", company: async () => true };
  const store = new PublicConnectorStore(dir, source, "codehub");
  const apps = new AppHost(dir, source);
  const signature = (data: Buffer) => sign(null, data, privateKey).toString("base64");
  function seal(data: object) {
    const body = JSON.stringify(data);
    return JSON.stringify({ body, signature: signature(Buffer.from(body)) });
  }
  const downloads = new Map<string, Buffer | string>();
  const calls: string[] = [];
  let response: ((data: Buffer) => Response) | undefined;
  vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
    calls.push(url.href);
    expect(init).toMatchObject({ credentials: "omit", redirect: "error", cache: "no-store" });
    expect(new Headers(init.headers).has("authorization")).toBe(false);
    expect(new Headers(init.headers).has("cookie")).toBe(false);
    if (url.href.includes("by_project_id")) return Response.json({ code: 401 });
    const bytes = downloads.get(url.href);
    if (bytes === undefined) {
      if (url.href.endsWith("/applications-v4.json") || url.href.endsWith("/connectors-v4.json")) {
        return new Response("Not Found", { status: 404 });
      }
      throw Error("Unexpected request");
    }
    if (Buffer.isBuffer(bytes) && response) return response(bytes);
    return new Response(new Uint8Array(Buffer.from(bytes)));
  });
  function publish(sequence = 1, change = "", version = "1.0.0") {
    const common = { source: "enterprise", keyId, sequence, issuedAt: Date.now() - 10000, expiresAt: Date.now() + (change === "expired" ? -1 : 60000) };
    const { item, bytes, path } = buildConnector({
      "manifest.json": { id: "codehub", version, minHost: "0.3.0", platform: "win32-x64", source: "enterprise",
        api: 1, entry: "connector.json", ...profile("codehub") },
      "connector.json": { service: "codehub", transport: "native" }, "adapter.js": "(_, input) => input",
    }, "Test", privateKey);
    if (change === "signature") item.signature = signature(Buffer.from("other"));
    const { manifest, ...fields } = item;
    const url = file + sequence + ".aibot";
    const entry = { id: manifest.id, version, format: "legacy", minHost: manifest.minHost, ...fields,
      url: change === "relative" ? undefined : url };
    if (change === "mixed") entry.bytes++;
    const pkg = gzipSync(JSON.stringify({ id: "demo", version, type: "mcp", config: {
      url: "https://example.invalid/mcp", tools: [{ name: "read", description: "Test" }],
    } }));
    const dynamic = { id: "demo", version, minHost: "0.3.0", format: "dynamic", changes: "Test",
      bytes: pkg.length, signature: signature(pkg), sha256: sha256(pkg), url: file + "demo.aibot" };
    const removed = change === "withdraw";
    const revoked = removed || change === "revoked" ? [item.sha256] : [];
    const entries = removed ? [dynamic] : [entry, dynamic];
    const catalog = seal({ schema: 3, ...common, entries, revoked });
    const directory = seal({ schema: 3, ...common, catalogSha256: sha256(Buffer.from(catalog)),
      apps: entries.map(({ id }) => ({ id, name: id, description: "", category: "company",
        connectors: [{ id, type: id === "demo" ? "mcp" : "cli" }] })) });
    downloads.set(pages + "connectors.json", seal({ ...common, entries: removed ? [] : [item], revoked }));
    downloads.set(pages + "connectors-v3.json", catalog);
    downloads.set(pages + "applications.json", directory);
    downloads.set(entry.url ?? pages + path, bytes);
    downloads.set(dynamic.url, pkg);
    return { catalog, apps: directory, url };
  }
  return { store, apps, publish, source, calls, dir, config, intercept: (fn: typeof response) => { response = fn; } };
}

it("delivers real response bytes through the enterprise dispatcher with Node fetch", async context => {
  const server = createServer((req, res) => {
    if (req.headers.authorization || req.headers.cookie) return res.writeHead(403).end();
    res.end("fixture");
  });
  await listenForFetch(server);
  context.onTestFinished(() => { server.closeAllConnections(); server.close(); });
  const address = server.address();
  if (!address || typeof address === "string") throw Error("No test port");
  const response = await enterpriseFetch("http://127.0.0.1:" + address.port, {
    credentials: "omit", redirect: "error", signal: AbortSignal.timeout(5000),
  });
  expect(await response.text()).toBe("fixture");
});

it("activates a compiled anchor only in the packaged desktop without a managed policy", () => {
  const desktop = { AI_BOT_DESKTOP_PARENT: "1", AI_BOT_STATIC_DIR: "ui" };
  const preset = { mode: "openx" as const, keyId: "fixture", publicKey: "fixture", base: pages, minimumSequence: 3 };
  expect(enterprisePreset(desktop, preset)).toBe(preset);
  expect(enterprisePreset({}, preset)).toBeUndefined();
  expect(enterprisePreset({ ...desktop, AI_BOT_ENTERPRISE_DISABLED: "1" }, preset)).toBeUndefined();
  expect(enterprisePreset({ ...desktop, AI_BOT_ENTERPRISE_CONNECTOR_CONFIG: "admin.json" }, preset)).toBeUndefined();
  if (builtInEnterprise) expect(builtInEnterprise.minimumSequence).toBeGreaterThan(0);
});

it("pins the production identity and refuses a different managed key on the packaged desktop", () => {
  const desktop = { AI_BOT_DESKTOP_PARENT: "1", AI_BOT_STATIC_DIR: "ui" };
  const preset = enterprisePreset(desktop);
  expect(preset).toMatchObject({ keyId: "enterprise-prod-v2", base: "https://openx.huawei.com/gitbook/project/8465/ai-bot/_book/production/", minimumSequence: 4 });
  const source = enterpriseSource("0.3.0-rc.6", "", preset)!;
  expect(source.key.asymmetricKeyType).toBe("ed25519");
  expect(createHash("sha256").update(source.key.export({ format: "der", type: "spki" })).digest("hex"))
    .toBe("6eea2b27d3183016c3997ae9d25bff98cee82814bf692fe18a0a6abc9ae4ecf6");
  const f = fixture();
  vi.stubEnv("AI_BOT_DESKTOP_PARENT", "1");
  try {
    expect(() => enterpriseSource("0.3.0-rc.6", f.config)).toThrow("Untrusted");
    writeFileSync(f.config, JSON.stringify({ ...JSON.parse(readFileSync(f.config, "utf8")), keyId: preset!.keyId }));
    expect(() => enterpriseSource("0.3.0-rc.6", f.config)).toThrow("Untrusted");
  } finally { vi.unstubAllEnvs(); }
});

it.each(["enterprise-prod-v1", "enterprise-v1", "other"])("rejects %s even with a valid test signature", async keyId => {
  const f = fixture(keyId);
  f.publish(5);
  const source = { ...f.source, keyId: builtInEnterprise.keyId };
  await expect(readOpenX(source, f.dir, signal)).rejects.toMatchObject({ problem: "signature" });
  expect(f.calls).toHaveLength(5);
});

it("rejects an unrelated signing key claiming the current production identity", async () => {
  const f = fixture(builtInEnterprise.keyId);
  f.publish(5);
  const source = enterpriseSource("0.3.0-rc.6", "", builtInEnterprise)!;
  await expect(readOpenX({ ...source, base: pages }, f.dir, signal)).rejects.toMatchObject({ problem: "signature" });
});

it("keeps retired receipts paused and accepts a fresh signed sequence 5 in a separate store", async () => {
  const old = fixture("enterprise-prod-v1");
  const legacy = new PublicConnectorStore(join(old.dir, "connector-packages"), old.source, "codehub");
  old.publish(5);
  await legacy.refresh(signal);
  await legacy.install(legacy.prepare().token, signal);
  const before = readFileSync(legacy.file);
  const f = fixture("enterprise-prod-v2");
  f.publish(5);
  const previous = activeConnector("codehub");
  try {
    const host = new ConnectorHost({ dataDir: old.dir, source: f.source, changed() {} });
    expect(activeConnector("codehub")).toBeNull();
    await host.refresh(true);
    expect(await host.status("codehub")).toMatchObject({ offline: false, available: { version: "1.0.0" } });
    expect(activeConnector("codehub")).toBeNull();
    expect(readFileSync(legacy.file)).toEqual(before);
  } finally { switchConnector("codehub", previous); }
});

it("boots without a file, rejects stale first contact, and keeps the verified installation offline", async () => {
  const f = fixture();
  const preset = { ...JSON.parse(readFileSync(f.config, "utf8")), minimumSequence: 3 };
  rmSync(f.config);
  const source = enterpriseSource("0.3.0", "", preset)!;
  expect(source.key.equals(f.source.key)).toBe(true);
  expect(source.mode).toBe("openx");
  source.company = async () => false;
  f.publish(3);
  await readOpenX(source, f.dir, signal);
  expect(f.calls).toHaveLength(5);
  f.publish(2);
  await expect(readOpenX(source, f.dir, signal)).rejects.toThrow(/rollback/);
  f.publish(3);
  const snapshot = await readOpenX(source, f.dir, signal);
  snapshot.commit();
  const store = new PublicConnectorStore(f.dir, source, "codehub");
  await store.refresh(signal);
  await store.install(store.prepare().token, signal);
  const before = store.status();
  source.company = async () => false;
  const reopened = new PublicConnectorStore(f.dir, source, "codehub");
  vi.stubGlobal("fetch", async () => { throw new TypeError("offline"); });
  await expect(reopened.refresh(signal)).rejects.toThrow();
  expect(reopened.status()).toEqual(before);
  expect(before?.version).toBe("1.0.0");
  expect(() => enterpriseSource("0.3.0", f.config, preset)).toThrow();
});

it.each(["native", "dynamic"])("queues one manual %s refresh behind a failed automatic request", async kind => {
  const f = fixture();
  f.publish();
  const host = kind === "native" ? new ConnectorHost({ dataDir: f.dir, source: f.source, changed() {} }) : f.apps;
  let release!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const original = globalThis.fetch;
  let calls = 0;
  vi.stubGlobal("fetch", async (input: URL, init: RequestInit) => {
    if (++calls <= 3) {
      await blocked;
      return new Response("<html>gateway</html>");
    }
    return original(input, init);
  });
  const first = host.refresh().catch(() => {});
  const retry = Promise.all([host.refresh(true), host.refresh(true)]);
  release();
  await Promise.all([first, retry]);
  expect(calls).toBe(8);
  if (host instanceof ConnectorHost) expect((await host.status("codehub")).offline).toBe(false);
  else expect(host.list()[0].sources[0].available).toBe("1.0.0");
});

it("keeps the trusted installation on gateway failure and refuses an offline update", async () => {
  const f = fixture();
  f.publish();
  const host = new ConnectorHost({ dataDir: f.dir, source: f.source, changed() {} });
  await host.refresh();
  await host.install("codehub", (await host.prepare("codehub")).token, signal);
  await f.apps.refresh();
  await f.apps.install("demo", f.apps.prepare("demo").token, signal);
  const offline = new AppHost(f.dir, f.source);
  const original = globalThis.fetch;
  const gateway = vi.fn(async () => new Response("<html>blocked</html>"));
  vi.stubGlobal("fetch", gateway);
  await host.refresh(true);
  expect(await host.status("codehub")).toMatchObject({ offline: true, problem: "gateway", installed: { version: "1.0.0" }, cachedVersion: "1.0.0" });
  await host.refresh();
  expect(gateway).toHaveBeenCalledTimes(3);
  await expect(host.prepare("codehub")).rejects.toMatchObject({ problem: "gateway" });
  await expect(offline.refresh()).rejects.toMatchObject({ problem: "gateway" });
  expect(offline.list()[0].sources[0]).toMatchObject({ version: "1.0.0", update: false, problem: "gateway" });
  expect(() => offline.prepare("demo")).toThrow();
  vi.stubGlobal("fetch", original);
  await offline.refresh(true);
  await host.refresh(true);
  expect((await host.status("codehub")).offline).toBe(false);
  expect(offline.prepare("demo").version).toBe("1.0.0");
});

it("backfills a previous verified marker and ignores a mismatched cache", async () => {
  const f = fixture();
  f.publish();
  await f.store.refresh(signal);
  const path = join(f.dir, "enterprise-openx.json");
  const head = JSON.parse(readFileSync(path, "utf8"));
  delete head.legacyHash;
  writeFileSync(path, JSON.stringify(head));
  expect(f.store.cachedVersion()).toBeUndefined();
  await f.store.refresh(signal);
  expect(f.store.cachedVersion()).toBe("1.0.0");
  writeFileSync(path, JSON.stringify({ ...head, legacyHash: "changed" }));
  expect(f.store.cachedVersion()).toBeUndefined();
});

it.each(["dns", "openxHttp", "certificate", "timeout", "catalog", "catalogExpired"])("distinguishes %s failures", async problem => {
  const f = fixture();
  if (problem === "catalogExpired") f.publish(1, "expired");
  else vi.stubGlobal("fetch", async () => {
    if (problem === "openxHttp") return new Response("", { status: 503 });
    if (problem === "catalog") return new Response("bad json");
    const code = problem === "dns" ? "EAI_AGAIN" : problem === "certificate" ? "CERT_HAS_EXPIRED" : "ETIMEDOUT";
    throw new TypeError("fetch failed", { cause: Object.assign(Error(), { code }) });
  });
  const host = new ConnectorHost({ dataDir: f.dir, source: f.source, changed() {} });
  await host.refresh();
  expect(await host.status("codehub")).toMatchObject({ offline: true, problem });
});

it("bounds automatic retries and lets a manual refresh recover immediately", async () => {
  const refresh = new CatalogRefresh();
  const now = vi.spyOn(Date, "now").mockReturnValue(1000);
  const failure = vi.fn(async () => { throw Error("offline"); });
  try {
    let at = 1000;
    for (const delay of [60, 120, 240, 300]) {
      await expect(refresh.run(true, false, failure)).rejects.toThrow("offline");
      at += delay * 1000;
      now.mockReturnValue(at - 1);
      await refresh.run(true, false, failure);
      now.mockReturnValue(at);
    }
    expect(failure).toHaveBeenCalledTimes(4);
    const ok = vi.fn(async () => {});
    now.mockReturnValue(at - 1);
    await refresh.run(true, true, ok);
    now.mockReturnValue(at + 60000);
    await refresh.run(true, false, ok);
    expect(ok).toHaveBeenCalledTimes(2);
  } finally { now.mockRestore(); }
});

it("installs signed Release files for native and dynamic apps without credentials or list API", async () => {
  const f = fixture();
  const { url } = f.publish();
  f.source.company = async () => false;
  expect(enterpriseSource("0.3.0", f.config)?.company).toBeUndefined();
  await f.store.refresh(signal);
  await f.store.install(f.store.prepare().token, signal);
  expect(f.store.status()?.enabled).toBe(true);
  await f.apps.refresh(true);
  await f.apps.install("demo", f.apps.prepare("demo").token, signal);
  expect(f.apps.list()[0].sources[0].version).toBe("1.0.0");
  expect(f.calls).toContain(url);
  expect(f.calls).toContain(file + "demo.aibot");
  expect(f.calls.some(path => path.includes("by_project_id"))).toBe(false);
});

it.each(["http://file.openx.huawei.com/a", "https://file.openx.huawei.com.evil.invalid/a", "https://u:p@file.openx.huawei.com/a",
  "https://file.openx.huawei.com:444/a", file + "a?key=x", file + "a#fragment", file + "a?"])("rejects %s", value => {
  expect(() => releaseUrl(value)).toThrow();
});

it("authenticates URL bytes before accepting a directory", () => {
  const f = fixture();
  const pair = f.publish();
  expect(() => readPair({ apps: pair.apps, catalog: pair.catalog.replace(pair.url, file + "other") }, f.source)).toThrow(/signature/i);
});

it.each(["mixed", "expired", "revoked"])("rejects %s catalogs before download", async change => {
  const f = fixture();
  f.publish(1, change);
  await expect(f.store.refresh(signal)).rejects.toThrow();
  expect(f.calls).toHaveLength(5);
});

it.each(["redirect", "short", "extra", "hash", "signature"])("keeps prior version on %s without fallback", async change => {
  const f = fixture();
  f.publish(1, "relative");
  await f.store.refresh(signal);
  await f.store.install(f.store.prepare().token, signal);
  const old = f.store.status();
  const { url } = f.publish(2, change, "1.1.0");
  await f.store.refresh(signal);
  f.intercept(bytes => {
    if (change === "redirect") return Response.redirect("https://example.invalid/");
    if (change === "short") return new Response(new Uint8Array(bytes.subarray(1)));
    if (change === "extra") return new Response(new Uint8Array(bytes.length + 1));
    if (change === "hash") return new Response(new Uint8Array(bytes.length));
    return new Response(new Uint8Array(bytes));
  });
  await expect(f.store.install(f.store.prepare().token, signal)).rejects.toThrow();
  expect(f.calls.at(-1)).toBe(url);
  expect(f.store.status()).toEqual(old);
});

it("rejects sequence rollback across hosts and invalidates stale plans on URL rotation", async () => {
  const f = fixture();
  f.publish(2);
  await f.store.refresh(signal);
  const plan = f.store.prepare();
  f.publish(1);
  await expect(f.apps.refresh(true)).rejects.toThrow(/rollback/);
  f.publish(3);
  await f.apps.refresh(true);
  await expect(f.store.install(plan.token, signal)).rejects.toThrow(/Stale/);
  const token = f.apps.prepare("demo").token;
  f.publish(4);
  await expect(f.apps.install("demo", token, signal)).rejects.toThrow(/Stale/);
});

it("applies signed withdrawals, rejects resurrection", async () => {
  const f = fixture();
  f.publish();
  await f.store.refresh(signal);
  await f.store.install(f.store.prepare().token, signal);
  f.publish(2, "withdraw");
  await f.store.refresh(signal);
  expect(f.store.status()?.revoked).toBe(true);
  expect(() => f.store.prepare()).toThrow();
  f.publish(3);
  await expect(f.store.refresh(signal)).rejects.toThrow(/rollback/);
});

it("updates to a new version but URL rotation alone preserves the installed instance", async () => {
  const f = fixture();
  f.publish();
  await f.store.refresh(signal);
  await f.store.install(f.store.prepare().token, signal);
  const old = f.store.status();
  f.publish(2);
  await f.store.refresh(signal);
  expect(f.store.status()).toEqual(old);
  const next = f.publish(3, "", "1.1.0");
  await f.store.refresh(signal);
  await f.store.install(f.store.prepare().token, signal);
  expect(f.calls.at(-1)).toBe(next.url);
  expect(f.store.status()?.version).toBe("1.1.0");
});
