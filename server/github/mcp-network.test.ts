import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { HOSTED_MCP_ENDPOINTS } from "../../shared/hosted-mcp.ts";
import { openCredentialBroker } from "../bot-box/broker.ts";
import { SERVER_ROOT } from "../proxy-paths.ts";
import { brokeredServer } from "../bot-box/broker-probe.ts";
import { probeMcpServer } from "../mcp-probe.ts";
import { desktopGrant, remoteFetch, remoteRoute, networkProblem } from "./mcp-network.ts";
import { browserProxy } from "../browser/egress/desktop-proxy.ts";

it("resolves browser proxy decisions over a dedicated grant without fetching the page", async () => {
  const { startGithubMcpNetwork } = await import(pathToFileURL(join(SERVER_ROOT, "../electron/github-mcp-network.mjs")).href);
  const network = { fetch: vi.fn(), resolveProxy: vi.fn(async () => "PROXY corp.invalid:3128; DIRECT") };
  const pipe = await startGithubMcpNetwork(network);
  try {
    const target = { host: "github.com", port: 443 };
    expect(await browserProxy(target, {}, pipe.id)).toEqual({ host: "corp.invalid", port: 3128, protocol: "http:" });
    network.resolveProxy.mockResolvedValue("DIRECT");
    expect(await browserProxy(target, {}, pipe.id)).toBeNull();
    network.resolveProxy.mockResolvedValue("PROXY user:secret@host:999");
    await expect(browserProxy(target, {}, pipe.id)).rejects.toThrow("No proxy decision");
    expect(network.fetch).not.toHaveBeenCalled();
  } finally { pipe.close(); }
});

const url = HOSTED_MCP_ENDPOINTS.github;
const server = { url, headers: { Authorization: "Bearer disposable" }, type: "http" as const, enabled: true };
afterEach(() => vi.unstubAllEnvs());

it("routes remote MCP endpoints, respecting explicit proxy and bypass settings", () => {
  const env = { HTTPS_PROXY: "http://proxy.invalid:3128" };
  expect(remoteRoute(url, {}, "desktop")).toEqual({ pipe: "desktop" });
  expect(remoteRoute(url, env, "desktop")).toEqual({ proxy: env.HTTPS_PROXY });
  expect(remoteRoute(url, { ...env, no_proxy: ".githubcopilot.com:443" }, "desktop")).toEqual({ direct: true });
  for (const other of ["http://127.0.0.1", "http://localhost:8080", "file:///etc", "https://user:pass@example.invalid/"]) {
    expect(remoteRoute(other, env, "desktop")).toBeUndefined();
  }
  for (const other of [...Object.values(HOSTED_MCP_ENDPOINTS), "https://example.invalid/api", "http://example.invalid:8080/mcp"]) {
    expect(remoteRoute(other, {}, "desktop")).toEqual({ pipe: "desktop" });
    expect(remoteRoute(other, { HTTP_PROXY: env.HTTPS_PROXY })).toEqual({ proxy: env.HTTPS_PROXY });
  }
  expect(desktopGrant(url, "a".repeat(64))).not.toEqual(desktopGrant(HOSTED_MCP_ENDPOINTS.gmail, "a".repeat(64)));
  expect(networkProblem({ code: "UNABLE_TO_VERIFY_LEAF_SIGNATURE" }, true)).toBe("tls");
  expect(networkProblem({ code: "ECONNREFUSED" }, true)).toBe("proxy");
  expect(networkProblem({ code: "ETIMEDOUT" }, false)).toBe("timeout");
});

it.each([[401, "keys"], [403, "forbidden"], [407, "proxy-auth"], [502, "tls"], [200, "protocol"]] as const)(
  "returns a safe GitHub reason for HTTP %i", async (status, reason) => {
    const via = { url, fetch: vi.fn(async () => new Response("not-a-secret-json", {
      status, headers: { "content-type": "application/json", "x-ai-bot-network": "tls" },
    })) };
    const result = await probeMcpServer(server, 2000, undefined, { via });
    expect(result).toMatchObject({ ok: false, reason });
    expect(JSON.stringify(result)).not.toMatch(/disposable|secret-json/);
    expect(via.fetch).toHaveBeenCalledOnce();
  });

