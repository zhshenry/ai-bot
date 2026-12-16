import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { BotExchangePage } from "../shared/bot-exchange.ts";
import type { Message } from "./store.ts";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { request } from "../scripts/mcp-server.ts";
import type { WireBot } from "../shared/wire.ts";

it("records actual Pi hand-offs in both timelines and reads full originals across repeated requests", async () => {
  const session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, undefined, { scripted: true });
  const control = (...args: string[]) => runControlAiBot([...args, "--url", session.info.url]);
  const api = <T>(path: string) => request(path, {}, session.info.url) as Promise<T>;
  type Created = { id: string; name: string; activeTaskId: string; color: WireBot["color"] };
  const create = async (name: string) => ((await control("new-bot", "--name", name, "--section", "Release")) as { bot: Created }).bot;
  const planPath = join(session.info.dataDir, "room-plan.json");
  try {
    const lead = await create("Ono");
    const peers = await Promise.all([create("Calendar"), create("Writer"), create("Tester")]);
    const original = `Release slots ${"10:00 and 15:00. ".repeat(200)}ORIGINAL END`;
    const plan = {
      [lead.id]: { steps: [{ arguments: { bot_ids: peers.map((bot) => bot.id), message: "Check the release readiness" } }], reply: "", resumeReply: "Release readiness confirmed" },
      [peers[0].id]: { reply: original },
      [peers[1].id]: { reply: "Release notes ready" },
      [peers[2].id]: { reply: "Regression passed" },
    };
    writeFileSync(planPath, JSON.stringify(plan));
    await control("send", "--bot", lead.id, "--task", lead.activeTaskId, "--text", "Check with all three Bots.");
    const source = async () => (await api<{ messages: Message[] }>(`/api/threads/${lead.activeTaskId}/messages?limit=100`)).messages;
    await expect.poll(async () => (await source()).filter((line) => line.botExchange?.source).length, { timeout: 45_000, interval: 100 }).toBe(6);
    const messages = await source();
    const delivered = messages.flatMap((line) => line.botExchange?.source ? [line.botExchange] : []);
    expect(new Set(delivered.map((line) => line.id)).size).toBe(6);
    const calendarPage = await api<BotExchangePage>(`/api/bots/${lead.id}/exchanges/${peers[0].id}`);
    expect(calendarPage.messages).toHaveLength(2);
    expect(calendarPage.messages.at(-1)?.text).toBe(original);
    const receiver = delivered.find((line) => line.to.botId === peers[0].id)!;
    const timeline = await api<{ rows: Message[] }>(`/api/bots/${peers[0].id}/work-exchanges`);
    expect(timeline.rows.map(row => row.botExchange?.id)).toEqual(delivered.filter(line => [line.to.botId, line.from.botId].includes(peers[0].id)).map(line => line.id));
    expect(JSON.stringify(timeline)).not.toContain("ORIGINAL END");
    expect((await api<{ rows: Message[] }>(`/api/bots/${lead.id}/work-exchanges`)).rows).toEqual([]);
    const targetRows = (await api<{ messages: Message[] }>(`/api/threads/${receiver.source!.threadId}/messages?limit=100`)).messages;
    expect(targetRows.filter((line) => line.botExchange?.source)).toHaveLength(2);
    expect(targetRows.find((line) => line.text === original)?.botExchange?.id).toBe(`${receiver.id.replace(/-request$/, "")}-result`);
    await expect.poll(async () => (await source()).some((line) => line.kind === "text" && line.text === "Release readiness confirmed"), { timeout: 30_000, interval: 100 }).toBe(true);
    plan[lead.id] = { steps: [{ arguments: { bot_ids: [peers[0].id], message: "Check tomorrow again" } }], reply: "", resumeReply: "Tomorrow confirmed" };
    writeFileSync(planPath, JSON.stringify(plan));
    await control("send", "--bot", lead.id, "--task", lead.activeTaskId, "--text", "Please check tomorrow too.");
    await expect.poll(async () => (await api<BotExchangePage>(`/api/bots/${lead.id}/exchanges/${peers[0].id}`)).messages.length, { timeout: 45_000, interval: 100 }).toBe(4);
    const history = await api<BotExchangePage>(`/api/bots/${lead.id}/exchanges/${peers[0].id}?around=${calendarPage.messages[0].id}`);
    expect(history.messages.map((line) => line.text)).toContain("@Calendar Check tomorrow again");
  } finally {
    await session.close();
  }
}, 120_000);

it("keeps a delegated Bot's question and its requester's answer in the same pair history", async () => {
  const session = await launchVerificationServer({ ...process.env }, undefined, undefined, undefined, undefined, { scripted: true });
  const control = (...args: string[]) => runControlAiBot([...args, "--url", session.info.url]);
  const api = <T>(path: string) => request(path, {}, session.info.url) as Promise<T>;
  type Created = { id: string; activeTaskId: string };
  const create = async (name: string) => ((await control("new-bot", "--name", name, "--section", "Release")) as { bot: Created }).bot;
  try {
    const lead = await create("Ono"), writer = await create("Writer");
    writeFileSync(join(session.info.dataDir, "room-plan.json"), JSON.stringify({
      [lead.id]: { script: [
        { key: "delegate", match: ["Start checked release"], steps: [{ arguments: { bot_ids: [writer.id], message: "Prepare checked release" } }], reply: "" },
        { key: "answer", match: ["question on assignment"], steps: [{ arguments: { bot_ids: [writer.id], message: "Use main." } }], reply: "" },
        { key: "summary", match: ["report on assignment"], reply: "Release is ready." },
      ] },
      [writer.id]: { script: [
        { key: "question", match: ["Prepare checked release"], reply: "NEEDS INPUT: Which release channel?" },
        { key: "finish", match: ['@Ono answered: "Use main."'], reply: "Prepared for main." },
      ] },
    }));
    await control("send", "--bot", lead.id, "--task", lead.activeTaskId, "--text", "Start checked release");
    const source = async () => (await api<{ messages: Message[] }>(`/api/threads/${lead.activeTaskId}/messages?limit=100`)).messages;
    await expect.poll(async () => (await source()).some((line) => line.text === "Release is ready."), { timeout: 45_000, interval: 100 }).toBe(true);
    const page = await api<BotExchangePage>(`/api/bots/${lead.id}/exchanges/${writer.id}`);
    expect(page.messages.map((line) => line.text)).toEqual(["@Writer Prepare checked release", "Which release channel?", "Use main.", "Prepared for main."]);
    expect(new Set(page.messages.map((line) => line.id)).size).toBe(4);
    const work = page.messages[0].threadId;
    const card = (await api<{ messages: Message[] }>(`/api/threads/${work}/messages?limit=100`)).messages.find((line) => line.card?.requestId?.startsWith("needs-input-"));
    expect(card?.card).toMatchObject({ answeredText: "Use main.", answeredBy: { kind: "bot", name: "Ono" } });
    expect(card?.botExchange).toBeUndefined();
  } finally {
    await session.close();
  }
}, 90_000);
