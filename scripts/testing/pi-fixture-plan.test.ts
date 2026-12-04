import { appendFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { recordPiToolResult, selectPiPlan, withPiCaptured, type PiPlan, type PiStep } from "./pi-fixture-plan.ts";
import { completionToolMessage, piFixtureToolCall } from "./pi-fixture.ts";

let data: string;
const system = "Fixture system";
const message = { role: "tool", content: '{"requestId":"work-1"}', tool_call_id: "sdk-call" };
const step: PiStep = { arguments: { bot_ids: ["peer"], message: "Bounded task" } };
const event = { type: "item.completed", itemType: "tool", threadId: "first", instanceId: "pi-agent", itemId: "sdk-call", ok: true, output: message.content };
const trace = (content: string, threadId = "first") => appendFileSync(join(data, "pi-prompts.jsonl"), JSON.stringify({ botId: "bot", threadId, instanceId: "pi-agent", systemPrompt: system, prompt: { role: "user", content } }) + "\n");
const plans = (value: unknown) => writeFileSync(join(data, "room-plan.json"), JSON.stringify({ bot: value }));
const recorded = () => readFileSync(join(data, "room-plan.json.evidence.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
beforeEach(() => { data = mkdtempSync(join(tmpdir(), "aibot-pi-plan-")); });
afterEach(() => { rmSync(data, { recursive: true, force: true }); });

it("uses explicit fallback only for a Bot with no plan", () => {
  const fallback: PiPlan = { reply: "Fallback" };
  expect(selectPiPlan(data, "bot", system, 0, fallback)).toBe(fallback);
  plans({ reply: "Planned" });
  expect(() => selectPiPlan(data, "bot", system, 0, fallback)).toThrow("no matching SDK turn trace");
});

it("matches the actual request when the same Bot has concurrent traces with one system prompt", () => {
  plans({ script: [{ key: "A", match: ["Question A"], reply: "A" }, { key: "B", match: ["Question B"], reply: "B" }] });
  trace("Question A", "first"); trace("Question B", "second");
  expect(selectPiPlan(data, "bot", system, 0, undefined, "Question A").reply).toBe("A");
  expect(recorded()[0]).toMatchObject({ threadId: "first", planKey: "A", evidence: [] });
  expect(() => selectPiPlan(data, "bot", system, 1, undefined, "Question C")).toThrow("no matching SDK turn trace");
});

it("rejects unplanned script turns and extra indexed turns", () => {
  plans({ script: [{ key: "A", match: ["Initial"], reply: "A" }] }); trace("Initial");
  selectPiPlan(data, "bot", system, 0);
  expect(() => selectPiPlan(data, "bot", system, 1)).toThrow("Unplanned fixture Pi turn");
  expect(recorded()[1].unplanned).toBe(true);
  plans({ turns: [{ reply: "Only turn" }] });
  expect(() => selectPiPlan(data, "bot", system, 2)).toThrow("Unexpected extra fixture Pi turn");
});

it("binds concurrent gates to the thread from the actual SDK trace", () => {
  plans({ gateFile: join(data, "{{threadId}}.gate"), readyFile: join(data, "{{threadId}}.ready"), steps: [{ tool: "run_cli", arguments: { task: "{{prompt}}" } }], reply: "Done" });
  trace("Question A", "first"); trace("Question B", "second");
  expect(selectPiPlan(data, "bot", system, 0, undefined, "Question A").gateFile).toBe(join(data, "first.gate"));
  expect(selectPiPlan(data, "bot", system, 1, undefined, "Question B").readyFile).toBe(join(data, "second.ready"));
  expect(selectPiPlan(data, "bot", system, 2, undefined, "Question A").steps?.[0].arguments.task).toBe("Question A");
  expect(recorded().map(row => row.threadId)).toEqual(["first", "second", "first"]);
});

it("uses an explicit prompt rule before the parent script without consuming its entries", () => {
  plans({ script: [{ key: "A", match: ["Real work"], reply: "A" }],
    byPrompt: [{ promptIncludes: "Initialize fixture", plan: { reply: "Ready" } }] });
  trace("Initialize fixture", "background");
  expect(selectPiPlan(data, "bot", system, 0, undefined, "Initialize fixture").reply).toBe("Ready");
  expect(recorded()[0]).not.toHaveProperty("unplanned");
  expect(recorded()[0]).not.toHaveProperty("planKey");
  trace("Real work", "main");
  expect(selectPiPlan(data, "bot", system, 1, undefined, "Real work").reply).toBe("A");
  expect(recorded()[1]).toMatchObject({ threadId: "main", planKey: "A" });
});

it("resumes with the specified reply and resume steps without repeating initial delegation", () => {
  plans({ steps: [step], reply: "Assigned", resumeReply: "Reviewed", resumeSteps: [{ tool: "memory_log", arguments: { text: "Reviewed" } }] });
  trace("Initial request");
  expect(selectPiPlan(data, "bot", system, 0).steps).toEqual([step]);
  trace("Your downstream room requests have settled.\nInitial request");
  const resumed = selectPiPlan(data, "bot", system, 1);
  expect(resumed.reply).toBe("Reviewed");
  expect(resumed.steps?.map(step => step.tool)).toEqual(["memory_log"]);
  expect(recorded()[1].resumed).toBe(true);
});

it("checks required system and request context before executing a plan", () => {
  trace("Request context"); plans({ expectSystemIncludes: ["Missing system"] });
  expect(() => selectPiPlan(data, "bot", system, 0)).toThrow("Missing discussion context");
  plans({ expectContextIncludes: ["Missing request"] });
  expect(() => selectPiPlan(data, "bot", system, 1)).toThrow("Missing conversation context");
});

it("records the exact SDK tool message and matching runtime event without CLI or MCP envelope fields", () => {
  plans({ steps: [step] }); trace("Initial"); selectPiPlan(data, "bot", system, 0);
  appendFileSync(join(data, "pi-prompts.jsonl.tools.jsonl"), JSON.stringify(event) + "\n");
  const captured: Record<string, string> = {};
  const captureStep = { ...step, capture: { request: '"requestId":"([^"]+)"' } };
  recordPiToolResult(data, "bot", 0, captureStep, message, captured);
  expect(recorded()[0].evidence).toEqual([{ step: captureStep, message, event }]);
  expect(captured).toEqual({ request: "work-1" });
  for (const field of ["pid", "permissionMode", "mcpConfig"]) expect(recorded()[0]).not.toHaveProperty(field);
  expect(recorded()[0].evidence[0]).not.toHaveProperty("response");
  expect(withPiCaptured({ message: "Review {{request}}", ids: ["{{request}}", "{{unknown}}"] }, captured)).toEqual({ message: "Review work-1", ids: ["work-1", "{{unknown}}"] });
});

it.each(["threadId", "instanceId", "itemId"])("refuses a tool event from a different %s", (key) => {
  plans({ steps: [step] }); trace("Initial"); selectPiPlan(data, "bot", system, 0);
  appendFileSync(join(data, "pi-prompts.jsonl.tools.jsonl"), JSON.stringify({ ...event, [key]: "other" }) + "\n");
  expect(() => recordPiToolResult(data, "bot", 0, step, message, {})).toThrow("no SDK tool event");
  expect(recorded()[0].evidence).toEqual([]);
});

it("does not silently accept a failed tool or a missing capture", () => {
  plans({ steps: [step] }); trace("Initial"); selectPiPlan(data, "bot", system, 0);
  appendFileSync(join(data, "pi-prompts.jsonl.tools.jsonl"), JSON.stringify({ ...event, ok: false, output: "Refused" }) + "\n");
  expect(() => recordPiToolResult(data, "bot", 0, step, message, {})).toThrow("Unexpected Pi tool outcome");
  expect(() => recordPiToolResult(data, "bot", 0, { ...step, expectError: true }, message, {})).not.toThrow();
  expect(() => recordPiToolResult(data, "bot", 0, { ...step, expectError: true, capture: { request: "request=(.+)" } }, message, {})).toThrow("found nothing");
});

it.each([false, true])("continues the same tool call after SDK images (assistant acknowledgement: %s)", (acknowledged) => {
  const image = { role: "user", content: [{ type: "text", text: "Attached image(s) from tool result:" }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,fixture" } }] };
  expect(completionToolMessage([message, ...(acknowledged ? [{ role: "assistant", content: "I have processed the tool results." }] : []), image])).toBe(message);
});

it("does not confuse new user messages or pictures with a previous tool call", () => {
  expect(completionToolMessage([message])).toBe(message);
  expect(completionToolMessage([message, { role: "assistant", content: "Done" }, { role: "user", content: "Next request" }])).toBeUndefined();
  expect(completionToolMessage([message, { role: "user", content: [{ type: "text", text: "My picture" }, { type: "image_url", image_url: { url: "data:image/jpeg;base64,fixture" } }] }])).toBeUndefined();
});

it("scripts deferred actions through the visible bridge without bypassing an absent tool or another server", () => {
  const action = { tool: "create_trigger", arguments: { name: "Fixture", when: "webhook" } };
  const tools = [{ function: { name: "agents_find_tool" } }, { function: { name: "agents_use_tool" } }];
  expect(piFixtureToolCall(action, tools)).toEqual({ name: "agents_use_tool", arguments: { name: "trigger", arguments: { ...action.arguments, action: "create" } } });
  expect(() => piFixtureToolCall(action, [])).toThrow("tool unavailable");
  expect(() => piFixtureToolCall({ ...action, server: "other" }, tools)).toThrow("tool unavailable");
  expect(piFixtureToolCall({ ...action, unavailable: true, expectError: true }, tools).name).toBe("create_trigger");
  expect(piFixtureToolCall({ tool: "list_bots", arguments: {} }, [...tools, { function: { name: "agents_list_bots" } }]).name).toBe("agents_list_bots");
});
