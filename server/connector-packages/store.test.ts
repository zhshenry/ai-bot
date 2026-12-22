import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { buildConnector, signCatalog } from "../../scripts/release/connector-package.ts";
import { HOSTED_MCP_ENDPOINTS } from "../../shared/hosted-mcp.ts";
import { ToolDirectory } from "../mcp-directory.ts";
import { publicConnectorSource } from "./source.ts";
import { connectorTransport, readAsset, readPublicAsset } from "./download.ts";
import { maxPackageBytes, sha256, type GithubRead, type PackageEntry } from "./format.ts";
import { readGithubRepositories, type GithubBinding } from "./github.ts";
import { PublicConnectorStore } from "./store.ts";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const source = { base: "https://example.invalid/packages/", keyId: "fixture", key: publicKey, platform: "win32-x64", hostVersion: "0.2.4" };
const signal = new AbortController().signal;
const directories: string[] = [];

it("uses the expanded public catalog, falling back only for an unpublished file", async () => {
  vi.stubEnv("NO_PROXY", "*");
  const official = { ...source, base: publicConnectorSource.base };
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response("original")).mockResolvedValueOnce(new Response(null, { status: 403 }));
  vi.stubGlobal("fetch", fetch);
  const load = () => readAsset(official, "connectors.json", 100, signal);
  expect((await load()).toString()).toBe("original");
  expect(fetch.mock.calls.map(([url]) => url.href)).toEqual([official.base + "connectors-v2.json", official.base + "connectors.json"]);
  await expect(load()).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(3);
});

function files(version = "1.0.0", tools: GithubRead[] = ["get_me", "search_repositories"]) {
  return {
    "manifest.json": { id: "github", source: "public", version, minHost: "0.2.4", api: 1, platform: "win32-x64",
      runtime: "hosted-mcp", entry: "connector.json", dependencies: [], tools },
    "connector.json": { service: "github", transport: "http", authentication: "host" },
  };
}
const one = buildConnector(files(), "Initial", privateKey);
const two = buildConnector(files("1.0.1"), "Update", privateKey);

function release(sequence: number, entries: PackageEntry[], revoked: string[] = [], expiresAt = Date.now() + 3600000) {
  return signCatalog({ source: "public", keyId: source.keyId, sequence, entries, revoked,
    issuedAt: Date.now() - 10000, expiresAt }, privateKey);
}

