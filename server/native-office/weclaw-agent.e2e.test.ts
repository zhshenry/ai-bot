import { afterEach, expect, test } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { startFakeOfficeCli } from "../testing/fake-office-cli.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { NativeOfficeConnections } from "./connections.ts";
import { ChatMcpClient } from "../drivers/chat-mcp-tools.ts";

const cleanup: Array<() => unknown> = [];
afterEach(async () => { delete process.env.AI_BOT_TEST_OFFICE_ORIGIN; for (const close of cleanup.splice(0).reverse()) await close(); });
async function fixture() {
  const office = await startFakeOfficeCli(); cleanup.push(() => office.close()); process.env.AI_BOT_TEST_OFFICE_ORIGIN = office.origin;
  const home = mkdtempSync(join(tmpdir(), "aibot-weclaw-agent-")); cleanup.push(() => removeTempDir(home));
  const servers: Record<string, any> = {}, connection = new NativeOfficeConnections({ supported: true, servers: () => servers, config: {
    add(name: string, spec: any) { servers[name] = spec; return { status: 201, body: {} }; }, remove(name: string) { delete servers[name]; return { status: 200, body: {} }; },
  } }); cleanup.push(() => connection.close()); await connection.connect("weclaw");
  async function client(direct = false) {
    const spec = servers.weclaw;
    const wrapper = join(home, "direct-office.mjs");
    if (direct) writeFileSync(wrapper, `await import(${JSON.stringify(pathToFileURL(spec.args[0]).href)});`);
    const instance = new ChatMcpClient({ ...spec, args: direct ? [wrapper, ...spec.args.slice(1)] : spec.args, env: { ...spec.env, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home } }); cleanup.push(() => instance.close());
    await instance.call("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "weclaw-fixture", version: "1" } }, new AbortController().signal, 10_000); return instance;
  }
  const invoke = (client: ChatMcpClient, name: string, args: unknown = {}) => client.call("tools/call", { name, arguments: args }, new AbortController().signal, 10_000);
  return { office, servers, connection, client, invoke, submissions: () => office.calls.filter(call => call.args[0] === "agent" && call.args[1] === "task") };
}
const decoded = (result: any) => JSON.parse(result.content[0].text);

test("the actual MCP child exposes employee-assistant content, task and session tools without submitting on discovery", async () => {
  const f = await fixture(), client = await f.client();
  const listed = await client.call("tools/list", {}, new AbortController().signal, 10_000) as { tools: Array<{ name: string }> };
  expect(listed.tools.find(tool => tool.name === "WECLAW_SESSION_SEND")).toMatchObject({ inputSchema: { properties: { model: {}, modelScope: {} } }, annotations: { readOnlyHint: false } });
  expect(listed.tools.find(tool => tool.name === "WECLAW_SESSION_STOP")).toMatchObject({ inputSchema: { properties: { queuedTraceId: {} } }, annotations: { readOnlyHint: false } });
  expect(listed.tools.find(tool => tool.name === "WECLAW_TASK_STATUS")).toMatchObject({ inputSchema: { properties: { models: {}, queue: {} } }, annotations: { readOnlyHint: true } });
  expect(listed.tools.map(tool => tool.name)).toEqual(["WECLAW_MEETING_CONTENT", "WECLAW_TRANSCRIPT", "WECLAW_AGENT_MODELS", "WECLAW_AGENT_TASK",
    "WECLAW_SESSION_LIST", "WECLAW_SESSION_READ", "WECLAW_TASK_STATUS", "WECLAW_SESSION_CREATE", "WECLAW_SESSION_SEND", "WECLAW_SESSION_STOP"]); expect(f.submissions()).toHaveLength(0);
  expect(decoded(await f.invoke(client, "WECLAW_AGENT_MODELS"))).toEqual({ providers: [{ id: "fixture", name: "Fixture", models: ["fixture:tiny"] }] });
});
test("the actual confirmed-chat child sends one task and returns acceptance without completion", async () => {
  const f = await fixture(), client = await f.client();
  const result = decoded(await f.invoke(client, "WECLAW_AGENT_TASK", { task: "--literal task", model: "fixture:tiny" }));
  expect(result).toMatchObject({ status: "accepted", completion: "unverified", agentId: "fixture-agent", traceId: "fixture-trace" });
  expect(f.submissions()[0]!.args).toEqual(["agent", "task", "--model", "fixture:tiny", "--", "--literal task"]); expect(f.submissions()).toHaveLength(1);
});
test("a direct native CLI client can read models but cannot submit an unconfirmed task", async () => {
  const f = await fixture(), client = await f.client(true);
  expect(decoded(await f.invoke(client, "WECLAW_AGENT_MODELS"))).toHaveProperty("providers");
  const before = f.office.calls.length;
  expect(await f.invoke(client, "WECLAW_AGENT_TASK", { task: "must not run" })).toMatchObject({ isError: true });
  for (const [name, args] of [["WECLAW_SESSION_CREATE", { directory: "C:/fixture", title: "Unconfirmed" }], ["WECLAW_SESSION_SEND", { sessionId: "ses_fixture", text: "Unconfirmed" }], ["WECLAW_SESSION_STOP", { sessionId: "ses_fixture" }]] as const) expect(await f.invoke(client, name, args)).toMatchObject({ isError: true });
  expect(await f.invoke(client, "WECLAW_SESSION_SEND", { sessionId: "ses_fixture", modelScope: "remember", model: "fixture:tiny" })).toMatchObject({ isError: true });
  expect(await f.invoke(client, "WECLAW_SESSION_STOP", { sessionId: "ses_fixture", queuedTraceId: "waiting" })).toMatchObject({ isError: true });
  expect(f.office.native.calls).toHaveLength(0);
  expect(f.office.calls).toHaveLength(before); expect(f.submissions()).toHaveLength(0);
});
test("unknown receipts are returned once without automatic replay", async () => {
  const f = await fixture(), client = await f.client(); f.office.agentReceipt("uncertain result");
  expect(decoded(await f.invoke(client, "WECLAW_AGENT_TASK", { task: "once" }))).toMatchObject({ status: "unknown", completion: "unverified" }); expect(f.submissions()).toHaveLength(1);
});
test("the MCP child rejects oversized tasks and unsupported chat parameters without dispatch", async () => {
  const f = await fixture(), client = await f.client(), before = f.office.calls.length;
  for (const input of [{ task: "x".repeat(8001) }, { task: "hello", threadId: "unsupported" }]) expect(await f.invoke(client, "WECLAW_AGENT_TASK", input)).toMatchObject({ isError: true });
  expect(f.office.calls).toHaveLength(before);
});
test("an account change blocks both agent tools before dispatch", async () => {
  const f = await fixture(), client = await f.client(); f.office.switchAccount("other");
  for (const name of ["WECLAW_AGENT_MODELS", "WECLAW_AGENT_TASK"]) expect(await f.invoke(client, name, name.endsWith("TASK") ? { task: "blocked" } : {})).toMatchObject({ isError: true });
  expect(f.submissions()).toHaveLength(0);
});

test("a saved connection binds its environment and rejects a same-account environment change", async () => {
  const f = await fixture(), client = await f.client();
  expect(f.servers.weclaw.env).toEqual({ WECLAW_BOUND_ENV: "pro" });
  f.office.native.env = "lab";
  for (const [name, args] of [["WECLAW_AGENT_MODELS", {}], ["WECLAW_SESSION_LIST", {}], ["WECLAW_AGENT_TASK", { task: "blocked" }]] as const) {
    expect(await f.invoke(client, name, args)).toMatchObject({ isError: true });
  }
  expect(f.submissions()).toHaveLength(0); expect(f.office.native.calls).toHaveLength(0);
});
test("existing transcript and meeting tools still return verified materials", async () => {
  const f = await fixture(), client = await f.client();
  expect(JSON.stringify(await f.invoke(client, "WECLAW_TRANSCRIPT", { meetingId: "1201", expectedStart: "2026-12-02T09:00:00+08:00" }))).toContain("OFFICE_TRANSCRIPT_VERIFIED");
  expect(JSON.stringify(await f.invoke(client, "WECLAW_MEETING_CONTENT", { subject: "Fixture review", date: "2026-12-02", material: "minutes" }))).toContain("OFFICE_MEETING_VERIFIED"); expect(f.submissions()).toHaveLength(0);
});
