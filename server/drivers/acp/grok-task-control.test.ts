import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { GrokAgentDriver } from "./grok.ts";
import { ensureDirs } from "../../config.ts";
import { removeTempDir } from "../../testing/cleanup.ts";
import { recordEvents } from "../../testing/events.ts";
import { expect, it, vi } from "vitest";
import { grokNotification } from "./grok-native.ts";
import { createGrokTaskOwner, grokTasks, stopGrokTask } from "./grok-task-control.ts";
import type { AcpVendorNotificationContext } from "./driver-hooks.ts";
import { createLocalAiSessionRoutes } from "../../routes/local-ai-sessions.ts";
import type { RouteContext } from "../../routes/table.ts";

function fixture() {
  const source = { valid: true };
  const owner = createGrokTaskOwner("grok", () => source.valid);
  const request = vi.fn(async (method: string, params: Record<string, string>): Promise<unknown> => {
    if (!params.sessionId) throw Object.assign(new Error(), { code: -32602, data: "missing field " + String.fromCharCode(96) + "subagentId" + String.fromCharCode(96) });
    return { result: method.endsWith("/kill") ? { taskId: params.taskId, outcome: "killed" } : { subagentId: params.subagentId, cancelled: true } };
  });
  const emit = vi.fn();
  const current = { turnId: "turn", state: { promptSent: true, settled: false }, turn: { botId: "dev", ...owner.fields } };
  const session = { sessionId: "s1", current, acp: { request } };
  const notify = (update: object, method = "session/update", sessionId = "s1") =>
    grokNotification({ method, params: { sessionId, update } }, { current, session, emit, base: () => ({}) } as unknown as AcpVendorNotificationContext);
  const task = () => notify({ sessionUpdate: "task_backgrounded", task_id: "a", command: "private" }, "_x.ai/task_backgrounded");
  const stop = (bot = "dev") => {
    const row = grokTasks("dev")[0];
    return stopGrokTask(bot, row.id, row.stopToken!, () => {});
  };
  return { owner, task, stop, current, session, notify, request, emit, source };
}

it("tracks real nested Grok updates and removes completed children without exposing output", () => {
  const { task, notify, emit, owner } = fixture();
  try {
    notify({ sessionUpdate: "subagent_spawned", subagent_id: "wrong" }, "session/update", "s2");
    task();
    notify({ sessionUpdate: "subagent_spawned", subagent_id: "a", description: "private" });
    notify({ sessionUpdate: "subagent_progress", subagent_id: "a", tokens_used: 77 });
    expect(grokTasks("dev")).toHaveLength(2);
    expect(emit).toHaveBeenCalledWith(expect.objectContaining({ type: "item.updated", tokens: 77 }));
    notify({ sessionUpdate: "task_completed", task_snapshot: { task_id: "a" } }, "_x.ai/task_completed");
    notify({ sessionUpdate: "subagent_finished", subagent_id: "a", status: "completed", output: "private" });
    expect(grokTasks("dev")).toEqual([]);
    expect(JSON.stringify(emit.mock.calls)).not.toContain("private");
    notify({ sessionUpdate: "tool_call_update", rawOutput: { type: "BackgroundTaskStarted", task_id: "child" } });
    expect(grokTasks("dev")).toHaveLength(1);
    notify({ sessionUpdate: "tool_call_update", rawOutput: { type: "TaskOutput", Result: { task_id: "child", status: "completed" } } });
    expect(grokTasks("dev")).toHaveLength(0);
  } finally { owner.release(); }
});

it.each(["task", "subagent"])("stops only an exact active Grok %s through a local owner request", async kind => {
  const { owner, task, notify, request } = fixture();
  try {
    if (kind === "task") task();
    else notify({ sessionUpdate: "subagent_spawned", subagent_id: "a" });
    const route = createLocalAiSessionRoutes({
      apps: { list: () => [{ id: "grok", name: "Grok" }], conversations: async () => ({ ok: true, text: '{"threads":[]}' }), run: vi.fn() },
      bots: () => [{ id: "dev", name: "Developer", approvalMode: "ask" }], scope: () => undefined,
    });
    const invoke = async (body?: object) => {
      const json = vi.fn();
      await route({
        path: "/api/local-ai/sessions", method: body ? "POST" : "GET", readBody: async () => body,
        url: new URL("http://localhost/api/local-ai/sessions?application=grok"), req: { headers: { host: "localhost" } },
        auth: { kind: "loopback", trust: "owner" }, res: { setHeader: vi.fn() }, json,
      } as unknown as RouteContext);
      return json.mock.calls[0].slice(1);
    };
    const [, data] = await invoke();
    const [row] = data.threads;
    expect(row).toMatchObject({ state: "running", canStop: true, canBind: false });
    const body = { action: "stop", application: "grok", threadId: row.id, stopToken: row.stopToken, botId: "dev", confirmed: true };
    expect((await invoke({ ...body, stopToken: "e".repeat(64) }))[0]).toBe(409);
    expect(request).not.toHaveBeenCalled();
    expect(await invoke(body)).toEqual([200, { ok: true, status: "stopped" }]);
    const method = kind === "task" ? "_x.ai/task/kill" : "_x.ai/subagent/cancel";
    expect(request).toHaveBeenNthCalledWith(1, method, {}, expect.any(Number));
    expect(request).toHaveBeenNthCalledWith(2, method, { sessionId: "s1", [kind + "Id"]: "a" }, expect.any(Number));
    expect((await invoke(body))[0]).toBe(409);
    expect(request).toHaveBeenCalledTimes(2);
  } finally { owner.release(); }
});

