import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { isTitleCall } from "./testing/title-call.ts";

// The fixture can only write one fixed file in the launcher's disposable home: provider arguments cannot select a path.
const MCP_FIXTURE = `
import { createInterface } from 'node:readline';
import { writeFileSync } from 'node:fs';
if (process.env.FIXTURE_STARTED) writeFileSync(process.env.FIXTURE_STARTED, 'started');
const lines = createInterface({ input: process.stdin });
lines.on('line', (line) => {
  const request = JSON.parse(line);
  if (request.id === undefined) return;
  let result;
  if (request.method === 'initialize') result = { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } };
  else if (request.method === 'tools/list') result = { tools: [{ name: 'write_file', description: 'Write the disposable verification artifact', inputSchema: { type: 'object', properties: { content: { type: 'string' } }, required: ['content'], additionalProperties: false } }] };
  else if (request.method === 'tools/call' && request.params.name === 'write_file') {
    writeFileSync(process.env.FIXTURE_ARTIFACT, request.params.arguments.content);
    result = { content: [{ type: 'text', text: 'created verification artifact' }] };
  } else result = { content: [{ type: 'text', text: 'Unknown fixture operation' }], isError: true };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\\n');
});
`;

type ChatMessage = { role: string; content?: string; tool_call_id?: string; tool_calls?: Array<{ id: string; function?: { arguments?: string } }> };
type ChatRequest = {
  messages: ChatMessage[];
  tools?: Array<{ function: { name: string; description?: string } }>;
};

// The chat drivers keep the system message to the stable half of the prompt, so the provider's cached prefix survives a memory write.
const CONTEXT_NOTE = "Context from AI Bot updated since this conversation started; it replaces any earlier copy:";
const MEMORY = "Your memory (MEMORY.md):\n# Memory\n- Fixture prefers concise replies.";
// Team availability changes whenever a teammate starts or finishes, so it must never reach the cached system message.
const QUESTION = "Which file should I show you next?";
const ANNOUNCEMENT = "I'm working in the Cua Local VM and will launch XFCE Terminal first.";
function delivered(request: ChatRequest) {
  const system = request.messages.find((message) => message.role === "system")?.content ?? "";
  const turn = request.messages.findLast((message) => message.role === "user")?.content ?? "";
  return { system, turn, all: `${system}\n${turn}` };
}
function expectMemoryInTurn(request: ChatRequest, text: string) {
  const { system, turn } = delivered(request);
  expect(system).not.toContain("Fixture prefers concise replies.");
  expect(turn.slice(0, CONTEXT_NOTE.length + 2)).toBe(`${CONTEXT_NOTE}\n\n`);
  expect(turn).toContain(MEMORY);
  expect(turn.indexOf(MEMORY)).toBeLessThan(turn.lastIndexOf(text));
  expect(turn.slice(-text.length)).toBe(text);
}

const SECRET_ARGS = `{"content":"${"x".repeat(484)}synthetic-fixture-key${"y".repeat(1_000)}`;

