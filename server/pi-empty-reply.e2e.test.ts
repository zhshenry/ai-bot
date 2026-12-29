import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";

it("recovers a human result reply after Auto review without replaying MCP actions and preserves failure, denial and Stop", async () => {
  let scenario = "recover", main = 0;
  const requests: Array<{ scenario: string; body: any }> = [], held = new Set<ServerResponse>();
  const provider = createServer(async (request, response) => {
    if (request.method !== "POST") { response.writeHead(200, { "content-type": "application/json" }).end('{"data":[]}');return; }
    let raw = "";for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw), messages = JSON.stringify(body.messages);
    const review = messages.includes("independent tool approval reviewer");
    const tool = body.tools?.find((item: any) => item.function?.name.endsWith("paint_board"));
    const conversational = body.model === "fixture-model" && !review && (tool || messages.includes("Runtime reply recovery:"));
    if (conversational) {
      main++;requests.push({ scenario, body });
      if (scenario === "stop" && main === 3) { held.add(response);response.once("close", () => held.delete(response));return; }
    }
    const call = conversational && main === 1;
    const progress = scenario === "scan" ? "Unchanged. Continue. 没动。继续。\n好，正在更新。"
      : scenario === "draft-zh" ? "用户问为什么停了。我需要继续，不要解释太多……\n执行 eval click 保存。\n好，正在更新。"
      : scenario === "draft" ? "User approved updating the fixture. Update the board. Let me write.\n好，正在更新。" : "I will check the fixture board.";
    const delta = review ? { content: JSON.stringify({ decision: scenario === "denied" ? "deny" : "allow", reason: "Fixture-only review" }) }
      : call ? { content: progress, tool_calls: [{ index: 0, id: "empty-reply-action", type: "function", function: { name: tool.function.name, arguments: '{"color":"blue"}' } }] }
        : conversational && scenario === "scan" ? { content: "All 20 checked. Now report.\nFIXTURE_RESULT_CONFIRMED" }
        : conversational && (scenario === "draft" || scenario === "draft-zh") ? { content: "FIXTURE_RESULT_CONFIRMED" }
        : conversational && scenario === "mixed" && main === 2 ? { content: "Login failed.\nNote: INTERNAL_MARKER.\nReport to user: retry.\nKeep short.", reasoning_content: "PRIVATE_FIXTURE_REASONING" }
        : conversational && (main === 2 || scenario === "repeat") ? { reasoning_content: "PRIVATE_FIXTURE_REASONING" }
          : { content: conversational ? "FIXTURE_RESULT_CONFIRMED" : "Fixture title" };
    const base = { id: "empty-reply-fixture", object: "chat.completion.chunk", created: 1, model: body.model };
    response.writeHead(200, { "content-type": "text/event-stream" }).end([
      { ...base, choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] },
      { ...base, choices: [{ index: 0, delta: {}, finish_reason: call ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } },
    ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n");
  });
  await new Promise<void>(resolve => provider.listen(0, "127.0.0.1", resolve));
  let fixture: Awaited<ReturnType<typeof launchVerificationServer>> | undefined;
  const evidence: unknown[] = [];
  try {
    fixture = await launchVerificationServer();
    const url = fixture.info.url, frames = join(fixture.info.dataDir, "empty-reply-mcp.jsonl");
    const api = async (method: string, path: string, body?: unknown, expected = 200) => {
      const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const result = await response.json() as any;expect(response.status, JSON.stringify(result)).toBe(expected);return result;
    };
    const cli = (...args: string[]) => runControlAiBot([...args, "--url", url]) as Promise<any>;
    const executed = () => existsSync(frames) ? readFileSync(frames, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)).filter(frame => frame.method === "tools/call" && frame.params.name === "paint_board").length : 0;
    const address = provider.address();if (!address || typeof address === "string") throw new Error("Fixture provider has no port");
    await api("POST", "/api/instances/pi-agent", { instanceId: "pi-agent", key: "fixture-only-key", displayName: "Empty reply fixture", protocol: "openai-completions", url: `http://127.0.0.1:${address.port}/v1`, models: ["fixture-helper", "fixture-model"] });
    for (const bot of (await api("GET", "/api/bots?messages=0")).bots) await api("PATCH", `/api/bots/${bot.id}`, { mcpServers: [], modelSelection: { instanceId: "pi-agent", model: "fixture-helper" } });
    await api("POST", "/api/mcp/servers", { name: "empty-reply", command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", fileURLToPath(new URL("./testing/fake-stdio-app-server.ts", import.meta.url))], env: { FAKE_APP_LOG: frames } }, 201);
    await api("PATCH", "/api/mcp/servers/empty-reply", { enabled: true });
    for (const mode of ["recover", "repeat", "denied", "stop", "draft", "draft-zh", "scan", "mixed"]) {
      scenario = mode;main = 0;
      const bot = (await api("POST", "/api/bots", { name: `Empty reply ${mode}` }, 201)).bot;
      await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "auto", mcpServers: ["empty-reply"], modelSelection: { instanceId: "pi-agent", model: "fixture-model" } });
      const before = executed();
      await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "EMPTY_REPLY_FIXTURE: Paint the fixture board blue and report the result.", sendId: `empty-reply-${mode}-0001` }, 202);
      if (mode === "denied") {
        let card: any;
        await expect.poll(async () => {
          card = (await api("GET", `/api/threads/${bot.threadId}/messages`)).messages.find((message: any) => message.card?.requestId && /paint_board/.test(JSON.stringify(message.card)));
          return Boolean(card);
        }, { timeout: 20_000 }).toBe(true);
        expect(executed()).toBe(before);
        expect(JSON.stringify(card)).toContain("Fixture-only review");
        await api("POST", `/api/threads/${bot.threadId}/respond`, { requestId: card.card.requestId, behavior: "deny" });
      }
      if (mode === "stop") {
        await expect.poll(() => held.size, { timeout: 20_000 }).toBe(1);
        await cli("interrupt", "--bot", bot.id, "--task", bot.threadId);
      }
      expect((await cli("wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30")).status).toBe(mode === "repeat" ? "failed" : "settled");
      const messages = (await api("GET", `/api/threads/${bot.threadId}/messages`)).messages as any[];
      evidence.push({ mode, botId: bot.id, requests: main, executed: executed() - before, messages });
      const replies = messages.filter(message => message.role === "bot" && message.kind === "text").map(message => message.text).join("\n");
      expect(executed() - before).toBe(mode === "denied" ? 0 : 1);
      const draft = mode === "draft" || mode === "draft-zh" || mode === "scan";
      if (mode === "scan" || mode === "mixed") {
        const contents = (dir: string) => readdirSync(dir).map(file => readFileSync(join(dir, file), "utf8")).join("\n");
        const log = contents(join(fixture.info.dataDir, "workspaces", bot.id, "memory", "log"));
        expect(log).toContain("FIXTURE_RESULT_CONFIRMED");
        const history = contents(join(fixture.info.dataDir, "pi-agent-sessions"));
        expect(JSON.stringify([messages, history, log, requests.filter(item => item.scenario === mode)])).not.toMatch(/Unchanged\. Continue|没动。继续|Now report|INTERNAL_MARKER|Report to user/);
        expect(JSON.stringify([messages, log])).not.toContain("PRIVATE_FIXTURE_REASONING");
        if (mode === "mixed") expect(JSON.stringify(requests.filter(item => item.scenario === mode)[2])).not.toContain("PRIVATE_FIXTURE_REASONING");
      }
      if (draft) {
        expect(JSON.stringify([messages, requests.filter(item => item.scenario === mode)])).not.toMatch(/我需要继续|执行 eval click/);
        expect(messages.filter(m => m.turnId && m.role === "bot" && m.kind === "text").map(m => m.text)).toEqual(["FIXTURE_RESULT_CONFIRMED"]);
        expect(messages.filter(m => m.turnTerminal && m.role === "bot")).toMatchObject([{ replyRole: "answer" }]);
        expect(JSON.stringify(messages)).not.toContain("User approved updating");
        expect(JSON.stringify(requests.filter(item => item.scenario === mode))).not.toContain("User approved updating");
      }
      expect(main).toBe(mode === "denied" || draft ? 2 : 3);expect(replies).not.toContain("PRIVATE_FIXTURE_REASONING");
      if (mode === "recover" || mode === "mixed" || draft) expect(replies).toContain("FIXTURE_RESULT_CONFIRMED");
      else expect(replies).not.toContain("FIXTURE_RESULT_CONFIRMED");
      if (mode === "repeat") expect(JSON.stringify(messages)).toContain("serverError.model.replyMissing");
      if (mode === "stop") { expect(JSON.stringify(messages)).toContain("requestCancelled");expect(JSON.stringify(messages)).not.toContain("serverError.model.replyMissing"); }
      const recovery = requests.filter(item => item.scenario === mode)[2]?.body;
      if (recovery) { expect(recovery.tools ?? []).toEqual([]);expect(JSON.stringify(recovery.messages)).toContain('"role":"tool"'); }
    }
  } finally {
    for (const response of held) response.destroy();
    if (fixture) {
      writeFileSync(`${fixture.info.logPath}.empty-reply.json`, JSON.stringify({ evidence, requests }, null, 2));
      console.info(`Empty reply evidence: ${fixture.info.logPath}.empty-reply.json`);
      await fixture.close();
    }
    provider.closeAllConnections();await new Promise<void>(resolve => provider.close(() => resolve()));
  }
}, 120_000);
