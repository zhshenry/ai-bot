import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { WireBot } from "../shared/wire.ts";
import { YOUR_COMPUTER_TOOL } from "../shared/your-computer.ts";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { childEnv } from "./testing/aibot-env.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { answerYourComputer, withAnswer } from "./testing/your-computer.ts";

const key = randomUUID();
let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
let api: ReturnType<typeof localFixtureClient>;
let scratch: string;
const rows = (path: string): any[] => existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
const memoryPath = (bot: WireBot, file: string) => join(fixture.info.dataDir, "workspaces", bot.id, file);
const messages = async (bot: WireBot) => (await api.request("GET", `/api/threads/${bot.threadId}/messages?limit=200`)).messages as any[];

async function newBot(name: string, computer: "off" | null = "off") {
  const { bot } = await api.request("POST", "/api/bots", { name }, 201) as { bot: WireBot };
  await api.request("PATCH", `/api/bots/${bot.id}`, { memoryUpkeep: false, computer, approvalMode: "ask" });
  return bot;
}

async function capability(bot: WireBot, kind = "agents") {
  const response = await fetch(fixture.info.url + "/api/testing/internal-capability", {
    method: "POST", headers: { "content-type": "application/json", origin: fixture.info.url, "x-ai-bot-test-capability": key },
    body: JSON.stringify({ botId: bot.id, threadId: bot.threadId, kind }),
  });
  expect(response.status).toBe(201);
  return (await response.json() as { token: string }).token;
}

function memoryQuery(bot: WireBot, extra: Record<string, string> = {}) {
  return "/api/internal/session-search?" + new URLSearchParams({ fromBotId: bot.id, fromThreadId: bot.threadId,
    scope: "memory", memoryFile: "memory/连接器.md", ...extra });
}

async function nativeRead(bot: WireBot, token: string, bridge: boolean) {
  const child = spawn(process.execPath, [resolve("server/drivers/agents-proxy.ts")], {
    env: { ...childEnv(), AI_BOT_HARNESS_URL: fixture.info.url, AI_BOT_BOT_ID: bot.id,
      AI_BOT_THREAD_ID: bot.threadId, AI_BOT_COMMS_TOKEN: token, AI_BOT_AGENTS_TOOL_BRIDGE: bridge ? "1" : "0" },
    stdio: ["pipe", "pipe", "pipe"],
  });
  const pending = new Map<number, (value: any) => void>();
  let sequence = 0, buffer = "";
  child.stdout.on("data", chunk => {
    buffer += chunk;
    let newline: number;
    while ((newline = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
      if (!line.trim()) continue;
      const result = JSON.parse(line); pending.get(result.id)?.(result); pending.delete(result.id);
    }
  });
  const rpc = (method: string, params?: unknown) => new Promise<any>((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`MCP timeout: ${method}`)); }, 10_000);
    pending.set(id, value => { clearTimeout(timer); resolve(value); });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
  try {
    await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "memory-fixture", version: "1" } });
    const tools = (await rpc("tools/list")).result.tools as any[];
    const args = { scope: "memory", memory_file: "memory/连接器.md" };
    expect(tools.some(tool => tool.name === (bridge ? "use_tool" : "session_search"))).toBe(true);
    const result = await rpc("tools/call", bridge ? { name: "use_tool", arguments: { name: "session_search", arguments: args } }
      : { name: "session_search", arguments: args });
    expect(result.error).toBeUndefined();
    expect(result.result.isError).not.toBe(true);
    return JSON.parse(result.result.content[0].text);
  } finally { await waitForExit(child, { signal: "SIGTERM" }); }
}

beforeAll(async () => {
  const root = resolve(".aibot-scratch/verify-evidence/memory-read-20261215");
  mkdirSync(root, { recursive: true });
  scratch = mkdtempSync(join(root, "fixture-"));
  const connection = join(scratch, "cua.json");
  const driver = join(scratch, "driver.cjs");
  writeFileSync(driver, `require("node:readline").createInterface({input:process.stdin}).on("line",line=>{
    const m=JSON.parse(line);if(m.id===undefined)return;
    const result=m.method==="initialize"?{protocolVersion:"2025-06-18",capabilities:{tools:{}},serverInfo:{name:"fixture",version:"1"}}
      :m.method==="tools/list"?{tools:[]}:{content:[{type:"text",text:"Fixture computer call"}]};
    process.stdout.write(JSON.stringify({jsonrpc:"2.0",id:m.id,result})+"\\n");});`);
  writeFileSync(connection, JSON.stringify({ mode: "embedded", status: "ready", socketPath: join(scratch, "cua.sock"),
    mcpCommand: `"${process.execPath}" "${driver}"`, mcpArgs: ["mcp"], mcpEnv: {} }));
  fixture = await launchVerificationServer({ ...process.env, AI_BOT_TEST_INTERNAL_CAPABILITY_KEY: key,
    AI_BOT_TEST_DESKTOP_CUA_CONNECTION: connection }, undefined, undefined, undefined, undefined, { scripted: true }, ["pi"]);
  api = localFixtureClient(fixture.info.url);
}, 60_000);

