import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";

const { startFakeOfficeCli } = await import(pathToFileURL(resolve("server/testing/fake-office-cli.ts")).href);
const { createHistoryDatabase } = await import(pathToFileURL(resolve("server/testing/weclaw-history.ts")).href);
const output = resolve(process.argv[2]); mkdirSync(output, { recursive: true });
const runtime = process.argv[3] === "electron" ? createRequire(resolve("package.json"))("electron") : process.execPath;
const home = mkdtempSync(join(tmpdir(), "aibot-weclaw-package-"));
const proxy = join(home, "native-office.mjs"), built = resolve(".aibot-scratch/build/server/native-office-mcp.js"); copyFileSync(built, proxy);
const office = await startFakeOfficeCli(); office.native.events = true;
const children = [], transcript = [], report = { passed: false, runtime, bundleHash: createHash("sha256").update(readFileSync(built)).digest("hex") };
const profile = join(home, ".local/share/weclaw/pro"); mkdirSync(profile, { recursive: true });
const file = join(profile, "opencode.db"); createHistoryDatabase(file);
const writer = new DatabaseSync(file); writer.exec("PRAGMA journal_mode = WAL");
writer.prepare("INSERT INTO session VALUES (?, ?, ?, ?, ?)").run("ses_fixture", "Fixture", "C:/fixture", 1, 2);
writer.prepare("INSERT INTO message (id, session_id, role, time_created) VALUES (?, ?, ?, ?)").run("msg_saved", "ses_fixture", "user", 1);
writer.prepare("INSERT INTO part VALUES (?, ?, ?, ?)").run("part_saved", "msg_saved", "text", "PACKAGED_WAL_TEXT");
const wait = async (predicate, label) => { const until = Date.now() + 10_000; while (!predicate()) { if (Date.now() > until) throw new Error(label); await new Promise(done => setTimeout(done, 20)); } };
function launch() {
  const child = spawn(runtime, [proxy, "weclaw", "fixture-cli", "z00123456", office.origin], { cwd: home, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", NODE_PATH: "", NODE_OPTIONS: "", HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, AI_BOT_DATA_DIR: home, AI_BOT_TEST_OFFICE_ORIGIN: office.origin, AI_BOT_OFFICE_CONFIRMED_CHAT: "1", WECLAW_BOUND_ENV: "pro" }, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  children.push(child); const pending = new Map(); let next = 0, diagnostic = "";
  child.stderr.on("data", data => { diagnostic += data; });
  createInterface({ input: child.stdout }).on("line", line => { const frame = JSON.parse(line); transcript.push(frame); const request = pending.get(frame.id); if (request) { pending.delete(frame.id); if (frame.error) request.reject(new Error(JSON.stringify(frame.error))); else request.resolve(frame.result); } });
  child.once("exit", code => { for (const request of pending.values()) request.reject(new Error(`Proxy exit ${code}: ${diagnostic}`)); pending.clear(); });
  const rpc = (method, params = {}) => {
    const id = ++next; let timer;
    const result = Promise.race([new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); }), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`Proxy timeout ${method}: ${diagnostic}`)), 12_000); })]).finally(() => { clearTimeout(timer); pending.delete(id); });
    return { id, result };
  };
  const call = (name, args = {}) => rpc("tools/call", { name, arguments: args }).result;
  return { child, rpc, call, diagnostic: () => diagnostic };
}
const decode = result => { assert(!result.isError, JSON.stringify(result)); return JSON.parse(result.content[0].text); };
try {
  const first = launch(); await first.rpc("initialize").result;
  const { tools } = await first.rpc("tools/list").result; assert.equal(tools.length, 10);
  for (const name of ["WECLAW_SESSION_LIST", "WECLAW_SESSION_READ"]) for (const field of ["offset", "limit", "source"]) assert(!tools.find(tool => tool.name === name).inputSchema.required?.includes(field));
  assert.equal(decode(await first.call("WECLAW_SESSION_LIST")).sessions.length, 1);
  assert.equal(decode(await first.call("WECLAW_SESSION_READ", { sessionId: "ses_fixture" })).messages[0].text, "FIXTURE_NATIVE_TEXT");
  await wait(() => office.native.opened === 1, "No SSE subscription");
  office.native.holdMessages = true;
  const before = office.native.calls.filter(row => row.path.endsWith("/message")).length;
  const pending = first.rpc("tools/call", { name: "WECLAW_SESSION_READ", arguments: { sessionId: "ses_fixture" } });
  await wait(() => office.native.calls.filter(row => row.path.endsWith("/message")).length > before, "Pending read never reached fixture");
  first.child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: pending.id } }) + "\n");
  assert((await pending.result).isError); office.native.holdMessages = false;
  assert(!office.native.calls.some(row => row.method === "POST"));
  const saved = decode(await first.call("WECLAW_SESSION_READ", { sessionId: "ses_fixture", source: "saved" }));
  assert.equal(saved.source, "saved-db"); assert.equal(saved.sessionStatus, "unknown"); assert.equal(saved.messages[0].text, "PACKAGED_WAL_TEXT");
  assert.equal(writer.prepare("PRAGMA journal_mode").get().journal_mode, "wal");
  office.native.env = "lab";
  assert((await first.call("WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "must not send" })).isError);
  assert(!office.native.calls.some(row => row.method === "POST")); office.native.env = "pro";
  first.child.stdin.end(); await wait(() => first.child.exitCode !== null, "stdin end did not exit");
  await wait(() => office.native.closed >= 1, "stdin end left SSE open");
  const second = launch(); decode(await second.call("WECLAW_SESSION_READ", { sessionId: "ses_fixture" }));
  await wait(() => office.native.opened === 2, "Second SSE subscription missing"); second.child.kill("SIGTERM");
  await wait(() => second.child.exitCode !== null || second.child.signalCode !== null, "SIGTERM did not exit");
  await wait(() => office.native.closed === 2, "SIGTERM left SSE open");
  const third = launch(); decode(await third.call("WECLAW_SESSION_READ", { sessionId: "ses_fixture" }));
  await wait(() => office.native.opened === 3, "Third SSE subscription missing"); third.child.stdin.write("x".repeat(1024 * 1024 + 1));
  await wait(() => third.child.exitCode !== null, "Oversize input did not exit"); assert.equal(third.child.exitCode, 1);
  await wait(() => office.native.closed === 3, "Oversize input left SSE open");
  assert(!existsSync(join(home, "node_modules")));
  Object.assign(report, { passed: true, standalone: true, tools: tools.map(tool => tool.name), schemasDefaultPagingOptional: true, walReadOnly: true, cancelledReadNoVendorAbort: true, envChangeWriteBlocked: true, stdinCleanup: true, sigtermCleanup: true, signalSemantics: process.platform === "win32" ? "Windows process termination, not POSIX signal-handler proof" : "POSIX SIGTERM", oversizeInputCleanup: true, native: office.native });
  console.log(`WeClaw standalone ${process.argv[3] ?? "node"}: 10 tools, WAL, cancellation, stdin/SIGTERM/oversize cleanup passed`);
} finally {
  writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2)); writeFileSync(join(output, "rpc.jsonl"), transcript.map(frame => JSON.stringify(frame)).join("\n") + "\n");
  for (const child of children) { if (child.exitCode === null && child.signalCode === null) child.kill(); }
  await office.close(); writer.close();
  assert(resolve(home).startsWith(resolve(tmpdir()) + sep)); rmSync(home, { recursive: true, force: true, maxRetries: 5 });
}
