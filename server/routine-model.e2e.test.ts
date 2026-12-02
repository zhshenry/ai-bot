import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";

it("opens each run of a routine with its own model in the run's thread, and refuses a model it cannot check", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true, models: ["fixture-model", "routine-model"] });
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${fixture.info.url}${path}`, { method,
      headers: { "content-type": "application/json", origin: fixture.info.url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as any };
  };
  const cli = (...args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]) as Promise<any>;
  try {
    const { bot } = await cli("new-bot", "--name", "Routine model fixture");
    const own = { instanceId: bot.modelSelection.instanceId, model: "routine-model" };
    const created = await api("POST", "/api/routines", { name: "Inbox sweep", prompt: "Sweep the inbox", botId: bot.id,
      schedule: { type: "daily", time: "09:00", weekdays: [1] }, modelSelection: own });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expect(created.body.routine.modelSelection).toEqual(own);
    const run = (await api("POST", `/api/routines/${created.body.routine.id}/run`)).body.run;
    await expect.poll(async () => (await api("GET", "/api/routines")).body.runs.find((item: any) => item.id === run.id)?.threadId,
      { timeout: 20_000 }).toBeTruthy();
    const threadId = (await api("GET", "/api/routines")).body.runs.find((item: any) => item.id === run.id).threadId;
    const task = (await api("GET", "/api/bots")).body.bots.find((each: any) => each.id === bot.id).tasks.find((item: any) => item.threadId === threadId);
    expect(task.modelSelection).toEqual(own);
    await expect.poll(() => existsSync(fixture.turnTracePath) && JSON.parse(readFileSync(fixture.turnTracePath, "utf8")),
      { timeout: 30_000 }).toMatchObject({ botId: bot.id, threadId, model: own.model });
    await expect.poll(async () => (await api("GET", "/api/routines")).body.runs.find((item: any) => item.id === run.id)?.status).toBe("completed");
    const refused = await api("POST", "/api/routines", { name: "Inbox sweep", prompt: "Sweep the inbox", botId: bot.id,
      schedule: { type: "daily", time: "09:00", weekdays: [1] }, modelSelection: { instanceId: own.instanceId, model: own.model, effort: "galaxy" } });
    expect(refused).toMatchObject({ status: 400, body: { error: 'effort "galaxy" is not recognized' } });
  } finally {
    await fixture.close();
  }
}, 120_000);
