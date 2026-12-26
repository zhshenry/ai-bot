#!/usr/bin/env node
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const kind = process.env.FAKE_NATIVE_KIND || "cursor";
const versions: Record<string, string> = { "trae-cn": "traecli 1.0.0", "workbuddy-code": "codebuddy 2.0.0", "qoder-cn": "qodercn 1.0.0", claude: "2.1.197 (Claude Code)", cursor: "2026.12.01-fixture", grok: "1.0.30", deepseek: "0.2.2-rc.5", hermes: "0.23.0", pi: "1.6.0" };
if (process.argv.includes("--version")) { console.log(versions[kind]); process.exit(0); }
if (process.argv.includes("--help")) { console.log("--input-format stream-json --output-format stream-json --resume --permission-mode --setting-sources --strict-mcp-config"); process.exit(0); }
if (process.argv.includes("status")) { console.log(JSON.stringify({ authenticated: true, loggedIn: true })); process.exit(0); }
const file = process.env.FAKE_NATIVE_STORE!;
const log = (data: unknown) => { if (process.env.FAKE_NATIVE_LOG) appendFileSync(process.env.FAKE_NATIVE_LOG, `${JSON.stringify({ pid: process.pid, kind, ...data as object })}\n`); };
const state = () => JSON.parse(readFileSync(file, "utf8"));
const send = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`);
const saveTurn = (text: string, model: string) => {
  const stored = state(); stored.turns.push({ text, model, cwd: process.cwd(), args: process.argv.slice(2), piHome: process.env.PI_CODING_AGENT_DIR });
  writeFileSync(file, JSON.stringify(stored));
  if (kind === "claude" && stored.transcript) {
    appendFileSync(stored.transcript, `${JSON.stringify({ type: "user", sessionId: stored.id, cwd: stored.cwd, uuid: crypto.randomUUID(), message: { content: text } })}\n`);
    appendFileSync(stored.transcript, `${JSON.stringify({ type: "assistant", sessionId: stored.id, cwd: stored.cwd, uuid: crypto.randomUUID(), message: { model, content: [{ type: "text", text: `original blue orchid: ${text}` }] } })}\n`);
  }
  if (kind === "pi" && sessionId) {
    const rows = readFileSync(sessionId, "utf8").trim().split("\n").map(line => JSON.parse(line));
    const modelId = crypto.randomUUID(), userId = crypto.randomUUID();
    appendFileSync(sessionId, [
      { type: "model_change", id: modelId, parentId: rows.at(-1)?.id ?? null, provider: model.split("/")[0], modelId: model.split("/").slice(1).join("/") },
      { type: "message", id: userId, parentId: modelId, message: { role: "user", content: text } },
      { type: "message", id: crypto.randomUUID(), parentId: userId, message: { role: "assistant", content: `original blue orchid: ${text}` } },
    ].map(row => JSON.stringify(row)).join("\n") + "\n");
  }
};
let model = state().model, sessionId = "", queryProcess = false;
if(kind==="pi" && process.argv.includes("--session")) sessionId=process.argv[process.argv.indexOf("--session")+1];
if(kind==="pi" && process.argv.includes("--fork")){
  const from=process.argv[process.argv.indexOf("--fork")+1];
  sessionId=join(process.argv[process.argv.indexOf("--session-dir")+1],"copy.jsonl");
  writeFileSync(sessionId,readFileSync(from,"utf8").replace("main-session","copy-session"));
}
log({ argv: process.argv.slice(2) });
for await (const line of createInterface({ input: process.stdin })) {
  if (!line.trim()) continue;
  const input = JSON.parse(line), params = input.params ?? {};
  log({ method: input.method || input.type, params: input.params, message: input.message });
  const stored = state();
  if (kind === "claude") {
    if (input.type === "control_request") {
      send({ type: "control_response", response: { subtype: "success", request_id: input.request_id, response: {} } }); continue;
    }
    if (input.type !== "user") continue;
    const flag = (name: string) => process.argv.find(arg => arg.startsWith(name + "="))?.slice(name.length + 1)
      ?? (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
    const resumed = flag("--resume");
    if (!resumed || resumed !== stored.id || stored.refuseResume || stored.refuseResumeWhenSending) { process.stderr.write("No conversation found with session ID\n"); process.exit(1); }
    model = flag("--model") ?? stored.defaultModel;
    const text = typeof input.message.content === "string" ? input.message.content : input.message.content.filter((item: any) => item.type === "text").map((item: any) => item.text).join("\n");
    saveTurn(text, model);
    send({ type: "system", subtype: "init", session_id: stored.mismatchedSession ? "unexpected-native-chat" : stored.id, model, tools: [], mcp_servers: [], permissionMode: "default" });
    send({ type: "assistant", message: { id: crypto.randomUUID(), model, content: [{ type: "text", text: `original blue orchid: ${text}` }], usage: { input_tokens: 1, output_tokens: 1 } } });
    send({ type: "result", subtype: "success", is_error: false, session_id: stored.id, result: `original blue orchid: ${text}`, total_cost_usd: 0 });
    continue;
  }
  if (kind === "pi") {
    const reply = (data: unknown) => send({ type: "response", command: input.type, success: true, data });
    if(input.type==="new_session" && process.argv.includes("--no-session")){
      sessionId="";reply({cancelled:false});continue;
    }
    if (input.type === "new_session") {
      const directory = stored.unexpectedPiSession ? stored.cwd : process.argv[process.argv.indexOf("--session-dir") + 1];
      mkdirSync(directory, { recursive: true }); sessionId = join(directory, `${crypto.randomUUID()}.jsonl`);
      writeFileSync(sessionId, JSON.stringify({ type: "session", version: 3, id: crypto.randomUUID(), cwd: process.cwd() }) + "\n");
      reply({ cancelled: false });
    } else if (input.type === "switch_session") { if (!existsSync(input.sessionPath) || stored.refuseResume || stored.refuseResumeWhenSending) { send({ type: "response", command: input.type, success: false, error: "missing session" }); continue; } sessionId = input.sessionPath; reply({ cancelled: false }); }
    else if(input.type==="set_session_name"){
      const last=JSON.parse(readFileSync(sessionId,"utf8").trim().split("\n").at(-1)!);
      appendFileSync(sessionId,JSON.stringify({type:"session_info",id:crypto.randomUUID(),parentId:last.id,name:input.name})+"\n");
      reply({});
    } else if(input.type==="compact") reply({summary:"Smaller",tokensBefore:3000});
    else if (input.type === "get_state") reply({ sessionFile: sessionId, model: { id: model.split("/").slice(1).join("/"), provider: model.split("/")[0] } });
    else if (input.type === "set_model") { model = `${input.provider}/${input.modelId}`; reply({ provider: input.provider, id: input.modelId }); }
    else if (input.type === "prompt") {
      saveTurn(input.message, model); send({ type: "agent_start" }); send({ type: "turn_start" });
      send({ type: "message_update", usage: { input: 0, output: 0 }, assistantMessageEvent: { type: "text_delta", contentIndex: 0, delta: `original blue orchid: ${input.message}` } });
      send({ type: "turn_end", message: { stopReason: "end_turn", usage: { input: 1, output: 1 } }, usage: { input: 1, output: 1 } }); send({ type: "agent_end" });
    } else reply({});
    continue;
  }
  if (input.id === undefined) continue;
  const reply = (result: unknown) => send({ jsonrpc: "2.0", id: input.id, result });
  const fail = () => send({ jsonrpc: "2.0", id: input.id, error: { code: -32602, message: "native session not found" } });
  const configOptions = () => [{ id: "model", category: "model", name: "Model", type: "select", currentValue: kind === "deepseek" ? JSON.stringify(model.split("/")) : model,
    options: [stored.model, stored.defaultModel].map(value => ({ value: kind === "deepseek" ? JSON.stringify(value.split("/")) : value, name: value })) }];
  const config = () => ({ sessionId: stored.id, models: { currentModelId: model, availableModels: [stored.model, stored.defaultModel].map(id => ({ modelId: id, name: id })) }, configOptions: configOptions(),
    modes: { currentModeId: "ask", availableModes: [{ id: "ask", name: "Ask" }, { id: "default", name: "Default" }, { id: "auto", name: "Auto" }, { id: "full", name: "Full" }] } });
  if (input.method === "initialize") { queryProcess = params.clientInfo?.name === "ai-bot-conversations"; reply({ protocolVersion: 1, agentCapabilities: { loadSession: kind !== "deepseek", sessionCapabilities: { list: {}, resume: {}, close: {}, fork:stored.offerFork }, promptCapabilities: {}, mcpCapabilities: {} }, authMethods: kind === "grok" ? [{ id: "cached_token", name: "Native cached sign-in" }] : [] }); }
  else if (input.method === "authenticate") reply({});
  else if (input.method === "session/new" && stored.createFixture) {
    sessionId = stored.id; model = stored.model;
    reply(config());
  }
  else if(input.method==="session/fork" && stored.offerFork && params.sessionId===stored.id) reply({sessionId:"fork-"+stored.id});
  else if (input.method === "session/list") reply({ sessions: [{ sessionId: stored.id, title: "Original project", cwd: stored.cwd, modelId: stored.modelInList === false ? undefined : stored.model, status: stored.status }, ...(stored.extraSessions ?? [])], nextCursor: null });
  else if (input.method === "session/load" || input.method === "session/resume") {
    if (!Array.isArray(params.mcpServers)) throw new Error("ACP session restoration requires its client MCP list.");
    if (stored.refuseResume || stored.refuseResumeWhenSending && !queryProcess || params.sessionId !== stored.id) { fail(); continue; }
    sessionId = stored.id; model = stored.model;
    if(stored.compact) send({jsonrpc:"2.0",method:"session/update",params:{sessionId,update:{sessionUpdate:"available_commands_update",availableCommands:[{name:"compact"}]}}});
    if (input.method === "session/load") for (const [role, text] of [["user", "original blue orchid"], ["agent", "original answer"]]) send({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: { sessionUpdate: `${role}_message_chunk`, content: { type: "text", text } } } });
    reply(config());
  } else if (input.method === "session/set_model") { model = params.modelId; reply({}); }
  else if (input.method === "session/set_config_option") { if (params.configId === "model") model = kind === "deepseek" ? JSON.parse(params.value).join("/") : params.value; reply({ configOptions: configOptions() }); }
  else if (input.method === "session/set_mode" || input.method === "session/close") reply({});
  else if (input.method === "_x.ai/mcp/list") reply({ servers: [] });
  else if (input.method === "session/prompt") {
    if (sessionId !== stored.id) { fail(); continue; }
    const text = params.prompt.filter((part: any) => part.type === "text").map((part: any) => part.text).join("\n");
    if(text==="/compact" && stored.compact){ reply({stopReason:"end_turn",status:"compacted"});continue; }
    saveTurn(text, model);
    send({ jsonrpc: "2.0", method: "session/update", params: { sessionId, update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: `original blue orchid: ${text}` } } } });
    reply({ stopReason: "end_turn", usage: { inputTokens: 1, outputTokens: 1 } });
  } else reply({});
}
