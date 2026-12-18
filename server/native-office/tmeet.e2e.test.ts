import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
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
