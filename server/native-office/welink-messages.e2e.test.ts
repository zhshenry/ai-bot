import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../../scripts/control-ai-bot.ts";
import { localFixtureClient } from "../testing/local-api.ts";

test("real Pi and native MCP page, read, deduplicate and stop at one-question reading allowance", async () => {
  const records = Array.from({ length: 45 }, (_, index) => ({ msgId: String(900719925474099300n + BigInt(index)), sender: "peer", serverSendTime: Date.now() - 1000 * (100 - index), content: index === 44 ? "LONG_BODY_" + "详细内容".repeat(850) : `Evidence message ${index}` }));
  const calls: string[][] = [];
  const office = createServer(async (req, res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const { args } = JSON.parse(raw) as { args: string[] }; calls.push(args);
    if (args[0] === "auth") return res.end("UID: owner\nUser Token: valid (expires in 1h)\nRefresh Token: valid");
    if (args[0] === "contact" && args[1] === "detail") return res.end(JSON.stringify([{ personAccount: "peer", chineseName: "小明" }]));
    if (args[1] !== "query-history-message") { res.statusCode = 400; return res.end("Unexpected business operation"); }
    const anchorAt = args.indexOf("--message-id"), anchor = anchorAt < 0 ? 0n : BigInt(args[anchorAt + 1]!);
    const count = Number(args[args.indexOf("--query-count") + 1]);
    const candidates = records.filter(item => anchor === 0n || BigInt(item.msgId) <= anchor).slice().reverse(), page = candidates.slice(0, count);
    res.end(JSON.stringify({ resultCode: 0, respData: { chatInfo: page, hasMore: candidates.length > page.length } }));
  });
  await new Promise<void>(done => office.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(office.address() as { port: number }).port}`;
  const fixture = await launchVerificationServer({ AI_BOT_TEST_OFFICE_ORIGIN: origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  const root = resolve(".aibot-scratch/verify-evidence/welink-messages-20261209"); mkdirSync(root, { recursive: true });
  const evidence = mkdtempSync(join(root, "actual-pi-"));
  const report: Record<string, unknown> = { passed: false };
  try {
    await request("POST", "/api/native-office/welink/connect");
    const { bot } = await request("POST", "/api/bots", { name: "WeLink reading fixture" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["welink"] });
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    const query = { service: "im", subcommand: "query-history-message", args: ["--user-account", "peer"] };
    const step = (messages?: Record<string, unknown>, capture?: Record<string, string>) => ({ server: "welink", tool: "welink_read", arguments: { ...query, ...(messages ? { messages } : {}) }, ...(capture ? { capture } : {}) });
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { byPrompt: [
      { promptIncludes: "READ_REPEAT_FIXTURE", plan: { steps: Array.from({ length: 6 }, () => step()), reply: "Repeated reads reused the evidence already shown; the preview range is incomplete." } },
      { promptIncludes: "READ_PAGED_FIXTURE", plan: { steps: [step(undefined, { ref: '"ref":"([^"]+)"', cursor: '"nextCursor":"([^"]+)"' }), step({ read: "{{ref}}" }), step({ read: "{{ref}}", offset: 2000 }), step({ cursor: "{{cursor}}" }, { cursor: '"nextCursor":"([^"]+)"' }), step({ cursor: "{{cursor}}" })], reply: "All 45 message previews are covered; one long message was read in full, other full texts were not expanded." } },
      { promptIncludes: "READ_LIMIT_FIXTURE", plan: { steps: Array.from({ length: 12 }, () => step({ repeat: true })), reply: "The reading allowance was reached. The remaining range is not read; no complete-history claim." } },
      { promptIncludes: "READ_INVALID_FIXTURE", plan: { steps: [step({ read: "not-a-ref" })], reply: "The reference cannot be used; repeat the original query and retain partial coverage." } },
    ] } }));
    const run = (text: string) => runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", text, "--wait", "turn", "--timeout", "60s"]);
    await run("READ_REPEAT_FIXTURE: Read the connected peer's message previews six times without repeating unchanged material.");
    expect(calls.some(args => args[1] === "query-history-message")).toBe(true);
    await run("READ_PAGED_FIXTURE: In this new question, page all message previews, and read the first long message in full.");
    await run("READ_LIMIT_FIXTURE: Explicitly repeat those previews, but stop returning material at this question's allowance and report uncovered history.");
    await run("READ_INVALID_FIXTURE: Try this invalid message reference and explain how to recover without claiming the content was read.");
    const rawTurns = readFileSync(join(fixture.info.dataDir, "room-plan.json.evidence.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    const turns = rawTurns.filter(turn => turn.botId === bot.id && turn.evidence.length > 0);
    Object.assign(report, { rawTurns, turns, fixture: fixture.info, calls });
    const outputs = (turn: typeof turns[number]) => turn.evidence.map((entry: { event: { ok: boolean; output: string } }) => { expect(entry.event.ok).toBe(true); return JSON.parse(entry.event.output); });
    expect(turns).toHaveLength(4);
    const repeated = outputs(turns[0]), paged = outputs(turns[1]), capped = outputs(turns[2]);
    expect(repeated[0].items).toHaveLength(20); expect(repeated.slice(1).every((page: { items: unknown[]; unchanged: unknown[] }) => page.items.length === 0 && page.unchanged.length === 20)).toBe(true);
    const first = repeated[0].items[0];
    expect(first).toMatchObject({ senderName: "小明", bodyKey: expect.stringMatching(/^wb_[a-f0-9]{32}$/) });
    const history = await request("GET", `/api/bots/${bot.id}?messages=100`);
    const row = history.bot.messages.find((m: { tool?: { output?: string } }) => m.tool?.output?.includes(first.bodyKey));
    expect(row?.turnId).toBeTruthy();
    const path = `/api/threads/${bot.threadId}/messages/${row.id}/welink-body?key=`;
    const start = await request("GET", path + first.bodyKey);
    const end = await request("GET", path + first.bodyKey + "&offset=" + start.nextOffset);
    expect(start.text + end.text).toBe(records.at(-1)!.content);
    expect(end.nextOffset).toBeNull();
    await request("GET", path + paged[0].items[0].bodyKey, undefined, 404);
    const earlier = (query: string, cursor: string) => path.replace("welink-body?key=", "welink-history?query=") + query + "&key=" + encodeURIComponent(cursor);
    const continued = await request("POST", earlier(repeated[0].queryId, repeated[0].nextCursor));
    expect(continued.queryId).toBe(repeated[0].queryId);
    await request("POST", earlier(repeated[0].queryId, repeated[0].startCursor), undefined, 404);
    const final = await request("POST", earlier(repeated[0].queryId, continued.nextCursor));
    expect(final.coverage.complete).toBe(true);
    expect(final.nextCursor).toBeNull();
    expect(BigInt(continued.items[0].id)).toBeLessThan(BigInt(repeated[0].items.at(-1).id));
    await request("POST", earlier(paged[0].queryId, paged[0].nextCursor), undefined, 404);
    await request("POST", earlier(repeated[0].queryId, paged[0].nextCursor), undefined, 404);
    const previews = [paged[0], paged[3], paged[4]];
    expect(new Set(previews.flatMap(page => page.items.map((item: { id: string }) => item.id))).size).toBe(45);
    expect(paged[4].coverage).toMatchObject({ mode: "previews", complete: true, read: 45 });
    expect(paged[1].text + paged[2].text).toBe(records.at(-1)!.content); expect(paged[2].nextOffset).toBeNull();
    expect(capped.some((page: { coverage: { reason: string } }) => page.coverage.reason === "reading-budget")).toBe(true);
    expect(capped.at(-1).coverage.complete).toBe(false);
    const invalid = turns[3].evidence[0].event;
    expect(invalid.ok).toBe(false);
    expect(JSON.parse(invalid.output)).toMatchObject({ error: { code: "invalid_reference", coverage: { complete: false }, instruction: expect.stringContaining("Use") } });
    expect(calls.filter(args => args[0] === "contact")).toEqual(Array.from({ length: 3 }, () => ["contact", "detail", "peer"]));
    expect(calls.filter(args => args[0] !== "auth" && args[0] !== "contact").every(args => args[1] === "query-history-message")).toBe(true);
    Object.assign(report, { passed: true, repeatedReads: repeated.length, uniquePreviews: 45, fullTextVerified: true, readingLimitObserved: true, invalidReferenceGuidance: true, nativeReadCalls: calls.filter(args => args[1] === "query-history-message").length, fixture: fixture.info, turns });
  } finally {
    const sdk = join(fixture.info.dataDir, "room-plan.json.evidence.jsonl");
    if (existsSync(sdk)) writeFileSync(join(evidence, "sdk.jsonl"), readFileSync(sdk));
    const model = join(fixture.info.dataDir, "fake-pi-requests.jsonl");
    if (existsSync(model)) writeFileSync(join(evidence, "model-requests.jsonl"), readFileSync(model));
    writeFileSync(join(evidence, "result.json"), JSON.stringify(report, null, 2));
    writeFileSync(join(evidence, "server.log"), readFileSync(fixture.info.logPath));
    await fixture.close(); office.closeAllConnections(); await new Promise<void>(done => office.close(() => done()));
  }
}, 180_000);
