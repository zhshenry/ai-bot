import assert from "node:assert/strict";
import test from "node:test";

import { createServerConnect, probeServer } from "./server-probe.mjs";

const descriptor = (environmentId, label = "hetzner-1") => new Response(JSON.stringify({ environmentId, label, version: "0.1.147" }), { headers: { "content-type": "application/json" } });
const refused = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });

function fakeFetch(answers) {
  const asked = [];
  const fetch = async (url) => {
    asked.push(new URL(url).origin);
    const answer = answers[new URL(url).origin];
    if (!answer) throw refused();
    if (answer instanceof Error) throw answer;
    return answer();
  };
  return { fetch, asked };
}

test("a private address over http is found after https fails, and names the server", async () => {
  const { fetch, asked } = fakeFetch({ "http://192.168.1.20:8799": () => descriptor("env-a") });
  const found = await probeServer({ address: "192.168.1.20:8799", code: "abcd-efgh-jklm", fetch });
  assert.deepEqual(asked, ["https://192.168.1.20:8799", "http://192.168.1.20:8799"]);
  assert.deepEqual(found, { outcome: "found", origin: "http://192.168.1.20:8799", label: "hetzner-1", version: "0.1.147", transport: "private-http", code: "ABCD-EFGH-JKLM", credential: null });
});

test("failures are sorted into what the person can fix", async () => {
  assert.deepEqual(await probeServer({ address: "http://192.168.1.50:8799", fetch: fakeFetch({}).fetch }), { outcome: "problem", problem: "unreachable", host: "192.168.1.50:8799", reason: "refused" });
  const dns = Object.assign(new Error("net::ERR_NAME_NOT_RESOLVED"));
  assert.equal((await probeServer({ address: "maus.example.com", fetch: fakeFetch({ "https://maus.example.com": dns }).fetch })).problem, "dns");
  const cert = new Error("net::ERR_CERT_AUTHORITY_INVALID");
  assert.equal((await probeServer({ address: "maus.example.com", fetch: fakeFetch({ "https://maus.example.com": cert }).fetch })).problem, "certificate");
  const other = () => new Response("<html>", { status: 200 });
  assert.equal((await probeServer({ address: "maus.example.com", fetch: fakeFetch({ "https://maus.example.com": other }).fetch })).problem, "notMausBot");
  assert.deepEqual(await probeServer({ address: "http://203.0.113.9", fetch: fakeFetch({}).fetch }), { outcome: "problem", problem: "publicHttp", host: "203.0.113.9" });
  assert.deepEqual(await probeServer({ address: "ABCD-EFGH-JKLM", fetch: fakeFetch({}).fetch }), { outcome: "problem", problem: "codeOnly", code: "ABCD-EFGH-JKLM" });
});

test("a link to this computer is caught: nothing there, or this app's own workspace", async () => {
  assert.deepEqual(await probeServer({ address: "http://127.0.0.1:8799/pair#code=ABCD-EFGH-JKLM", fetch: fakeFetch({}).fetch }), { outcome: "problem", problem: "loopback", host: "127.0.0.1:8799" });
  const own = fakeFetch({ "http://127.0.0.1:18799": () => descriptor("mine") });
  assert.equal((await probeServer({ address: "http://127.0.0.1:18799", fetch: own.fetch, ownEnvironmentId: async () => "mine" })).problem, "loopback");
  const other = fakeFetch({ "http://127.0.0.1:8799": () => descriptor("a-server-here") });
  assert.equal((await probeServer({ address: "http://127.0.0.1:8799", fetch: other.fetch, ownEnvironmentId: async () => "mine" })).outcome, "found");
});

test("new pairing entry points stop before probing, prompting or saving", async () => {
  const calls = [];
  const connect = createServerConnect({ fetch: async () => { calls.push("fetch"); }, ownEnvironmentId: async () => "local", ask: async () => { calls.push("ask"); }, open: () => { calls.push("open"); }, t: (key) => key });
  for (const action of [connect.probe, connect.connect, connect.connectAsking]) await assert.rejects(action("https://example.com/pair#code=ABCD-EFGH-JKLM"), /devicesPage.pairing.pendingLine/);
  assert.deepEqual(calls, []);
});

