import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { copyFileSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

const home = mkdtempSync(join(tmpdir(), "aibot-welink-package-"));
const output = resolve(process.argv[2]); mkdirSync(output, { recursive: true });
const calls = [], transcript = [], pending = new Map(); let sequence = 0, diagnostic = "";
const records = Array.from({ length: 45 }, (_, index) => ({ msgId: String(900719925474099300n + BigInt(index)), sender: "peer", serverSendTime: Date.now() - 1000 * (100 - index), content: index === 44 ? "正文🙂".repeat(15_000) : `Evidence ${index}` }));
const office = createServer(async (request, response) => {
  let raw = ""; for await (const chunk of request) raw += chunk;
  const { args } = JSON.parse(raw); calls.push(args);
  if (args[0] === "auth") return response.end("UID: owner\nUser Token: valid\n");
  if (args[0] !== "im" || args[1] !== "query-history-message") { response.statusCode = 400; return response.end("Unexpected operation"); }
  const at = args.indexOf("--message-id"), anchor = at < 0 ? 0n : BigInt(args[at + 1]);
  const count = Number(args[args.indexOf("--query-count") + 1]);
  const candidates = records.filter(item => anchor === 0n || BigInt(item.msgId) <= anchor).slice().reverse(), page = candidates.slice(0, count);
  response.end(JSON.stringify({ resultCode: 0, respData: { chatInfo: page, hasMore: candidates.length > page.length } }));
});
await new Promise(done => office.listen(0, "127.0.0.1", done));
const proxy = join(home, "native-office.mjs"); copyFileSync(resolve(".aibot-scratch/build/server/native-office-mcp.js"), proxy);
const child = spawn(process.execPath, [proxy, "welink", "fixture-cli", "owner", `http://127.0.0.1:${office.address().port}`], { cwd: home, env: { ...process.env, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home, NODE_PATH: "", NODE_OPTIONS: "" }, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
child.stderr.on("data", chunk => { diagnostic += chunk; });
createInterface({ input: child.stdout }).on("line", line => { const frame = JSON.parse(line); transcript.push(frame); const request = pending.get(frame.id); if (request) { pending.delete(frame.id); frame.error ? request.reject(new Error(JSON.stringify(frame.error))) : request.resolve(frame.result); } });
child.on("exit", code => { for (const request of pending.values()) request.reject(new Error(`Proxy exited ${code}: ${diagnostic}`)); pending.clear(); });
const rpc = async (method, params = {}) => {
  const id = ++sequence; let timer;
  try { return await Promise.race([new Promise((resolve, reject) => { pending.set(id, { resolve, reject }); child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n"); }), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Packaged proxy timeout")), 15_000); })]); }
  finally { clearTimeout(timer); pending.delete(id); }
};
const report = { passed: false };
try {
  await rpc("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "isolated-package-check", version: "1" } });
  const { tools } = await rpc("tools/list"); const read = tools.find(tool => tool.name === "WELINK_READ");
  assert(read); assert(!read.inputSchema.properties.messages.required?.includes("offset"));
  const query = { service: "im", subcommand: "query-history-message", args: ["--user-account", "peer"] };
  const call = async messages => { const result = await rpc("tools/call", { name: "WELINK_READ", arguments: { ...query, ...(messages ? { messages } : {}) } }); assert(!result.isError, JSON.stringify(result)); return JSON.parse(result.content[0].text); };
  let page = await call(); assert.equal(page.items.length, 20); const ref = page.items[0].ref;
  const ids = []; for (let count = 0; count < 10; count++) { ids.push(...page.items.map(item => item.id)); if (!page.nextCursor) break; page = await call({ cursor: page.nextCursor }); }
  assert.equal(new Set(ids).size, 45); assert.equal(ids.length, 45); assert(page.coverage.complete);
  let offset = 0, body = ""; for (let count = 0; count < 100; count++) { const part = await call({ read: ref, offset }); body += part.text; if (part.nextOffset === null) break; offset = part.nextOffset; }
  assert.equal(body, records.at(-1).content);
  const expired = ref.replace(/^wm_([a-f0-9])/, (_, first) => `wm_${first === "0" ? "1" : "0"}`);
  const invalid = await rpc("tools/call", { name: "WELINK_READ", arguments: { ...query, messages: { read: "not-a-ref" } } });
  assert(invalid.isError); assert.equal(JSON.parse(invalid.content[0].text).error.code, "invalid_reference");
  const stale = await rpc("tools/call", { name: "WELINK_READ", arguments: { ...query, messages: { read: expired } } });
  assert(stale.isError); const error = JSON.parse(stale.content[0].text).error;
  assert.equal(error.code, "snapshot_expired"); assert.equal(error.coverage.complete, false); assert(error.instruction.includes("refresh"));
  Object.assign(report, { passed: true, uniquePreviews: 45, fullTextLength: body.length, isolatedFromNodeModules: true, safeReferenceErrorsVerified: true, calls });
  console.log("Packaged WeLink proxy: 45 unique previews, complete long body, no repository dependencies.");
} finally {
  writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2)); writeFileSync(join(output, "rpc.jsonl"), transcript.map(frame => JSON.stringify(frame)).join("\n") + "\n"); writeFileSync(join(output, "stderr.log"), diagnostic);
  child.stdin.end(); if (child.exitCode === null) await new Promise(done => { const timer = setTimeout(() => child.kill(), 3000); child.once("exit", () => { clearTimeout(timer); done(); }); });
  office.closeAllConnections(); await new Promise(done => office.close(done));
  const resolved = resolve(home); assert(resolved.startsWith(resolve(tmpdir()) + "/") || resolved.startsWith(resolve(tmpdir()) + "\\")); rmSync(resolved, { recursive: true, force: true });
}
