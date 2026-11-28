import test from "node:test";
import assert from "node:assert/strict";
import { COMPANY_PROBE, PUBLIC_PROBE, createNetworkEnvironment } from "./network-environment.mjs";

const companyResponse = () => Response.json({ code: 0, data: { records: [] } });
const publicResponse = () => Response.json({ ok: true });

test("confirmed company access wins; public-only and unconfirmed networks stay distinct", async () => {
  for (const [company, online, kind] of [[true, true, "intranet"], [true, false, "intranet"], [false, true, "public"], [false, false, "unknown"]]) {
    const environment = createNetworkEnvironment({ request: async (url, options) => {
      assert.equal(options.redirect, "error");
      assert.equal(options.credentials, "omit");
      assert.ok(options.signal instanceof AbortSignal);
      return url === COMPANY_PROBE ? (company ? companyResponse() : Response.json({ code: 1 }))
        : (assert.equal(url, PUBLIC_PROBE), online ? publicResponse() : Response.json({ ok: false }));
    }, clock: () => 123, networkKey: () => "wifi" });
    assert.deepEqual(await environment.read(), { kind, company, online, checkedAt: 123 });
  }
});

test("login pages, proxy errors and malformed company payloads do not prove intranet access", async () => {
  for (const response of [new Response("<html>login</html>"), new Response("proxy", { status: 502 }), Response.json({ code: 1, data: { records: [] } }), Response.json({ code: 0, data: {} }), Response.json(null)]) {
    const environment = createNetworkEnvironment({ request: async (url) => url === COMPANY_PROBE ? response : publicResponse() });
    assert.equal((await environment.read()).kind, "public");
  }
  const environment = createNetworkEnvironment({ request: async (url) => url === COMPANY_PROBE ? Response.json({ code: "0", data: { records: [] } }) : publicResponse() });
  assert.equal((await environment.read()).kind, "intranet");
});

test("an unconfirmed public endpoint and transport failures are not called a public network", async () => {
  for (const response of [new Response("<html>login</html>"), new Response("proxy", { status: 502 }), Response.json({ ok: "true" }), Response.json({}), Response.json(null)]) {
    const environment = createNetworkEnvironment({ request: async (url) => {
      if (url === COMPANY_PROBE) throw new Error("unreachable");
      return response;
    } });
    assert.equal((await environment.read()).kind, "unknown");
  }
  const environment = createNetworkEnvironment({ request: async () => { throw new DOMException("Timed out", "TimeoutError"); } });
  assert.equal((await environment.read()).kind, "unknown");
});

test("polls share probes, cache for ten minutes and recheck on topology changes or explicit refresh", async () => {
  let calls = 0, time = 0, key = "wifi";
  const environment = createNetworkEnvironment({ request: async (url) => {
    calls++;
    return url === COMPANY_PROBE ? companyResponse() : publicResponse();
  }, clock: () => time, networkKey: () => key });
  await Promise.all([environment.read(), environment.read()]);
  assert.equal(calls, 2);
  await environment.read(); assert.equal(calls, 2);
  time = 600_000; await environment.read(); assert.equal(calls, 4);
  key = "vpn"; await environment.read(); assert.equal(calls, 6);
  await environment.read(true); assert.equal(calls, 8);
});

test("a late company response cannot replace the new public network", async () => {
  let key = "company";
  const waits = [];
  const environment = createNetworkEnvironment({ request: () => new Promise((resolve) => waits.push(resolve)), networkKey: () => key });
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
  const environment = createNetworkEnvironment({ request: async (url) => {
    calls++;
    key = "new";
    return url === COMPANY_PROBE ? companyResponse() : publicResponse();
  }, networkKey: () => key });
  assert.equal((await environment.read()).kind, "intranet");
  assert.equal(calls, 4);
});
