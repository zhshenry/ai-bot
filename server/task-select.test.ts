import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { launchVerificationServer, type VerificationServer } from "../scripts/control-ai-bot.ts";

describe("legacy selection requests resolve the continuous chat", () => {
  let fixture: VerificationServer;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method,
      headers: { "content-type": "application/json", origin: fixture.info.url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as any };
  };

  beforeAll(async () => {
    fixture = await launchVerificationServer();
  }, 90_000);

  afterAll(async () => {
    await fixture?.close();
  });

  it("returns the original chat and does not add a task when select is false", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Select fixture" })).body.bot;
    const created = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Quick asks", select: false });
    expect(created.status).toBe(200);
    expect(created.body.task.threadId).toBe(bot.threadId);
    expect(created.body.task.title).toBe(bot.tasks.find((task: any) => task.threadId === bot.threadId).title);
    const after = (await api("GET", "/api/bots?messages=0")).body.bots.find((b: any) => b.id === bot.id);
    expect(after.threadId).toBe(bot.threadId);
    expect(after.tasks.map((t: any) => t.threadId)).toEqual([bot.threadId]);
  });

  it("returns the same chat on repeated calls without a select parameter", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Default select" })).body.bot;
    const created = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Picked" });
    expect(created).toMatchObject({ status: 200, body: { task: { threadId: bot.threadId } } });
    const repeated = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Second attempt" });
    expect(repeated).toMatchObject({ status: 200, body: { task: { threadId: bot.threadId } } });
    const after = (await api("GET", "/api/bots?messages=0")).body.bots.find((b: any) => b.id === bot.id);
    expect(after.threadId).toBe(bot.threadId);
    expect(after.tasks.map((t: any) => t.threadId)).toEqual([bot.threadId]);
  });

  it("refuses a select that is not a boolean", async () => {
    const bot = (await api("POST", "/api/bots", { name: "Bad select" })).body.bot;
    expect(await api("POST", `/api/bots/${bot.id}/tasks`, { select: "no" })).toEqual({ status: 400, body: { error: "select must be a boolean" } });
  });
});
