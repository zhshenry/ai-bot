import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

it("protects the continuous Bot chat and preserves room fork history and attachments after source deletion", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const dump = join(fixture.info.dataDir, "pi-prompts.jsonl");
  const { url } = fixture.info;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(url + path, {
      method,
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() as any };
  };
  const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=200`)).body.messages as Array<{ id: string; role: string; kind: string; text?: string }>;

  try {
    const bot = (await runControlAiBot(["new-bot", "--name", "Fork Tester", "--url", url]) as any).bot;
    const sourceThreadId = bot.activeTaskId as string;
    const botForkPath = `/api/bots/${bot.id}/tasks/${sourceThreadId}/forks`;
    const opened = await api("POST", `/api/bots/${bot.id}/tasks`, { select: false });
    expect(opened).toMatchObject({ status: 200, body: { task: { threadId: sourceThreadId } } });
    expect((await api("POST", botForkPath, { latest: true })).status).toBe(410);
    expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "Plan the release", threadId: sourceThreadId })).status).toBe(202);
    await expect.poll(async () => (await messages(sourceThreadId)).some(message => message.role === "bot" && message.text === "Fixture task completed."), { timeout: 20_000 }).toBe(true);
    await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.bots.find((candidate: { id: string }) => candidate.id === bot.id)?.busy, { timeout: 20_000 }).toBe(false);
    const transcript = await messages(sourceThreadId);
    const anchor = transcript.find(message => message.role === "user" && message.text === "Plan the release")!;
    const notices = async () => (await api("GET", "/api/notifications")).body.notifications.map((entry: { id: string }) => entry.id);
    const originalNotices = await notices();
    for (const body of [{ messageId: anchor.id }, { latest: true, branchLeafId: anchor.id }, { messageId: "missing" }]) {
      expect((await api("POST", botForkPath, body)).status).toBe(410);
    }
    expect((await api("DELETE", `/api/bots/${bot.id}/tasks/${sourceThreadId}`)).status).toBe(409);
    expect((await messages(sourceThreadId)).map(message => message.id)).toEqual(transcript.map(message => message.id));
    expect(await notices()).toEqual(originalNotices);

    const room = (await runControlAiBot(["new-channel", "--name", "Fork Room", "--members", bot.id, "--url", url]) as any).channel;
    const roomThreadId = room.activeTaskId as string;
    const roomForkPath = `/api/groups/${room.id}/tasks/${roomThreadId}/forks`;
    expect(await api("POST", roomForkPath, { latest: true })).toMatchObject({ status: 404, body: { errorKey: "serverError.forkNoText" } });
    for (const invalid of [{}, { latest: false }, { latest: true, messageId: "ambiguous" }]) expect((await api("POST", roomForkPath, invalid)).status).toBe(400);
    const upload = await fetch(url + "/api/attachments", { method: "POST", headers: { "content-type": "image/png" }, body: PNG });
    expect(upload.status).toBe(201);
    const { path: imagePath } = await upload.json() as { path: string };
    const question = `Room question\n<attached-image path="${imagePath}" name="dot.png" />`;
    expect((await api("POST", `/api/groups/${room.id}/messages`, { text: question, threadId: roomThreadId })).status).toBe(202);
    await expect.poll(async () => (await messages(roomThreadId)).some((message) => message.role === "bot" && message.kind === "text"), { timeout: 20_000 }).toBe(true);
    await expect.poll(async () => (await api("GET", "/api/bots?messages=0")).body.groups.find((candidate: { id: string }) => candidate.id === room.id)?.working, { timeout: 20_000 }).toBe(false);
    const roomAnchor = (await messages(roomThreadId)).find((message) => message.role === "user" && message.text === question)!;
    const roomFork = await api("POST", roomForkPath, { messageId: roomAnchor.id });
    expect(roomFork.status, JSON.stringify(roomFork.body)).toBe(201);
    expect(roomFork.body.task.unread ?? false).toBe(false);
    const forkId = roomFork.body.task.threadId as string;
    expect((await api("GET", `/api/search?q=Room%20question&threadId=${forkId}`)).body.hits.some((hit: { messageId: string }) => hit.messageId === roomAnchor.id)).toBe(true);
    expect(roomFork.body.task.origin).toEqual({ threadId: roomThreadId, messageId: roomAnchor.id });
    const roomLatest = (await messages(roomThreadId)).findLast((message) => message.role === "bot" && message.kind === "text")!;
    expect(await api("POST", roomForkPath, { latest: true })).toMatchObject({
      status: 201, body: { task: { origin: { threadId: roomThreadId, messageId: roomLatest.id } } },
    });
    expect((await api("POST", `/api/groups/${room.id}/read`)).status).toBe(200);
    expect((await api("POST", `/api/groups/${room.id}/read`, { threadId: roomFork.body.task.threadId })).status).toBe(200);
    expect((await api("DELETE", `/api/groups/${room.id}/tasks/${roomThreadId}`)).status).toBe(200);
    expect((await messages(forkId)).some(message => message.id === roomAnchor.id)).toBe(true);
    const inherited = await fetch(url + `/api/threads/${forkId}/messages/${roomAnchor.id}/file`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: imagePath }),
    });
    expect(inherited.status).toBe(200);
    expect(Buffer.from(await inherited.arrayBuffer())).toEqual(PNG);
    expect((await api("POST", `/api/groups/${room.id}/messages`, { text: "Continue the room fork", threadId: roomFork.body.task.threadId })).status).toBe(202);
    await expect.poll(async () => (await messages(roomFork.body.task.threadId)).some((message) => message.role === "bot" && message.kind === "text"), { timeout: 20_000 }).toBe(true);
    const roomState = async () => (await api("GET", "/api/bots?messages=0")).body.groups.find((candidate: { id: string }) => candidate.id === room.id) as
      { unread: boolean; tasks: Array<{ threadId: string; unread?: boolean }> };
    await expect.poll(async () => (await roomState()).tasks.find((task) => task.threadId === roomFork.body.task.threadId)?.unread, { timeout: 20_000 }).toBe(true);
    expect((await api("POST", `/api/groups/${room.id}/read`, { threadId: roomThreadId })).status).toBe(404);
    expect((await roomState()).unread).toBe(true);
    expect((await api("POST", `/api/groups/${room.id}/tasks/${roomFork.body.task.threadId}?messages=0`)).status).toBe(200);
    expect((await roomState()).unread).toBe(false);
    const roomPrompt = readFileSync(dump, "utf8").trim().split("\n").at(-1)!;
    expect(roomPrompt).toContain("Room question");
    expect(roomPrompt).toContain("Continue the room fork");
  } finally {
    await fixture.close();
  }
}, 90_000);
