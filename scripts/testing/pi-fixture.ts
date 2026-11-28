import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";

type Message = { role: string; content?: unknown; tool_call_id?: string };
type Tool = { function: { name: string } };
type Step = { tool?: string; arguments: Record<string, unknown> };
type Plan = { steps?: Step[]; writeFiles?: Record<string, string>; reply?: string; readyFile?: string; gateFile?: string };
type Bot = { id: string; name: string; cwd?: string; tasks?: Array<{ busy?: boolean; cwd?: string | null }> };
type Turn = { bot: Bot; index: number; step: number; plan: Plan; delegate: boolean };

const text = (content: unknown): string => typeof content === "string" ? content : Array.isArray(content)
  ? content.map(part => typeof part?.text === "string" ? part.text : "").join("\n") : "";

export async function startPiFixture(options: { dataDir: string; harnessOrigin: string; ownerToken?: string; scripted: boolean }) {
  const turns = new Map<string, number>(), pending = new Map<string, Turn>(), responses = new Set<ServerResponse>();
  const requestFile = join(options.dataDir, "fake-pi-requests.jsonl");
  const server = createServer(async (req, res) => {
    responses.add(res);
    let closed = false;
    res.once("close", () => { closed = true; responses.delete(res); });
    try {
      if (req.url === "/v1/models") {
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ data: [{ id: "fixture-model" }] }));
        return;
      }
      if (req.method !== "POST" || req.url !== "/v1/chat/completions") { res.writeHead(404).end(); return; }
      let input = "";
      for await (const chunk of req) input += chunk;
      const body = JSON.parse(input) as { messages: Message[]; tools?: Tool[]; model: string };
      appendFileSync(requestFile, JSON.stringify(body) + "\n");
      const last = body.messages.at(-1);
      let turn = last?.role === "tool" && last.tool_call_id ? pending.get(last.tool_call_id) : undefined;
      if (!turn) {
        const system = body.messages.filter(message => message.role === "system" || message.role === "developer").map(message => text(message.content)).join("\n");
        const name = /You are (.+?), a personal bot in AI Bot\./.exec(system)?.[1];
        const response = await fetch(options.harnessOrigin + "/api/bots", {
          headers: { origin: options.harnessOrigin, ...(options.ownerToken ? { "x-ai-bot-desktop-owner": options.ownerToken } : {}) },
        });
        const listed = await response.json() as { bots: Bot[] };
        const bot = listed.bots.find(bot => bot.name === name);
        if (!bot) throw new Error("Pi fixture could not identify its bot: " + name);
        const index = turns.get(bot.id) ?? 0;
        turns.set(bot.id, index + 1);
        const file = join(options.dataDir, "room-plan.json");
        const plans = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as Record<string, { turns: Plan[] }> : {};
        turn = { bot, index, step: 0, plan: plans[bot.id]?.turns[index] ?? {}, delegate: !options.scripted };
        if (turn.plan.readyFile) writeFileSync(turn.plan.readyFile, "ready");
        while (turn.plan.gateFile && !existsSync(turn.plan.gateFile) && !closed) await new Promise(done => setTimeout(done, 10));
      }
      if (closed) return;
      const actions = turn.delegate ? [{ tool: "run_cli", arguments: { application: "claude", task: "Say hello and report completion." } }] : turn.plan.steps ?? [];
      const action = actions[turn.step++];
      let delta: Record<string, unknown>, reason: string;
      if (action) {
        const requested = action.tool ?? "coordinate_bots";
        const tool = body.tools?.find(tool => tool.function.name === requested || tool.function.name.endsWith("_" + requested));
        if (!tool) throw new Error("Pi fixture tool unavailable: " + requested + "; offered " + body.tools?.map(tool => tool.function.name).join(","));
        const id = `fixture_${turn.bot.id}_${turn.index}_${turn.step}`;
        pending.set(id, turn);
        delta = { tool_calls: [{ index: 0, id, type: "function", function: { name: tool.function.name, arguments: JSON.stringify(action.arguments) } }] };
        reason = "tool_calls";
      } else {
        for (const [name, content] of Object.entries(turn.plan.writeFiles ?? {})) {
          const task = turn.bot.tasks?.find(task => task.busy);
          const cwd = task?.cwd === undefined ? turn.bot.cwd : task.cwd;
          writeFileSync(join(cwd ?? join(options.dataDir, "workspaces", turn.bot.id), name), content);
        }
        delta = { content: turn.plan.reply ?? "Fixture task completed." };
        reason = "stop";
      }
      const frame = (delta: Record<string, unknown>, finish: string | null) => ({ id: "fixture-completion", object: "chat.completion.chunk", created: 1, model: body.model,
        choices: [{ index: 0, delta, finish_reason: finish }], ...(finish ? { usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } } : {}) });
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end([frame({ role: "assistant", ...delta }, null), frame({}, reason)].map(frame => `data: ${JSON.stringify(frame)}\n\n`).join("") + "data: [DONE]\n\n");
    } catch (error) {
      if (!closed) { res.writeHead(500, { "content-type": "application/json" }); res.end(JSON.stringify({ error: { message: String(error) } })); }
    }
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, async close() {
    for (const response of responses) response.destroy();
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  } };
}
