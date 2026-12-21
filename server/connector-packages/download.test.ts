import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { buildConnector, signCatalog } from "../../scripts/release/connector-package.ts";
import * as network from "../github/mcp-network.ts";
import { downloadTmeet, tmeetArchive } from "../native-office/tmeet-download.ts";
import { SERVER_ROOT } from "../proxy-paths.ts";
import { ConnectorHost } from "./host.ts";
import { connectorProblem } from "./problem.ts";
import { connectorTransport, readAsset } from "./download.ts";
import { verifyCatalog, verifyPackage } from "./format.ts";
import { publicConnectorSource } from "./source.ts";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const source = { base: publicConnectorSource.base, keyId: "fixture", key: publicKey, platform: "win32-x64", hostVersion: "0.2.4" };
const signal = new AbortController().signal;

async function desktop(env: NodeJS.ProcessEnv = {}) {
  const { startGithubMcpNetwork } = await import(pathToFileURL(join(SERVER_ROOT, "../electron/github-mcp-network.mjs")).href);
  const electron = vi.fn<typeof fetch>();
  const direct = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", direct);
  const pipe = await startGithubMcpNetwork({ fetch: electron });
  onTestFinished(() => pipe.close());
  const route = network.remoteRoute;
  vi.spyOn(network, "remoteRoute").mockImplementation((url, _env, grant) =>
    route(url, env, grant ?? network.desktopGrant(url, pipe.id)));
  return { electron, direct };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("downloads the signed public catalog and package via the desktop pipe, falling back only for 404", async () => {
  const { electron, direct } = await desktop();
  const pkg = buildConnector({
    "manifest.json": { id: "github", source: "public", version: "1.0.0", minHost: "0.2.4", api: 1, platform: source.platform,
      runtime: "hosted-mcp", entry: "connector.json", dependencies: [], tools: ["get_me"] },
    "connector.json": { service: "github", transport: "http", authentication: "host" },
  }, "Initial", privateKey);
  const signed = signCatalog({ source: "public", keyId: source.keyId, sequence: 1, entries: [pkg.item], revoked: [],
    issuedAt: Date.now() - 1000, expiresAt: Date.now() + 3600000 }, privateKey);
  electron.mockResolvedValueOnce(new Response("not found", { status: 404, headers: { "content-length": "9" } }))
    .mockResolvedValueOnce(Response.json(signed, { headers: { "content-encoding": "gzip", "content-length": "10" } }))
    .mockResolvedValueOnce(new Response(new Uint8Array(pkg.bytes), { headers: { "content-length": String(pkg.item.bytes) } }))
    .mockResolvedValueOnce(Response.redirect("https://other.invalid/"));
  const catalog = () => readAsset(source, "connectors.json", 65536, signal);
  const { entries } = verifyCatalog(JSON.parse((await catalog()).toString()), source);
  const bytes = await readAsset(source, pkg.path, pkg.item.bytes, signal);
  expect(verifyPackage(bytes, entries[0], source)["manifest.json"]).toEqual(pkg.item.manifest);
  await expect(catalog()).rejects.toThrow("Invalid connector download");
  expect(electron.mock.calls.map(([url]) => url)).toEqual(
    ["connectors-v2.json", "connectors.json", pkg.path, "connectors-v2.json"].map(path => source.base + path));
  for (const [, init] of electron.mock.calls) {
    expect(init).toMatchObject({ method: "GET", redirect: "manual", credentials: "omit", cache: "no-store" });
    expect(init?.headers).toEqual({});
  }
  expect(direct).not.toHaveBeenCalled();
});

it("preserves strong validators through the desktop pipe and restarts if Electron decoded a partial body", async () => {
  const { electron, direct } = await desktop();
  const dir = mkdtempSync(join(tmpdir(), "tmeet-pipe-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const partial = join(dir, "tmeet.tgz.part");
  const { source, bytes } = tmeetArchive;
  const download = connectorTransport(source);
  const etag = '"fixture"';
  const range = (offset: number) => "bytes " + offset + "-" + (bytes - 1) + "/" + bytes;
  electron.mockResolvedValueOnce(new Response("abc", { headers: { etag, "content-length": "3" } }))
    .mockResolvedValueOnce(new Response("defg", { status: 206, headers: { etag, "content-range": range(3) } }))
    .mockResolvedValueOnce(new Response("stale", { status: 206, headers: { etag, "content-range": range(7), "content-encoding": "br" } }))
    .mockResolvedValueOnce(new Response("fresh", { headers: { etag, "content-encoding": "gzip", "content-length": "2" } }));
  const controller = new AbortController();
  await expect(downloadTmeet(dir, controller.signal, download, () => controller.abort())).rejects.toMatchObject({ name: "AbortError" });
  const progress = vi.fn();
  await expect(downloadTmeet(dir, signal, download, progress)).rejects.toThrow("Unexpected component");
  expect(progress.mock.calls.flat()).toEqual([3, 7]);
  expect(readFileSync(partial, "utf8")).toMatch(/\nabcdefg$/);
  progress.mockClear();
  await expect(downloadTmeet(dir, signal, download, progress)).rejects.toThrow("Unexpected component");
  expect(progress.mock.calls.flat()).toEqual([5]);
  expect(existsSync(partial)).toBe(false);
  expect(electron.mock.calls.map(([url, init]) => [url, init?.headers])).toEqual([
    [source, {}], [source, { range: "bytes=3-", "if-range": etag }], [source, { range: "bytes=7-", "if-range": etag }], [source, {}],
  ]);
  expect(direct).not.toHaveBeenCalled();
});

it.each([
  ["ERR_PROXY_AUTH_REQUESTED", "proxyAuth"],
  ["ERR_TUNNEL_CONNECTION_FAILED", "proxy"],
  ["ERR_CERT_AUTHORITY_INVALID", "certificate"],
  ["ERR_CONNECTION_TIMED_OUT", "timeout"],
])("passes the desktop network category for %s to both download paths", async (code, problem) => {
  const { electron, direct } = await desktop();
  electron.mockRejectedValue(new Error("net::" + code));
  await expect(readAsset(source, "connectors.json", 1024, signal)).rejects.toMatchObject({ problem });
  const target = tmeetArchive.source;
  await expect(connectorTransport(target)(target)).rejects.toMatchObject({ problem });
  expect(direct).not.toHaveBeenCalled();
});

it("reports a CONNECT proxy challenge without exposing its details or fetching the package", async () => {
  const proxy = createServer();
  proxy.on("connect", (_req, socket) => {
    socket.end("HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm=private\r\nContent-Length: 0\r\n\r\n");
  });
  await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
  onTestFinished(() => { proxy.close(); });
  for (const name of ["no_proxy", "NO_PROXY", "https_proxy"]) vi.stubEnv(name, undefined);
  vi.stubEnv("HTTPS_PROXY", "http://127.0.0.1:" + (proxy.address() as AddressInfo).port);
  const dataDir = mkdtempSync(join(tmpdir(), "connector-proxy-"));
  onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));
  const host = new ConnectorHost({ dataDir, source: { ...source, base: "https://fixture.invalid/" }, changed() {} });
  await host.refresh();
  const status = await host.status("github");
  expect(status).toMatchObject({ offline: true, problem: "proxyAuth" });
  expect(JSON.stringify(status)).not.toMatch(/127\.0\.0\.1|private|fixture/);
  await expect(host.prepare("github")).rejects.toMatchObject({ problem: "proxyAuth" });
});

it("classifies nested connection failures and keeps unrelated cancellations generic", () => {
  const failure = (code: string) => new TypeError("fetch failed", { cause: Object.assign(new Error(), { code }) });
  expect(connectorProblem(failure("CERT_HAS_EXPIRED"))).toBe("certificate");
  expect(connectorProblem(failure("UND_ERR_CONNECT_TIMEOUT"))).toBe("timeout");
  expect(connectorProblem(new DOMException("", "TimeoutError"))).toBe("timeout");
  expect(connectorProblem(new DOMException("", "AbortError"))).toBeUndefined();
  expect(connectorProblem(failure("ECONNRESET"))).toBeUndefined();
});

it("keeps explicit proxies, bypasses, loopback and company HTTPS outside the desktop pipe", async () => {
  const { electron, direct } = await desktop({ HTTPS_PROXY: "socks5://proxy.invalid:1080", NO_PROXY: "direct.invalid" });
  await expect(connectorTransport(source.base)(source.base)).rejects.toThrow("Unsupported proxy protocol");
  expect(connectorTransport("https://direct.invalid/")).toBe(direct);
  expect(connectorTransport("http://127.0.0.1/")).toBe(direct);
  const company = vi.fn(async () => false);
  const enterprise = { ...source, base: "https://internal.invalid/", kind: "enterprise" as const, company };
  const load = () => readAsset(enterprise, "connectors.json", 100, signal);
  await expect(load()).rejects.toThrow("Company network unavailable");
  expect(direct).not.toHaveBeenCalled();
  company.mockResolvedValueOnce(true);
  direct.mockResolvedValueOnce(new Response("private"));
  expect((await load()).toString()).toBe("private");
  expect(electron).not.toHaveBeenCalled();
});
