import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../../scripts/control-ai-bot.ts";
import { localFixtureClient } from "../testing/local-api.ts";

test("any Bot can ask, but each contact read needs a new human decision even at Full", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  const { dataDir } = fixture.info;
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Contact fixture" }, 201);
    await request("PATCH", "/api/bots/" + bot.id + "/tasks/" + bot.threadId, { approvalMode: "full", acknowledgeLocalAuto: true });
    const email = "only-approved@example.org", phone = "15500000001";
    const fields = { name: "Fixture Alice", address: "12 Fictional Street", address2: "", city: "", region: "", country: "CN", postalCode: "",
      label: "Work", hint: "For meeting bookings", emails: [email], phones: [phone] };
    const { id } = await request("POST", "/api/vault/contacts", fields, 201);
    const { bot: other } = await request("POST", "/api/bots", { name: "Second fixture" }, 201);
    const action = { tool: "request_contact_info", arguments: { contact: "1", fields: ["emails"], purpose: "Meeting registration" } };
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { turns: [
      { steps: [action, { ...action, expectError: true }], reply: "Complete" },
    ] }, [other.id]: { turns: [
      { steps: [{ ...action, expectError: true }], reply: "Not available" },
    ] } }));
    let threadId = bot.threadId;
    const start = (botId: string) => request("POST", "/api/bots/" + botId + "/messages", { threadId, text: "Use my work email for meeting registration" }, 202);
    const messages = async () => (await request("GET", "/api/threads/" + threadId + "/messages?limit=100")).messages;
    const pending = async () => (await messages()).find((row: any) => row.card?.requestId && !row.card.answered)?.card;
    const answer = async (behavior: string) => {
      await expect.poll(async () => (await pending())?.subtitle, { timeout: 30_000 }).toContain("Meeting registration");
      const card = await pending();
      expect(card.allowSession).toBeFalsy();
      expect(card.allowKey).toBeFalsy();
      expect(card.heldCode).toBeUndefined();
      expect(JSON.stringify(card)).not.toContain(email);
      await request("POST", "/api/threads/" + threadId + "/respond", { requestId: card.requestId, behavior, always: true });
      return card.requestId;
    };
    const wait = async (botId: string) => runControlAiBot(["wait", "--url", fixture.info.url, "--bot", botId, "--task", threadId, "--timeout", "40s"]);
    await start(bot.id);
    const first = await answer("allow");
    expect(await answer("deny")).not.toBe(first);
    await wait(bot.id);
    expect(JSON.stringify(await messages())).not.toContain(email);
    threadId = other.threadId;
    await start(other.id);
    await expect.poll(async () => (await pending())?.subtitle, { timeout: 30_000 }).toContain("Meeting registration");
    const { contact } = await request("GET", "/api/vault/contacts/" + id);
    await request("PUT", "/api/vault/contacts/" + id, { ...fields, label: "Updated", revision: contact.revision });
    await answer("allow");
    await wait(other.id);
    const results = readFileSync(join(dataDir, "room-plan.json.evidence.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line))
      .filter(turn => turn.botId === bot.id || turn.botId === other.id).flatMap(turn => turn.evidence);
    expect(results.map(result => result.event.ok)).toEqual([true, false, false]);
    expect(JSON.stringify(results[0].message)).toContain(email);
    expect(JSON.stringify(results)).not.toContain(phone);
    expect(JSON.stringify(results.slice(1))).not.toContain(email);
    expect(JSON.stringify(await messages())).not.toContain(email);
    const sessions = join(dataDir, "pi-agent-sessions");
    for (const file of readdirSync(sessions).filter(file => file.endsWith(".json"))) expect(readFileSync(join(sessions, file), "utf8")).not.toContain(email);
  } finally { await fixture.close(); }
}, 150_000);
