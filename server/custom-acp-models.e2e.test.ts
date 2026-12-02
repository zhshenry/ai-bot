import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { localFixtureClient } from "./testing/local-api.ts";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

it("discovers models without a prompt and preserves independent bot and work-record choices across restart", async () => {
  const models = ["fixture-model", "fixture-flash", "fixture-deep"] as const;
  const host = await launchRestartableServer({ scripted: true, models: [...models] });
  const { request, raw, turn } = localFixtureClient(host.url);
  const tasks = piTaskFixture(host.dataDir, raw);
  const choice = (model: string) => ({ instanceId: "pi-agent", model });
  const requests = join(host.dataDir, "fake-pi-requests.jsonl");
  const completions = () => existsSync(requests) ? readFileSync(requests, "utf8") : "";
  try {
    const endpoint = JSON.parse(readFileSync(join(host.dataDir, "config.json"), "utf8")).instances["pi-agent"].config;
    const before = completions();
    const found = await request("POST", "/api/instances/pi-agent/models", { instanceId: "pi-agent", url: endpoint.url, protocol: endpoint.protocol });
    expect(found.models).toEqual(models);
    expect(completions()).toBe(before);
    await request("POST", "/api/instances/custom-model-fixture/refresh-models", {}, 404);
    const a = (await request("POST", "/api/bots", { name: "Model A", modelSelection: choice(models[0]) }, 201)).bot;
    const b = (await request("POST", "/api/bots", { name: "Model B", modelSelection: choice(models[1]) }, 201)).bot;
    const sibling = await tasks.completedTask(a.id, "Explicit work record");
    await request("PATCH", `/api/bots/${a.id}/tasks/${sibling.threadId}`, { modelSelection: choice(models[2]), updateBotDefault: false, requireAvailableModel: true });
    const workMessages = (await request("GET", `/api/threads/${sibling.threadId}/messages`)).messages;
    expect(workMessages).toContainEqual(expect.objectContaining({ role: "bot", text: "Background fixture ready." }));
    const check = async (label: string, aModel: string) => {
      const bots = (await request("GET", "/api/bots")).bots;
      const savedA = bots.find((row: any) => row.id === a.id);
      expect(savedA.modelSelection).toEqual(choice(aModel));
      expect(savedA.tasks.find((row: any) => row.threadId === sibling.threadId)).toMatchObject({ modelSelection: choice(models[2]), followsBotModel: false });
      expect(bots.find((row: any) => row.id === b.id).modelSelection).toEqual(choice(models[1]));
      expect((await request("GET", `/api/threads/${sibling.threadId}/messages`)).messages).toEqual(workMessages);
      for (const [bot, thread, model] of [[a, a.threadId, aModel], [b, b.threadId, models[1]]] as const) {
        const marker = `${label} ${thread}`;
        await turn(bot, marker, thread);
        const trace = tasks.traces().filter(row => row.threadId === thread && row.text.includes(marker));
        expect(trace).toHaveLength(1);
        expect(trace[0]).toMatchObject({ instanceId: "pi-agent", model, botId: bot.id });
        expect((await request("GET", `/api/threads/${thread}/messages`)).messages).toContainEqual(expect.objectContaining({ role: "bot", text: "Fixture task completed." }));
      }
    };
    await check("Before switch", models[0]);
    await request("PATCH", `/api/bots/${a.id}`, { modelSelection: choice(models[1]) });
    await check("Changed default", models[1]);
    await host.stop();
    await host.start();
    await check("After restart", models[1]);
  } finally {
    try { await tasks.close(); } finally { await host.close(); }
  }
}, 150_000);
