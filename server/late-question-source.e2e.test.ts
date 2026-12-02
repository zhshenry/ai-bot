import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";

it("does not retarget a deleted room asker's late answer to the current speaker", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true });
  const api = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  };
  const cli = (...args: string[]) => runControlAiBot(args, { env: { AI_BOT_URL: fixture.info.url } }) as Promise<any>;
  console.log(`late-question source fixture: ${fixture.info.logPath}`);
  try {
    const original = (await cli("new-bot", "--name", "Original asker")).bot;
    const current = (await cli("new-bot", "--name", "Current speaker")).bot;
    const room = (await cli("new-channel", "--name", "Question source", "--members", `${original.id},${current.id}`)).channel;
    const threadId = room.activeTaskId;
    const messages = async () => (await api("GET", `/api/threads/${threadId}/messages`)).body.messages as any[];
    const speaker = async () => (await api("GET", "/api/bots?messages=0")).body.groups
      .find((group: any) => group.id === room.id)?.busyBotId;
    const working = async () => Boolean((await api("GET", "/api/bots?messages=0")).body.groups
      .find((group: any) => group.id === room.id)?.working);
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({
      [original.id]: { steps: [{ tool: "ask_user", arguments: { questions: [{ question: "Which file should I update?", options: [{ label: "README" }, { label: "Guide" }] }] } }], reply: "Question answered" },
      [current.id]: { gateFile: join(fixture.info.dataDir, "current-speaker-release"), reply: "Current speaker finished" },
    }));

    expect((await api("POST", `/api/groups/${room.id}/messages`, {
      text: "@Original asker: Ask a question", threadId,
    })).status).toBe(202);
    await expect.poll(speaker, { timeout: 15_000 }).toBe(original.id);
    const questionForOriginal = async () => (await messages()).find(message => message.card?.requestType === "question" && message.from?.botId === original.id);
    await expect.poll(questionForOriginal, { timeout: 10_000 }).toBeTruthy();
    const question = (await questionForOriginal())!;
    const requestId = question.card.requestId;
    expect(question.from.botId).toBe(original.id);
    expect((await api("POST", `/api/groups/${room.id}/interrupt`, {})).status).toBe(200);
    await expect.poll(working, { timeout: 5_000 }).toBe(false);
    expect((await messages()).find(message => message.id === question.id)?.card.answered).toBeUndefined();
    expect((await api("DELETE", `/api/bots/${original.id}`)).status).toBe(200);

    expect((await api("POST", `/api/groups/${room.id}/messages`, {
      text: "@Current speaker: Work while the earlier question is answered", threadId,
    })).status).toBe(202);
    await expect.poll(speaker, { timeout: 15_000 }).toBe(current.id);
    const answer = await api("POST", `/api/threads/${threadId}/respond`, {
      requestId, behavior: "answer", message: "README",
    });
    expect(answer).toMatchObject({
      status: 409, body: { error: "the bot that asked this question is no longer available" },
    });
    const unchanged = (await messages()).find(message => message.id === question.id);
    expect(unchanged?.from.botId).toBe(original.id);
    expect(unchanged?.card.answered).toBeUndefined();
    expect(unchanged?.card.answeredText).toBeUndefined();
    expect((await api("POST", `/api/groups/${room.id}/interrupt`, {})).status).toBe(200);
    await expect.poll(working, { timeout: 5_000 }).toBe(false);
    expect((await messages()).some(message => message.role === "user" && message.replyToId === question.id)).toBe(false);
  } finally {
    await fixture.close();
  }
}, 45_000);
