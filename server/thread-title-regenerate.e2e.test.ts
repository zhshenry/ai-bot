import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../scripts/control-ai-bot.ts";

let fixture: VerificationServer;
let base = "";
let title: string | null = "Login session expires";
let namingPrompt = "";

const api = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: base },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

const taskTitle = async (botId: string, threadId: string): Promise<string | undefined> => {
  const bot = (await api("GET", "/api/bots?messages=0")).body.bots.find((candidate: { id: string }) => candidate.id === botId);
  return bot?.tasks?.find((task: { threadId: string }) => task.threadId === threadId)?.title;
};

beforeAll(async () => {
  fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, {
    scripted: true, generateText: (prompt) => {
      if (!prompt.includes("Reply with only a short title")) return "[]";
      namingPrompt = prompt;
      if (title === null) throw new Error("Title service unavailable");
      return title;
    },
  });
  base = fixture.info.url;
}, 30_000);

afterAll(async () => { await fixture?.close(); });

describe("Regenerate title", { timeout: 60_000 }, () => {
  let botId = "";
  let threadId = "";

  it("names a renamed thread from its recent conversation, without tool output", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Login" })).body.bot;
    botId = bot.id;
    await api("POST", "/api/bots", { name: "Roster marker" });
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({
      [botId]: { steps: [{ tool: "list_bots", arguments: {} }], reply: "Session expiry confirmed." },
    }));
    const sent = await api("POST", `/api/bots/${botId}/messages`, { text: "every login hangs after the session expires" });
    expect(sent.status).toBe(202);
    threadId = sent.body.threadId;
    await expect.poll(async () => {
      const page = (await api("GET", `/api/threads/${threadId}/messages?limit=50`)).body;
      const current = (await api("GET", "/api/bots?messages=0")).body.bots.find((candidate: { id: string }) => candidate.id === botId);
      return !current?.busy && (page?.messages ?? []).some((message: { role: string; kind: string }) => message.role === "bot" && message.kind === "text");
    }, { timeout: 20_000, interval: 150 }).toBe(true);
    const page = (await api("GET", `/api/threads/${threadId}/messages?limit=50`)).body;
    expect(page.messages.some((row: { tool?: { output?: string } }) => row.tool?.output?.includes("Roster marker"))).toBe(true);

    expect((await api("PATCH", `/api/bots/${botId}/tasks/${threadId}`, { title: "My name for it" })).status).toBe(200);
    title = '"Session expiry login hang."\n';
    const regenerated = await api("POST", `/api/bots/${botId}/tasks/${threadId}/title`);
    expect(regenerated.status).toBe(200);
    expect(regenerated.body.task.title).toBe("Session expiry login hang");
    expect(await taskTitle(botId, threadId)).toBe("Session expiry login hang");

    expect(namingPrompt).toContain("Conversation:\n");
    expect(namingPrompt).toContain("User: every login hangs after the session expires\nBot: Session expiry confirmed.");
    expect(namingPrompt).not.toContain("Roster marker");
  });

  it("keeps the current title and says so when the one-shot fails or answers something unusable", async () => {
    title = null;
    const failed = await api("POST", `/api/bots/${botId}/tasks/${threadId}/title`);
    expect(failed.status).toBe(502);
    expect(failed.body.error).toMatch(/couldn't generate a title/);
    title = "This answer rambles on far too long to ever be a thread title";
    const unusable = await api("POST", `/api/bots/${botId}/tasks/${threadId}/title`);
    expect(unusable.status).toBe(502);
    expect(await taskTitle(botId, threadId)).toBe("Session expiry login hang");
  });

  it("refuses a thread with nothing to name it from, and an unknown one", async () => {
    const imported = await api("POST", "/api/bots", { id: "empty-import", threadId: "empty-chat", name: "Empty" });
    expect(imported.status).toBe(201);
    const fresh = imported.body.bot;
    expect(fresh.messages).toEqual([]);
    const empty = await api("POST", `/api/bots/${fresh.id}/tasks/${fresh.threadId}/title`);
    expect(empty.status).toBe(409);
    expect(empty.body.error).toMatch(/no messages/);
    expect((await api("POST", `/api/bots/${botId}/tasks/no-such-thread/title`)).status).toBe(404);
  });
});
