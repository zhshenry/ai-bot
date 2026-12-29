#!/usr/bin/env node
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { connect } from "node:net";

if (process.argv.includes("--version")) { console.log("codex-cli 0.171.0"); process.exit(0); }
if (process.argv.includes("proxy")) {
  const port = Number(process.env.FAKE_CODEX_PROXY_PORT);
  if (!port) process.exit(2);
  const socket = connect(port, "127.0.0.1");
  socket.on("error", () => process.exit(3)).on("close", () => process.exit(0));
  process.stdin.pipe(socket).pipe(process.stdout);
  await new Promise<void>(resolve => socket.once("close", resolve));
  process.exit(0);
}
const file = process.env.FAKE_CODEX_CONVERSATIONS!;
const send = (message: unknown) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message as object })}\n`);
let transient: any;
let threadId = "", turnId = "";
const notify = (method: string, params: object) => send({ method, params: { threadId, turnId, ...params } });
const page = (data: any[], params: any) => {
  const start = Number(params.cursor) || 0, end = start + (params.limit || 20);
  return { data: data.slice(start, end), nextCursor: end < data.length ? String(end) : null };
};
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  const { id, method, params = {} } = JSON.parse(line);
  if (id === undefined) continue;
  if (process.env.FAKE_CODEX_CALL_LOG) appendFileSync(process.env.FAKE_CODEX_CALL_LOG, `${JSON.stringify({ pid: process.pid, method, params, home: process.env.CODEX_HOME })}\n`);
  const stored = transient ?? JSON.parse(readFileSync(file, "utf8"));
  const thread = stored.threads.find((thread: any) => thread.id === params.threadId);
  const reply = (result: unknown) => send({ id, result });
  const missing = () => send({ id, error: { code: -32600, message: "no rollout found for thread id" } });
  switch (method) {
    case "initialize": reply({ userAgent: "codex_cli_rs/0.171.0", codexHome: stored.reportedHome ?? process.env.CODEX_HOME }); break;
    case "config/read": reply({ config: { developer_instructions: "native instructions must survive", model: "native-model", model_provider: "fixture" } }); break;
    case "model/list": reply(page(stored.models ?? [{ id: "native-model", model: "native-model", displayName: "Native model", isDefault: true, supportedReasoningEfforts: [] }], params)); break;
    case "account/read": reply({ account: stored.account ?? null, requiresOpenaiAuth: false }); break;
    case "thread/list": reply(page(stored.threads, params)); break;
    case "thread/fork":
      if (!thread) missing();
      else {
        const copy = { ...thread, id: thread.id + "-fork" };
        stored.threads.push(copy);
        writeFileSync(file, JSON.stringify(stored));
        reply({ thread: copy });
      }
      break;
    case "thread/compact/start": {
      if (!thread || threadId !== thread.id) { missing(); break; }
      reply({});
      turnId = crypto.randomUUID();
      notify("turn/started", { turn: { id: turnId, status: "inProgress" } });
      notify("item/completed", { threadId: "wrong", item: { type: "contextCompaction" } });
      notify("item/completed", { turnId: "wrong", item: { type: "contextCompaction" } });
      notify("turn/completed", { turn: { id: "wrong", status: "completed" } });
      if (stored.compact === "hang") break;
      await new Promise(resolve => setTimeout(resolve, 80));
      if (stored.compact !== "missing") notify("item/completed", { item: { type: "contextCompaction" } });
      notify("turn/completed", { turn: { id: turnId, status: stored.compact === "failed" ? "failed" : "completed" } });
      break;
    }
    case "thread/name/set":
      if (stored.emptyRollout) {
        stored.emptyRollout--;
        writeFileSync(file, JSON.stringify(stored));
        send({ id, error: { code: -32600, message: "rollout file is empty" } });
        break;
      }
      if (!thread) { missing(); break; }
      if (!stored.ignoreRename) { thread.name = params.name; writeFileSync(file, JSON.stringify(stored)); }
      reply({}); break;
    case "thread/read": if (!thread || stored.hideHistory) missing(); else reply({ thread: { ...thread, turns: params.includeTurns ? stored.turns[thread.id] : [] } }); break;
    case "thread/turns/list":
      if (stored.legacy) send({ id, error: { code: -32601, message: "method not found" } });
      else if (stored.oversizedPages?.includes(`${params.itemsView}:${params.limit}`)) reply({ data: [{ items: [{ type: "agentMessage", text: "x".repeat(16 * 1024 * 1024) }] }] });
      else if (!thread) missing(); else reply(page([...stored.turns[thread.id]].reverse(), params));
      break;
    case "thread/queue/add": {
      if (stored.noQueue) { send({ id, error: { code: -32601, message: "method not found" } }); break; }
      if (!thread) { missing(); break; }
      const item = { id: crypto.randomUUID(), clientUserMessageId: params.clientUserMessageId, input: params.input };
      stored.queue ??= {};
      (stored.queue[thread.id] ??= []).push(item);
      writeFileSync(file, JSON.stringify(stored));
      if (stored.dropQueueAck) process.exit(1);
      reply({ queuedSubmission: item });
      break;
    }
    case "thread/queue/list":
      if (!thread) missing(); else reply({ data: stored.queue?.[thread.id] ?? [] });
      break;
    case "thread/start": {
      if (!stored.allowCreate) { missing(); break; }
      const created = { id: crypto.randomUUID(), cwd: params.cwd, model: params.model, modelProvider: params.modelProvider, status: { type: "idle" } };
      stored.threads.push(created);
      stored.turns[created.id] = [];
      if (params.ephemeral) transient = stored;
      else writeFileSync(file, JSON.stringify(stored));
      reply({ thread: created, model: created.model, modelProvider: created.modelProvider, sandbox: { type: stored.sandbox ?? "dangerFullAccess" } });
      break;
    }
    case "thread/resume":
      if (stored.archived) { send({ id, error: { code: -32600, message: `session ${params.threadId} is archived. Run codex unarchive ${params.threadId} to unarchive it first.` } }); break; }
      if (stored.writerBusy) { send({ id, error: { code: -32600, message: `thread ${params.threadId} already has an active writer` } }); break; }
      if (!thread || stored.refuseResume) { missing(); break; }
      threadId = params.threadId;
      if (params.developerInstructions !== undefined) stored.instructions = params.developerInstructions;
      writeFileSync(file, JSON.stringify(stored));
      reply({ thread, model: stored.returnModel ?? params.model, modelProvider: stored.returnProvider ?? thread.modelProvider, sandbox: { type: "dangerFullAccess" } });
      break;
    case "turn/start": {
      if (!thread || stored.hang) break;
      if (stored.waitForTurn) {
        const deadline = Date.now() + 30000;
        while (!existsSync(stored.waitForTurn) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
      }
      if (params.model) thread.model = params.model;
      turnId = crypto.randomUUID(); threadId = params.threadId;
      if (stored.dropAck) {
        stored.turns[threadId].push({ id: turnId, status: "inProgress", items: [{ type: "userMessage", content: params.input }] });
        writeFileSync(file, JSON.stringify(stored));
        console.error("connection reset by peer"); process.exit(1);
      }
      reply({ turn: { id: turnId, status: "inProgress" } });
      notify("turn/started", { turn: { id: turnId, status: "inProgress" } });
      if (stored.failTurn) { notify("turn/completed", { turn: { id: turnId, status: "failed", error: { message: "fixture failure" } } }); break; }
      const text = params.input.map((item: any) => item.text || "").join("\n");
      const prior = stored.turns[threadId].flatMap((turn: any) => turn.items).filter((item: any) => item.type === "userMessage").flatMap((item: any) => item.content.map((part: any) => part.text)).join("|");
      const answer = `context:${prior};task:${text};instructions:${stored.instructions}`;
      stored.turns[threadId].push({ id: turnId, status: "completed", items: [{ id: "user", type: "userMessage", content: [{ type: "text", text }] }, { id: "answer", type: "agentMessage", text: answer }] });
      if (!transient) writeFileSync(file, JSON.stringify(stored));
      notify("item/completed", { item: { id: "answer", type: "agentMessage", text: answer } });
      notify("turn/completed", { turn: { id: turnId, status: "completed" } });
      break;
    }
    case "turn/interrupt": reply({}); notify("turn/completed", { turn: { id: turnId, status: "interrupted" } }); break;
    default: send({ id, error: { code: -32601, message: "method not found" } });
  }
}
