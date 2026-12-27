import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { resolveAgentsCall } from "../../shared/agents-tool-names.ts";
import { freePortBlock } from "../../server/testing/ports.ts";
import { piTraceForRequest, recordPiToolResult, selectPiPlan, withPiCaptured, type PiPlan, type PiStep } from "./pi-fixture-plan.ts";

type Message = { role: string; content?: unknown; tool_call_id?: string };
type Tool = { function: { name: string } };
type CompletionRequest = { messages: Message[]; tools?: Tool[]; model: string };
type CompletionUsage = { prompt_tokens: number; completion_tokens: number; total_tokens: number; prompt_tokens_details?: { cached_tokens: number } };
type GeneratedText = string | { text: string; usage: CompletionUsage | null };
export type GeneratePiPlan = (turn: { botId: string; threadId: string; systemPrompt: string; prompt: unknown; tools: string[] },
  delta: (text: string) => void, signal: AbortSignal) => Promise<PiPlan>;
type Bot = { id: string; name: string; cwd?: string; tasks?: Array<{ busy?: boolean; cwd?: string | null }> };
type Turn = { bot: Bot; index: number; step: number; initialMessages: number; plan: PiPlan; delegate: boolean; issued?: PiStep; captured: Record<string, string> };

const text = (content: unknown): string => typeof content === "string" ? content : Array.isArray(content)
  ? content.map(part => typeof part?.text === "string" ? part.text : "").join("\n") : "";

export function completionToolMessage(messages: Message[]): Message | undefined {
  let index = messages.length - 1;
  const last = messages[index];
  // Pi AI 1.6.0 sends tool images in a following user message, sometimes after an assistant acknowledgement.
  if (last?.role === "user" && Array.isArray(last.content) && last.content[0]?.text === "Attached image(s) from tool result:"
    && last.content.some(part => part?.type === "image_url")) {
    index--;
    if (messages[index]?.role === "assistant" && messages[index]?.content === "I have processed the tool results.") index--;
  }
  return messages[index]?.role === "tool" ? messages[index] : undefined;
}

export function piFixtureToolCall(action: PiStep, tools: readonly Tool[]): { name: string; arguments: Record<string, unknown> } {
  const requested = action.tool ?? "coordinate_bots";
  const agents = !action.server || action.server === "agents";
  const call = agents ? resolveAgentsCall(requested, action.arguments) : { name: requested, arguments: action.arguments };
  const tool = tools.find(tool => action.server
    ? tool.function.name === action.server + "_" + call.name
    : tool.function.name === call.name || tool.function.name.endsWith("_" + call.name));
  if (action.unavailable) {
    if (!action.expectError || tool) throw new Error("Expected an unavailable Pi tool with an explicit failure outcome: " + requested);
    return { name: requested, arguments: call.arguments };
  }
  if (tool) return { name: tool.function.name, arguments: call.arguments };
  const bridge = agents && tools.find(tool => tool.function.name === "agents_use_tool");
  if (bridge) return { name: bridge.function.name, arguments: { name: call.name, arguments: call.arguments } };
  throw new Error("Pi fixture tool unavailable: " + requested + "; offered " + tools.map(tool => tool.function.name).join(","));
}

