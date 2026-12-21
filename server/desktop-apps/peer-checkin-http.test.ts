import { createServer } from "node:http";
import { afterEach, expect, test } from "vitest";
import { checkinBody, peerCheckinRequest } from "./peer-checkin-http.ts";

const servers: Array<() => Promise<void>> = [];
test.each([[401, 0, "auth"], [403, "TOKEN_EXPIRE", "auth"], [403, 0, "denied"], [200, "9095", "denied"], [200, 11140, "denied"]] as const)("HTTP %s code %s reports %s", (status, code, problem) => {
  expect(() => checkinBody({ status, body: { code }, date: null })).toThrow(expect.objectContaining({ problem }));
});
afterEach(async () => { for (const close of servers.splice(0)) await close(); });
test.each([{ status: 200, code: 9074 }, { status: 403, code: "9074" }, { status: 429, code: undefined }])("provider saturation is temporary busy, not a device or login failure: %j", ({ status, code }) => {
  expect(() => checkinBody({ status, body: { code }, date: null })).toThrow(expect.objectContaining({ problem: "busy" }));
});
test.each(["redirect", "large", "broken"])("independent check-in rejects %s responses", async mode => {
  let calls = 0;
  const server = createServer((_req, res) => {
    calls++;
    if (mode === "redirect") { res.writeHead(302, { location: "https://untrusted.example/token" }).end(); return; }
    res.end(mode === "large" ? `{"data":"${"x".repeat(513 * 1024)}"}` : "{broken");
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  servers.push(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  const request = peerCheckinRequest("qoder-cn-desktop", `http://127.0.0.1:${(server.address() as { port: number }).port}`);
  await expect(request("/fixture", "GET", AbortSignal.timeout(3000))).rejects.toHaveProperty("problem", mode === "redirect" ? "network" : "protocol");
  expect(calls).toBe(1);
});

test("request transport cannot be redirected to an arbitrary origin or absolute path", async () => {
  expect(() => peerCheckinRequest("qoder-cn-desktop", "https://untrusted.example")).toThrow("protocol");
  const request = peerCheckinRequest("qoder-cn-desktop");
  await expect(request("https://untrusted.example", "GET", AbortSignal.timeout(1000))).rejects.toHaveProperty("problem", "protocol");
  await expect(request("//untrusted.example", "GET", AbortSignal.timeout(1000))).rejects.toHaveProperty("problem", "protocol");
});
