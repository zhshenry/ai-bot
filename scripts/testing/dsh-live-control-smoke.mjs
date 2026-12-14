import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { execCli, resolveCli, spawnCli, killCliTree } from "../../server/procs.ts";
import { assertDshHostNotAttached, controlLiveCli } from "../../server/native-live-control.ts";
import { removeTempDir, waitForExit } from "../../server/testing/cleanup.ts";

const args = process.argv.slice(2); assert(args.includes("--dsh"), "Pass --dsh with the qualified native CLI entry");
const cli = resolve(args[args.indexOf("--dsh") + 1]), report = args.includes("--report") ? resolve(args[args.indexOf("--report") + 1]) : undefined;
const base = mkdtempSync(join(tmpdir(), "aibot-real-dsh-control-")), home = join(base, ".dsh"), project = join(base, "project");
mkdirSync(home); mkdirSync(project);
const prompts = [], held = []; let child, log = "";
const model = createServer((request, response) => {
  let body = ""; request.on("data", chunk => { body += chunk; });
  request.on("end", () => {
    const input = JSON.parse(body), user = input.messages.filter(row => row.role === "user").at(-1), text = typeof user?.content === "string" ? user.content : JSON.stringify(user?.content);
    prompts.push(text); response.writeHead(200, { "Content-Type": "text/event-stream" });
    const chunk = (delta, finish_reason = null) => response.write(`data: ${JSON.stringify({ id: "dsh-fixture", object: "chat.completion.chunk", model: "native-model", choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
    chunk({ role: "assistant", content: "native DSH fixture reply" });
    const finish = () => { if (!response.destroyed) { chunk({}, "stop"); response.end("data: [DONE]\n\n"); } };
    if (text.includes("hold original")) held.push(finish); else finish();
  });
});
await new Promise(resolve => model.listen(0, "127.0.0.1", resolve));
const environment = { PATH: process.env.PATH ?? "", SystemRoot: process.env.SystemRoot ?? "C:/Windows", HOME: base, USERPROFILE: base,
  APPDATA: join(base, "AppData/Roaming"), LOCALAPPDATA: join(base, "AppData/Local"), DSH_HOME: home, AIBOT_DSH_FIXTURE_KEY: "fixture-only" };
const source = { cli, home, environment, signal: AbortSignal.timeout(100_000), assertCurrent() {} };
const run = query => controlLiveCli(source, { application: "deepseek", ...query }, async () => true);
const wait = async predicate => { const end = Date.now() + 20_000; while (Date.now() < end) { if (await predicate()) return; if (child && (child.exitCode !== null || child.signalCode !== null)) throw new Error(`DSH Host exited: ${log.slice(-1500)}`); await delay(50); } throw new Error(`DSH Host did not reach its expected state: ${log.slice(-1500)}`); };
const cliOutput = parameters => new Promise((resolve, reject) => execCli(cli, parameters, { env: environment, cwd: project, timeout: 20_000, maxBuffer: 3 * 1024 * 1024 }, (error, output) => error ? reject(error) : resolve(output)));
try {
  const version = String(await cliOutput(["--version"])).trim(); assert.match(version, /0\.3\.0-rc\.1/);
  const setup = await run({ action: "enable_control" }), patch = JSON.parse(readFileSync(setup.patchFile, "utf8"));
  patch.push({ id: "llm-pi-ai", config: { providers: { fixture: { api: "openai-completions", baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKeyEnv: "AIBOT_DSH_FIXTURE_KEY",
    models: [{ id: "native-model", contextWindow: 32000, maxTokens: 1000, input: ["text"], reasoningEfforts: false }] } } } },
  { id: "agent-default-model", config: { provider: "fixture", model: "native-model" } }, { id: "session-title-llm", disabled: true });
  const patchFile = join(base, "isolated.patch.json"); writeFileSync(patchFile, JSON.stringify(patch));
  const composed = String(await cliOutput(["--profile", "web", "--patch", patchFile, "--dump-config"])); assert(composed.includes("aibot-session-control"));
  const launch = resolveCli(cli, [], environment), entry = launch.args.find(arg => isAbsolute(arg) && /[/\\]@deepseek-ai[/\\].+\.js$/.test(arg));
  assert(entry, "The native DSH module owner must be identified");
  const seedFile = join(base, "seed.mjs");
  writeFileSync(seedFile, [
    "import {createRequire} from 'node:module'; import{pathToFileURL}from'node:url';",
    `const req=createRequire(${JSON.stringify(entry)});const mod=async name=>import(pathToFileURL(req.resolve(name)).href);`,
    "const {Context}=await mod('@deepseek-ai/cordis');const{JsonlSessionPersistence}=await mod('@deepseek-ai/dsh-session-persistence-jsonl');",
    `const ctx=new Context(),store=new JsonlSessionPersistence(ctx,{root:${JSON.stringify(join(home, "sessions"))},compression:'zstd'});`,
    `try{const handle=await store.create({version:4,id:'isolated-original-session',cwd:${JSON.stringify(project)},createdAt:1,isSeeded:false,delegationDepth:0});`,
    "await handle.append([{seq:0,time:1,type:'model/selection',data:{provider:'fixture',model:'native-model'}},{seq:1,time:2,type:'session/title',data:{title:'DSH original',messageSeqs:[],source:{kind:'user'}}}]);await handle.close();}finally{await ctx.fiber.dispose();}",
  ].join("\n"));
  const seed = spawnCli(launch.command, [...(entry.includes(".asar") ? ["--expose-internals"] : []), seedFile], { env: { ...environment, ...launch.env }, cwd: project });
  let seedError = ""; seed.stderr.on("data", data => { seedError += data; }); seed.stdout.resume();
  await new Promise((resolve, reject) => { seed.once("error", reject); seed.once("close", code => code === 0 ? resolve() : reject(new Error(seedError))); });
  child = spawnCli(cli, ["--profile", "web", "--patch", patchFile, "--no-open", "--port", "0", "--host", "127.0.0.1"], { env: environment, cwd: project });
  child.stdout.on("data", data => { log += data; }); child.stderr.on("data", data => { log += data; });
  await wait(() => readdirSync(join(home, "aibot-control")).some(file => /^[a-f0-9-]{36}\.json$/.test(file)));
  const list = await run({ action: "active_list" }); assert.equal(list.unavailable, 0);
  const threadId = "isolated-original-session", status = () => run({ action: "status", threadId });
  let current = await status(); assert.equal(current.title, "DSH original"); assert.equal(current.project, project); assert.equal(current.status, "notLoaded");
  await assertDshHostNotAttached(source, threadId);
  let result = await run({ action: "rename", threadId, sessionKey: current.sessionKey, runtimeKey: current.runtimeKey, title: "DSH renamed" }); assert.equal(result.status, "renamed");
  current = await status(); assert.equal(current.title, "DSH renamed");
  await assert.rejects(() => assertDshHostNotAttached(source, threadId), /original DSH Host/);
  result = await run({ action: "queue", threadId, sessionKey: current.sessionKey, runtimeKey: current.runtimeKey, message: "message from AI Bot connector" }); assert.equal(result.status, "instructionQueued");
  await wait(async () => prompts.length >= 1 && (await status()).status === "idle");
  current = await status();
  result = await run({ action: "queue", threadId, sessionKey: current.sessionKey, runtimeKey: current.runtimeKey, message: "hold original for steering" }); assert.equal(result.status, "instructionQueued");
  await wait(async () => held.length === 1 && (await status()).status === "running"); current = await status();
  result = await run({ action: "steer", threadId, sessionKey: current.sessionKey, runtimeKey: current.runtimeKey, message: "additional native instruction" }); assert.equal(result.status, "instructionQueued"); held.shift()();
  await wait(async () => prompts.some(text => text.includes("additional native instruction")) && (await status()).status === "idle");
  current = await status(); result = await run({ action: "queue", threadId, sessionKey: current.sessionKey, runtimeKey: current.runtimeKey, message: "hold original for stop" }); assert.equal(result.status, "instructionQueued");
  await wait(async () => held.length === 1 && (await status()).status === "running"); current = await status();
  result = await run({ action: "interrupt", threadId, sessionKey: current.sessionKey, runtimeKey: current.runtimeKey }); assert.equal(result.status, "interruptRequested");
  await wait(async () => (await status()).status === "idle"); assert.equal(child.exitCode, null);
  const outcome = { status: "passed", version, originalSessionRetained: true, originalModelRoute: "fixture/native-model", sameHostGateway: true, rename: true,
    messageInOriginalSession: true, steering: true, interruptWithoutKillingHost: true, competingAcpRejected: true, prompts: prompts.length,
    claims: "Installed DSH in isolated HOME with native JSONL + Session Controller + Gateway and loopback fake model; no live user data or real model account" };
  if (report) { mkdirSync(dirname(report), { recursive: true }); writeFileSync(report, JSON.stringify(outcome, null, 2)); }
  console.log(JSON.stringify(outcome));
} catch (error) {
  throw new Error(`${error.message}\n${log.replace(/token=[A-Za-z0-9_-]+/g, "token=[redacted]").slice(-3000)}`, { cause: error });
} finally {
  if (child) { await killCliTree(child); await waitForExit(child); }
  for (const finish of held) finish(); model.closeAllConnections(); await new Promise(resolve => model.close(resolve));
  await removeTempDir(base);
}
