import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it.each(["answer", "stop"])("fences a live Pi room question and permits task changes after %s and restart", async outcome => {
  const server = await launchRestartableServer({ scripted: true });
  const { request, raw } = localFixtureClient(server.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Room question holder" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "ask" });
    const { group: room } = await request("POST", "/api/groups", { name: "Question room", memberIds: [bot.id],
      setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } } }, 201);
    const { task: spare } = await request("POST", `/api/groups/${room.id}/tasks`, { title: "Other task" }, 201);
    await request("POST", `/api/groups/${room.id}/tasks/${room.threadId}`, {});
    writeFileSync(server.planPath, JSON.stringify({ [bot.id]: {
      steps: [{ tool: "ask_user", arguments: { questions: [{ question: "Which file?", options: [{ label: "README" }, { label: "Guide" }] }] } }],
      reply: "Question resolved.",
    } }));
    await request("POST", `/api/groups/${room.id}/messages`, { threadId: room.threadId, text: "Ask which file to read." }, 202);
    const rows = async () => (await request("GET", `/api/threads/${room.threadId}/messages`)).messages as any[];
    const question = async () => (await rows()).find(row => row.card?.subtitle === "Which file?")?.card;
    const state = async () => (await request("GET", "/api/bots?messages=0")).groups.find((row: any) => row.id === room.id);
    await expect.poll(question, { timeout: 15_000 }).toMatchObject({ requestType: "question" });
    const { requestId } = await question();
    expect((await state()).working).toBe(true);
    const fenced: Array<[string, string, object?]> = [
      ["PATCH", `/api/groups/${room.id}/tasks/${room.threadId}`, { title: "Renamed live task" }],
      ["DELETE", `/api/groups/${room.id}/tasks/${room.threadId}`],
      ["PATCH", `/api/groups/${room.id}`, { bulletin: "Revised brief" }],
      ["PATCH", `/api/groups/${room.id}`, { memberIds: [bot.id] }],
    ];
    for (const [method, path, body] of fenced) await request(method, path, body, 409);
    const { task: beside } = await request("POST", `/api/groups/${room.id}/tasks`, { title: "Beside the live question" }, 201);
    await request("PATCH", `/api/groups/${room.id}/tasks/${spare.threadId}`, { title: "Renamed spare task" });
    await request("DELETE", `/api/groups/${room.id}/tasks/${beside.threadId}`);
    if (outcome === "answer") await request("POST", `/api/threads/${room.threadId}/respond`, { requestId, behavior: "answer", message: "README" });
    else await request("POST", `/api/groups/${room.id}/interrupt`, { threadId: room.threadId });
    await expect.poll(async () => (await state()).working, { timeout: 15_000 }).toBe(false);
    const settled = await question();
    if (outcome === "answer") expect(settled).toMatchObject({ answered: "answer", answeredText: "README" });
    else {
      expect(settled.answered).toBeUndefined();
      expect(settled.dismissed).toBeUndefined();
    }
    await request("PATCH", `/api/groups/${room.id}`, { bulletin: "Revised brief" });
    await request("PATCH", `/api/groups/${room.id}/tasks/${room.threadId}`, { title: "Resolved question task" });
    await server.stop();
    await server.start();
    expect((await state()).working).toBe(false);
    expect(await question()).toEqual(settled);
    expect((await rows()).filter(row => row.card?.requestId === requestId)).toHaveLength(1);
    await request("POST", `/api/groups/${room.id}/tasks/${spare.threadId}`, {});
    await request("POST", `/api/groups/${room.id}/tasks/${room.threadId}`, {});
    const before = await rows();
    writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { reply: "Late answer received." } }));
    const late = await raw("POST", `/api/threads/${room.threadId}/respond`, { requestId, behavior: "answer", message: "Guide" });
    if (outcome === "answer") {
      expect(late.status).toBeGreaterThanOrEqual(400);
      expect(await rows()).toEqual(before);
    } else {
      expect(late).toMatchObject({ status: 200, body: { ok: true, outcome: "answered", late: true } });
      await expect.poll(question, { timeout: 10_000 }).toMatchObject({ answered: "answer", answeredText: "Guide", dismissed: false });
      await expect.poll(async () => (await state()).working, { timeout: 15_000 }).toBe(false);
      expect((await rows()).filter(row => row.card?.requestId === requestId)).toHaveLength(1);
    }
  } finally { await server.close(); }
}, 90_000);
