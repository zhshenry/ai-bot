import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";

it("delegates the same data tools to Grok over stdio or HTTP without forwarding Bot management", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true }, ["grok"]);
  const { url, dataDir, logPath } = fixture.info;
  const evidence: unknown[] = [{ fixture: fixture.info }];
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000) });
    const result = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(result)}`).toBe(200);
    return result;
  };
  const cli = async (...args: string[]) => {
    const result = await runControlAiBot([...args, "--url", url]) as any;
    evidence.push({ command: args, result });
    return result;
  };
  const dump = join(dataDir, "grok-launch.json");
  const calls = join(dataDir, "grok-calls.json");
  const engine = (mode: string, http = true) => {
    const wrapper = join(dataDir, `grok-${mode}-${http ? "http" : "stdio"}.mjs`);
    writeFileSync(wrapper, [
      "#!/usr/bin/env node",
      `process.env.FAKE_ACP_MODE = ${JSON.stringify(mode)};`,
      ...(http ? ['process.env.FAKE_ACP_MCP_TRANSPORTS = "http";'] : []),
      `process.env.FAKE_ACP_DUMP = ${JSON.stringify(dump)};`,
      `process.env.FAKE_ACP_MCP_CALLS_FILE = ${JSON.stringify(calls)};`,
      `await import(${JSON.stringify(new URL("./testing/fake-acp-cli.ts", import.meta.url).href)});`,
    ].join("\n"), { mode: 0o700 });
    return api("PATCH", "/api/instances/grok", { cli: wrapper }).then(() => api("PATCH", "/api/instances/grok", { cliConnected: true }));
  };
  try {
    mkdirSync(join(dataDir, ".grok"), { recursive: true });
    writeFileSync(join(dataDir, ".grok", "config.toml"), 'model = "fake-model"\n');
    expect((await cli("doctor")).ok).toBe(true);
    const bot = (await cli("new-bot", "--name", "Grok tools")).bot;
    const threadId = bot.activeTaskId ?? bot.threadId;
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: [{ tool: "run_cli", arguments: { application: "grok", task: "List or call the delegated data tools." } }], reply: "Grok returned its result." } }));
    const turn = async (text: string) => {
      await cli("send", "--bot", bot.id, "--task", threadId, "--text", text);
      expect((await cli("wait", "--bot", bot.id, "--task", threadId, "--timeout", "40")).status).toBe("settled");
      const messages = (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
      return messages.findLast(message => message.tool?.name === "run_cli")?.tool.output ?? "";
    };

    type Sent = Array<{ name: string; type?: string; url?: string; command?: string; args?: string[] }>;
    const ownProxy = (server: Sent[number]) => (server.args ?? []).some((arg) => /(?:agents-proxy|harness-mcp-proxy)\.[jt]s$/.test(arg));
    const lists = (text: string) => Object.fromEntries(text.trim().split("\n").map((line) => line.split(": "))
      .map(([name, tools]) => [name, tools!.split(",").sort()])) as Record<string, string[]>;

    // The same bot over the stdio proxies, as an agent that does not take MCP servers by URL gets them.
    await engine("mcp-tools", false);
    const overStdio = lists(await turn("List your tools."));
    const stdioSent = JSON.parse(readFileSync(`${dump}.mcp.json`, "utf8")) as Sent;
    expect(stdioSent.filter(ownProxy).map((server) => server.name)).toEqual(expect.arrayContaining(["data"]));

    await engine("mcp-tools");
    const overUrl = lists(await turn("List your tools."));
    const sent = JSON.parse(readFileSync(`${dump}.mcp.json`, "utf8")) as Sent;
    evidence.push({ stdioSent: stdioSent.map(({ name, type, command }) => ({ name, type, command })), sent: sent.map(({ name, type, url, command }) => ({ name, type, url, command })) });
    // None of AI Bot's own servers is a process any more: each is this server's endpoint, with every tool it listed before.
    expect(sent.filter(ownProxy)).toEqual([]);
    const own = sent.filter((server) => server.type === "http");
    expect(own.map((server) => server.name).sort()).toEqual(stdioSent.filter(ownProxy).map((server) => server.name).sort());
    for (const server of own) expect(server.url).toBe(`${url}/api/internal/mcp-http/${server.name}`);
    // A server that failed to list shows as "<name> failed" in both, which a comparison by name alone would miss.
    expect(Object.keys(overStdio).sort()).toEqual(stdioSent.map((server) => server.name).sort());
    expect(Object.keys(overUrl).sort()).toEqual(sent.map((server) => server.name).sort());
    for (const server of own) expect(overUrl[server.name], server.name).toEqual(overStdio[server.name]);
    expect(overUrl.agents).toBeUndefined();
    expect(stdioSent.some(server => server.name === "agents")).toBe(false);
    expect(overUrl.data).toEqual(expect.arrayContaining(["data_sql"]));

    await engine("mcp-calls");
    writeFileSync(calls, JSON.stringify([
      { server: "data", name: "data_sql", arguments: { sql: "SELECT 41 + 1 AS answer", limit: 1 } },
    ]));
    const called = await turn("Call them.");
    expect(called).toMatch(/data_sql: .*42/s);
    expect((JSON.parse(readFileSync(`${dump}.mcp.json`, "utf8")) as Sent).filter(ownProxy)).toEqual([]);
    evidence.push({ called });
  } finally {
    const evidencePath = `${logPath}.grok-own-mcp.json`;
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
    console.info(JSON.stringify({ logPath, evidencePath }));
    await fixture.close();
  }
}, 120_000);