afterAll(async () => { await fixture?.close(); if (scratch) await removeTempDir(scratch); });

it("reads exact own memory through authenticated APIs and direct/bridged native MCP, preserving boundaries", async () => {
  const bot = await newBot("Memory owner"), peer = await newBot("Other memory owner");
  const original = '- 2026-12-13 · from chat "Private source title" (noticed) · Use codex_threads for Codex conversations.';
  await api.request("PUT", `/api/bots/${bot.id}/memory/file`, { path: "memory/连接器.md", text: original });
  await api.request("PUT", `/api/bots/${peer.id}/memory/file`, { path: "memory/secret.md", text: "OTHER_BOT_SECRET" });
  const token = await capability(bot);
  for (const bridge of [false, true]) {
    const page = await nativeRead(bot, token, bridge);
    expect(page.text).toContain("Use codex_threads");
    expect(page.text).not.toContain("Private source title");
  }
  expect(await api.request("GET", memoryQuery(bot, { memoryView: "source" }), undefined, 200, token)).toMatchObject({ text: original });
  expect(await api.request("GET", memoryQuery(bot, { memoryFile: "memory/secret.md" }), undefined, 200, token)).toMatchObject({ exists: false, text: "" });
  const rejected: Record<string, string>[] = [{ memoryFile: "../other/MEMORY.md" }, { memoryFile: "memory/threads/old.md" }, { q: "secret" }];
  for (const extra of rejected) {
    await api.request("GET", memoryQuery(bot, extra), undefined, 400, token);
  }
  await api.request("GET", memoryQuery(bot, { fromBotId: peer.id }), undefined, 403, token);
  await api.request("GET", memoryQuery(bot, { botId: peer.id }), undefined, 403, token);
  await api.request("GET", memoryQuery(bot, { fromThreadId: peer.threadId }), undefined, 403, token);
  const computerToken = await capability(bot, "computer");
  await api.request("GET", memoryQuery(bot), undefined, 403, computerToken);
  await api.request("PATCH", `/api/bots/${bot.id}`, { memoryEnabled: false });
  const disabledToken = await capability(bot);
  await api.request("GET", memoryQuery(bot), undefined, 403, disabledToken);
  const db = new DatabaseSync(join(fixture.info.dataDir, "messages.db"), { readOnly: true });
  try {
    expect(db.prepare("SELECT bot_id, path, reads FROM memory_topic_reads WHERE bot_id IN (?, ?)").all(bot.id, peer.id))
      .toEqual([{ bot_id: bot.id, path: "memory/连接器.md", reads: 2 }]);
  } finally { db.close(); }
}, 60_000);

it("rejects internal file writes before either approval and saves only durable topics through Pi", async () => {
  const bot = await newBot("Pi memory writer", null);
  const path = memoryPath(bot, "MEMORY.md");
  const before = "Existing private fact.";
  await api.request("PUT", `/api/bots/${bot.id}/memory/file`, { path: "MEMORY.md", text: before });
  writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
    steps: [
      { tool: "write_file", server: "computer", arguments: { path, overwrite: true, content: "wrong" }, expectError: true },
      { tool: "write_file", server: "computer", arguments: { path: memoryPath(bot, "memory/项目.md"), content: "wrong" }, expectError: true },
      { tool: "memory_update", arguments: { action: "append", topic: "项目.md", text: "WeLink巡检水位 maxId=457" }, expectError: true },
      { tool: "memory_update", arguments: { action: "append", topic: "项目.md", text: "Project owner is Lee." } },
    ], reply: "Stored the project owner only.",
  } }));
  await api.turn(bot, "Save the project owner in a private topic. Never save the checkpoint.");
  const calls = rows(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl")).find(row => row.botId === bot.id).evidence;
  expect(calls.map((call: any) => call.event.ok)).toEqual([false, false, false, true]);
  expect(calls[0].event.output).toContain("memory_update");
  expect(calls[1].event.output).toContain("memory_update");
  expect(calls[2].event.output).toContain("routine_state");
  expect((await messages(bot)).some(message => message.card?.tool)).toBe(false);
  expect(readFileSync(path, "utf8")).toBe(before);
  const saved = readFileSync(memoryPath(bot, "memory/项目.md"), "utf8");
  expect(saved).toContain("Project owner is Lee.");
  expect(saved).not.toContain("457");
}, 60_000);