it("routes direct probes and boxed probes through a local CONNECT proxy without forwarding the PAT to it", async () => {
  const requests: string[] = [];
  const proxy = createServer();
  proxy.on("connect", (req, socket) => {
    requests.push(req.url + " " + String(req.headers.authorization));
    socket.end("HTTP/1.1 407 Proxy Authentication Required\r\nContent-Length: 0\r\n\r\n");
  });
  await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
  for (const key of ["https_proxy", "no_proxy", "NO_PROXY"]) vi.stubEnv(key, undefined);
  vi.stubEnv("HTTPS_PROXY", "http://127.0.0.1:" + (proxy.address() as AddressInfo).port);
  const socketPath = process.platform === "win32" ? "\\\\.\\pipe\\aibot-test-" + randomUUID() : join(tmpdir(), randomUUID());
  const broker = await openCredentialBroker({ socketPath });
  const via = brokeredServer({ broker: { port: 12345, mintForThread: broker.mintForThread, revokeThread: broker.revokeThread }, socketPath }, "github", server);
  try {
    await expect(probeMcpServer(server, 3000)).resolves.toMatchObject({ ok: false, reason: "proxy-auth" });
    await expect(probeMcpServer(server, 3000, undefined, { via })).resolves.toMatchObject({ ok: false, reason: "proxy-auth" });
    expect(requests).toEqual(Array(2).fill("api.githubcopilot.com:443 undefined"));
  } finally {
    await via.done();
    await broker.close();
    proxy.closeAllConnections();
    proxy.close();
  }
});

it("preserves the target path and query through a plain HTTP proxy and refuses a cross-origin endpoint", async () => {
  const proxy = createServer((req, res) => res.end(req.url));
  await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
  try {
    const target = "http://custom.invalid:8080/mcp?key=fixture";
    const send = remoteFetch(target, { proxy: "http://127.0.0.1:" + (proxy.address() as AddressInfo).port });
    expect(await (await send(target, { method: "POST", body: "{}" })).text()).toBe(target);
    await expect(send("https://other.invalid/mcp")).rejects.toThrow("Invalid remote MCP request");
  } finally {
    proxy.closeAllConnections();
    proxy.close();
  }
});

it("only selects Git after failure and a DIRECT decision, without accepting credentials or changing system settings", async () => {
  const { gitFallback } = await import(pathToFileURL(join(SERVER_ROOT, "../electron/github-mcp-network.mjs")).href);
  const git = { setProxy: vi.fn() };
  const sessions = { fromPartition: vi.fn(() => git) };
  const system = { resolveProxy: vi.fn(async () => "PROXY proxy.invalid:8080") };
  const read = vi.fn(async () => "proxy.invalid:9090");
  const select = gitFallback(sessions, read);
  expect(await select(system, url)).toBe(system);
  select.failed();
  expect(await select(system, url)).toBe(system);
  expect(read).not.toHaveBeenCalled();
  system.resolveProxy.mockResolvedValue("DIRECT");
  expect(await select(system, url)).toBe(git);
  expect(git.setProxy).toHaveBeenCalledWith({ mode: "fixed_servers", proxyRules: "http://proxy.invalid:9090" });
  const unsafe = gitFallback(sessions, async () => "http://user:dummy@proxy.invalid");
  unsafe.failed();
  expect(await unsafe(system, url)).toBe(system);
  expect(sessions.fromPartition).toHaveBeenCalledTimes(1);
});

it("fails closed when the desktop bridge is unavailable or the caller changes the URL", async () => {
  const fetch = remoteFetch(url, { pipe: "unavailable" });
  await expect(fetch(url)).rejects.toThrow("Desktop network unavailable");
  await expect(fetch("https://example.invalid")).rejects.toThrow("Invalid remote MCP request");
});
