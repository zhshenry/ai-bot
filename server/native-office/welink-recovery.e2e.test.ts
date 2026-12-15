import { afterEach, expect, test } from "vitest";
import { createServer, type ServerResponse } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { NativeOfficeConnections } from "./connections.ts";
import { ChatMcpClient } from "../drivers/chat-mcp-tools.ts";
import { removeTempDir } from "../testing/cleanup.ts";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { delete process.env.AI_BOT_TEST_OFFICE_ORIGIN; for (const close of cleanup.splice(0).reverse()) await close(); });

async function fixture() {
  let owner = "z00123456", health = "ready", expireReads = 0, brokenRead = false, uncertainWrite = false, switchedAfterRefresh = false, modern = false;
  let login: ServerResponse | undefined, refreshGate: Promise<unknown> | undefined, refreshFailure: string | undefined, statusFailure = false;
  const calls: string[][] = [], servers: Record<string, any> = {}, changes: string[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
    const { args } = JSON.parse(Buffer.concat(chunks).toString()) as { args: string[] }; calls.push(args);
    if (args[0] === "auth" && args[1] === "login") { login = res; res.write("+--------+\n| █ ▄ █ |\n+--------+\n"); return; }
    if (args[0] === "auth" && modern && ["ready", "refreshable"].includes(health)) { if (statusFailure && health === "refreshable") res.statusCode = 401; return res.end(`UID: ${owner}\nUser Token: ${health === "ready" ? "valid (expires in 29m33s)" : "EXPIRED\nHint: Token will auto-refresh on next command."}`); }
    if (args[0] === "auth") return res.end(health === "client-closed" ? "cannot connect to WeLink PC" : `UID: ${owner}\nUser Token: ${health === "ready" ? "valid (expires in 1h)" : "expired"}\nRefresh Token: ${health === "refreshable" || health === "ready" ? "valid" : "expired"}`);
    if (args[0] === "im" && args[1] === "query-recent-conversation") {
      await refreshGate; if (refreshFailure) { res.statusCode = 401; return res.end(refreshFailure); }
      health = "ready"; if (switchedAfterRefresh) owner = "z00987654"; return res.end("{}");
    }
    if (args[0] === "search") {
      if (expireReads > 0 || brokenRead) { expireReads--; if (!brokenRead) health = "refreshable"; res.statusCode = 401; return res.end("token expired"); }
      return res.end('{"code":200,"data":[{"subject":"FIXTURE_MAIL"}]}');
    }
    if (uncertainWrite) { health = "refreshable"; return res.end("uncertain receipt"); }
    res.end('{"code":200}');
  });
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`; process.env.AI_BOT_TEST_OFFICE_ORIGIN = origin;
  cleanup.push(async () => { server.closeAllConnections(); await new Promise<void>(done => server.close(() => done())); });
  const home = mkdtempSync(join(tmpdir(), "aibot-welink-recovery-")); cleanup.push(() => removeTempDir(home));
  const connection = new NativeOfficeConnections({ supported: true, servers: () => servers, config: {
    add(name: string, spec: any) { changes.push("add"); servers[name] = spec; return { status: 201, body: {} }; },
    remove(name: string) { changes.push("remove"); delete servers[name]; return { status: 200, body: {} }; },
  } }); cleanup.push(() => connection.close());
  await connection.connect("welink"); connection.start(); await connection.check("welink", true);
  async function client(direct = false) {
    const spec = servers.welink, wrapper = join(home, "direct-office.mjs");
    if (direct) writeFileSync(wrapper, `await import(${JSON.stringify(pathToFileURL(spec.args[0]).href)});`);
    const next = new ChatMcpClient({ ...spec, ...(direct ? { args: [wrapper, ...spec.args.slice(1)] } : {}), env: { HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home } }); cleanup.push(() => next.close());
    await next.call("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "recovery-fixture", version: "1" } }, new AbortController().signal, 10_000); return next;
  }
  return { connection, servers, changes, calls, client, modern(failed = false) { modern = true; statusFailure = failed; }, owner(value: string) { owner = value; }, health(value: string) { health = value; }, expireReads(value = 1) { expireReads = value; }, brokenRead() { brokenRead = true; }, uncertainWrite() { uncertainWrite = true; }, switchAfterRefresh() { switchedAfterRefresh = true; },
    refreshFailure(value?: string) { refreshFailure = value; },
    holdRefresh(gate: Promise<unknown>) { refreshGate = gate; }, confirm() { health = "ready"; login!.end("Login successful"); },
    reads: () => calls.filter(args => args[0] === "search"), writes: () => calls.filter(args => args[0] === "im" && args[1] === "send-to-user"), renewals: () => calls.filter(args => args[0] === "im" && args[1] === "query-recent-conversation"),
  };
}
const read = { name: "WELINK_READ", arguments: { service: "search", subcommand: "person", args: ["--text", "fixture"] } };
const write = { name: "WELINK_WRITE", arguments: { service: "im", subcommand: "send-to-user", args: ["--receiver", "fixture", "--text", "fixture"] } };
const signal = () => new AbortController().signal;

test.each([false, true])("new-format expired status recovers through the real MCP child (direct=%s)", async direct => {
  const f = await fixture(), next = await f.client(direct); f.modern(); f.health("refreshable");
  const result = await next.call("tools/call", read, signal(), 10_000);
  expect(JSON.stringify(result)).toContain("FIXTURE_MAIL"); expect(f.renewals()).toHaveLength(1); expect(f.reads()).toHaveLength(1);
  expect(f.calls.some(args => args[0] === "auth" && args[1] === "login")).toBe(false);
});

test.each([false, true])("an expired diagnostic with a nonzero status recovers through the real MCP child (direct=%s)", async direct => {
  const f = await fixture(), next = await f.client(direct); f.modern(true); f.health("refreshable");
  expect(JSON.stringify(await next.call("tools/call", read, signal(), 10_000))).toContain("FIXTURE_MAIL");
  expect(f.renewals()).toHaveLength(1); expect(f.reads()).toHaveLength(1);
  expect(f.calls.some(args => args[0] === "auth" && args[1] === "login")).toBe(false);
});

test("a direct MCP child shares one new-format renewal across concurrent reads", async () => {
  const f = await fixture(), next = await f.client(true); f.modern(); f.health("refreshable"); let release!: () => void;
  f.holdRefresh(new Promise<void>(done => { release = done; }));
  const pending = [next.call("tools/call", read, signal(), 10_000), next.call("tools/call", read, signal(), 10_000)];
  await expect.poll(() => f.renewals().length).toBe(1); release();
  const results = await Promise.all(pending); expect(results.every(result => JSON.stringify(result).includes("FIXTURE_MAIL"))).toBe(true);
  expect(f.renewals()).toHaveLength(1); expect(f.reads()).toHaveLength(2);
});

test("a new-format renewal before a confirmed write never replays that write", async () => {
  const f = await fixture(), next = await f.client(); f.modern(); f.health("refreshable");
  expect(JSON.stringify(await next.call("tools/call", write, signal(), 10_000))).toContain("confirmed");
  expect(f.renewals()).toHaveLength(1); expect(f.writes()).toHaveLength(1);
});

test("a direct new-format renewal that switches accounts refuses the business read", async () => {
  const f = await fixture(), next = await f.client(true); f.modern(); f.health("refreshable"); f.switchAfterRefresh();
  const result = await next.call("tools/call", read, signal(), 10_000) as { isError?: boolean; content: Array<{ text: string }> };
  expect(result.isError).toBe(true); expect(JSON.parse(result.content[0]!.text)).toMatchObject({ error: { code: "account_changed" } });
  expect(f.reads()).toHaveLength(0); expect(f.renewals()).toHaveLength(1);
});

test("a fresh login clears a direct MCP child's rejected-renewal state for the next expiry", async () => {
  const f = await fixture(), next = await f.client(true); f.modern(); f.health("refreshable"); f.refreshFailure("Refresh Token: revoked");
  expect(await next.call("tools/call", read, signal(), 10_000)).toMatchObject({ isError: true }); expect(f.renewals()).toHaveLength(1);
  f.health("ready"); f.refreshFailure();
  expect(JSON.stringify(await next.call("tools/call", read, signal(), 10_000))).toContain("FIXTURE_MAIL");
  f.health("refreshable");
  expect(JSON.stringify(await next.call("tools/call", read, signal(), 10_000))).toContain("FIXTURE_MAIL");
  expect(f.renewals()).toHaveLength(2); expect(f.reads()).toHaveLength(2);
});

test("real MCP read recovers an expired token and replays only that read once", async () => {
  const f = await fixture(), client = await f.client(); f.expireReads();
  const result = await client.call("tools/call", read, signal(), 10_000);
  expect(JSON.stringify(result)).toContain("FIXTURE_MAIL"); expect(f.reads()).toHaveLength(2); expect(f.renewals()).toHaveLength(1);
  expect(f.connection.status("welink")).toMatchObject({ connected: true, configured: true, auth: { state: "ready" } });
});

test("a second read failure is returned without another retry", async () => {
  const f = await fixture(), client = await f.client(); f.expireReads(2);
  expect(await client.call("tools/call", read, signal(), 10_000)).toMatchObject({ isError: true });
  expect(f.reads()).toHaveLength(2); expect(f.renewals()).toHaveLength(1);
});

test("ordinary operation failure without login recovery does not repeat the read", async () => {
  const f = await fixture(), client = await f.client(); f.brokenRead();
  expect(await client.call("tools/call", read, signal(), 10_000)).toMatchObject({ isError: true });
  expect(f.reads()).toHaveLength(1); expect(f.renewals()).toHaveLength(0);
});

test("an uncertain confirmed write is not replayed, even after login recovers", async () => {
  const f = await fixture(), client = await f.client(); f.uncertainWrite();
  expect(JSON.stringify(await client.call("tools/call", write, signal(), 10_000))).toContain('unknown');
  expect(f.writes()).toHaveLength(1); expect(f.renewals()).toHaveLength(0);
  await f.connection.check("welink", true); expect(f.renewals()).toHaveLength(1); expect(f.writes()).toHaveLength(1);
});

test("separate Bot MCP clients and the background check share a renewal", async () => {
  const f = await fixture(), clients = await Promise.all([f.client(), f.client()]); let release!: () => void;
  f.holdRefresh(new Promise<void>(done => { release = done; })); f.health("refreshable");
  const pending = [f.connection.check("welink", true), ...clients.map(client => client.call("tools/call", read, signal(), 10_000))];
  await expect.poll(() => f.renewals().length).toBe(1); release(); await Promise.all(pending);
  expect(f.renewals()).toHaveLength(1); expect(f.reads()).toHaveLength(2);
});

test("an account switch during renewal blocks business operations", async () => {
  const f = await fixture(), client = await f.client(); f.health("refreshable"); f.switchAfterRefresh();
  await expect(client.call("tools/call", read, signal(), 10_000)).rejects.toThrow("account-changed"); expect(f.reads()).toHaveLength(0);
  expect(f.connection.status("welink")).toMatchObject({ configured: true, connected: false, account: "z00123456", auth: { state: "account-changed" } });
});

test("reauthorization preserves the saved server, options and Bot access, and cannot replace its account", async () => {
  const f = await fixture(); f.servers.welink.tools = { WELINK_WRITE: { enabled: true } }; f.servers.welink.alwaysLoad = true;
  const saved = JSON.stringify(f.servers.welink); f.health("logged-out"); await f.connection.check("welink", true);
  expect(f.connection.status("welink")).toMatchObject({ connected: false, configured: true, auth: { state: "needs-login" } });
  f.connection.authorize(); await expect.poll(() => f.connection.status("welink").login?.qr).toContain("+--------+");
  f.owner("z00987654"); f.confirm(); await expect.poll(() => f.connection.status("welink").login?.state).toBe("failed");
  expect(f.connection.status("welink").auth?.state).toBe("account-changed"); expect(JSON.stringify(f.servers.welink)).toBe(saved);
  f.connection.authorize(); await expect.poll(() => f.connection.status("welink").login?.qr).toContain("+--------+"); f.owner("z00123456"); f.confirm();
  await expect.poll(() => f.connection.status("welink").connected).toBe(true); expect(JSON.stringify(f.servers.welink)).toBe(saved); expect(f.changes).toEqual(["add"]);
});

test("disconnect during renewal cancels it and prevents in-flight and later calls", async () => {
  const f = await fixture(), client = await f.client(); let release!: () => void;
  f.holdRefresh(new Promise<void>(done => { release = done; })); f.health("refreshable");
  const pending = client.call("tools/call", read, signal(), 10_000); const rejected = expect(pending).rejects.toThrow();
  await expect.poll(() => f.renewals().length).toBe(1); await f.connection.disconnect("welink"); release(); await rejected;
  const count = f.calls.length; await f.connection.check("welink", true); expect(f.calls).toHaveLength(count); expect(f.reads()).toHaveLength(0);
  await expect(client.call("tools/call", read, signal(), 10_000)).rejects.toThrow("connection changed"); expect(f.reads()).toHaveLength(0);
});

test("disabled or replaced MCP bindings cannot use a stale client", async () => {
  const f = await fixture(), client = await f.client(); f.servers.welink.enabled = false;
  await expect(client.call("tools/call", read, signal(), 10_000)).rejects.toThrow("connection changed");
  f.servers.welink.enabled = true; f.servers.welink.args[3] = "z00987654";
  await expect(client.call("tools/call", read, signal(), 10_000)).rejects.toThrow("connection changed"); expect(f.reads()).toHaveLength(0);
});
