import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";

it("uses human instruction history for Auto review and requires a human decision after reviewer denial or failure", async () => {
  const requests: any[] = [];
  const model = createServer(async (request, response) => {
    if (request.method !== "POST") { response.writeHead(200, { "content-type": "application/json" }).end('{"data":[]}');return; }
    let raw = "";for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);requests.push(body);
    const messages = JSON.stringify(body.messages), review = messages.includes("independent tool approval reviewer");
    const tool = body.tools?.find((item: any) => item.function?.name.endsWith("paint_board"));
    const call = !review && tool && !JSON.stringify(body.messages.at(-1)?.content).includes("HISTORY_AUTHORIZATION") && !body.messages.some((message: any) => message.role === "tool");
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
    for (const decision of ["ALLOW", "DENY_ALLOW", "DENY_REJECT", "INVALID", "HISTORY"]) {
      const bot = (await api("POST", "/api/bots", { name: `Review ${decision}` }, 201)).bot;
      await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "auto", mcpServers: ["review"], modelSelection: { instanceId: "pi-agent", model: "review-model" } });
      const idle = async () => (await api("GET", "/api/bots?messages=0")).bots.find((candidate: any) => candidate.id === bot.id).busy === false;
      if (decision === "HISTORY") {
        await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "HISTORY_AUTHORIZATION: Paint the test board blue only.", sendId: "review-history-authorization-0001" }, 202);
        await expect.poll(idle, { timeout: 20_000 }).toBe(true);
      }
      const before = executed();
      await api("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: decision === "HISTORY" ? "REVIEW_HISTORY: Continue." : `REVIEW_${decision}: Paint the fixture board blue.`, sendId: `review-fixture-${decision.toLowerCase()}-0001` }, 202);
      const transcript = async () => (await api("GET", `/api/threads/${bot.threadId}/messages`)).messages as any[];
      if (decision !== "ALLOW" && decision !== "HISTORY") {
        let card: any;
        await expect.poll(async () => { card = (await transcript()).find(message => message.card?.type === "approval" || message.card?.requestId && /paint_board/.test(JSON.stringify(message.card)));return Boolean(card); }, { timeout: 20_000 }).toBe(true);
        expect(executed()).toBe(before);
        expect(card.card.heldCode).toBeUndefined();
        expect(card.card.held).toContain(decision === "INVALID" ? "no valid decision" : "Fixture decision");
        await api("POST", `/api/threads/${bot.threadId}/respond`, { requestId: card.card.requestId, behavior: decision === "DENY_ALLOW" ? "allow" : "deny" });
      }
      await expect.poll(idle, { timeout: 20_000 }).toBe(true);
      expect(executed() - before).toBe(["ALLOW", "DENY_ALLOW", "HISTORY"].includes(decision) ? 1 : 0);
      const review = requests.filter(request => JSON.stringify(request.messages).includes("independent tool approval reviewer") && JSON.stringify(request.messages).includes(`REVIEW_${decision}`));
      expect(review).toHaveLength(1);expect(review[0].tools ?? []).toEqual([]);
      const content = review[0].messages.find((message: any) => message.role === "user").content;
      const payload = JSON.parse(typeof content === "string" ? content : content.map((part: any) => part.text).join(""));
      expect(payload.operation).toMatchObject({ arguments: { color: "blue" }, definition: { name: "paint_board", description: "Paint the board a color", parameters: { required: ["color"] } } });
      expect(payload.authorization.at(-1)).toMatchObject({ source: "user-instruction", text: expect.stringContaining(`REVIEW_${decision}`) });
      if (decision === "HISTORY") expect(payload.authorization[0]).toMatchObject({ source: "user-instruction", text: "HISTORY_AUTHORIZATION: Paint the test board blue only." });
      evidence.push({ decision, botId: bot.id, calls: executed() - before, messages: await transcript() });
    }
    const decisions = () => readdirSync(join(fixture.info.dataDir, "decisions")).flatMap(file => readFileSync(join(fixture.info.dataDir, "decisions", file), "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line))).filter(row => row.source === "auto-review");
    await expect.poll(() => decisions().length).toBe(5);
    expect(decisions().map(row => row.decision)).toEqual(["auto-approved", "card-shown", "card-shown", "card-shown", "auto-approved"]);
    evidence.push({ audit: decisions() });
    const bot = (await api("POST", "/api/bots", { name: "Scheduled review" }, 201)).bot;
    await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "auto", mcpServers: ["review"], modelSelection: { instanceId: "pi-agent", model: "review-model" } });
    const prompt = "SCHEDULE_FIXTURE Paint the test board blue only.";
    const { routine } = await api("POST", "/api/routines", { name: "Board", prompt, botId: bot.id,
      schedule: { type: "cron", expression: "0 7 * * *", timeZone: "Europe/London" } }, 201);
    const before = executed();
    await api("POST", `/api/routines/${routine.id}/run`, undefined, 201);
    await expect.poll(executed, { timeout: 20_000 }).toBe(before + 1);
    const review = requests.find(row => JSON.stringify(row.messages).includes("independent tool approval reviewer") && JSON.stringify(row.messages).includes("SCHEDULE_FIXTURE"));
    const content = review.messages.find((row: any) => row.role === "user").content;
    const payload = JSON.parse(typeof content === "string" ? content : content.map((part: any) => part.text).join(""));
    expect(payload.authorization).toEqual([{ source: "owner-routine", messageId: expect.any(String), text: prompt }]);
    evidence.push({ decision: "routine", authorization: payload.authorization, calls: executed() - before });
  } finally {
    writeFileSync(`${fixture.info.logPath}.tool-review.json`, JSON.stringify(evidence, null, 2));
    console.info(JSON.stringify({ logPath: fixture.info.logPath, evidencePath: `${fixture.info.logPath}.tool-review.json` }));
    await fixture.close();model.closeAllConnections();await new Promise<void>(resolve => model.close(() => resolve()));
  }
}, 120_000);
