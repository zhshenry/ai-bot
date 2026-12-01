import { writeFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../scripts/control-ai-bot.ts";

describe("paired thread targets through an isolated HTTP fixture", () => {
  let fixture: VerificationServer;
  let token: string;
  const models = ["fixture-first", "fixture-second", "fixture-third"] as const;
  const evidence: unknown[] = [];
  const api = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: fixture.info.url, ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = { status: response.status, body: await response.json() as any };
    // Pairing credentials belong to this fixture, but never to its evidence.
    evidence.push(path.startsWith("/api/auth/") ? { method, path, status: result.status } : { method, path, body, result });
    return result;
  };
  const paired = (method: string, path: string, body?: unknown) => api(method, path, body, { authorization: `Bearer ${token}` });
  const selection = (model: string) => ({ instanceId: "pi-agent", model });
  const botState = async (id: string) => (await api("GET", "/api/bots?messages=30")).body.bots.find((bot: any) => bot.id === id);
  const page = async (id: string) => (await api("GET", `/api/threads/${id}/messages?limit=100`)).body;
  const idle = (id: string) => expect.poll(async () => (await botState(id)).busy, { timeout: 15_000 }).toBe(false);

  async function completedExecution(botId: string) {
    const created = await api("POST", "/api/routines", { botId, name: "Archived fixture", prompt: "Verify a completed execution.",
      schedule: { type: "once", at: Date.now() + 3_600_000 }, durationMinutes: 10 });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const routine = created.body.routine.id;
    const launched = await api("POST", `/api/routines/${routine}/run`);
    expect(launched.status, JSON.stringify(launched.body)).toBe(201);
    const completed = async () => (await api("GET", "/api/routines")).body.runs.find((run: any) => run.routineId === routine && run.status === "completed");
    await expect.poll(async () => (await completed())?.threadId, { timeout: 20_000 }).toEqual(expect.any(String));
    return (await completed()).threadId as string;
  }

  beforeAll(async () => {
    fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true, models: [...models] });
    const invitation = await api("POST", "/api/auth/pairing", { label: "Thread compatibility fixture", scopes: ["client", "admin"] });
    expect(invitation.status).toBe(200);
    const accepted = await api("POST", "/api/auth/pair", { code: invitation.body.code, label: "Old paired client" });
    expect(accepted.status).toBe(200);
    token = accepted.body.token;
    const catalog = (await api("GET", "/api/instances")).body.instances.find((instance: any) => instance.instanceId === "pi-agent");
    expect(catalog.models.options.map((model: any) => model.id)).toEqual(expect.arrayContaining([...models]));
  });

  afterAll(async () => {
    if (!fixture) return;
    const evidencePath = `${fixture.info.logPath}.paired-thread-targets.json`;
    writeFileSync(evidencePath, JSON.stringify({ fixture: fixture.info, requests: evidence }, null, 2));
    console.info(JSON.stringify({ ...fixture.info, evidencePath }));
    await fixture.close();
  });

  it("refuses ambiguous client actions and preserves a completed execution when the main chat changes", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Pinned phone", modelSelection: selection(models[0]) })).body.bot;
    const threadA = bot.threadId;
    expect((await paired("POST", `/api/bots/${bot.id}/messages`, { text: "Original A", threadId: threadA })).status).toBe(202);
    await idle(bot.id);
    const threadB = await completedExecution(bot.id);
    expect(threadB).not.toBe(threadA);
    const beforeA = await page(threadA);
    const userA = beforeA.messages.find((message: any) => message.role === "user" && message.text === "Original A");
    expect(userA).toBeTruthy();
    const beforeB = await page(threadB);
    expect(beforeB.messages).toEqual(expect.arrayContaining([expect.objectContaining({ text: "Fixture task completed." })]));
    const actions: Array<[string, string, unknown?]> = [
      ["POST", "/messages", { text: "Must not reach B" }],
      ["POST", "/interrupt"],
      ["POST", "/read"],
      ["POST", "/always-allow", { allowKey: "Bash:ls" }],
      ["POST", `/messages/${userA.id}/edit`, { text: "Must not edit B" }],
      ["POST", "/active-branch", { messageId: userA.id }],
      ["DELETE", "/queue/not-a-queued-message"],
      ["PATCH", "/model", selection(models[1])],
      ["PATCH", "", { modelSelection: selection(models[1]) }],
    ];
    for (const [method, suffix, body] of actions) {
      const result = await paired(method, `/api/bots/${bot.id}${suffix}`, body);
      expect(result.status, `${method} ${suffix}`).toBe(409);
      expect(result.body.error).toMatch(/Update the AI Bot app on this device.*choose a thread/);
    }
    const legacyPhone = await api("POST", `/api/bots/${bot.id}/read`, undefined, { "x-ai-bot-companion": "1", "x-ai-bot-companion-device": "fixture-phone" });
    expect(legacyPhone.status).toBe(403);
    expect(legacyPhone.body.error).toContain("Phone and relay access has been retired");
    expect((await page(threadA)).messages).toEqual(beforeA.messages);
    expect((await page(threadB)).messages).toEqual(beforeB.messages);
    expect((await botState(bot.id)).modelSelection).toEqual(selection(models[0]));

    expect((await paired("POST", `/api/bots/${bot.id}/read`, { threadId: threadA })).status).toBe(200);
    expect((await paired("POST", `/api/bots/${bot.id}/interrupt`, { threadId: threadA })).status).toBe(200);
    const branch = await paired("POST", `/api/bots/${bot.id}/active-branch`, { threadId: threadA, messageId: userA.id });
    expect(branch.status).toBe(200);
    expect((await page(threadA)).activeLeafId).toBe(branch.body.activeLeafId);
    const around = await paired("GET", `/api/threads/${threadA}/messages?around=${userA.id}`);
    expect(around.body.activeLeafId).toBe(branch.body.activeLeafId);
    expect((await page(threadB)).activeLeafId).toBe(beforeB.activeLeafId);
    const model = await paired("PATCH", `/api/bots/${bot.id}/tasks/${threadA}`, { modelSelection: selection(models[1]), requireAvailableModel: true });
    expect(model.status).toBe(200);
    expect(model.body.task.modelSelection).toEqual(selection(models[1]));
    expect(model.body.bot.threadId).toBe(threadA);
    expect((await paired("POST", `/api/bots/${bot.id}/messages`, { threadId: threadA, text: "Captured A" })).status).toBe(202);
    await idle(bot.id);
    expect((await page(threadA)).messages.some((message: any) => message.text === "Captured A")).toBe(true);
    expect((await page(threadB)).messages).toEqual(beforeB.messages);
    expect((await paired("POST", `/api/bots/${bot.id}/messages/${userA.id}/edit`, { threadId: threadA, text: "Edited A" })).status).toBe(202);
    await idle(bot.id);
    expect((await page(threadB)).messages).toEqual(beforeB.messages);
    const mainAfterEdit = await page(threadA);
    const continuation = await paired("POST", `/api/bots/${bot.id}/messages`, { threadId: threadB, text: "Follow up on the routine" });
    expect(continuation.status, JSON.stringify(continuation.body)).toBe(202);
    const originalIds = new Set(beforeB.messages.map((message: any) => message.id));
    await expect.poll(async () => (await page(threadB)).messages.some((message: any) =>
      !originalIds.has(message.id) && message.role === "bot" && message.kind === "text" && message.text === "Fixture task completed."),
    { timeout: 15_000 }).toBe(true);
    await idle(bot.id);
    const archived = await page(threadB);
    expect(archived.messages).toEqual(expect.arrayContaining([expect.objectContaining({ id: continuation.body.message.id, text: "Follow up on the routine" })]));
    expect(await page(threadA)).toEqual(mainAfterEdit);
    const archivedWrite = await paired("POST", `/api/bots/${bot.id}/messages`, { threadId: threadB, text: "Do not reopen this execution" });
    expect(archivedWrite.status, JSON.stringify(archivedWrite.body)).toBe(409);
    expect((await page(threadB)).messages).toEqual(archived.messages);
    const missingGrant = await paired("POST", `/api/bots/${bot.id}/always-allow`, { threadId: threadA, allowKey: "Bash:ls" });
    expect(missingGrant.status).toBe(409);
    expect(missingGrant.body.error).toMatch(/not on a pending approval/);
    expect((await paired("DELETE", `/api/bots/${bot.id}/queue/not-a-queued-message`, { threadId: threadA })).status).toBe(404);
    expect((await api("POST", `/api/bots/${bot.id}/read`)).status).toBe(200);
    expect((await api("PATCH", `/api/bots/${bot.id}/model`, selection(models[0]))).status).toBe(200);
  }, 60_000);

  it("lets a paired client change the model for the named main chat without rewriting a completed execution", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Panel default", modelSelection: selection(models[0]) })).body.bot;
    const threadA = bot.threadId;
    expect((await paired("PATCH", `/api/bots/${bot.id}/tasks/${threadA}`, { modelSelection: selection(models[1]) })).status).toBe(200);
    const threadB = await completedExecution(bot.id);
    const archived = await page(threadB);
    expect((await botState(bot.id)).threadId).toBe(threadA);

    const changed = await paired("PATCH", `/api/bots/${bot.id}`, { modelSelection: selection(models[2]), threadId: threadA });
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    expect(changed.body.bot.modelSelection).toEqual(selection(models[2]));
    const tasks = (await botState(bot.id)).tasks;
    expect(tasks.find((task: any) => task.threadId === threadA)).toMatchObject({ modelSelection: selection(models[2]), followsBotModel: true });
    expect(await page(threadB)).toEqual(archived);

    expect((await paired("PATCH", `/api/bots/${bot.id}`, { modelSelection: selection(models[0]), threadId: "th_missing" })).status).toBe(404);
    expect((await paired("PATCH", `/api/bots/${bot.id}`, { color: "blue", threadId: threadA })).status).toBe(400);
    expect((await botState(bot.id)).modelSelection).toEqual(selection(models[2]));
  }, 60_000);

  it("keeps single-thread paired clients compatible and never grants authority to a spoofed marker", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Single thread", modelSelection: selection(models[0]) })).body.bot;
    expect((await paired("PATCH", `/api/bots/${bot.id}/model`, selection(models[1]))).status).toBe(200);
    expect((await paired("POST", `/api/bots/${bot.id}/messages`, { text: "Single-thread legacy send" })).status).toBe(202);
    await idle(bot.id);
    expect((await paired("POST", `/api/bots/${bot.id}/read`)).status).toBe(200);
    expect((await paired("POST", `/api/bots/${bot.id}/interrupt`)).status).toBe(200);
    const before = await page(bot.threadId);
    const spoofed = await api("POST", `/api/bots/${bot.id}/messages`, { text: "Unauthorized", threadId: bot.threadId }, {
      "x-forwarded-for": "203.0.113.5",
      "x-ai-bot-companion": "1",
      "x-ai-bot-companion-device": "not-authenticated",
    });
    expect(spoofed.status).toBe(403);
    expect((await page(bot.threadId)).messages).toEqual(before.messages);
  });
});
