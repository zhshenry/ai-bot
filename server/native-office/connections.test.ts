import { afterEach, describe, expect, test } from "vitest";
import { createServer } from "node:http";
import { listenForFetch } from "../testing/http-listen.ts";
import { NativeOfficeConnections } from "./connections.ts";
import { officeEnvironment, officeRunner, welinkAccount } from "./cli.ts";
import { callWelink } from "./tools.ts";
import { nativeOfficeApp, isNativeOfficeWrite } from "../../shared/native-office.ts";
import { weclawAccount } from "./meeting-content.ts";
import { nativeOfficeRoutes } from "../routes/native-office.ts";
import { PASS } from "../routes/table.ts";
import { autoVerdict } from "../auto-approve.ts";
import { resolveCliSpawn } from "../env-path.ts";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { delete process.env.AI_BOT_TEST_OFFICE_ORIGIN; for (const fn of cleanup.splice(0).reverse()) await fn(); });
async function fixture() {
  const calls: Array<{ id: string; args: string[] }> = []; let account = "z00123456", loggedIn = true, receipt = '{"code":200}', loginResponse: import("node:http").ServerResponse | undefined;
  let authRaw: string | undefined, authStatus = 200, probeStatus = 200, renewal = () => {};
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk); const { args } = JSON.parse(Buffer.concat(chunks).toString());
    const id = req.url!.slice(1); calls.push({ id, args });
    if (args[0] === "auth" && args[1] === "login") { loginResponse = res; res.write("+--------+\n| █ ▄ █ |\n+--------+\n"); return; }
    if (args[0] === "auth") { res.statusCode = authStatus; return res.end(authRaw ?? (loggedIn ? `UID: ${account}\nUser Token: valid (expires in 1h)\n` : "User Token: expired")); }
    if (args[0] === "im" && args[1] === "query-recent-conversation") { renewal(); res.statusCode = probeStatus; return res.end(probeStatus === 200 ? "{}" : "owned fixture network unavailable"); }
    if (args[0] === "whoami") return res.end(JSON.stringify({ status: "success", answer: JSON.stringify({ account }) }));
    res.end(receipt);
  });
  await listenForFetch(server);
  const origin = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`;
  process.env.AI_BOT_TEST_OFFICE_ORIGIN = origin;
  cleanup.push(async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); });
  return { calls, origin, switch(value: string) { account = value; }, loggedIn(value: boolean) { loggedIn = value; }, receipt(value: string) { receipt = value; }, auth(value: string, code = 200) { authRaw = value; authStatus = code; }, renewal(value: () => void) { renewal = value; }, probeStatus(value: number) { probeStatus = value; }, confirm() { loggedIn = true; loginResponse!.end("Login successful\n"); }, hasLogin: () => Boolean(loginResponse) };
}
function host(mailSource?: ConstructorParameters<typeof NativeOfficeConnections>[0]["mailSource"]) {
  const servers: Record<string, any> = {};
  const config = { add(name: string, spec: any) { servers[name] = spec; return { status: 201, body: {} }; }, remove(name: string) { delete servers[name]; return { status: 200, body: {} }; } };
  const connection = new NativeOfficeConnections({ supported: true, servers: () => servers, config, mailSource }); cleanup.push(() => connection.close()); return { servers, connection };
}

describe("native office connections", () => {
  test("mail availability stays closed without evidence and does not invoke mail commands", async () => {
    const f = await fixture(), { connection } = host();
    expect(connection.mailAvailability()).toEqual({ mailbox: null, send: false });
    await connection.connect("welink");
    expect(connection.mailAvailability()).toMatchObject({ account: "z00123456", mailbox: null, send: false });
    expect(f.calls.some(call => call.args[0] === "mail")).toBe(false);
  });
  test("mail confirmation availability follows verified source and disappears on disconnect", async () => {
    const f = await fixture();
    const { connection } = host(binding => ({ key: "fixture", account: binding.account, build: "isolated-fixture", cliVersion: null, compatible: true,
      verification: { mailbox: "sender@example.com", readOnly: true, send: true, download: false, allowedRecipientDomains: ["example.com"] } }));
    await connection.connect("welink");
    expect(connection.mailAvailability()).toMatchObject({ mailbox: "sender@example.com", send: true });
    await connection.disconnect("welink"); expect(connection.mailAvailability()).toEqual({ mailbox: null, send: false });
    expect(f.calls.some(call => call.args[0] === "mail")).toBe(false);
  });
  test("first connection refreshes an expired token before saving, without opening QR login", async () => {
    const f = await fixture(), { connection, servers } = host();
    f.auth("UID: z00123456\nUser Token: EXPIRED\nHint: Token will auto-refresh on next command.");
    f.renewal(() => { expect(servers.welink).toBeUndefined(); f.auth("UID: z00123456\nUser Token: valid (expires in 29m33s)"); });
    expect(await connection.connect("welink")).toMatchObject({ connected: true, account: "z00123456", auth: { state: "ready", lastRecovery: { result: "renewed" } } });
    expect(f.calls.filter(call => call.args[1] === "query-recent-conversation")).toHaveLength(1); expect(f.hasLogin()).toBe(false);
  });
  test("first connection preserves a transient failure without saving an unverified binding or starting QR", async () => {
    const f = await fixture(), { connection, servers } = host();
    f.auth("UID: z00123456\nUser Token: EXPIRED\nHint: Token will auto-refresh on next command."); f.probeStatus(503);
    expect(await connection.connect("welink")).toMatchObject({ connected: false, problem: "unavailable" });
    expect(servers.welink).toBeUndefined(); expect(f.hasLogin()).toBe(false);
  });
  test("first connection can recover an expired status returned through CLI diagnostics", async () => {
    const f = await fixture(), { connection } = host();
    f.auth("UID: z00123456\nUser Token: EXPIRED\nHint: Token will auto-refresh on next command.", 401);
    f.renewal(() => f.auth("UID: z00123456\nUser Token: valid (expires in 29m33s)"));
    expect(await connection.connect("welink")).toMatchObject({ connected: true, account: "z00123456" });
    expect(f.hasLogin()).toBe(false); expect(f.calls.filter(call => call.args[1] === "query-recent-conversation")).toHaveLength(1);
  });
  test("an account switch during first renewal refuses the binding without starting QR", async () => {
    const f = await fixture(), { connection, servers } = host();
    f.auth("UID: z00123456\nUser Token: EXPIRED\nHint: Token will auto-refresh on next command.");
    f.renewal(() => f.auth("UID: z00987654\nUser Token: valid"));
    expect(await connection.connect("welink")).toMatchObject({ connected: false, problem: "account-changed" });
    expect(servers.welink).toBeUndefined(); expect(f.hasLogin()).toBe(false);
  });
  test("binds two independent accounts without persisting platform credentials and disconnect removes each MCP entry", async () => {
    await fixture(); const { servers, connection } = host();
    for (const id of ["welink", "weclaw"] as const) { const status = await connection.connect(id); expect(status.connected).toBe(true); expect(status.account).toBe("z00123456"); expect(nativeOfficeApp(servers[id])).toBe(id); }
    expect(JSON.stringify(servers)).not.toMatch(/password|refresh.token|User Token/); await connection.disconnect("welink"); expect(servers.welink).toBeUndefined(); expect(connection.status("weclaw").connected).toBe(true);
  });
  test("keeps pending QR ephemeral, supports cancel, then connects only after rechecking login", async () => {
    const f = await fixture(); f.loggedIn(false); const { connection } = host(); const start = await connection.connect("welink"); expect(start.connected).toBe(false);
    await expect.poll(() => connection.status("welink").login?.qr).toContain("+--------+"); const first = connection.status("welink").login!.id;
    connection.cancel(first); expect(connection.status("welink").login).toBeUndefined(); await connection.connect("welink"); await expect.poll(() => f.hasLogin()).toBe(true); await expect.poll(() => connection.status("welink").login?.qr).toContain("+--------+"); f.confirm();
    await expect.poll(() => connection.status("welink").connected).toBe(true); expect(connection.status("welink").login?.qr).toBeUndefined();
  });
  test("rejects account switches before calls, unsafe read flags and unlisted commands", async () => {
    const f = await fixture(), runner = officeRunner("welink", "fixture"), signal = new AbortController().signal;
    await expect(callWelink(runner, "z00123456", "WELINK_READ", { service: "mail", subcommand: "send", args: [] }, signal)).rejects.toThrow("not permitted");
    await expect(callWelink(runner, "z00123456", "WELINK_READ", { service: "mail", subcommand: "list", args: ["--output", "outside.txt"] }, signal)).rejects.toThrow("not permitted");
    await expect(callWelink(runner, "z00123456", "WELINK_WRITE", { service: "im", subcommand: "send-to-user", args: ["--env=other"] }, signal)).rejects.toThrow("not permitted");
    expect(f.calls).toHaveLength(0); f.switch("z00987654"); await expect(callWelink(runner, "z00123456", "WELINK_READ", { service: "calendar", subcommand: "list" }, signal)).rejects.toThrow("account changed"); expect(f.calls.every(call => call.args[0] === "auth")).toBe(true);
  });
  test("uses CLI global option order, returns bounded reads, and never retries an uncertain write", async () => {
    const f = await fixture(), runner = officeRunner("welink", "fixture"), signal = new AbortController().signal;
    f.receipt("x".repeat(60_000)); expect(await callWelink(runner, "z00123456", "WELINK_READ", { service: "calendar", subcommand: "list", args: ["--tz", "China Standard Time", "--max", "20"] }, signal)).toMatchObject({ partial: true });
    expect(f.calls[1]!.args).toEqual(["calendar", "--tz", "China Standard Time", "list", "--max", "20"]);
    f.receipt("ambiguous result"); expect(await callWelink(runner, "z00123456", "WELINK_WRITE", { service: "im", subcommand: "send-to-user", args: ["--receiver", "peer", "--text", "hello"] }, signal)).toMatchObject({ outcome: "unknown" }); expect(f.calls.filter(call => call.args[0] === "im")).toHaveLength(1);
  });
  test("parses only authenticated platform status and decoded employee identity", () => {
    expect(welinkAccount("UID: owner\nUser Token: expired")).toBe(""); expect(welinkAccount("UID: owner\nRefresh Token: valid")).toBe("");
    expect(welinkAccount("UID: owner\nUser Token: EXPIRED\nHint: Token will auto-refresh on next command.")).toBe("");
    expect(welinkAccount("UID: owner\nUser Token: valid (expires in 29m33s)")).toBe("owner");
    expect(weclawAccount('{"status":"success","answer":"{\\"account\\":\\"Owner\\"}"}')).toBe("owner");
    expect(isNativeOfficeWrite("mcp__welink__WELINK_WRITE")).toBe(true); expect(nativeOfficeApp({ command: "x", args: ["unrelated", "welink"] })).toBeUndefined();
  });
  test.each(["mcp__welink__WELINK_WRITE", "mcp__weclaw__WECLAW_AGENT_TASK"])("Full access and remembered rules cannot auto approve office write %s", tool => {
    expect(autoVerdict("full", tool)).toMatchObject({ approve: null });
  });
  test("the desktop executable launches its office bridge as Node without storing a protected runtime flag", () => {
    const executable = process.execPath;
    try {
      process.execPath = "C:/fixture/AI Bot.exe";
      const result = resolveCliSpawn(process.execPath, ["C:/fixture/native-office-mcp.js", "welink", "welink-cli.exe", "owner"]);
      expect(result.env).toEqual({ ELECTRON_RUN_AS_NODE: "1" });
    } finally { process.execPath = executable; }
  });
  test("native components receive OS paths and proxy settings without Bot or model secrets", () => {
    expect(officeEnvironment({ Path: "fixture-path", USERPROFILE: "fixture-home", PSModulePath: "untrusted-modules", HTTPS_PROXY: "fixture-proxy", AI_BOT_VAULT_KEY: "private", OPENAI_API_KEY: "private", ANTHROPIC_API_KEY: "private" })).toEqual({ Path: "fixture-path", USERPROFILE: "fixture-home", HTTPS_PROXY: "fixture-proxy" });
  });
  test("service callers cannot read, connect, cancel login or disconnect", async () => {
    const { connection } = host(), route = nativeOfficeRoutes(connection);
    for (const [method, path] of [["GET", "/api/native-office/welink"], ["GET", "/api/native-office/welink/mail-availability"], ["POST", "/api/native-office/welink/connect"], ["POST", "/api/native-office/welink/check"], ["POST", "/api/native-office/welink/login"], ["DELETE", "/api/native-office/welink/login"], ["DELETE", "/api/native-office/weclaw"]]) {
      let status = 0; const ctx = { path, method, auth: { kind: "service", scopes: [] }, json: (_: unknown, code: number) => { status = code; }, res: {}, readBody: () => { throw new Error("must not read"); } };
      expect(await route(ctx as never)).not.toBe(PASS); expect(status).toBe(403);
    }
  });
});