export async function startPiFixture(options: { dataDir: string; harnessOrigin: string; ownerToken?: string; scripted: boolean;
  models?: string[]; defaultPlan?: PiPlan | ((model: string) => PiPlan); generateText?: (prompt: string, request: CompletionRequest) => GeneratedText | Promise<GeneratedText>;
  generatePlan?: GeneratePiPlan;
  listBots?: () => Promise<Bot[]> }) {
  const turns = new Map<string, number>(), pending = new Map<string, Turn>(), sdkTurns = new Map<string, Turn>(), responses = new Set<ServerResponse>();
  const requestFile = join(options.dataDir, "fake-pi-requests.jsonl");
  const server = createServer(async (req, res) => {
    responses.add(res);
    let closed = false;
    res.once("close", () => { closed = true; responses.delete(res); });
    try {
      if (req.url === "/v1/models") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ data: (options.models ?? ["fixture-model"]).map(id => ({ id })) }));
        return;
      }
      if (req.method !== "POST" || req.url !== "/v1/chat/completions") { res.writeHead(404).end(); return; }
      let input = "";
      for await (const chunk of req) input += chunk;
      const body = JSON.parse(input) as CompletionRequest;
      appendFileSync(requestFile, JSON.stringify(body) + "\n");
      const frame = (delta: Record<string, unknown>, finish: string | null, usage?: CompletionUsage) => ({
        id: "fixture-completion", object: "chat.completion.chunk", created: 1, model: body.model,
        choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}),
      });
      const complete = (delta: Record<string, unknown>, reason: string,
        usage: CompletionUsage | null = { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 }) => {
        if (!res.headersSent) res.writeHead(200, { "content-type": "text/event-stream" });
        res.end([frame({ role: "assistant", ...delta }, null), frame({}, reason, usage ?? undefined)].map(frame => `data: ${JSON.stringify(frame)}\n\n`).join("") + "data: [DONE]\n\n");
      };
      const last = completionToolMessage(body.messages);
      const turnKey = req.headers["x-aibot-fixture-turn"];
      let turn = last?.role === "tool" && last.tool_call_id ? pending.get(last.tool_call_id) : undefined;
      if (turn?.issued && last) recordPiToolResult(options.dataDir, turn.bot.id, turn.index, turn.issued, last, turn.captured);
      turn ??= typeof turnKey === "string" ? sdkTurns.get(turnKey) : undefined;
      if (!turn) {
        const system = body.messages.filter(message => message.role === "system" || message.role === "developer").map(message => text(message.content)).join("\n");
        const name = /^You are (.+?), (?:a personal bot in AI Bot\.|a bot in the room )/m.exec(system)?.[1];
        if (!name && options.generateText) {
          const generated = await options.generateText(body.messages.map(message => text(message.content)).join("\n"), body);
          if (closed) return;
          complete({ content: typeof generated === "string" ? generated : generated.text }, "stop",
            typeof generated === "string" ? undefined : generated.usage);
          return;
        }
        const listed = options.listBots ? { bots: await options.listBots() } : await fetch(options.harnessOrigin + "/api/bots", {
          headers: { origin: options.harnessOrigin, ...(options.ownerToken ? { "x-ai-bot-desktop-owner": options.ownerToken } : {}) },
        }).then(response => response.json() as Promise<{ bots: Bot[] }>);
        const trace = typeof turnKey === "string" ? piTraceForRequest(options.dataDir, turnKey) : undefined;
        const bot = listed.bots.find(bot => trace ? bot.id === trace.botId : bot.name === name);
        if (!bot) throw new Error("Pi fixture could not identify its bot: " + name);
        const index = turns.get(bot.id) ?? 0;
        turns.set(bot.id, index + 1);
        const fallback = typeof options.defaultPlan === "function" ? options.defaultPlan(body.model) : options.defaultPlan;
        let plan: PiPlan;
        if (options.scripted && options.generatePlan && trace) {
          const controller = new AbortController();
          res.once("close", () => controller.abort());
          plan = await options.generatePlan({ botId: bot.id, threadId: trace.threadId, systemPrompt: trace.systemPrompt,
            prompt: trace.prompt, tools: trace.tools }, content => {
            if (closed || !content) return;
            if (!res.headersSent) res.writeHead(200, { "content-type": "text/event-stream" });
            res.write(`data: ${JSON.stringify(frame({ content }, null))}\n\n`);
          }, controller.signal);
        } else {
          plan = selectPiPlan(options.dataDir, bot.id, system, index, fallback, text(body.messages.findLast(message => message.role === "user")?.content), trace);
        }
        turn = { bot, index, step: 0, initialMessages: body.messages.length, plan, delegate: !options.scripted, captured: {} };
        if (typeof turnKey === "string") sdkTurns.set(turnKey, turn);
      }
      if (closed) return;
      const actions: PiStep[] = turn.delegate ? [{ tool: "run_cli", arguments: { application: "claude", task: text(body.messages.findLast(message => message.role === "user")?.content) } }] : turn.plan.steps ?? [];
      const action = actions[turn.step++];
      let delta: Record<string, unknown>, reason: string;
      if (action) {
        while (action.gateFile && !existsSync(action.gateFile) && !closed) await new Promise(done => setTimeout(done, 10));
        if (closed) return;
        const args = withPiCaptured(action.arguments, turn.captured);
        const call = piFixtureToolCall({ ...action, arguments: args }, body.tools ?? []);
        const id = `fixture_${turn.bot.id}_${turn.index}_${turn.step}`;
        pending.set(id, turn);
        turn.issued = { ...action, arguments: args };
        delta = { ...(action.text ? { content: action.text } : {}), tool_calls: [{ index: 0, id, type: "function", function: { name: call.name, arguments: JSON.stringify(call.arguments) } }] };
        reason = "tool_calls";
      } else {
        for (const [name, content] of Object.entries(turn.plan.writeFiles ?? {})) {
          const task = turn.bot.tasks?.find(task => task.busy);
          const cwd = task?.cwd === undefined ? turn.bot.cwd : task.cwd;
          writeFileSync(join(cwd ?? join(options.dataDir, "workspaces", turn.bot.id), name), content);
        }
        if (turn.plan.progress) {
          res.writeHead(200, { "content-type": "text/event-stream" });
          res.write(`data: ${JSON.stringify(frame({ role: "assistant", content: turn.plan.progress }, null))}\n\n`);
        }
        if (turn.plan.readyFile) writeFileSync(turn.plan.readyFile, "ready");
        if (turn.plan.delayMs !== undefined) {
          if (!Number.isInteger(turn.plan.delayMs) || turn.plan.delayMs < 0 || turn.plan.delayMs > 30_000) throw new Error("Fixture response delay must be between 0 and 30000 milliseconds");
          await new Promise(done => setTimeout(done, turn.plan.delayMs));
        }
        while (turn.plan.gateFile && !existsSync(turn.plan.gateFile) && !closed) await new Promise(done => setTimeout(done, 10));
        if (closed) return;
        if (turn.plan.progressAfterGate) {
          if (!res.headersSent) res.writeHead(200, { "content-type": "text/event-stream" });
          res.write(`data: ${JSON.stringify(frame({ content: turn.plan.progressAfterGate }, null))}\n\n`);
        }
        if (turn.plan.error) {
          if (res.headersSent) {
            res.end(`data: ${JSON.stringify({ error: { message: turn.plan.error } })}\n\ndata: [DONE]\n\n`);
            return;
          }
          res.writeHead(turn.plan.errorStatus ?? 400, { "content-type": "application/json", ...(turn.plan.retryAfter ? { "retry-after": turn.plan.retryAfter } : {}) });
          res.end(JSON.stringify({ error: { message: turn.plan.error } }));
          return;
        }
        const reply = withPiCaptured(turn.plan.reply ?? "Fixture task completed.", turn.captured);
        const steered = turn.plan.echoSteered ? body.messages.slice(turn.initialMessages).filter(message => message.role === "user").map(message => text(message.content)) : [];
        delta = { content: [reply, ...steered].join("\n") };
        reason = "stop";
      }
      complete(delta, reason, turn.plan.usage);
    } catch (error) {
      appendFileSync(join(options.dataDir, "fake-pi-errors.jsonl"), JSON.stringify({ error: String(error) }) + "\n");
      if (!closed) { res.writeHead(500, { "content-type": "application/json" }); res.end(JSON.stringify({ error: { message: String(error) } })); }
    }
  });
  const port = await freePortBlock([0], 22_700);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => { server.off("error", reject); resolve(); });
  });
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, async close() {
    for (const response of responses) response.destroy();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  } };
}
