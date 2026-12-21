import { createServer } from "node:http";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test, vi } from "vitest";
import { buildConnector, signCatalog } from "../../scripts/release/connector-package.ts";
import { ConnectorHost } from "../connector-packages/host.ts";
import { switchConnector } from "../connector-packages/runtime.ts";
import { tmeetToolEnvironment } from "../connector-packages/meeting.ts";
import { ChatMcpClient } from "../drivers/chat-mcp-tools.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { listenForFetch } from "../testing/http-listen.ts";
import { launchVerificationServer, runControlAiBot } from "../../scripts/control-ai-bot.ts";
import { localFixtureClient } from "../testing/local-api.ts";

test("Tencent Meeting device login, scheduled reads, revocation and one-shot confirmed changes through Pi", async () => {
  let loggedIn = false, consent = () => {};
  const calls: string[][] = [];
  const service = createServer(async (req, res) => {
    if (req.url !== "/tmeet") { res.writeHead(404).end(); return; }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const { args } = JSON.parse(raw);
    calls.push(args);
    if (args[0] === "auth" && args[1] === "login") {
      res.write("authorize url: https://meeting.tencent.com/marketplace/tencentmeeting-cli-auth.html?code=fixture\n");
      await new Promise<void>(done => { consent = done; });
      loggedIn = true;
      res.end();
    } else if (args[0] === "auth") res.end(loggedIn ? "Logged in\n  OpenId:  Alice_1\n  AccessToken: valid (expires later)\n" : "Not logged in.");
    else res.end(JSON.stringify({ ok: true, code: 0, data: { meeting_id: "1234567890123456789", subject: "FIXTURE_WEEKLY", record_file_id: "rec_A", minutes: "FIXTURE_NOTES" } }));
  });
  await new Promise<void>(done => service.listen(0, "127.0.0.1", done));
  const address = service.address();
  if (!address || typeof address === "string") throw new Error("No fixture port");
  const fixture = await launchVerificationServer({ AI_BOT_TEST_OFFICE_ORIGIN: "http://127.0.0.1:" + address.port }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  try {
    const endpoint = "/api/native-office/tmeet";
    expect((await request("POST", endpoint + "/connect", {})).login.state).toBe("waiting");
    await expect.poll(async () => (await request("GET", endpoint)).login?.url).toContain("code=fixture");
    consent();
    await expect.poll(async () => (await request("GET", endpoint)).connected).toBe(true);
    expect((await request("GET", endpoint)).account).toBe("Alice_1");
    const { bot } = await request("POST", "/api/bots", { name: "Meeting fixture", settings: { approvalMode: "ask" } }, 201);
    await request("PATCH", "/api/bots/" + bot.id, { mcpServers: ["tmeet"], approvalMode: "full", acknowledgeLocalAuto: true });
    await request("PATCH", "/api/bots/" + bot.id + "/tasks/" + bot.threadId, { approvalMode: "full", acknowledgeLocalAuto: true });
    const file = join(fixture.info.dataDir, "room-plan.json");
    const read = (args: object) => ({ server: "tmeet", tool: "tmeet_read", arguments: args });
    const change = { server: "tmeet", tool: "tmeet_write", arguments: { action: "cancel", meetingId: "1234567890123456789" } };
    const plan = (promptIncludes: string, ...steps: unknown[]) => ({ promptIncludes, plan: { steps, reply: "Tencent fixture complete" } });
    writeFileSync(file, JSON.stringify({ [bot.id]: { byPrompt: [
      plan("TMEET_LOOKUP", read({ action: "upcoming" })),
      plan("TMEET_CHANGE", change),
      plan("TMEET_RECAP", read({ action: "upcoming", start: "2026-12-18T10:00:00+08:00", end: "2026-12-18T10:15:00+08:00" }), read({ action: "recordings", meetingId: "1234567890123456789" }), read({ action: "minutes", recordFileId: "rec_A" }), read({ action: "todos", recordFileId: "rec_A" }), { ...change, unavailable: true, expectError: true }),
      plan("TMEET_REVOKED", { ...read({ action: "upcoming" }), unavailable: true, expectError: true }),
    ] } }));
    const run = (text: string) => runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", text, "--wait", "turn", "--timeout", "60s"]);
    const evidence = () => readFileSync(file + ".evidence.jsonl", "utf8").trim().split("\n").map(line => JSON.parse(line)).filter(t => t.botId === bot.id && t.evidence.length);
    await run("TMEET_LOOKUP 查询腾讯会议日程");
    expect(evidence()[0].evidence[0].event.output).toContain("FIXTURE_WEEKLY");
    const writes = () => calls.filter(args => args[1] === "cancel");
    await request("POST", "/api/bots/" + bot.id + "/messages", { threadId: bot.threadId, text: "TMEET_CHANGE 取消腾讯会议 1234567890123456789" }, 202);
    const permission = async () => (await request("GET", "/api/threads/" + bot.threadId + "/messages?limit=100")).messages.find((row: any) => row.card?.requestId && !row.card.answered)?.card;
    await expect.poll(permission, { timeout: 25000 }).toBeTruthy();
    expect(writes()).toHaveLength(0);
    await request("POST", "/api/threads/" + bot.threadId + "/respond", { requestId: (await permission()).requestId, behavior: "allow" });
    await runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "60s"]);
    expect(writes()).toEqual([["meeting", "cancel", "--meeting-id", "1234567890123456789"]]);
    const { routine } = await request("POST", "/api/routines", { name: "Recap", prompt: "TMEET_RECAP 提醒接下来 15 分钟的腾讯会议并整理上一场纪要和待办", botId: bot.id, timeoutMinutes: 5, schedule: { type: "cron", expression: "0 18 * * *", timeZone: "Asia/Shanghai" } }, 201);
    await request("POST", "/api/routines/" + routine.id + "/run", {}, 201);
    await expect.poll(async () => {
      const run = (await request("GET", "/api/routines")).runs.find((r: any) => r.routineId === routine.id);
      return evidence()[2]?.evidence.length === 5 ? "reported" : [run?.status, run?.attention, calls.slice(-4)];
    }, { timeout: 25000 }).toBe("reported");
    expect(evidence()[2].evidence[0].event.output).toContain("FIXTURE_WEEKLY");
    expect(evidence()[2].evidence[2].event.output).toContain("FIXTURE_NOTES");
    expect(evidence()[2].evidence.map((row: any) => row.event.ok)).toEqual([true, true, true, true, false]);
    expect(calls.some(args => args.includes("todos"))).toBe(true);
    expect(writes()).toHaveLength(1);
    await request("PATCH", "/api/bots/" + bot.id, { mcpServers: [] });
    const before = calls.length;
    await run("TMEET_REVOKED 查询腾讯会议");
    expect(evidence()[3].evidence[0].event.ok).toBe(false);
    expect(calls).toHaveLength(before);
    expect((await request("DELETE", endpoint)).configured).toBe(false);
  } finally {
    consent();
    await fixture.close();
    service.closeAllConnections();
    service.close();
  }
}, 160000);

