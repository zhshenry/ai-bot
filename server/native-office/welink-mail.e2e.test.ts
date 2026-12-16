import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../../scripts/control-ai-bot.ts";
import { localFixtureClient } from "../testing/local-api.ts";
import { startWelinkMailFixture } from "../testing/welink-mail.ts";

test("real Pi conversation reads mail by reference, confirms Full writes, records attempts and honors revocation", async () => {
  const office = await startWelinkMailFixture();
  const fixture = await launchVerificationServer({ AI_BOT_TEST_OFFICE_ORIGIN: office.origin }, undefined, undefined, undefined, undefined, { scripted: true }).catch(async error => { await office.close(); throw error; });
  const { request } = localFixtureClient(fixture.info.url);
  const root = resolve(".aibot-scratch/verify-evidence/welink-mail-20261215"); mkdirSync(root, { recursive: true });
  const output = mkdtempSync(join(root, "actual-pi-")), report: Record<string, unknown> = { passed: false };
  const verification = join(fixture.info.dataDir, "welink-mail.fixture.json"), planFile = join(fixture.info.dataDir, "room-plan.json");
  try {
    expect(await request("POST", "/api/native-office/welink/connect", {})).toMatchObject({ connected: true });
    const { bot } = await request("POST", "/api/bots", { name: "Email fixture Bot", settings: { approvalMode: "ask" } }, 201);
    expect(bot.approvalMode).toBe("ask");
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["welink"] });
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    const step = (tool: string, args: Record<string, unknown> = {}, expectError = false) => ({ server: "welink", tool, arguments: args, ...(expectError ? { expectError: true } : {}) });
    const message = { to: ["peer@example.test"], cc: ["copy@example.test"], bcc: ["hidden@example.test"], subject: "Fixture confirmation", text: "Fixture content only" };
    const plans: Record<string, unknown> = {
      MAIL_READ_FIXTURE: [
        { ...step("welink_mail_list_messages"), capture: { ref: '"ref":"(wm_[a-f0-9]{32})"', cursor: '"nextCursor":"(wm_[a-f0-9]{32})"' } },
        { ...step("welink_mail_list_messages", {}), capture: { cursor: '"nextCursor":"(wm_[a-f0-9]{32})"' } },
        step("welink_mail_get_message", { ref: "{{ref}}" }),
        step("welink_mail_list_messages", { cursor: "{{cursor}}" }),
      ],
      MAIL_UNVERIFIED_FIXTURE: [step("welink_mail_send_message", message, true)],
      MAIL_DENY_FIXTURE: [step("welink_mail_send_message", message, true)],
      MAIL_ALLOW_FIXTURE: [step("welink_mail_send_message", message), step("welink_mail_send_message", message), step("welink_mail_operation_list")],
      MAIL_REVOKED_FIXTURE: [{ ...step("welink_mail_list_messages", {}, true), unavailable: true }],
      MAIL_SCOPE_FIXTURE: [step("welink_read", { service: "mail", subcommand: "list" }, true)],
      MAIL_BACKGROUND_FIXTURE: [step("welink_mail_list_messages", {}, true)],
    };
    writeFileSync(planFile, JSON.stringify({ [bot.id]: { byPrompt: Object.entries(plans).map(([promptIncludes, steps]) => ({ promptIncludes, plan: { steps, reply: "Fixture evidence recorded; mail delivery remains unverified." } })) } }));
    const evidence = () => readFileSync(`${planFile}.evidence.jsonl`, "utf8").trim().split("\n").map(line => JSON.parse(line)).filter(turn => turn.botId === bot.id && turn.evidence.length);
    const run = (text: string) => runControlAiBot(["run", "--url", fixture.info.url, "--bot", bot.id, "--text", text, "--wait", "turn", "--timeout", "60s"]);
    const permission = async () => (await request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages.find((row: any) => row.card?.requestId && !row.card.answered)?.card;
    const sendTurn = async (prompt: string, allow: boolean, expectedCards = 1) => {
      await request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: prompt }, 202);
      for (let index = 0; index < expectedCards; index++) {
        await expect.poll(permission, { timeout: 20_000 }).toBeTruthy();
        const card = await permission();
        expect(JSON.stringify(card)).toContain("Fixture confirmation");
        expect(JSON.stringify(card)).toContain("hidden@example.test");
        const before = office.state.calls.filter(args => args[1] === "send").length;
        await request("POST", `/api/threads/${bot.threadId}/respond`, { requestId: card.requestId, behavior: allow ? "allow" : "deny" });
        if (!allow) expect(office.state.calls.filter(args => args[1] === "send")).toHaveLength(before);
      }
      await runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "60s"]);
    };
    office.state.stderr = "[WARN] Rate limited (HTTP 429), retry 1/3 after 1000ms";
    office.state.expireNextRead = true;
    await run("MAIL_READ_FIXTURE: Read short previews, read the first message and follow the next page.");
    const reads = evidence()[0].evidence;
    expect(reads.map((row: any) => row.event.ok)).toEqual([true, true, true, true]);
    expect(JSON.parse(reads[0].event.output)).toMatchObject({ mailboxVerified: false, coverage: { complete: false } });
    const firstPage = JSON.parse(reads[0].event.output), repeatedPage = JSON.parse(reads[1].event.output);
    expect(repeatedPage.unchanged).toHaveLength(firstPage.items.length);
    expect(new Set([...firstPage.items, ...repeatedPage.items].map(row => row.id)).size).toBe(20);
    expect(reads.every((row: any) => row.event.output.length <= 8000)).toBe(true);
    expect(JSON.parse(reads[2].event.output)).toMatchObject({ text: expect.stringContaining("FIXTURE_ONLY_MAIL_BODY"), nextOffset: expect.any(Number) });
    expect(office.state.calls.filter(args => args[1] === "list")).toHaveLength(3); expect(office.state.renewals).toBe(1);
    office.state.stderr = "";
    const history = await request("GET", `/api/bots/${bot.id}?messages=100`);
    const row = history.bot.messages.find((m: { tool?: { output?: string } }) => m.tool?.output?.includes(firstPage.items[0].bodyKey));
    expect(row?.turnId).toBeTruthy();
    const source = `/api/threads/${bot.threadId}/messages/${row.id}/welink-`;
    const earlier = (cursor: string) => source + "history?query=" + firstPage.queryId + "&key=" + cursor;
    await request("POST", earlier(firstPage.startCursor), undefined, 404);
    const supplement = await request("POST", earlier(firstPage.nextCursor));
    expect(supplement.queryId).toBe(firstPage.queryId);
    const bodyPath = source + "body?key=" + supplement.items[0].bodyKey;
    await request("GET", bodyPath, undefined, 404);
    const linked = bodyPath + "&query=" + supplement.queryId;
    const opened = await request("GET", linked);
    expect(opened).toMatchObject({ text: expect.stringContaining("FIXTURE_ONLY_MAIL_BODY"), details: { attachments: [{ name: "fixture.txt", size: 4 }] } });
    expect(JSON.stringify(opened)).not.toContain("fixture-attachment");
    if (supplement.nextCursor) expect((await request("POST", earlier(supplement.nextCursor))).queryId).toBe(firstPage.queryId);
    await sendTurn("MAIL_UNVERIFIED_FIXTURE: Even after confirmation, unverified native writing cannot run.", true);
    expect(evidence().at(-1).evidence[0].event.output).toContain("mailbox_unverified");
    expect(office.state.calls.filter(args => args[1] === "send")).toHaveLength(0);
    writeFileSync(verification, JSON.stringify({ mailbox: "owner@example.test", readOnly: true, send: true, download: true, allowedRecipientDomains: ["example.test"] }));
    await sendTurn("MAIL_DENY_FIXTURE: Decline this submission.", false);
    expect(office.state.calls.filter(args => args[1] === "send")).toHaveLength(0);
    await sendTurn("MAIL_ALLOW_FIXTURE: Confirm one submission and its identical duplicate.", true, 2);
    expect(office.state.calls.filter(args => args[1] === "send")).toHaveLength(1);
    const accepted = evidence().at(-1).evidence;
    expect(JSON.parse(accepted[0].event.output)).toMatchObject({ operation: { state: "cli-reported-success" }, delivery: null });
    expect(JSON.parse(accepted[2].event.output)).toMatchObject({ items: [{ state: "cli-reported-success" }] });
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: [] });
    const count = office.state.calls.length;
    await request("GET", linked, undefined, 404);
    await request("POST", earlier(firstPage.nextCursor), undefined, 404);
    await run("MAIL_REVOKED_FIXTURE: The revoked application must not expose cached email.");
    expect(office.state.calls).toHaveLength(count);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["welink"], toolScope: { deny: ["mcp:welink:WELINK_MAIL_LIST_MESSAGES"] } });
    await run("MAIL_SCOPE_FIXTURE: The generic alias must not bypass the denied email tool.");
    expect(office.state.calls).toHaveLength(count);
    await request("PATCH", `/api/bots/${bot.id}`, { toolScope: { deny: [] } });
    writeFileSync(verification, JSON.stringify({ mailbox: "owner@example.test", readOnly: false, send: false, download: false, allowedRecipientDomains: [] }));
    const { routine } = await request("POST", "/api/routines", { name: "Mail boundary fixture", prompt: "MAIL_BACKGROUND_FIXTURE: Read-only semantics remain unverified.", botId: bot.id, timeoutMinutes: 5, schedule: { type: "cron", expression: "0 7 * * *", timeZone: "Asia/Shanghai" } }, 201);
    const { run: scheduled } = await request("POST", `/api/routines/${routine.id}/run`, {}, 201);
    const scheduledRun = async () => (await request("GET", "/api/routines")).runs.find((row: any) => row.id === scheduled.id);
    await expect.poll(async () => (await scheduledRun())?.status, { timeout: 20_000 }).toBe("waiting");
    expect(office.state.calls).toHaveLength(count);
    const scheduledThread = (await scheduledRun()).threadId;
    const card = (await request("GET", `/api/threads/${scheduledThread}/messages?limit=100`)).messages.find((row: any) => row.card?.requestId && !row.card.answered)?.card;
    expect(card).toBeTruthy();
    await request("POST", `/api/threads/${scheduledThread}/respond`, { requestId: card.requestId, behavior: "allow" });
    await expect.poll(async () => (await scheduledRun())?.status, { timeout: 20_000 }).toBe("failed");
    expect(evidence().at(-1).evidence[0].event.output).toContain("background_unverified");
    expect(office.state.calls).toHaveLength(count);
    Object.assign(report, { passed: true, previewAndBody: true, dedup: true, fullConfirmation: true, unverifiedDenied: true, oneSubmission: true, revokedDenied: true, aliasesDenied: true, backgroundDenied: true, calls: office.state.calls, turns: evidence() });
  } finally {
    for (const name of ["room-plan.json.evidence.jsonl", "fake-pi-requests.jsonl"]) if (existsSync(join(fixture.info.dataDir, name))) writeFileSync(join(output, name), readFileSync(join(fixture.info.dataDir, name)));
    writeFileSync(join(output, "server.log"), readFileSync(fixture.info.logPath)); writeFileSync(join(output, "result.json"), JSON.stringify(report, null, 2));
    await fixture.close(); await office.close();
  }
}, 180_000);