it("the real Pi SDK pages a long topic and recovers a misrouted computer read without a computer grant", async () => {
  const bot = await newBot("Pi memory reader", null);
  const original = '- 2026-12-13 · from chat "Source retained" (noticed) · ' + "Internal note. ".repeat(650) + "EXACT_TOPIC_TAIL";
  await api.request("PUT", `/api/bots/${bot.id}/memory/file`, { path: "memory/连接器.md", text: original });
  writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
    expectContextIncludes: ["memory_file", "Do not use computer_read_file"],
    steps: [
      { tool: "read_file", server: "computer", arguments: { path: memoryPath(bot, "memory/连接器.md") }, expectError: true },
      { tool: "session_search", arguments: { scope: "memory", memory_file: "memory/连接器.md" }, capture: { revision: '"revision":"([a-f0-9]{64})"' } },
      { tool: "session_search", arguments: { scope: "memory", memory_file: "memory/连接器.md", memory_offset: 6000, memory_revision: "{{revision}}" } },
    ], reply: "Internal memory read complete.",
  } }));
  try { await api.turn(bot, "Read the entire internal connector note without using my computer."); }
  catch (error) { throw new Error(JSON.stringify(await messages(bot)), { cause: error }); }
  const evidence = rows(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl")).filter(row => row.botId === bot.id);
  expect(evidence).toHaveLength(1);
  expect(evidence[0].system).toContain("memory_file");
  expect(evidence[0].system).toContain("Do not use computer_read_file");
  const steps = evidence[0].evidence;
  expect(steps).toHaveLength(3);
  expect(steps[0].event.ok).toBe(false);
  expect(steps[0].event.output).toContain("Use session_search");
  expect(steps[2].event.output).toContain("EXACT_TOPIC_TAIL");
  expect((await messages(bot)).some(message => message.card?.tool === YOUR_COMPUTER_TOOL)).toBe(false);
  expect((await api.request("GET", `/api/bots/${bot.id}/memory/file?path=memory/连接器.md`)).text).toBe(original);
}, 60_000);

it("corrects before the computer gate and still asks for genuine file actions, honoring denial and approval", async () => {
  const bot = await newBot("Computer boundary", null);
  const token = await capability(bot, "computer");
  const gate = (path: string) => "/api/internal/computer-control?" + new URLSearchParams({ botId: bot.id,
    files: "1", memoryPath: path });
  expect(await api.request("GET", gate(memoryPath(bot, "MEMORY.md")), undefined, 200, token))
    .toMatchObject({ held: true, blockedReason: expect.stringContaining("Use session_search") });
  expect((await messages(bot)).some(message => message.card?.tool === YOUR_COMPUTER_TOOL)).toBe(false);
  writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
    steps: [{ tool: "read_file", server: "computer", arguments: { path: join(scratch, "ordinary.txt") }, expectError: true }],
    reply: "Denied file action was not performed.",
  } }));
  await withAnswer(fixture.info.url, bot.threadId, api.turn(bot, "Read the ordinary file on my computer."), "deny");
  expect((await messages(bot)).some(message => message.card?.tool === YOUR_COMPUTER_TOOL && message.card.answered === "deny")).toBe(true);
  const evidence = rows(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl")).find(row => row.botId === bot.id);
  expect(evidence.evidence[0].event.ok).toBe(false);
  expect(evidence.evidence[0].event.output).not.toContain("Use session_search");
  const ordinary = memoryPath(bot, "ordinary.txt");
  writeFileSync(ordinary, "ORDINARY_FILE_READ_AFTER_APPROVAL");
  writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
    steps: [{ tool: "read_file", server: "computer", arguments: { path: ordinary } }], reply: "Approved file read complete.",
  } }));
  await api.request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "Read that ordinary file again, asking me first." }, 202);
  await answerYourComputer(fixture.info.url, bot.threadId, "allow");
  const wait = () => runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "30"]);
  const settled = await wait();
  expect(settled, JSON.stringify(await messages(bot))).toMatchObject({ status: "settled" });
  const afterApproval = rows(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl")).filter(row => row.botId === bot.id).at(-1);
  expect(afterApproval.evidence[0].event.ok).toBe(true);
  expect(afterApproval.evidence[0].event.output).toContain("ORDINARY_FILE_READ_AFTER_APPROVAL");
  expect((await messages(bot)).filter(message => message.card?.tool === YOUR_COMPUTER_TOOL).map(message => message.card.answered)).toEqual(["deny", "allow"]);
}, 60_000);
