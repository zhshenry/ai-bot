import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";

it("keeps a question nobody answered on Today after its turn ends, and a late answer wakes the bot and clears it", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true });
  const api = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const response = await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() };
  };
  const cli = (...args: string[]) => runControlAiBot(args, { env: { AI_BOT_URL: fixture.info.url } }) as Promise<any>;
  try {
    const bot = (await cli("new-bot", "--name", "Asker")).bot;
    const threadId = bot.activeTaskId;
    const messages = async () => (await api("GET", `/api/threads/${threadId}/messages`)).body.messages as any[];
    const busy = async () => Boolean((await api("GET", "/api/bots?messages=0")).body.bots.find((entry: any) => entry.id === bot.id)?.busy);
    const questions = async () => (await api("GET", `/api/today?since=${Date.now() - 60_000}`)).body.needsYou.filter((item: any) => item.kind === "question");
    const planPath = join(fixture.info.dataDir, "room-plan.json");
    writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps: [{ tool: "ask_user", arguments: { questions: [{ question: "Which file should I update?", options: [{ label: "README" }, { label: "Guide" }] }] } }], reply: "Question answered" } }));
    expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Ask me which file to update" })).status).toBe(202);
    const questionRow = async () => (await messages()).find(message => message.card?.requestType === "question");
    await expect.poll(questionRow, { timeout: 10_000 }).toBeTruthy();
    const question = (await questionRow())!;
    const requestId = question.card.requestId;
    expect((await api("POST", `/api/bots/${bot.id}/interrupt`, {})).status).toBe(200);
    await expect.poll(busy, { timeout: 10_000 }).toBe(false);
    expect((await messages()).find(message => message.id === question.id)?.card.answered).toBeUndefined();
    expect(await questions()).toEqual([expect.objectContaining({ id: question.id, threadId, botId: bot.id, text: "Which file should I update?" })]);
    writeFileSync(planPath, JSON.stringify({ [bot.id]: { reply: "README selected." } }));
    const answer = await api("POST", `/api/threads/${threadId}/respond`, { requestId, behavior: "answer", message: "README" });
    expect(answer).toMatchObject({ status: 200, body: { ok: true, outcome: "answered", late: true } });
    await expect.poll(async () => (await messages()).some(message => message.role === "bot" && message.text === "README selected."), { timeout: 15_000 }).toBe(true);
    const after = await messages();
    expect(after).toContainEqual(expect.objectContaining({ role: "user", kind: "text", text: "README", replyToId: question.id }));
    expect(after.find(message => message.id === question.id)?.card).toMatchObject({ answered: "answer", answeredText: "README" });
    expect(await questions()).toEqual([]);
  } finally { await fixture.close(); }
}, 60_000);
