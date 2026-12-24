import test from "node:test";
import assert from "node:assert/strict";
import { PUBLIC_PROBE, createNetworkEnvironment } from "./network-environment.mjs";

const publicResponse = () => Response.json({ ok: true });
const address = ip => ({ family: "IPv4", internal: false, address: ip });
const fixture = options => createNetworkEnvironment({
  interfaces: () => ({ wifi: [address("10.1.2.3")] }),
  runPing: async () => { throw new Error("ping unavailable"); },
  ...options,
});

test("enterprise-only checks never send HTTP requests, including on forced refresh", async () => {
  const calls = [];
  let reachable = false;
  const network = fixture({
    companyOnly: true,
    runPing: async () => ({ stdout: reachable ? "TTL=64" : "Destination host unreachable." }),
    request: async url => { calls.push(url); return publicResponse(); },
  });
  assert.equal((await network.read()).kind, "unknown");
  reachable = true;
  assert.equal((await network.read(true)).kind, "intranet");
  assert.deepEqual(calls, []);
});

test("only W3 confirms intranet access and the independent public check never receives an adapter address", async () => {
  for (const company of [true, false]) for (const online of [true, false]) {
    const calls = [];
    const environment = fixture({ runPing: async (command, args, options) => {
      calls.push([args.at(-1), options.windowsHide, options.timeout]);
      return { stdout: company ? "Reply from 10.1.2.4: bytes=32 time=1ms TTL=64" : "Destination host unreachable." };
    }, request: async (url, options) => {
      calls.push([url, options.redirect, options.credentials, options.cache, options.signal instanceof AbortSignal, options.body, options.headers]);
      return Response.json({ ok: online });
    }, clock: () => 123, networkKey: () => "wifi" });
    const result = environment.read();
    assert.deepEqual(calls, [["w3.huawei.com", true, 2500], [PUBLIC_PROBE, "error", "omit", "no-store", true, undefined, undefined]]);
    assert.deepEqual(await result, { kind: company ? "intranet" : online ? "public" : "unknown", company, online, checkedAt: 123 });
  }
});

test("a VPN adapter change rechecks W3 without adding an IP lookup", async () => {
  const adapters = { Docker: [address("10.0.0.9")], wifi: [address("169.254.1.2")], lo: [address("127.0.0.1")] };
  const calls = [];
  const environment = fixture({
    interfaces: () => adapters,
    runPing: async () => ({ stdout: adapters.vpn ? "ttl=65" : "" }),
    request: async url => { calls.push(url); return publicResponse(); },
  });
  assert.equal((await environment.read()).kind, "public");
  adapters.wifi.push(address("192.168.0.3"));
  adapters.vpn = [address("10.1.2.3")];
  assert.equal((await environment.read()).kind, "intranet");
  assert.deepEqual(calls, [PUBLIC_PROBE, PUBLIC_PROBE]);
});

test("an unconfirmed public endpoint and transport failures are not called a public network", async () => {
  for (const response of [new Response("<html>login</html>"), new Response("proxy", { status: 502 }), Response.json({ ok: "true" }), Response.json({}), Response.json(null)]) {
    const environment = fixture({ request: async () => response });
    assert.equal((await environment.read()).kind, "unknown");
  }
  const environment = fixture({ request: async () => { throw new DOMException("Timed out", "TimeoutError"); } });
  assert.equal((await environment.read()).kind, "unknown");
});

test("polls share probes, cache for 30 seconds and recheck on topology changes or explicit refresh", async () => {
  let calls = 0, time = 0, key = "wifi";
  const environment = fixture({ request: async () => {
    calls++;
    return publicResponse();
  }, clock: () => time, networkKey: () => key });
  await Promise.all([environment.read(), environment.read()]);
  assert.equal(calls, 1);
  time = 29_999; await environment.read(); assert.equal(calls, 1);
  time = 30_000; await environment.read(); assert.equal(calls, 2);
  key = "vpn"; await environment.read(); assert.equal(calls, 3);
  await environment.read(true); assert.equal(calls, 4);
});

test("a late W3 response cannot replace the new public network", async () => {
  let key = "company";
  const waits = [];
  const environment = fixture({ runPing: () => new Promise(resolve => waits.push(resolve)), request: publicResponse, networkKey: () => key });
  const old = environment.read();
  key = "public";
  const fresh = environment.read();
  waits[1]({ stdout: "" });
  assert.equal((await fresh).kind, "public");
  waits[0]({ stdout: "TTL=64" });
  assert.equal((await old).kind, "public");
  assert.equal((await environment.read()).kind, "public");
});

test("a topology change during detection is checked again before returning", async () => {
  let key = "old", calls = 0;
  const environment = fixture({ runPing: async () => {
    calls++;
    key = "new";
    return { stdout: "TTL=64" };
  }, request: publicResponse, networkKey: () => key });
  assert.equal((await environment.read()).kind, "intranet");
  assert.equal(calls, 2);
});

test("W3 reads TTL even when the localized output is garbled or missing a space", async () => {
  for (const stdout of ["来自 10.0.0.1 的回复: 时间=8ms TTL=123", "�8msTTL=123", "�TTL=123", "TTL expired in transit.", "TTL=0", "TTL=999"]) {
    const network = fixture({ companyOnly: true, runPing: async () => ({ stdout }) });
    assert.equal((await network.read()).company, stdout.endsWith("TTL=123"));
  }
});