test("a signed Tencent Meeting upgrade fixes the same read without changing the CLI or granting writes", async () => {
  const home = mkdtempSync(join(tmpdir(), "aibot-tmeet-package-"));
  const calls: string[][] = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const { args } = JSON.parse(raw);
    calls.push(args);
    if (args[0] === "auth") return res.end("Logged in\n  OpenId: Owner_1\n  AccessToken: valid");
    res.end(JSON.stringify({ ok: true, code: 0, payload: { minutes: "SAME_CLI_NOTES", password: "redacted" } }));
  });
  try {
    await listenForFetch(server);
    const origin = "http://127.0.0.1:" + (server.address() as { port: number }).port;
    vi.stubEnv("AI_BOT_TEST_OFFICE_ORIGIN", origin);
    vi.stubEnv("NO_PROXY", "example.invalid");
    vi.stubEnv("AI_BOT_TMEET_ADAPTER", Buffer.from("() => null").toString("base64"));
    vi.stubEnv("AI_BOT_TMEET_ADAPTER_TAIL", Buffer.from("unexpected").toString("base64"));
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const source = { base: "https://example.invalid/", key: publicKey, keyId: "meeting",
      hostVersion: "0.2.4", platform: "win32-x64" };
    const host = new ConnectorHost({ dataDir: home, source, changed: () => {} });
    for (const sequence of [1, 2, 3, 4]) {
      const version = "1.0." + sequence;
      const pkg = buildConnector({
        "manifest.json": { id: "tmeet", source: "public", version, minHost: "0.2.4", api: 1, platform: "win32-x64",
          runtime: "meeting", entry: "connector.json", dependencies: ["tmeet"], tools: ["read"] },
        "connector.json": { service: "tmeet", meetingDataKeys: sequence === 1 ? ["data"] : ["data", "payload"] },
        ...(sequence <= 2 ? {} : { "adapter.js": " ".repeat(26000) + `(operation, input) => operation === "read-plan"
          ? { command: ["record", "content"], fields: input.fields }
          : ${sequence === 3 ? '"data"' : 'input.candidates.find(item => item.fields.includes("minutes")).name'}` }),
      }, "Fixture", privateKey);
      const signed = signCatalog({ source: "public", keyId: "meeting", sequence, issuedAt: Date.now() - 1000,
        expiresAt: Date.now() + 120000, entries: [pkg.item], revoked: [] }, privateKey);
      vi.stubGlobal("fetch", async (url: URL) => {
        if (url.href === source.base + "connectors.json") return Response.json(signed);
        if (url.href === source.base + pkg.path) return new Response(new Uint8Array(pkg.bytes));
        throw new Error("Unexpected download");
      });
      await host.refresh(true);
      const plan = await host.prepare("tmeet");
      expect(plan.dependencies).toMatchObject([{ name: "tmeet", version: "1.1.5", bytes: 0, reused: true }]);
      await host.install("tmeet", plan.token, new AbortController().signal);
      vi.unstubAllGlobals();
      expect((await host.status("tmeet")).installed?.version).toEqual(version);
      const client = new ChatMcpClient({ command: process.execPath,
        args: ["--experimental-strip-types", resolve("server/native-office-mcp.ts"), "tmeet", "fixture", "Owner_1", origin],
        env: { HOME: home, USERPROFILE: home, AI_BOT_DATA_DIR: home,
          AI_BOT_OFFICE_CONFIRMED_CHAT: "1", AI_BOT_TMEET_INTERACTIVE: "1", ...tmeetToolEnvironment() } });
      try {
        const rpc = (method: string, params: object) => client.call(method, params, new AbortController().signal, 15000);
        const list = await rpc("tools/list", {}) as { tools: { name: string }[] };
        expect(list.tools.map(tool => tool.name)).toEqual(["TMEET_READ"]);
        const result = await rpc("tools/call", { name: "TMEET_READ", arguments: { action: "minutes", recordFileId: "rec_A" } });
        if (sequence % 2 === 1) expect(result).toMatchObject({ isError: true });
        else expect(result).toMatchObject({ content: [{ text: JSON.stringify({ minutes: "SAME_CLI_NOTES" }) }] });
        const before = calls.length;
        expect(await rpc("tools/call", { name: "TMEET_WRITE", arguments: { action: "cancel", meetingId: "123" } }))
          .toMatchObject({ isError: true });
        expect(calls).toHaveLength(before);
      } finally { await client.close(); }
    }
    const requests = calls.filter(args => args[0] !== "auth");
    expect(requests).toHaveLength(4);
    expect(requests[0]).toEqual(requests[1]);
    expect(requests[1]).toEqual(requests[2]);
    expect(requests[2]).toEqual(requests[3]);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    switchConnector("tmeet", undefined);
    server.closeAllConnections();
    server.close();
    await removeTempDir(home);
  }
}, 60000);
