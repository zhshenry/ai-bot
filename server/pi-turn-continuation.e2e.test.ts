import { createServer, type ServerResponse } from "node:http";
import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { request } from "../scripts/mcp-server.ts";

it("continues truncated replies in the original harness turn and preserves failure and Stop", async () => {
  let scenario = "continue", main = 0;
  const seen: Array<{ scenario: string; messages: unknown; outputTokens: unknown }> = [];
  const held = new Set<ServerResponse>();
  const provider = createServer(async (req, res) => {
    if (req.method === "GET") { res.writeHead(200, { "content-type": "application/json" });res.end('{"data":[{"id":"fixture-model"}]}');return; }
    let raw = "";for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    const conversational = Array.isArray(body.tools) && body.tools.length > 0;
    if (conversational) {
      main++;
      seen.push({ scenario, messages: body.messages, outputTokens: body.max_tokens ?? body.max_completion_tokens });
      if (scenario === "stop" && main === 2) { held.add(res);res.once("close", () => held.delete(res));return; }
    }
    const length = conversational && (scenario === "repeat" || main === 1);
    const common = { id: "fixture", object: "chat.completion.chunk", created: 1, model: "fixture-model" };
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end([
      { ...common, choices: [{ index: 0, delta: { role: "assistant", content: !conversational ? "Fixture title" : length ? "PARTIAL_REPLY_KEPT" : "ORIGINAL_TASK_FINISHED" }, finish_reason: null }] },
      { ...common, choices: [{ index: 0, delta: {}, finish_reason: length ? "length" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } },
    ].map(value => `data: ${JSON.stringify(value)}\n\n`).join("") + "data: [DONE]\n\n");
  });
  await new Promise<void>(resolve => provider.listen(0, "127.0.0.1", resolve));
  const address = provider.address();
  if (!address || typeof address === "string") throw new Error("fixture provider did not bind a port");
  let fixture: Awaited<ReturnType<typeof launchVerificationServer>> | undefined;
  const evidence: unknown[] = [];
  try {
    fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true, models: ["fixture-model"] });
    const url = fixture.info.url;
    const api = (path: string, body?: unknown) => request(path, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }, url) as Promise<any>;
    const cli = (...args: string[]) => runControlAiBot([...args, "--url", url]) as Promise<any>;
    await api("/api/instances/pi-agent", { instanceId: "pi-agent", displayName: "Continuation fixture", url: `http://127.0.0.1:${address.port}/v1`, key: "fixture-only-key", protocol: "openai-completions", models: ["fixture-model"], contextBudgets: { "fixture-model": 64_000 } });
    for (const mode of ["continue", "repeat", "stop"]) {
      scenario = mode;main = 0;
      const bot = (await cli("new-bot", "--name", `Continuation ${mode}`)).bot;
      await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Finish the original local fixture task. Do not publish.");
      if (mode === "stop") {
        await expect.poll(() => held.size, { timeout: 15_000 }).toBe(1);
        await cli("interrupt", "--bot", bot.id, "--task", bot.activeTaskId);
      }
      expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe(mode === "repeat" ? "failed" : "settled");
      const current = (await api(`/api/bots/${bot.id}?messages=80`)).bot;
      const transcript = JSON.stringify(current.messages);
      expect(current.threadId).toBe(bot.activeTaskId);expect(current.busy).toBe(false);expect(main).toBe(2);
      expect(JSON.stringify(seen.filter(item => item.scenario === mode)[1].messages)).toContain("PARTIAL_REPLY_KEPT");
      if (mode !== "stop") expect(transcript).toContain("PARTIAL_REPLY_KEPT");
      if (mode === "continue") {
        expect(transcript).toContain("ORIGINAL_TASK_FINISHED");
        expect(transcript).not.toContain("replyTruncated");
        expect(JSON.stringify(seen.filter(item => item.scenario === mode)[1].messages)).toContain("Runtime continuation:");
        expect(JSON.stringify(seen.filter(item => item.scenario === mode)[1].messages)).toContain("Do not publish.");
      } else if (mode === "repeat") {
        expect(transcript).toContain("serverError.model.replyTruncated");expect(transcript).not.toContain("ORIGINAL_TASK_FINISHED");
      } else {
        expect(transcript).not.toContain("ORIGINAL_TASK_FINISHED");expect(transcript).not.toContain("serverError.model.replyTruncated");
        expect(transcript).toContain("requestCancelled");
      }
      evidence.push({ mode, requests: main, botId: bot.id, threadId: bot.activeTaskId, messages: current.messages });
    }
    expect(seen.every(item => Number(item.outputTokens) >= 4_096)).toBe(true);
  } finally {
    for (const response of held) response.destroy();
    if (fixture) {
      writeFileSync(`${fixture.info.logPath}.turn-continuation.json`, JSON.stringify({ evidence, requests: seen }, null, 2));
      console.info(`Turn continuation evidence: ${fixture.info.logPath}.turn-continuation.json`);
      await fixture.close();
    }
    provider.closeAllConnections();await new Promise<void>(resolve => provider.close(() => resolve()));
  }
}, 120_000);