function fixture() {
  vi.stubEnv("NO_PROXY", "*");
  const directory = mkdtempSync(join(tmpdir(), "rel007-"));
  directories.push(directory);
  const open = () => new PublicConnectorStore(directory, source);
  const store = open();
  const first = release(1, [one.item]);
  const downloads = vi.fn(async (url: URL, init: RequestInit) => {
    expect(init).toMatchObject({ redirect: "error", credentials: "omit" });
    expect(init.headers).toBeUndefined();
    if (url.href === source.base + "connectors.json") return Response.json(first);
    if (url.href === source.base + one.path) return new Response(new Uint8Array(one.bytes));
    if (url.href === source.base + two.path) return new Response(new Uint8Array(two.bytes));
    throw new Error("Unknown download");
  });
  vi.stubGlobal("fetch", downloads);
  store.acceptCatalog(first);
  const install = () => store.install(store.prepare().token, signal);
  return { directory, open, store, downloads, first, install };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

it("honors an HTTPS proxy for public downloads and keeps bypassed origins direct", () => {
  vi.stubEnv("NO_PROXY", "direct.invalid");
  vi.stubEnv("no_proxy", "direct.invalid");
  vi.stubEnv("HTTPS_PROXY", "http://proxy.invalid");
  expect(connectorTransport(source.base)).not.toBe(fetch);
  expect(connectorTransport("https://direct.invalid/")).toBe(fetch);
  expect(connectorTransport("https://127.0.0.1/")).toBe(fetch);
});

it("keeps a legacy connection or installed version when a task starts during download", async () => {
  const { store, install } = fixture();
  const interrupt = async (version: string | null) => {
    let busy = false;
    await expect(store.install(store.prepare(false, version).token, signal, () => { busy = true; },
      undefined, false, () => busy)).rejects.toMatchObject({ problem: "inUse" });
  };
  await interrupt(null);
  expect(store.status()).toBeUndefined();
  expect(store.removed()).toBe(false);
  await install();
  const before = store.status();
  store.acceptCatalog(release(2, [two.item]));
  await interrupt("1.0.0");
  expect(store.status()).toEqual(before);
});

it("fetches metadata only, cancels before download and consumes one bound confirmation once", async () => {
  const { store, downloads, open } = fixture();
  await store.refresh(signal);
  const preview = store.prepare();
  expect(preview).toMatchObject({ source: source.base, bytes: one.bytes.length, addedTools: ["get_me", "search_repositories"] });
  store.cancel();
  await expect(store.install(preview.token, signal)).rejects.toThrow("confirmation");
  expect(downloads).toHaveBeenCalledTimes(1);
  expect(store.status()).toBeUndefined();
  const next = store.prepare();
  const progress = vi.fn();
  const pending = store.install(next.token, signal, progress);
  await expect(store.install(next.token, signal)).rejects.toThrow("confirmation");
  await pending;
  expect(progress).toHaveBeenLastCalledWith(one.bytes.length);
  expect(open().status()).toMatchObject({ version: "1.0.0", enabled: true });
  await expect(store.install(next.token, signal)).rejects.toThrow("confirmation");
  expect(downloads).toHaveBeenCalledTimes(2);
});

it("rechecks installed bytes and downloads only the missing dependency when repairing the same version", async () => {
  const { store, downloads, install } = fixture();
  await install();
  const repair = store.prepare(true);
  expect(repair.bytes).toBe(0);
  const dependency = vi.fn(async () => {});
  await store.install(repair.token, signal, undefined, dependency);
  expect(dependency).toHaveBeenCalledOnce();
  expect(downloads).toHaveBeenCalledOnce();
  expect(store.prepare().bytes).toBe(one.bytes.length);
  store.acceptCatalog(release(2, [two.item]));
  expect(store.prepare(true).bytes).toBe(two.bytes.length);
});

it("retains disabled state across reinstall and upgrade, discards stale execution handles and removes only package data", async () => {
  const { store, open, install } = fixture();
  await install();
  const old = store.status()!;
  store.setEnabled(false);
  await install();
  expect(open().status()?.enabled).toBe(false);
  store.acceptCatalog(release(2, [two.item]));
  expect(store.prepare().installedVersion).toBe("1.0.0");
  await install();
  expect(open().status()).toMatchObject({ version: "1.0.1", enabled: false });
  store.setEnabled(true);
  expect(store.allows(old.instance, "get_me")).toBe(false);
  expect(store.allows(store.status()!.instance, "get_me")).toBe(true);
  store.uninstall();
  expect(open().status()).toBeUndefined();
  expect(() => store.acceptCatalog(release(3, [one.item]))).toThrow("version conflict");
});

it("rejects catalog substitution, expired and replayed offers, version replacement and lost revocations", async () => {
  const { store, first, install } = fixture();
  await install();
  expect(() => store.acceptCatalog({ ...first, body: first.body + " " })).toThrow("signature");
  expect(() => store.acceptCatalog(release(2, [two.item], [], Date.now() - 1))).toThrow("not current");
  expect(() => store.acceptCatalog(release(1, [two.item]))).toThrow("rollback");
  store.acceptCatalog(release(2, []));
  expect(() => store.acceptCatalog(release(3, [{ ...one.item, sha256: two.item.sha256 }]))).toThrow("conflict");
  store.acceptCatalog(release(3, [two.item], [one.item.sha256]));
  expect(store.status()?.revoked).toBe(true);
  expect(store.allows(store.status()!.instance, "get_me")).toBe(false);
  expect(() => store.setEnabled(true)).toThrow("revoked");
  expect(() => store.acceptCatalog(release(4, [two.item]))).toThrow("rollback");
  await install();
  expect(store.status()?.revoked).toBe(false);
});

it("invalidates a changed preview and never commits after abort or an intervening catalog update", async () => {
  const { store, open, install, downloads } = fixture();
  await install();
  const before = store.status();
  const stale = store.prepare();
  store.acceptCatalog(release(2, [two.item]));
  await expect(store.install(stale.token, signal)).rejects.toThrow("confirmation");
  expect(downloads).toHaveBeenCalledTimes(1);
  const abort = new AbortController();
  await expect(store.install(store.prepare().token, abort.signal, () => abort.abort())).rejects.toThrow();
  await expect(store.install(store.prepare().token, signal, () => store.cancel())).rejects.toThrow();
  await expect(store.install(store.prepare().token, signal, () => open().acceptCatalog(release(3, [])))).rejects.toThrow("changed");
  expect(open().status()).toEqual(before);
});

it.each(["digest", "wrong key", "mismatch", "extra path", "oversized", "missing", "truncated"])("keeps last good package on %s", async failure => {
  const { store, install, downloads, open } = fixture();
  await install();
  const item = structuredClone(two.item);
  let bytes = two.bytes;
  if (failure === "digest") bytes = Buffer.alloc(bytes.length);
  if (failure === "wrong key") item.signature = sign(null, bytes, generateKeyPairSync("ed25519").privateKey).toString("base64");
  if (["mismatch", "extra path", "oversized"].includes(failure)) {
    bytes = gzipSync(JSON.stringify(failure === "mismatch" ? files() : { ...files("1.0.1"),
      "../escape": "x".repeat(failure === "oversized" ? 2 * maxPackageBytes : 1) }));
    Object.assign(item, { bytes: bytes.length, sha256: sha256(bytes), signature: sign(null, bytes, privateKey).toString("base64") });
  }
  if (failure === "truncated") bytes = bytes.subarray(1);
  downloads.mockResolvedValueOnce(new Response(new Uint8Array(bytes), { status: failure === "missing" ? 404 : 200 }));
  store.acceptCatalog(release(2, [item]));
  await expect(install()).rejects.toThrow();
  expect(open().status()?.version).toBe("1.0.0");
});

it("refuses incompatible platforms and versions before transfer and rejects executable or enterprise contents", () => {
  const { store, directory, downloads } = fixture();
  expect(() => new PublicConnectorStore(directory, { ...source, platform: "linux-x64" }).prepare()).toThrow("Incompatible");
  store.acceptCatalog(release(2, [{ ...two.item, manifest: { ...two.item.manifest, minHost: "0.3.0" } }]));
  expect(() => store.prepare()).toThrow("Incompatible");
  expect(downloads).not.toHaveBeenCalled();
  for (const invalid of [{ id: "welink" }, { source: "enterprise" }, { entry: "run.js" }, { api: 2 }, { tools: ["delete_file"] }]) {
    expect(() => buildConnector({ ...files(), "manifest.json": { ...files()["manifest.json"], ...invalid } }, "Bad", privateKey)).toThrow();
  }
});

it("enforces the trusted HTTPS prefix and size limit even without Content-Length", async () => {
  const { downloads } = fixture();
  for (const path of ["../other", "https://elsewhere.invalid/", "//user@example.invalid/packages/a"]) {
    await expect(readPublicAsset(source.base, path, 2, signal)).rejects.toThrow("source");
  }
  expect(downloads).not.toHaveBeenCalled();
  await expect(readPublicAsset(source.base, one.path, 2, signal)).rejects.toThrow("too large");
});

it("allows continuous progress over 226 seconds and aborts a stalled transfer", async () => {
  vi.useFakeTimers();
  const { downloads } = fixture();
  downloads.mockImplementationOnce(async (_, init) => new Response(new ReadableStream({
    start(controller) {
      const timer = setInterval(() => controller.enqueue(Uint8Array.of(1)), 25_000);
      setTimeout(() => { clearInterval(timer); controller.close(); }, 230_000);
      init.signal!.addEventListener("abort", () => controller.error(init.signal!.reason));
    },
  })));
  const pending = readPublicAsset(source.base, one.path, 10, signal);
  await vi.advanceTimersByTimeAsync(230_000);
  expect((await pending).length).toBe(9);
  downloads.mockImplementationOnce(async (_, init) => new Promise((_, reject) => {
    init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
  }));
  const stalled = expect(readPublicAsset(source.base, one.path, 10, signal)).rejects.toThrow("stalled");
  await vi.advanceTimersByTimeAsync(30_001);
  await stalled;
});

function binding() {
  const call = vi.fn(async (name: GithubRead) => ({
    structuredContent: name === "get_me" ? { login: "sample" } : { total_count: 0, items: [] },
  }));
  const host: GithubBinding = { owner: "public/github", server: "github-2", type: "http", url: HOSTED_MCP_ENDPOINTS.github,
    enabled: true, verifiedLogin: "sample", revision: "binding-1", bot: { id: "bot", mcpServers: ["github-2"] },
    approved: ["get_me", "search_repositories"], directory: new ToolDirectory([{ name: "get_me" }, { name: "search_repositories" }]),
    permits: () => true, call };
  return { host, call };
}

it("uses the existing GitHub lookup without exporting credentials, changing the binding or granting new tools", async () => {
  const { store, install, directory, downloads } = fixture();
  const { host, call } = binding();
  const read = () => readGithubRepositories(store, () => host, { repository: "demo" }, signal);
  const narrow = buildConnector(files("1.0.1", ["get_me"]), "Restricted", privateKey);
  store.acceptCatalog(release(2, [narrow.item]));
  downloads.mockResolvedValueOnce(new Response(new Uint8Array(narrow.bytes)));
  await install();
  await expect(read()).rejects.toThrow("denied");
  host.approved = ["get_me"];
  const wider = buildConnector(files("1.0.2"), "Added search", privateKey);
  store.acceptCatalog(release(3, [wider.item]));
  expect(store.prepare().addedTools).toEqual(["search_repositories"]);
  downloads.mockResolvedValueOnce(new Response(new Uint8Array(wider.bytes)));
  await install();
  await expect(read()).rejects.toThrow("denied");
  expect(call).not.toHaveBeenCalled();
  host.approved = ["get_me", "search_repositories"];
  await expect(read()).rejects.toThrow("denied");
  expect(store.prepare().addedTools).toEqual(["search_repositories"]);
  downloads.mockResolvedValueOnce(new Response(new Uint8Array(wider.bytes)));
  await store.install(store.prepare().token, signal, undefined, undefined, true);
  expect(await read()).toMatchObject({ isError: false });
  expect(call.mock.calls.map(args => args[0])).toEqual(["get_me", "search_repositories"]);
  expect(readFileSync(join(directory, "public-connectors.json"), "utf8")).not.toMatch(/sample|github-2|credential:/);
  expect(host.server).toBe("github-2");
});

it("never adopts a same-address custom connection or bypasses Bot, task and account scope", async () => {
  const { store, install } = fixture();
  await install();
  const { host, call } = binding();
  for (const change of [{ owner: "custom" as const }, { owner: "unknown" as const }, { enabled: false },
    { assignedBot: "other" }, { bot: { id: "bot", mcpServers: [] } }, { permits: () => false },
    { bot: { id: "bot", toolScope: { deny: ["mcp:github-2:list_my_repositories"] } } },
    { bot: { id: "bot", toolScope: { deny: ["mcp:github-2:search_repositories"] } } }]) {
    await expect(readGithubRepositories(store, () => ({ ...host, ...change }), {}, signal)).rejects.toThrow();
  }
  expect(call).not.toHaveBeenCalled();
  host.verifiedLogin = "other";
  await expect(readGithubRepositories(store, () => host, {}, signal)).rejects.toThrow("identity changed");
  expect(call).toHaveBeenCalledTimes(1);
});

it.each(["disable", "revoke", "switch", "cancel"])("rechecks the live binding after get_me on %s", async action => {
  const { store, install } = fixture();
  await install();
  const { host, call } = binding();
  const abort = new AbortController();
  call.mockImplementationOnce(async () => {
    if (action === "disable") store.setEnabled(false);
    if (action === "switch") host.revision = "new";
    if (action === "revoke") host.approved = [];
    if (action === "cancel") abort.abort();
    return { structuredContent: { login: "sample" } };
  });
  await expect(readGithubRepositories(store, () => host, {}, abort.signal)).rejects.toThrow();
  expect(call).toHaveBeenCalledTimes(1);
});
