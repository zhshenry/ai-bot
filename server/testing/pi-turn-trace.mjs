import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { Agent } from "@earendil-works/pi-agent-core";
import { PiAgentDriver } from "../drivers/pi-agent.ts";
import { writeFileAtomic } from "../atomic.ts";

const file = process.env.AI_BOT_TEST_PI_TRACE;
const prompts = process.env.AI_BOT_TEST_PI_PROMPTS;
const home = process.env.HOME;
if (!file || !home || [file, ...(prompts ? [prompts] : [])].some(path => !resolve(path).startsWith(resolve(home) + sep))) {
  throw new Error("Pi trace must be inside the explicit fixture home");
}
const context = new AsyncLocalStorage();
const fetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  const record = context.getStore();
  const url = input instanceof Request ? input.url : String(input);
  if (!record?.fixtureTurnId || url !== `${record.modelUrl}/chat/completions` || !/^http:\/\/127\.0\.0\.1:\d+\//.test(url)) return fetch(input, init);
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  headers.set("x-aibot-fixture-turn", record.fixtureTurnId);
  return fetch(input, { ...init, headers });
};
const create = PiAgentDriver.create;
PiAgentDriver.create = async input => {
  const instance = await create(input);
  if (prompts) instance.adapter.onEvent(event => {
    if (event.type === "runtime.notice") appendFileSync(prompts + ".notices.jsonl", JSON.stringify({ ...event, instanceId: input.instanceId }) + "\n");
    if (event.type === "content.delta" && event.streamKind === "assistant_text") appendFileSync(prompts + ".deltas.jsonl", JSON.stringify({
      ...event, instanceId: input.instanceId, driverKind: instance.driverKind,
    }) + "\n");
    if (event.type === "item.completed" && event.itemType === "tool") appendFileSync(prompts + ".tools.jsonl", JSON.stringify({
      ...event, instanceId: input.instanceId, driverKind: instance.driverKind,
    }) + "\n");
  });
  const generateText = instance.generateText;
  if (generateText) instance.generateText = (...args) => context.exit(() => generateText(...args));
  const send = instance.adapter.sendTurn;
  instance.adapter.sendTurn = turn => context.run({ turn, instanceId: input.instanceId, driverKind: instance.driverKind, modelUrl: input.config.url }, () => send(turn));
  return instance;
};
const prompt = Agent.prototype.prompt;
Agent.prototype.prompt = function (...args) {
  const record = context.getStore();
  let stop;
  const stableSystem = record?.turn.systemStable ?? record?.turn.system ?? "";
  if (record && stableSystem && (this.state.systemPrompt === stableSystem || this.state.systemPrompt.startsWith(stableSystem + "\n\n"))) {
    const { turn, instanceId, driverKind } = record;
    record.fixtureTurnId = randomUUID();
    const trace = { at: Date.now(), fixtureTurnId: record.fixtureTurnId, instanceId, driverKind, botId: turn.botId, threadId: turn.threadId, model: turn.model, cwd: turn.cwd,
      systemPrompt: this.state.systemPrompt, systemStable: turn.systemStable, thinkingLevel: this.state.thinkingLevel, sessionId: this.sessionId, resumeCursor: turn.resumeCursor, sessionReset: turn.sessionReset,
      integrations: turn.integrations, tools: this.state.tools.map(tool => tool.name),
      prompt: args[0], messages: this.state.messages, text: turn.text, approvalMode: turn.approvalMode };
    writeFileAtomic(file, JSON.stringify(trace), { durable: false });
    writeFileAtomic(file + "." + createHash("sha256").update(turn.threadId).digest("hex"), JSON.stringify(trace), { durable: false });
    if (prompts) {
      appendFileSync(prompts, JSON.stringify(trace) + "\n");
      stop = this.subscribe(event => {
        if (event.type === "message_update" && event.assistantMessageEvent.type === "text_delta") {
          appendFileSync(prompts + ".provider.jsonl", JSON.stringify({ threadId: turn.threadId, delta: event.assistantMessageEvent.delta }) + "\n");
        }
      });
    }
  }
  return prompt.apply(this, args).finally(() => stop?.());
};
