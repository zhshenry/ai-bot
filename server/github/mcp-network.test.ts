import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { HOSTED_MCP_ENDPOINTS } from "../../shared/hosted-mcp.ts";
import { openCredentialBroker } from "../bot-box/broker.ts";
import { brokeredServer } from "../bot-box/broker-probe.ts";
import { probeMcpServer } from "../mcp-probe.ts";
import { githubFetch, githubRoute, networkProblem } from "./mcp-network.ts";

const url = HOSTED_MCP_ENDPOINTS.github;
const server = { url, headers: { Authorization: "Bearer disposable" }, type: "http" as const, enabled: true };
afterEach(() => vi.unstubAllEnvs());

it("limits desktop routing to the official endpoint, respecting explicit proxy and bypass settings", () => {
  const env = { HTTPS_PROXY: "http://proxy.invalid:3128" };
  expect(githubRoute(url, {}, "desktop")).toEqual({ pipe: "desktop" });
  expect(githubRoute(url, env, "desktop")).toEqual({ proxy: env.HTTPS_PROXY });
  expect(githubRoute(url, { ...env, no_proxy: ".githubcopilot.com:443" }, "desktop")).toEqual({ direct: true });
  for (const other of [url + "foo", url + "?target=other", "http://127.0.0.1", "https://api.githubcopilot.com.invalid/mcp/", HOSTED_MCP_ENDPOINTS.gmail]) {
    expect(githubRoute(other, env, "desktop")).toBeUndefined();
  }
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

it("fails closed when the desktop bridge is unavailable or the caller changes the URL", async () => {
  const fetch = githubFetch({ pipe: "unavailable" });
  await expect(fetch(url)).rejects.toThrow("Desktop network unavailable");
  await expect(fetch("https://example.invalid")).rejects.toThrow("Invalid GitHub MCP request");
});
