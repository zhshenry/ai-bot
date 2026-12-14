#!/usr/bin/env -S node --experimental-strip-types
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const file = process.env.FAKE_GROK_CONTROL_FILE!;
if (process.argv.includes("--version")) { process.stdout.write("grok 1.0.30\n"); process.exit(0); }
if (process.argv.includes("models")) { process.stdout.write("fixture-model\n"); process.exit(0); }
const read = () => JSON.parse(readFileSync(file, "utf8"));
const send = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`);
const notify = (method: string, params: unknown) => send({ jsonrpc: "2.0", method, params });
createInterface({ input: process.stdin }).on("line", line => {
  const message = JSON.parse(line), state = read(), { method, params, id } = message;
  if (state.log) appendFileSync(state.log, `${JSON.stringify({ method, params, args: process.argv.slice(2) })}\n`);
  const reply = (result: unknown) => send({ jsonrpc: "2.0", id, result });
  const reject = () => send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unsupported in fixture" } });
  if (state.unsupported && method !== "initialize") return reject();
  if (state.reconnected && method === "_x.ai/session/list") { notify("_x.ai/leader_reconnected", {}); return; }
  switch (method) {
    case "initialize": return reply({ protocolVersion: 1, _meta: { grokShell: !state.legacy, agentInstanceId: state.instance ?? "fixture-leader", defaultAuthMethodId: "cached_token" }, authMethods: [{ id: "cached_token" }] });
    case "authenticate": return reply({});
    case "session/list": return reply({ sessions: state.sessions.map((row: any) => ({ ...row, status: "idle" })) });
    case "_x.ai/session/list": return reply({ result: { sessions: state.sessions } });
    case "_x.ai/sessions/list": return reply({ result: { sessions: state.sessions.filter((s: any) => s.resident) } });
    case "_x.ai/session/state": return reply({ summary: state.summaries[params.sessionId] });
    case "_x.ai/session/rename":
    case "_x.ai/session/delete": {
      state.writes = (state.writes ?? 0) + 1;
      if (method.endsWith("rename")) state.sessions.find((s: any) => s.sessionId === params.sessionId).title = params.title;
      else state.sessions = state.sessions.filter((s: any) => s.sessionId !== params.sessionId);
      writeFileSync(file, JSON.stringify(state));
      if (state.writeError) return send({ jsonrpc: "2.0", id, error: { code: -32603, message: "Fixture reply failure after write" } });
      if (state.dropAck) { process.exit(0); return; }
      return reply({ success: true });
    }
    case "session/prompt": {
      state.promptCompleteId ??= state.summaries[params.sessionId].request_id;
      state.summaries[params.sessionId].request_id = params._meta.promptId;
      state.summaries[params.sessionId].next_trace_turn++;
      state.writes = (state.writes ?? 0) + 1; writeFileSync(file, JSON.stringify(state));
      if (state.dropAck) { process.exit(0); return; }
      notify("_x.ai/session/interjection", { sessionId: params.sessionId, interjectionId: params._meta.promptId });
      return reply({ stopReason: "cancelled", _meta: { promptId: params._meta.promptId, completionKind: "removedFromQueue" } });
    }
    case "session/cancel": {
      state.writes = (state.writes ?? 0) + 1;
      const row = state.sessions.find((s: any) => s.sessionId === params.sessionId);
      if (!state.ignoreCancel) row.activity = "idle";
      writeFileSync(file, JSON.stringify(state));
      if (!state.ignoreCancel) notify("_x.ai/session/prompt_complete", { sessionId: params.sessionId, promptId: state.promptCompleteId ?? state.summaries[params.sessionId].request_id, stopReason: "cancelled" });
      return;
    }
    default: return reject();
  }
});