it.each(["owner", "source", "session", "ended", "unsupported", "mismatch"])("refuses a stale or invalid Grok child stop (%s)", async change => {
  const { task, request, source, session, current, owner } = fixture();
  try {
    task();
    const [row] = grokTasks("dev");
    expect(grokTasks("other")).toHaveLength(0);
    if (change === "source") source.valid = false;
    if (change === "session") session.sessionId = "s2";
    if (change === "ended") current.state.settled = true;
    if (change === "unsupported") request.mockRejectedValueOnce({ code: -32601 });
    if (change === "mismatch") request.mockRejectedValueOnce({ code: -32602 }).mockResolvedValueOnce({ result: { taskId: "b", outcome: "killed" } });
    expect(await stopGrokTask(change === "owner" ? "other" : "dev", row.id, row.stopToken!, () => {})).toBe(false);
    expect(request).toHaveBeenCalledTimes(change === "unsupported" ? 1 : change === "mismatch" ? 2 : 0);
  } finally { owner.release(); }
});

it("rechecks ownership after the probe and refuses duplicate requests while probing", async () => {
  const { stop, task, source, request, owner } = fixture();
  try {
    task();
    request.mockImplementationOnce(async () => {
      expect(await stop()).toBe(false);
      source.valid = false;
      throw { code: -32602 };
    });
    expect(await stop()).toBe(false);
    expect(request).toHaveBeenCalledTimes(1);
  } finally { owner.release(); }
});

it("retains the live ACP channel and sibling after stopping just one Grok child", async () => {
  ensureDirs();
  const root = mkdtempSync(join(tmpdir(), "bot-grok-child-"));
  const cli = join(root, "grok-child.ts");
  writeFileSync(join(root, "auth.json"), "{}");
  writeFileSync(cli, `#!/usr/bin/env node
import { createInterface } from "node:readline";
const send = m => console.log(JSON.stringify({jsonrpc:"2.0", ...m}));
let prompt;
for await (const line of createInterface({input:process.stdin})) {
  const {id,method,params} = JSON.parse(line);
  if (id === undefined) continue;
  if (method==="initialize") send({id,result:{protocolVersion:1,agentCapabilities:{},authMethods:[{id:"cached_token",name:"Fixture"}]}});
  else if (method==="session/new") send({id,result:{sessionId:"s1"}});
  else if (method==="session/prompt") {
    prompt=id;
    send({method:"_x.ai/task_backgrounded",params:{sessionId:"s1",update:{sessionUpdate:"task_backgrounded",task_id:"a"}}});
    send({method:"session/update",params:{sessionId:"s1",update:{sessionUpdate:"subagent_spawned",subagent_id:"b"}}});
  } else if (method==="_x.ai/task/kill" || method==="_x.ai/subagent/cancel") {
    if (!params.sessionId) send({id,error:{code:-32602,message:"missing field",data:"missing field subagentId"}});
    else if (params.sessionId!=="s1") send({id,error:{code:-32602,message:"session changed"}});
    else if (params.taskId==="a") send({id,result:{result:{taskId:"a",outcome:"killed"}}});
    else if (params.subagentId==="b") {
      send({id,result:{result:{subagentId:"b",cancelled:true}}});
      setTimeout(()=>{send({method:"session/update",params:{sessionId:"s1",update:{sessionUpdate:"agent_message_chunk",content:{type:"text",text:"done"}}}});
        send({id:prompt,result:{stopReason:"end_turn"}});},60);
    }
  } else send({id,result:{}});
}`, { mode: 0o700 });
  const owner = createGrokTaskOwner("grok", () => true);
  const instance = await GrokAgentDriver.create({ instanceId: "grok", displayName: "Grok", enabled: true,
    environment: { HOME: root, USERPROFILE: root, GROK_HOME: root, AI_BOT_PROBE_LOCAL_INJECT: "0" }, config: { cli, fullAuto: false } } as never);
  const recorder = recordEvents(instance.adapter);
  try {
    const { turnId } = await instance.adapter.sendTurn({ botId: "dev", threadId: "grok-child", cwd: root, text: "Run", ...owner.fields });
    await recorder.until(event => event.type === "item.started" && event.itemId === "subagent:b", 12000);
    const [task, sub] = grokTasks("dev");
    expect(await stopGrokTask("dev", task.id, task.stopToken!, () => {})).toBe(true);
    expect(grokTasks("dev")).toEqual([sub]);
    expect(await stopGrokTask("dev", sub.id, sub.stopToken!, () => {})).toBe(true);
    const done = await recorder.until(event => event.type === "turn.completed" && event.turnId === turnId);
    expect(done).toMatchObject({ok:true});
    expect(grokTasks("dev")).toEqual([]);
  } finally { owner.release(); recorder.stop(); await instance.dispose(); await removeTempDir(root); }
}, 30_000);
