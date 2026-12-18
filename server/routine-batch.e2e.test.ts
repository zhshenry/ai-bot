import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { startFakePeerCheckin } from "./testing/fake-peer-checkin.ts";

test.each(["allow", "deny"])("one review holds a Pi turn and its ordinary change until the account decision %s", async behavior => {
  const id = "qoder-cn-desktop";
  const provider = await startFakePeerCheckin(id);
  provider.state.now = Date.now();
  const fixture = await launchVerificationServer({ AI_BOT_TEST_DESKTOP_CHECKIN: "1", AI_BOT_TEST_QODER_CHECKIN_ORIGIN: provider.origin }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  try {
    const endpoint = "/api/desktop-peers/" + id;
    await request("POST", endpoint + "/checkin/login", { id: randomUUID() });
    await expect.poll(async () => (await request("GET", endpoint)).checkin?.connected).toBe(true);
    const { bot } = await request("POST", "/api/bots", { name: "Routine fixture", settings: { approvalMode: "ask" } }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { mcpServers: [id] });
    const schedule = { type: "daily", time: "10:30" };
    const plan = join(fixture.info.dataDir, "room-plan.json");
    const reply = "Review finished.";
    writeFileSync(plan, JSON.stringify({ [bot.id]: { steps: [{ tool: "trigger", arguments: { action: "batch", items: [
      { action: "create", when: "schedule", name: "Daily brief", instructions: "Summarize news", schedule },
      { action: "create", when: "schedule", name: "Qoder CN", instructions: "Check in once", schedule, app_action: { kind: "bot-checkin", connectionId: id } },
    ] } }], reply } }));
    await request("POST", `/api/bots/${bot.id}/messages`, { text: "Arrange those two routines for the time we discussed." }, 202);
    const root = `/api/threads/${bot.threadId}`;
    const messages = async () => (await request("GET", root + "/messages")).messages as { kind: string; text?: string; card?: { requestId: string; routineRequest?: { batch?: unknown[] } } }[];
    const cards = async () => (await messages()).filter(m => m.card?.routineRequest?.batch);
    await expect.poll(async () => (await cards()).length, { timeout: 20_000 }).toBe(1);
    const card = (await cards())[0].card!;
    expect(card.routineRequest?.batch).toHaveLength(2);
    await new Promise(resolve => setTimeout(resolve, 1200));
    expect((await messages()).some(m => m.text?.includes(reply))).toBe(false);
    expect((await request("GET", "/api/routines")).routines).toHaveLength(0);
    await request("POST", root + "/respond", { requestId: card.requestId, behavior });
    await expect.poll(async () => (await messages()).filter(m => m.kind === "text" && m.text === reply).length, { timeout: 15_000 }).toBe(1);
    expect((await request("GET", "/api/routines")).routines).toHaveLength(behavior === "allow" ? 2 : 0);
    if (behavior === "allow") {
      const tasks = (await request("GET", "/api/routines")).routines;
      const ordinary = tasks.find((task: { name: string }) => task.name === "Daily brief");
      expect((await request("GET", "/api/routines/" + ordinary.id + "/authorization")).authorized).toBe(true);
    }
    expect(await cards()).toHaveLength(1);
  } finally {
    await fixture.close();
    await provider.close();
  }
}, 90_000);

