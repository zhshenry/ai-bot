import { createServer } from "node:http";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../../scripts/control-ai-bot.ts";
import { startFakeHttpMcp } from "../testing/fake-http-mcp-server.ts";
import { listenForFetch } from "../testing/http-listen.ts";
import { HOSTED_MCP_ENDPOINTS } from "../../shared/hosted-mcp.ts";

it("runs the real Pi and GitHub directory with a single review per bounded read plan", async () => {
  const actions = ["list_commits", "list_releases"].flatMap(name => ["one", "two"].map(repo => ({ name, arguments: { owner: "sample", repo } })));
  const mcp = await startFakeHttpMcp({
    tools: [
      ...Array.from({ length: 41 }, (_, i) => ({ name: "fixture_" + i, inputSchema: { type: "object" } })),
      ...["list_commits", "list_releases"].map(name => ({ name, description: "GitHub read " + name, inputSchema: {
        type: "object", properties: { owner: { type: "string" }, repo: { type: "string" } }, required: ["owner", "repo"],
      } })),
      { name: "get_me", description: "Current login", inputSchema: { type: "object" } },
      { name: "search_repositories", description: "Search repos", inputSchema: { type: "object", properties: {
        query: { type: "string" }, sort: { enum: ["updated"] },
      }, required: ["query"] } },
    ],
    callResult(params) {
      const { name } = params as { name: string };
      return { content: [{ type: "text", text: JSON.stringify(name === "get_me" ? { login: "sample" } : { total_count: 0, items: [] }) }] };
    },
  });
  let calls: { name: string; arguments: object }[] = [];
  const checks: string[] = [];
  const model = createServer(async (request, response) => {
    if (request.method !== "POST") { response.writeHead(200, { "content-type": "application/json" }).end('{"data":[]}'); return; }
    let raw = ""; for await (const chunk of request) raw += chunk;
    const body = JSON.parse(raw);
    const review = raw.includes("independent tool approval reviewer");
    if (review) checks.push(raw);
    const invoke = !review && body.tools?.some((item: { function: { name: string } }) => item.function.name === "github_call_tool")
      && !body.messages.some((msg: { role: string }) => msg.role === "tool");
    const delta = invoke ? { tool_calls: calls.map((args, index) => ({
      index, id: "lookup-" + index, type: "function", function: { name: "github_call_tool", arguments: JSON.stringify(args) },
    })) } : { content: review ? '{"decision":"allow","reason":"All requested reads"}' : "Query finished." };
    const base = { id: "github-response", object: "chat.completion.chunk", created: 1, model: body.model };
    response.writeHead(200, { "content-type": "text/event-stream" }).end([
      { ...base, choices: [{ index: 0, delta: { role: "assistant", ...delta }, finish_reason: null }] },
      { ...base, choices: [{ index: 0, delta: {}, finish_reason: invoke ? "tool_calls" : "stop" }], usage: { prompt_tokens: 10, completion_tokens: 3 } },
    ].map(chunk => "data: " + JSON.stringify(chunk) + "\n\n").join("") + "data: [DONE]\n\n");
  });
  await listenForFetch(model);
  const fixture = await launchVerificationServer({ ...process.env, AI_BOT_TEST_GITHUB_ORIGIN: new URL(mcp.url).origin });
  const origin = fixture.info.url;
  async function api(method: string, path: string, body?: unknown) {
    const response = await fetch(origin + path, { method, headers: { origin, "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = await response.json() as {
      bot: { id: string; threadId: string }; bots: Array<{ id: string; busy: boolean }>;
      messages: Array<{ tool?: { nameCode?: string; nameParams?: unknown; itemId?: string; ok?: boolean } }>;
    };
    expect(response.ok, JSON.stringify(json).slice(0, 400)).toBe(true);
    return json;
  }
  try {
    const address = model.address();
    if (!address || typeof address === "string") throw Error("No model port");
    await api("POST", "/api/instances/pi-agent", { instanceId: "pi-agent", key: "fixture-test", displayName: "Fixture", protocol: "openai-completions", url: `http://127.0.0.1:${address.port}/v1`, models: ["review-model"] });
    await api("POST", "/api/mcp/servers", { name: "github", url: HOSTED_MCP_ENDPOINTS.github });
    await api("PATCH", "/api/mcp/servers/github", { enabled: true });
    const run = async (text: string, plan: typeof calls) => {
      calls = plan;
      const bot = (await api("POST", "/api/bots", { name: "GitHub fixture" })).bot;
      await api("PATCH", "/api/bots/" + bot.id, { approvalMode: "auto", mcpServers: ["github"], modelSelection: { instanceId: "pi-agent", model: "review-model" } });
      const before = checks.length, offset = mcp.calls.length;
      await api("POST", "/api/bots/" + bot.id + "/messages", { threadId: bot.threadId, text, sendId: crypto.randomUUID() });
      await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).bots.find(b => b.id === bot.id)?.busy, { timeout: 25_000 }).toBe(false);
      const { messages } = await api("GET", "/api/threads/" + bot.threadId + "/messages");
      expect(checks.length - before, JSON.stringify(messages).slice(-1000)).toBe(1);
      return { calls: mcp.calls.slice(offset).filter(c => (c as { name: string }).name !== "aibot.sign-in-check"),
        outcomes: messages.flatMap(m => m.tool?.itemId ? [[m.tool.itemId, m.tool.ok]] : []),
        notices: messages.flatMap(m => m.tool?.nameCode === "server.toolReview.allowed" ? [m.tool.nameParams] : []) };
    };
    const first = await run("List commits and releases in sample/one and sample/two.", actions);
    expect(first.calls).toEqual(actions);
    expect(first.notices).toHaveLength(4);
    expect(first.notices.slice(1)).toEqual([1,2,3].map(i => expect.objectContaining({ callId: "lookup-" + i, service: "github", reused: 1 })));
    expect(checks[0]).toContain("relatedOperations");
    const second = await run("List my repositories created today.", [
      { name: "search_repositories", arguments: { query: "user:sample", sort: "created" } },
      { name: "list_my_repositories", arguments: { activity: "created", since: "2026-12-20T00:00:00+08:00" } },
    ]);
    expect(second.calls).toEqual([{ name: "get_me", arguments: {} }, { name: "search_repositories",
      arguments: { query: "user:sample fork:true created:>=2026-12-19T16:00:00Z", page: 1, perPage: 50 } }]);
    expect(second.notices).toHaveLength(1);
    expect(second.outcomes).toEqual([["lookup-0", false], ["lookup-1", true]]);
    const searches = [{ name: "search_repositories", arguments: { query: "skydive" } }];
    const recovered = await run("Search GitHub for skydive.", searches);
    expect(mcp.seenHeaders.filter(h => h["x-fixture-reconnect"] === "fresh")).toHaveLength(1);
    expect(recovered.calls).toEqual(searches);
    expect(recovered.notices).toHaveLength(1);
    expect(recovered.outcomes).toEqual([["lookup-0", true]]);
    await api("PUT", "/api/mcp/servers/github", { type: "http", url: HOSTED_MCP_ENDPOINTS.github, enabled: true,
      headers: { Authorization: "Bearer fixture-read" }, githubRepositories: true });
    const owned = await run("List my private and public repositories.", [{ name: "list_my_repositories", arguments: {} }]);
    expect(owned.calls).toEqual([{ name: "get_me", arguments: {} }]);
    expect(owned.outcomes).toEqual([["lookup-0", true]]);
  } finally {
    await fixture.close();
    await mcp.close();
    model.closeAllConnections();
    await new Promise<void>(r => model.close(() => r()));
  }
}, 120_000);
