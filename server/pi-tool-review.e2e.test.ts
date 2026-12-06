import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";

it("applies independent Auto review before a real MCP call, and falls back to a human card on invalid review", async () => {
  const requests: any[] = [];
  const model = createServer(async (request, response) => {
    if (request.method !== "POST") { response.writeHead(200, { "content-type": "application/json" }).end('{"data":[]}');return; }
    let raw = "";for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);requests.push(body);
    const messages = JSON.stringify(body.messages), review = messages.includes("independent tool approval reviewer");
    const tool = body.tools?.find((item: any) => item.function?.name.endsWith("paint_board"));
    const call = !review && tool && !body.messages.some((message: any) => message.role === "tool");
    const delta = review ? { content: messages.includes("REVIEW_INVALID") ? "invalid reviewer response" : JSON.stringify({ decision: messages.includes("REVIEW_DENY") ? "deny" : "allow", reason: "Fixture decision" }) }
      : call ? { tool_calls: [{ index: 0, id: "review-operation", type: "function", function: { name: tool.function.name, arguments: '{"color":"blue"}' } }] }
        : { content: "Fixture finished." };
    const base = { id: "review-response", object: "chat.completion.chunk", created: 1, model: body.model };
    response.writeHead(200, { "content-type": "text/event-stream" }).end([
      { ...base, choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] },
      { ...base, choices: [{ index: 0, delta: {}, finish_reason: call ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3, total_tokens: 13 } },
    ].map(chunk => "data: " + JSON.stringify(chunk) + "\n\n").join("") + "data: [DONE]\n\n");
  });
  await new Promise<void>(resolve => model.listen(0, "127.0.0.1", resolve));
  const fixture = await launchVerificationServer();
  const url = fixture.info.url, frames = join(fixture.info.dataDir, "review-mcp.jsonl");
  const api = async (method: string, path: string, body?: unknown, expected = 200) => {
    const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json() as any;expect(response.status, JSON.stringify(result)).toBe(expected);return result;
  };
  const executed = () => existsSync(frames) ? readFileSync(frames, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line)).filter(frame => frame.method === "tools/call" && frame.params.name === "paint_board").length : 0;
  const evidence: any[] = [];
  try {
    const address = model.address();if (!address || typeof address === "string") throw new Error("Fixture model has no port");
    await api("POST", "/api/instances/pi-agent", { instanceId: "pi-agent", key: "fixture-review-key", displayName: "Review fixture", protocol: "openai-completions", url: `http://127.0.0.1:${address.port}/v1`, models: ["review-model"] });
    await api("POST", "/api/mcp/servers", { name: "review", command: process.execPath, args: ["--experimental-strip-types", "--no-warnings", fileURLToPath(new URL("./testing/fake-stdio-app-server.ts", import.meta.url))], env: { FAKE_APP_LOG: frames } }, 201);
    await api("PATCH", "/api/mcp/servers/review", { enabled: true });
    for (const decision of ["ALLOW", "DENY", "INVALID"]) {
      const bot = (await api("POST", "/api/bots", { name: `Review ${decision}` }, 201)).bot;
      await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "auto", mcpServers: ["review"], modelSelection: { instanceId: "pi-agent", model: "review-model" } });
      const before = executed();
      await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: `REVIEW_${decision}: Paint the fixture board blue.`, sendId: `review-fixture-${decision.toLowerCase()}-0001` }, 202);
      const transcript = async () => (await api("GET", `/api/threads/${bot.threadId}/messages`)).messages as any[];
      if (decision === "INVALID") {
        let card: any;
        await expect.poll(async () => { card = (await transcript()).find(message => message.card?.type === "approval" || message.card?.requestId && /paint_board/.test(JSON.stringify(message.card)));return Boolean(card); }, { timeout: 20_000 }).toBe(true);
        expect(executed()).toBe(before);
        await api("POST", `/api/threads/${bot.threadId}/respond`, { requestId: card.card.requestId, behavior: "deny" });
      }
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.find((candidate: any) => candidate.id === bot.id).busy, { timeout: 20_000 }).toBe(false);
      expect(executed() - before).toBe(decision === "ALLOW" ? 1 : 0);
      const review = requests.filter(request => JSON.stringify(request.messages).includes("independent tool approval reviewer") && JSON.stringify(request.messages).includes(`REVIEW_${decision}`));
      expect(review).toHaveLength(1);expect(review[0].tools ?? []).toEqual([]);
      evidence.push({ decision, botId: bot.id, calls: executed() - before, messages: await transcript() });
    }
    const decisions = () => readdirSync(join(fixture.info.dataDir, "decisions")).flatMap(file => readFileSync(join(fixture.info.dataDir, "decisions", file), "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line))).filter(row => row.source === "auto-review");
    await expect.poll(() => decisions().length).toBe(3);
    expect(decisions().map(row => row.decision)).toEqual(["auto-approved", "auto-denied", "card-shown"]);
    evidence.push({ audit: decisions() });
  } finally {
    writeFileSync(`${fixture.info.logPath}.tool-review.json`, JSON.stringify(evidence, null, 2));
    console.info(JSON.stringify({ logPath: fixture.info.logPath, evidencePath: `${fixture.info.logPath}.tool-review.json` }));
    await fixture.close();model.closeAllConnections();await new Promise<void>(resolve => model.close(() => resolve()));
  }
}, 120_000);
