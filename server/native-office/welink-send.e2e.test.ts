import { createServer } from "node:http";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../../scripts/control-ai-bot.ts";
import { localFixtureClient } from "../testing/local-api.ts";

test("Full still asks once per WeLink IM and the original card only checks its own history", async () => {
  const calls: string[][] = [];
  const office = createServer(async (req, res) => {
    let raw = ""; for await (const chunk of req) raw += chunk;
    const { args } = JSON.parse(raw);
    if (args[0] === "auth") return res.end("UID: owner\nUser Token: valid (expires in 1h)");
    calls.push(args);
    if (args[1] === "query-history-message") return res.end(JSON.stringify({ chatInfo: [
      { sender: "owner", content: "Fixture message", serverSendTime: Date.now(), msgId: "123" },
    ] }));
    if (args[1] === "send-to-user") return res.end('{"resultCode":0,"raw":"DO_NOT_STORE"}');
    res.end("no receipt");
  });
  await new Promise<void>(done => office.listen(0, "127.0.0.1", done));
  const origin = `http://127.0.0.1:${(office.address() as { port: number }).port}`;
  const fixture = await launchVerificationServer({ AI_BOT_TEST_OFFICE_ORIGIN: origin }, undefined, undefined, undefined, undefined, { scripted: true }).catch(error => { office.close(); throw error; });
  const { request } = localFixtureClient(fixture.info.url);
  try {
    await request("POST", "/api/native-office/welink/connect", {});
    const { bot } = await request("POST", "/api/bots", { name: "WeLink IM fixture" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: ["welink"] });
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    const path = `/api/threads/${bot.threadId}`;
    const rows = async () => (await request("GET", path + "/messages?limit=100")).messages;
    const cases = ["USER", "GROUP", "DENY"];
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { byPrompt: cases.map(key => ({
      promptIncludes: "IM_FIXTURE_" + key, plan: { steps: [{ server: "welink", tool: "welink_write", expectError: key !== "USER", arguments: {
        service: "im", subcommand: key === "GROUP" ? "send-to-group" : "send-to-user",
        args: [...(key === "GROUP" ? ["--group-id", "12001"] : ["--receiver", "peer"]), "--text", "Fixture message"],
      } }], reply: "End of fixture." },
    })) } }));
    for (const key of cases) {
      const before = calls.length;
      await request("POST", `/api/bots/${bot.id}/messages`, { threadId: bot.threadId, text: "IM_FIXTURE_" + key }, 202);
      const pending = async () => (await rows()).find((row: any) => row.card?.requestId && !row.card.answered);
      await expect.poll(pending, { timeout: 20_000 }).toBeTruthy();
      const row = await pending();
      expect(row.card.requestId).toMatch(/^wim-/);
      expect(row.card.subtitle).toContain("Fixture message");
      expect(calls).toHaveLength(before);
      const url = path + "/messages/" + row.id + "/welink-send";
      await request("POST", url, {}, 404);
      await request("POST", path + "/respond", { requestId: row.card.requestId, behavior: key === "DENY" ? "deny" : "allow" });
      await runControlAiBot(["wait", "--url", fixture.info.url, "--bot", bot.id, "--task", bot.threadId, "--timeout", "60s"]);
      expect(calls).toHaveLength(before + (key === "DENY" ? 0 : 1));
      if (key === "DENY") { await request("GET", url, undefined, 404); continue; }
      expect(JSON.stringify(await rows())).not.toContain("DO_NOT_STORE");
      expect(row.turnId).toBeTruthy();
      expect(await request("GET", url)).toMatchObject({ state: key === "GROUP" ? "unknown" : "cli_reported_success", account: "owner" });
      if (key === "GROUP") {
        expect(await request("POST", url, { recipient: "another" })).toMatchObject({ state: "unknown", observation: "matched" });
        expect(calls.at(-1)).toEqual(["im", "query-history-message", "--group-id", "12001", "--query-count", "50"]);
        expect(await request("GET", url)).toMatchObject({ observation: "matched" });
      }
    }
    expect(calls).toHaveLength(3);
  } finally { await fixture.close(); office.closeAllConnections(); await new Promise<void>(done => office.close(() => done())); }
}, 150_000);
