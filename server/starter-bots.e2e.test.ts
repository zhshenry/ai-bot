import { writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { remoteWorkspaceRetirement } from "../shared/retired-workspaces.ts";

it("keeps local bots available beyond the former five-bot quota across a restart", async () => {
  const fixture = await launchRestartableServer({ scripted: true });
  const call = async (path: string, body?: unknown) => {
    const response = await fetch(fixture.url + path, body === undefined ? {} : {
      method: "POST", headers: { origin: fixture.url, "content-type": "application/json" }, body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() as any };
  };
  try {
    expect(await call("/api/cloud/plan", { v: 1, tier: "starter" })).toMatchObject({
      status: 410, body: { code: remoteWorkspaceRetirement.code },
    });
    const created: string[] = [];
    for (let number = 1; number <= 20; number++) {
      const response = await call("/api/bots", { name: `Local bot ${number}` });
      expect(response.status, JSON.stringify(response.body)).toBe(201);
      expect(response.body.bot.paused).toBeFalsy();
      created.push(response.body.bot.id);
    }
    await fixture.stop();
    await fixture.start();
    const config = (await call("/api/config")).body;
    expect(config.cloudStarter).toBeFalsy();
    expect(config.awakeLimit).toBeUndefined();
    expect(config.pausedBots ?? []).toEqual([]);
    const bots = (await call("/api/bots?messages=0")).body.bots;
    expect(bots.filter((bot: { id: string; paused?: boolean }) => created.includes(bot.id) && !bot.paused)).toHaveLength(20);
    const last = bots.find((bot: { id: string }) => bot.id === created.at(-1));
    writeFileSync(fixture.planPath, JSON.stringify({ [last.id]: { reply: "The twentieth local bot is working." } }));
    expect((await call(`/api/bots/${last.id}/messages`, { text: "Confirm you can take work." })).status).toBe(202);
    await expect.poll(async () => (await call(`/api/threads/${last.threadId}/messages`)).body.messages
      .some((message: { text?: string }) => message.text === "The twentieth local bot is working."), { timeout: 15_000 }).toBe(true);
  } finally { await fixture.close(); }
}, 90_000);