test("another computer's desktop app (its Remote access answers 401) is named as a desktop app, not as no MausBot at all", async () => {
  const desktop = () => new Response(JSON.stringify({ error: "pair this device from Remote access settings on the host computer" }), { status: 401, headers: { "content-type": "application/json" } });
  assert.deepEqual(await probeServer({ address: "192.168.1.30:8799", fetch: fakeFetch({ "http://192.168.1.30:8799": desktop }).fetch, platform: "linux" }), { outcome: "problem", problem: "desktopApp", host: "192.168.1.30:8799" });
  assert.deepEqual(await probeServer({ address: "192.168.1.30:8799", fetch: fakeFetch({ "https://192.168.1.30:8799": desktop }).fetch, platform: "linux" }), { outcome: "problem", problem: "desktopApp", host: "192.168.1.30:8799" });
  // Any other refusal still reads as no MausBot server.
  const otherRefusal = () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
  assert.equal((await probeServer({ address: "maus.example.com", fetch: fakeFetch({ "https://maus.example.com": otherRefusal }).fetch })).problem, "notMausBot");
  const oddError = () => new Response(JSON.stringify({ error: { toString: null } }), { status: 401 });
  assert.equal((await probeServer({ address: "maus.example.com", fetch: fakeFetch({ "https://maus.example.com": oddError }).fetch })).problem, "notMausBot");
  const huge = () => new Response(JSON.stringify({ error: `pair this device from Remote access settings ${"x".repeat(5_000)}` }), { status: 401 });
  assert.equal((await probeServer({ address: "maus.example.com", fetch: fakeFetch({ "https://maus.example.com": huge }).fetch })).problem, "notMausBot");
});

test("a 401 body with no or a wrong Content-Length is read only up to the refusal limit", async () => {
  for (const headers of [{}, { "content-length": "10" }]) {
    let pulled = 0;
    let cancelled = false;
    const endless = () => new Response(new ReadableStream({
      pull(controller) { pulled += 1; controller.enqueue(new Uint8Array(1_024).fill(120)); },
      cancel() { cancelled = true; },
    }), { status: 401, headers });
    assert.equal((await probeServer({ address: "maus.example.com", fetch: fakeFetch({ "https://maus.example.com": endless }).fetch })).problem, "notMausBot");
    assert.equal(cancelled, true);
    assert.ok(pulled <= 8, `pulled ${pulled} chunks`);
  }
});

test("a 401 whose Content-Length is over the refusal limit is cancelled unread", async () => {
  let pulled = 0;
  let cancelled = false;
  const big = () => new Response(new ReadableStream({
    pull(controller) { pulled += 1; controller.enqueue(new Uint8Array(1_024).fill(120)); },
    cancel() { cancelled = true; },
  }, { highWaterMark: 0 }), { status: 401, headers: { "content-length": "1000000" } });
  assert.equal((await probeServer({ address: "maus.example.com", fetch: fakeFetch({ "https://maus.example.com": big }).fetch })).problem, "notMausBot");
  assert.equal(cancelled, true);
  assert.equal(pulled, 0);
});

test("a 401 body whose cancellation never settles does not hold up the probe", async () => {
  for (const headers of [{ "content-length": "1000000" }, {}]) {
    const stuck = () => new Response(new ReadableStream({
      pull(controller) { controller.enqueue(new Uint8Array(1_024).fill(120)); },
      cancel() { return new Promise(() => {}); },
    }, { highWaterMark: 0 }), { status: 401, headers });
    assert.equal((await probeServer({ address: "maus.example.com", fetch: fakeFetch({ "https://maus.example.com": stuck }).fetch })).problem, "notMausBot");
  }
});