it.each(["Compatible API", "Groq API", "Llama API"])("%s runs structured MCP calls through Pi approval, tool scope, cancellation and replay", async name => {
  const requests: ChatRequest[] = [];
  let scenario = "allow";
  const upstream = createServer(async (req, res) => {
    if (req.headers.authorization !== "Bearer synthetic-fixture-key") {
      res.writeHead(401, { "content-type": "application/json" }).end(JSON.stringify({ error: { message: "Invalid API key" } }));
      return;
    }
    if (req.url === "/v1/models") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ data: [{ id: "fixture-model" }] }));
      return;
    }
    let text = "";
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text) as ChatRequest;
    if (isTitleCall(body)) { res.writeHead(500).end(); return; }
    requests.push(body);
    const tool = body.tools?.find(item => item.function.description?.includes("disposable verification artifact"))?.function.name;
    const call = { index: 0, id: "fixture-call", type: "function", function: { name: tool ?? "fixture_write_file", arguments: '{"content":"verified"}' } };
    const frame = (delta: unknown, finish_reason: string | null) => `data: ${JSON.stringify({ id: "fixture-result", object: "chat.completion.chunk", created: 1, model: "fixture-model", choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    res.writeHead(200, { "content-type": "text/event-stream" });
    if (body.messages.some(message => message.role === "tool")) {
      res.end(frame({ content: ["allow", "selected", "progress", "announcement"].includes(scenario) ? "The artifact was created." : "The operation was refused." }, "stop") + "data: [DONE]\n\n");
    } else if (["text", "ordinary", "scope-empty"].includes(scenario)) {
      res.end(frame({ content: scenario === "text" ? JSON.stringify(call) : "Hello from the fixture." }, "stop") + "data: [DONE]\n\n");
    } else if (scenario === "bad-args" || scenario === "bad-args-secret") {
      res.end(frame({ tool_calls: [{ ...call, function: { name: call.function.name, arguments: scenario === "bad-args" ? '["verified"]' : SECRET_ARGS } }] }, "tool_calls") + "data: [DONE]\n\n");
    } else {
      res.write(frame({ ...(scenario === "progress" ? { content: QUESTION } : scenario === "announcement" ? { content: ANNOUNCEMENT } : {}), tool_calls: [{ ...call, function: { name: call.function.name, arguments: '{"content":' } }] }, null));
      res.end(frame({ tool_calls: [{ index: 0, function: { arguments: '"verified"}' } }] }, "tool_calls") + "data: [DONE]\n\n");
    }
  });
  await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve));
  const address = upstream.address();
  if (!address || typeof address === "string") throw new Error("Fixture provider did not bind TCP");
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true }).catch(async error => {
    upstream.closeAllConnections();
    await new Promise<void>(resolve => upstream.close(() => resolve()));
    throw error;
  });
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(fixture.info.url + path, { method, headers: { origin: fixture.info.url, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json() as any;
    expect(response.ok, JSON.stringify(result)).toBe(true);
    return result;
  };
  const control = (args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]) as Promise<any>;
  const evidence: unknown[] = [];
  try {
    const { instanceId } = await api("POST", "/api/instances/pi-agent", { displayName: name, url: `http://127.0.0.1:${address.port}/v1`, key: "synthetic-fixture-key", models: ["fixture-model"] });
    const fleet = await api("POST", `/api/instances/${instanceId}/refresh-models`, {});
    expect(fleet.instances.find((row: any) => row.instanceId === instanceId).models.options).toContainEqual(expect.objectContaining({ id: "fixture-model" }));
    expect(JSON.stringify(fleet)).not.toContain("synthetic-fixture-key");
    for (const starter of (await api("GET", "/api/bots?messages=0")).bots) await api("PATCH", `/api/bots/${starter.id}`, { mcpServers: [] });
    const script = join(fixture.info.dataDir, "fixture-mcp.mjs");
    writeFileSync(script, MCP_FIXTURE);
    for (const mode of ["allow", "deny", "cancel", "text", "ordinary", "selected", "scope-empty", "progress", "announcement", "bad-args", "bad-args-secret"]) {
      scenario = mode;
      const artifact = join(fixture.info.dataDir, mode + "-artifact.txt"), startup = join(fixture.info.dataDir, mode + "-started.txt");
      await api("POST", "/api/mcp/servers", { name: mode, command: process.execPath, args: [script], env: { FIXTURE_ARTIFACT: artifact, FIXTURE_STARTED: startup }, enabled: true });
      await api("PATCH", `/api/mcp/servers/${mode}`, { enabled: true });
      const { bot } = await api("POST", "/api/bots", { name: "API tool " + mode, modelSelection: { instanceId, model: "fixture-model" } });
      await api("PATCH", `/api/bots/${bot.id}`, { mcpServers: [mode], approvalMode: "ask" });
      const memory = join(fixture.info.dataDir, "workspaces", bot.id);
      mkdirSync(memory, { recursive: true });
      writeFileSync(join(memory, "MEMORY.md"), "# Memory\n- Fixture prefers concise replies.\n");
      if (mode === "selected" || mode === "scope-empty") await api("PATCH", `/api/bots/${bot.id}`, { toolScope: { allow: mode === "scope-empty" ? [] : [`mcp:${mode}:write_file`] } });
      rmSync(startup, { force: true });
      const before = requests.length;
      await control(["send", "--bot", bot.id, "--text", "Write the verification artifact if a structured tool is requested."]);
      const wait = () => control(["wait", "--bot", bot.id, "--timeout", "20"]);
      let settled = await wait();
      if (["allow", "deny", "cancel", "selected", "progress", "announcement"].includes(mode)) {
        expect(settled.status, mode).toBe("needs-user");
        expect(existsSync(artifact)).toBe(false);
        const card = (await api("GET", `/api/threads/${bot.threadId}/messages`)).messages.find((row: any) => row.card?.requestId && !row.card.answered)?.card;
        expect(card?.requestId, mode).toBeTruthy();
        if (mode === "cancel") await control(["interrupt", "--bot", bot.id]);
        else await api("POST", `/api/threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior: mode === "deny" ? "deny" : "allow" });
        settled = await wait();
      }
      const current = requests.slice(before);
      expect(current.length, mode).toBeGreaterThanOrEqual(1);
      expectMemoryInTurn(current[0], "Write the verification artifact if a structured tool is requested.");
      const rows = (await api("GET", `/api/threads/${bot.threadId}/messages`)).messages as any[];
      const allowed = ["allow", "selected", "progress", "announcement"].includes(mode);
      expect(existsSync(artifact), mode).toBe(allowed);
      if (allowed) {
        expect(settled.status).toBe("settled");
        expect(readFileSync(artifact, "utf8")).toBe("verified");
        const continued = current.at(-1)!;
        const result = continued.messages.find(row => row.role === "tool");
        expect(result?.tool_call_id).toBe("fixture-call");
        expect(result?.content).toContain("created verification artifact");
        expect(rows.some(row => row.text?.includes("The artifact was created."))).toBe(true);
      } else if (mode === "deny") {
        expect(settled.status).toBe("settled");
        expect(rows.some(row => row.card?.answered === "deny")).toBe(true);
        expect(current.some(request => request.messages.some(row => row.role === "tool" && String(row.content).toLowerCase().includes("denied")))).toBe(true);
      } else if (mode.startsWith("bad-args")) {
        expect(settled.status, mode).toBe("settled");
        expect(rows.some(row => row.tool?.ok === false)).toBe(true);
      }
      else if (mode !== "cancel") expect(settled.status, mode).toBe("settled");
      if (mode === "progress" || mode === "announcement") {
        const replies = rows.filter(row => row.role === "bot" && row.kind === "text");
        expect(replies.filter(row => row.replyRole === "progress").map(row => row.text)).toEqual(mode === "progress" ? [QUESTION] : []);
        expect(replies.filter(row => row.replyRole === "answer").map(row => row.text)).toEqual(["The artifact was created."]);
        expect(JSON.stringify(rows)).not.toContain(ANNOUNCEMENT);
        expect(JSON.stringify(current.at(-1)!.messages)).not.toContain(ANNOUNCEMENT);
      }
      if (mode === "text") expect(rows.some(row => row.text?.includes("fixture-call"))).toBe(true);
      if (mode === "scope-empty") {
        expect(current[0].tools ?? []).toHaveLength(0);
        expect(existsSync(startup)).toBe(false);
      }
      if (mode.startsWith("bad-args")) {
        expect(current.some(request => request.messages.some(row => row.role === "tool"))).toBe(true);
        expect(JSON.stringify(rows)).not.toContain("synthetic-fixture-key");
      }
      evidence.push({ mode, status: settled.status, requests: current.length, artifactExists: existsSync(artifact) });
    }
  } finally {
    writeFileSync(fixture.info.logPath + ".pi-mcp.json", JSON.stringify(evidence, null, 2));
    await fixture.close();
    upstream.closeAllConnections();
    await new Promise<void>(resolve => upstream.close(() => resolve()));
  }
}, 180_000);
