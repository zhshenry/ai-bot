import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { execCli, spawnCli, killCliTree } from "../../server/procs.ts";
import { controlLiveCli } from "../../server/native-live-control.ts";
import { removeTempDir } from "../../server/testing/cleanup.ts";

const args = process.argv.slice(2), cli = resolve(args[args.indexOf("--pi") + 1]);
assert(args.includes("--pi") && readFileSync(cli).length, "Pass --pi with an isolated official Pi CLI entry");
const report = args.includes("--report") ? resolve(args[args.indexOf("--report") + 1]) : undefined;
const home = mkdtempSync(join(tmpdir(), "aibot-real-pi-control-")), profile = join(home, ".pi", "agent"), project = join(home, "project");
mkdirSync(profile, { recursive: true }); mkdirSync(project);
const prompts = [], held = [], events = []; let errors = "", child;
const model = createServer((request, response) => {
  let body = ""; request.on("data", chunk => { body += chunk; });
  request.on("end", () => {
    const input = JSON.parse(body), last = input.messages.filter(row => row.role === "user").at(-1), text = typeof last?.content === "string" ? last.content : JSON.stringify(last?.content);
    prompts.push(text);
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    const chunk = (delta, finish_reason = null) => response.write(`data: ${JSON.stringify({ id: "native-fixture", object: "chat.completion.chunk", model: "native-model", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    chunk({ role: "assistant", content: "native fixture reply" });
    const finish = () => { if (!response.destroyed) { chunk({}, "stop"); response.end("data: [DONE]\n\n"); } };
    if (text.includes("hold original")) held.push(finish); else finish();
  });
});
await new Promise(resolve => model.listen(0, "127.0.0.1", resolve));
const environment = { PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "C:/Windows", HOME: home, USERPROFILE: home,
  APPDATA: join(home, "AppData", "Roaming"), LOCALAPPDATA: join(home, "AppData", "Local"), PI_CODING_AGENT_DIR: profile, PI_SKIP_VERSION_CHECK: "1" };
const source = { cli, environment, home: profile, signal: AbortSignal.timeout(90_000), assertCurrent() {} };
const run = query => controlLiveCli(source, { application: "pi", ...query }, async () => true);
const wait = async predicate => { const end = Date.now() + 25_000; while (Date.now() < end) { if (await predicate()) return; if (child?.exitCode !== null && child?.exitCode !== undefined) throw new Error(`Native Pi exited ${child.exitCode}: ${errors.slice(-1500)}`); await delay(40); } throw new Error(`Native Pi fixture did not reach its expected state: ${errors.slice(-1500)}`); };
try {
  const version = await new Promise((resolve, reject) => execCli(cli, ["--version"], { env: environment, cwd: project, timeout: 10_000, maxBuffer: 4096 }, (error, output) => error ? reject(error) : resolve(output.trim())));
  assert.match(version, /^1\.6\.0$/);
  writeFileSync(join(profile, "models.json"), JSON.stringify({ providers: { fixture: { baseUrl: `http://127.0.0.1:${model.address().port}/v1`, api: "openai-completions", apiKey: "fixture-only", models: [{ id: "native-model", contextWindow: 32000, maxTokens: 2000, reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }] } } }));
  writeFileSync(join(profile, "settings.json"), JSON.stringify({ defaultProvider: "fixture", defaultModel: "native-model", defaultThinkingLevel: "off", quietStartup: true }));
  assert.equal((await run({ action: "enable_control" })).status, "extensionInstalled");
  child = spawnCli(cli, ["--mode", "rpc", "--provider", "fixture", "--model", "native-model", "--thinking", "off", "--no-tools", "--no-skills", "--no-prompt-templates"], { env: environment, cwd: project });
  child.stderr.on("data", chunk => { errors += chunk.toString(); });
  let stdout = "";
  child.stdout.on("data", chunk => { stdout += chunk.toString(); const lines = stdout.split("\n"); stdout = lines.pop(); for (const line of lines) { try { events.push(JSON.parse(line)); } catch {} } });
  await wait(() => existsSync(join(profile, "aibot-control")) && readdirSync(join(profile, "aibot-control")).some(path => path.endsWith(".json")));
  child.stdin.write(JSON.stringify({ id: "seed", type: "prompt", message: "seed original conversation" }) + "\n");
  await wait(() => events.some(row => row.type === "response" && row.id === "seed"));
  let listed = await run({ action: "active_list" }); assert.equal(listed.sessions.length, 1);
  const threadId = listed.sessions[0].threadId;
  const status = () => run({ action: "status", threadId });
  let current = await status(); assert.equal(current.model, "fixture/native-model"); assert.equal(current.status, "idle");
  let result = await run({ action: "rename", threadId, sessionKey: current.sessionKey, runtimeKey: current.runtimeKey, title: "native renamed" });
  assert.equal(result.status, "renamed");
  current = await status(); assert.equal(current.title, "native renamed");
  result = await run({ action: "queue", threadId, sessionKey: current.sessionKey, runtimeKey: current.runtimeKey, message: "message from AI Bot connector" });
  assert.equal(result.status, "messageSubmitted");
  await wait(async () => prompts.length >= 2 && (await status()).status === "idle");
  child.stdin.write(JSON.stringify({ id: "hold-1", type: "prompt", message: "hold original for steering" }) + "\n");
  await wait(async () => held.length === 1 && (await status()).status === "running");
  current = await status();
  result = await run({ action: "steer", threadId, sessionKey: current.sessionKey, runtimeKey: current.runtimeKey, message: "additional native instruction" });
  assert.equal(result.status, "instructionQueued"); held.shift()();
  await wait(async () => prompts.some(text => text.includes("additional native instruction")) && (await status()).status === "idle");
  child.stdin.write(JSON.stringify({ id: "hold-2", type: "prompt", message: "hold original for stop" }) + "\n");
  await wait(async () => held.length === 1 && (await status()).status === "running");
  current = await status();
  result = await run({ action: "interrupt", threadId, sessionKey: current.sessionKey, runtimeKey: current.runtimeKey });
  assert.equal(result.status, "interruptRequested");
  await wait(async () => (await status()).status === "idle"); assert.equal(child.exitCode, null);
  const history = readFileSync(threadId, "utf8");
  assert(history.includes("native renamed") && history.includes("message from AI Bot connector") && history.includes("additional native instruction"));
  child.stdin.write(JSON.stringify({ id: "switch-original", type: "new_session" }) + "\n");
  await wait(() => events.some(row => row.type === "response" && row.id === "switch-original"));
  await assert.rejects(status, /missing|multiple/);
  assert.equal(readFileSync(threadId, "utf8"), history);
  const outcome = { status: "passed", version, originalSessionRetained: true, originalModelRetained: true, rename: true, messageInOriginalHistory: true, steering: true, interruptWithoutKillingOriginalProcess: true,
    oldSessionRejectedAfterSwitch: true,
    claims: "Official isolated Pi CLI + installed extension + loopback fake model; no user data or real model account", prompts: prompts.length, bridgeTokensExposed: false };
  if (report) { mkdirSync(dirname(report), { recursive: true }); writeFileSync(report, JSON.stringify(outcome, null, 2)); }
  console.log(JSON.stringify(outcome));
} finally {
  if (child) await killCliTree(child);
  for (const finish of held) finish(); model.closeAllConnections(); await new Promise(resolve => model.close(resolve));
  await removeTempDir(home);
}
