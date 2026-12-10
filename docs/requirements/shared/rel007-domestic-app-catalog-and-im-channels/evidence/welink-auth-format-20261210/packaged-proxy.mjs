import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const { waitForExit } = await import(pathToFileURL(resolve("server/testing/cleanup.ts")).href);

const output = resolve(process.argv[2]); mkdirSync(output, { recursive: true });
const runtime = createRequire(resolve("package.json"))("electron"), home = mkdtempSync(join(tmpdir(), "aibot-welink-auth-"));
const built = resolve(".aibot-scratch/build/server/native-office-mcp.js"), proxy = join(home, "native-office.mjs"); copyFileSync(built, proxy);
const owner = "fixtureowner", calls = [], frames = [], children = [], held = new Set();
const state = { auth: "expired", account: owner, switchOnRefresh: false, refreshError: false, hold: false, closedRenewals: 0 };
const office = createServer(async (request, response) => {
  const chunks = []; for await (const chunk of request) chunks.push(chunk);
  const { args } = JSON.parse(Buffer.concat(chunks).toString()); calls.push(args);
  if (args[0] === "auth" && args[1] === "status") {
    const hint = `UID: ${state.account}\nUser Token: EXPIRED\nHint: Token will auto-refresh on next command.`;
    if (state.auth !== "ready") response.statusCode = 401;
    return response.end(state.auth === "ready" ? `UID: ${state.account}\nUser Token: valid (expires in 29m33s)` : hint + (state.auth === "revoked" ? "\nRefresh Token: revoked" : ""));
  }
  if (args[0] === "im" && args[1] === "query-recent-conversation") {
    if (state.hold) { held.add(response); response.once("close", () => { held.delete(response); state.closedRenewals++; }); return; }
    if (state.refreshError) { response.statusCode = 401; return response.end("Refresh Token: revoked"); }
    state.auth = "ready"; if (state.switchOnRefresh) state.account = "anotherfixture"; return response.end("{}");
  }
  if (args[0] === "mail") return response.end('{"code":200,"data":"PACKAGED_AUTH_MAIL"}');
  if (args[0] === "im" && args[1] === "send-to-user") return response.end('{"code":200}');
  response.statusCode = 400; response.end("Unexpected fixture command");
});
await new Promise(done => office.listen(0, "127.0.0.1", done));
const origin = `http://127.0.0.1:${office.address().port}`;
const wait = async (predicate, label) => { const until = Date.now() + 10_000; while (!predicate()) { if (Date.now() > until) throw new Error(label); await new Promise(done => setTimeout(done, 20)); } };
const report = { passed: false, runtime, bundleHash: createHash("sha256").update(readFileSync(built)).digest("hex") };
function launch() {
  const child = spawn(runtime, [proxy, "welink", "fixture-cli", owner, origin], { cwd: home, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", NODE_PATH: "", NODE_OPTIONS: "", HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, AI_BOT_OFFICE_CONFIRMED_CHAT: "1" }, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  children.push(child); let sequence = 0, diagnostic = ""; const pending = new Map();
  child.stderr.on("data", chunk => { diagnostic += chunk; });
  createInterface({ input: child.stdout }).on("line", line => { const frame = JSON.parse(line); frames.push(frame); const request = pending.get(frame.id); if (request) { pending.delete(frame.id); if (frame.error) request.reject(new Error(JSON.stringify(frame.error))); else request.resolve(frame.result); } });
  child.once("exit", code => { for (const request of pending.values()) request.reject(new Error(`Proxy exit ${code}: ${diagnostic}`)); pending.clear(); });
  const rpc = (method, params = {}) => {
    const id = ++sequence; let timer;
    const result = Promise.race([new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); }), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Proxy timeout: ${diagnostic}`)), 12_000); })]).finally(() => { clearTimeout(timer); pending.delete(id); });
    return { id, result };
  };
  const call = (name, args = {}) => rpc("tools/call", { name, arguments: args }).result;
  return { child, rpc, call };
}
const read = { service: "mail", subcommand: "list", args: ["--max", "1"] };
const write = { service: "im", subcommand: "send-to-user", args: ["--receiver", "peer", "--text", "owned fixture"] };
const renewals = () => calls.filter(args => args[0] === "im" && args[1] === "query-recent-conversation").length;
const writes = () => calls.filter(args => args[0] === "im" && args[1] === "send-to-user").length;
try {
  const first = launch(); await first.rpc("initialize").result;
  assert.equal((await first.rpc("tools/list").result).tools.length, 3);
  const response = await first.call("WELINK_READ", read); assert(!response.isError); assert(JSON.stringify(response).includes("PACKAGED_AUTH_MAIL")); assert.equal(renewals(), 1);
  state.auth = "expired";
  const sent = await first.call("WELINK_WRITE", write); assert(!sent.isError); assert.equal(JSON.parse(sent.content[0].text).outcome, "confirmed"); assert.equal(writes(), 1); assert.equal(renewals(), 2);
  state.auth = "expired"; state.switchOnRefresh = true;
  const changed = await first.call("WELINK_READ", read); assert(changed.isError); assert.equal(JSON.parse(changed.content[0].text).error.code, "account_changed"); assert.equal(renewals(), 3);
  state.account = owner; state.auth = "revoked"; state.switchOnRefresh = false;
  const revoked = await first.call("WELINK_READ", read); assert(revoked.isError); assert.equal(JSON.parse(revoked.content[0].text).error.code, "authentication_required"); assert.equal(renewals(), 3);
  state.auth = "ready";
  assert(!(await first.call("WELINK_READ", read)).isError);
  state.auth = "expired"; state.refreshError = true;
  assert((await first.call("WELINK_READ", read)).isError); assert.equal(renewals(), 4);
  state.auth = "ready"; state.refreshError = false;
  assert(!(await first.call("WELINK_READ", read)).isError);
  state.auth = "expired";
  assert(!(await first.call("WELINK_READ", read)).isError); assert.equal(renewals(), 5);
  first.child.stdin.end(); await wait(() => first.child.exitCode !== null, "Proxy did not exit on stdin end"); assert.equal(first.child.exitCode, 0);
  for (const ending of ["stdin", "SIGTERM"]) {
    state.auth = "expired"; state.hold = true;
    const next = launch(), pending = next.rpc("tools/call", { name: "WELINK_READ", arguments: read });
    const settled = pending.result.then(value => ({ value }), error => ({ error: error.message }));
    await wait(() => held.size === 1, "No renewal reached the owned fixture");
    const before = state.closedRenewals;
    if (ending === "stdin") next.child.stdin.end(); else next.child.kill("SIGTERM");
    await wait(() => next.child.exitCode !== null || next.child.signalCode !== null, `Proxy did not exit: ${ending}`);
    await wait(() => state.closedRenewals === before + 1, `Renewal survived proxy shutdown: ${ending}`); await settled;
  }
  assert(!calls.some(args => args[0] === "auth" && args[1] === "login")); assert.equal(writes(), 1); assert(!existsSync(join(home, "node_modules")));
  Object.assign(report, { passed: true, standalone: true, newFormatRecovery: true, writeSubmittedOnce: true, accountChangeDenied: true, revokedRefreshDenied: true, freshLoginResetsFailedRenewal: true, shutdownCancelsRenewal: true, windowsSigtermIsProcessTermination: process.platform === "win32", calls });
  console.log("Packaged WeLink auth: new-format recovery, one write, identity denial and pending-renewal shutdown passed");
} catch (error) { report.error = error.message; throw error; }
finally {
  for (const child of children) await waitForExit(child, { signal: "SIGTERM" });
  for (const response of held) response.end(); office.closeAllConnections(); await new Promise(done => office.close(done));
  writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2)); writeFileSync(join(output, "rpc.jsonl"), frames.map(frame => JSON.stringify(frame)).join("\n") + "\n");
  assert(resolve(home).startsWith(resolve(tmpdir()) + sep)); rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
