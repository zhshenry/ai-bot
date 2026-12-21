import test from "node:test";
import assert from "node:assert/strict";
import { COMPANY_PROBE, PUBLIC_PROBE, createNetworkEnvironment } from "./network-environment.mjs";

const companyResponse = () => Response.json({ network_l1: "g" });
const publicResponse = () => Response.json({ ok: true });
const idata = COMPANY_PROBE + "?ip=10.1.2.3";
const address = ip => ({ family: "IPv4", internal: false, address: ip });
const fixture = options => createNetworkEnvironment({
  interfaces: () => ({ wifi: [address("10.1.2.3")] }),
  runPing: async () => { throw new Error("ping unavailable"); },
  ...options,
});

test("enterprise-only checks do not contact the public health endpoint", async () => {
  const calls = [];
  const network = fixture({ companyOnly: true, request: async url => { calls.push(url); return companyResponse(); } });
  assert.equal((await network.read()).company, true);
  assert.deepEqual(calls, [idata]);
});

test("W3 or iData wins even on a dual network, with no network zone or adapter details returned", async () => {
  for (const w3 of [true, false]) for (const api of [true, false]) for (const online of [true, false]) {
    const calls = [];
    const environment = fixture({ runPing: async (command, args, options) => {
      calls.push([args.at(-1), options.windowsHide, options.timeout]);
      return { stdout: w3 ? "Reply from 10.1.2.4: bytes=32 time=1ms TTL=64" : "Destination host unreachable." };
    }, request: async (url, options) => {
      calls.push([url, options.redirect, options.credentials, options.cache, options.signal instanceof AbortSignal]);
      return url === idata ? (api ? companyResponse() : Response.json({ code: 401 })) : Response.json({ ok: online });
    }, clock: () => 123, networkKey: () => "wifi" });
    const result = environment.read();
    assert.deepEqual(calls, [["w3.huawei.com", true, 2500], [idata, "error", "omit", "no-store", true], [PUBLIC_PROBE, "error", "omit", "no-store", true]]);
    const company = api || w3;
    assert.deepEqual(await result, { kind: company ? "intranet" : online ? "public" : "unknown", company, online, checkedAt: 123 });
  }
});

test("login pages, proxy errors and malformed company payloads do not prove intranet access", async () => {
  for (const response of [new Response("<html>login</html>"), new Response("proxy", { status: 502 }), Response.json({ code: 401, network_l1: "g" }),
    Response.json({ network_l1: "g" }, { status: 401 }), Response.json({ code: 0, data: { records: [] } }), Response.json({ network_l1: " " }),
    Response.json({ network_l1: 1 }), Response.json({ network_l1: "g", success: false }), Response.json(null)]) {
    const environment = fixture({ request: async (url) => url === idata ? response : publicResponse() });
    assert.equal((await environment.read()).kind, "public");
  }
  const environment = fixture({ request: async (url) => url === idata ? Response.json({ network_l1: "y" }) : publicResponse() });
  assert.equal((await environment.read()).kind, "intranet");
});

test("iData prefers the corporate adapter, skips virtual and link-local addresses, and is optional without IPv4", async () => {
  const adapters = { Docker: [address("10.0.0.9")], wifi: [address("169.254.1.2")], lo: [address("127.0.0.1")] };
  const calls = [];
  const environment = fixture({ interfaces: () => adapters, request: async url => {
    calls.push(url);
    return url === idata ? companyResponse() : publicResponse();
  } });
  assert.equal((await environment.read()).kind, "public");
  assert.deepEqual(calls, [PUBLIC_PROBE]);
  adapters.wifi.push(address("192.168.0.3"));
  adapters.vpn = [address("10.1.2.3")];
  assert.equal((await environment.read()).kind, "intranet");
  assert.deepEqual(calls, [PUBLIC_PROBE, idata, PUBLIC_PROBE]);
});

test("an unconfirmed public endpoint and transport failures are not called a public network", async () => {
  for (const response of [new Response("<html>login</html>"), new Response("proxy", { status: 502 }), Response.json({ ok: "true" }), Response.json({}), Response.json(null)]) {
    const environment = fixture({ request: async (url) => {
      if (url === idata) throw new Error("unreachable");
      return response;
    } });
    assert.equal((await environment.read()).kind, "unknown");
  }
  const environment = fixture({ request: async () => { throw new DOMException("Timed out", "TimeoutError"); } });
  assert.equal((await environment.read()).kind, "unknown");
});

test("polls share probes, cache for 30 seconds and recheck on topology changes or explicit refresh", async () => {
  let calls = 0, time = 0, key = "wifi";
  const environment = fixture({ request: async (url) => {
    calls++;
    return url === idata ? companyResponse() : publicResponse();
  }, clock: () => time, networkKey: () => key });
  await Promise.all([environment.read(), environment.read()]);
  assert.equal(calls, 2);
  time = 29_999; await environment.read(); assert.equal(calls, 2);
  time = 30_000; await environment.read(); assert.equal(calls, 4);
  key = "vpn"; await environment.read(); assert.equal(calls, 6);
  await environment.read(true); assert.equal(calls, 8);
});

test("a late company response cannot replace the new public network", async () => {
  let key = "company";
  const waits = [];
  const environment = fixture({ request: () => new Promise((resolve) => waits.push(resolve)), networkKey: () => key });
  const old = environment.read();
  key = "public";
  const fresh = environment.read();
  waits[2](Response.json({ code: 1 })); waits[3](publicResponse());
  assert.equal((await fresh).kind, "public");
  waits[0](companyResponse()); waits[1](publicResponse());
  assert.equal((await old).kind, "public");
  assert.equal((await environment.read()).kind, "public");
});

test("a topology change during detection is checked again before returning", async () => {
  let key = "old", calls = 0;
  const environment = fixture({ request: async (url) => {
    calls++;
    key = "new";
    return url === idata ? companyResponse() : publicResponse();
  }, networkKey: () => key });
  assert.equal((await environment.read()).kind, "intranet");
  assert.equal(calls, 4);
});
