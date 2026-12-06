import { afterEach, expect, test } from "vitest";
import { createServer, type ServerResponse } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NativeOfficeConnections } from "./connections.ts";
import { ChatMcpClient } from "../drivers/chat-mcp-tools.ts";
import { removeTempDir } from "../testing/cleanup.ts";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { delete process.env.AI_BOT_TEST_OFFICE_ORIGIN; for (const close of cleanup.splice(0).reverse()) await close(); });

async function fixture() {
  let owner = "z00123456", health = "ready", expireReads = 0, brokenRead = false, uncertainWrite = false, switchedAfterRefresh = false;
  let login: ServerResponse | undefined, refreshGate: Promise<unknown> | undefined;
  const calls: string[][] = [], servers: Record<string, any> = {}, changes: string[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk);
    const { args } = JSON.parse(Buffer.concat(chunks).toString()) as { args: string[] }; calls.push(args);
    if (args[0] === "auth" && args[1] === "login") { login = res; res.write("+--------+\n| █ ▄ █ |\n+--------+\n"); return; }
    if (args[0] === "auth") return res.end(health === "client-closed" ? "cannot connect to WeLink PC" : `UID: ${owner}\nUser Token: ${health === "ready" ? "valid (expires in 1h)" : "expired"}\nRefresh Token: ${health === "refreshable" || health === "ready" ? "valid" : "expired"}`);
    if (args[0] === "im" && args[1] === "query-recent-conversation") {
      await refreshGate; health = "ready"; if (switchedAfterRefresh) owner = "z00987654"; return res.end("{}");
    }
    if (args[0] === "mail") {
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
  await connection.connect("welink"); connection.start();
  async function client() {
    const next = new ChatMcpClient({ ...servers.welink, env: { HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home } }); cleanup.push(() => next.close());
    await next.call("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "recovery-fixture", version: "1" } }, new AbortController().signal, 10_000); return next;
  }
  return { connection, servers, changes, calls, client, owner(value: string) { owner = value; }, health(value: string) { health = value; }, expireReads(value = 1) { expireReads = value; }, brokenRead() { brokenRead = true; }, uncertainWrite() { uncertainWrite = true; }, switchAfterRefresh() { switchedAfterRefresh = true; },
    holdRefresh(gate: Promise<unknown>) { refreshGate = gate; }, confirm() { health = "ready"; login!.end("Login successful"); },
    reads: () => calls.filter(args => args[0] === "mail"), writes: () => calls.filter(args => args[0] === "im" && args[1] === "send-to-user"), renewals: () => calls.filter(args => args[0] === "im" && args[1] === "query-recent-conversation"),
  };
}
const read = { name: "WELINK_READ", arguments: { service: "mail", subcommand: "list", args: ["--max", "5"] } };
const write = { name: "WELINK_WRITE", arguments: { service: "im", subcommand: "send-to-user", args: ["--receiver", "fixture", "--text", "fixture"] } };
const signal = () => new AbortController().signal;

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
