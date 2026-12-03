import { createServer } from "node:http";
import { expect, it } from "vitest";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it("keeps the custom Pi API model through restart and leaves unsupported reasoning variants with the provider", async () => {
  const models = ["fixture/future"], bodies: any[] = [];
  const provider = createServer(async (req, res) => {
    if (req.url === "/v1/models") { res.setHeader("content-type", "application/json");res.end(JSON.stringify({ data: models.map(id => ({ id })) }));return; }
    let raw = "";for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);bodies.push(body);
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(`data: ${JSON.stringify({ id: "fixture-reply", object: "chat.completion.chunk", created: 1, model: body.model, choices: [{ index: 0, delta: { content: "Done." }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`);
  });
  await new Promise<void>(resolve => provider.listen(0, "127.0.0.1", resolve));
  const address = provider.address();if (!address || typeof address === "string") throw new Error("No fixture port");
  const fixture = await launchRestartableServer({ scripted: true });
  const { request, turn } = localFixtureClient(fixture.url);
  try {
    const connection = await request("POST", "/api/instances/pi-agent", { displayName: "Custom API", url: `http://127.0.0.1:${address.port}/v1`, key: "fixture-api-key", models, protocol: "openai-completions" }, 201);
    const { bot } = await request("POST", "/api/bots", { name: "Custom API coordinator" }, 201);
    const selection = { instanceId: connection.instanceId, model: models[0] };
    await request("PATCH", `/api/bots/${bot.id}/tasks/${bot.threadId}`, { modelSelection: selection, updateBotDefault: true, requireAvailableModel: true });
    await turn(bot, "Check this model.");
    expect(bodies.find(body => body.model === selection.model)).not.toHaveProperty("reasoning_effort");
    models.push("another/new-model");
    await fixture.stop();await fixture.start();
    const refreshed = await request("POST", `/api/instances/${connection.instanceId}/refresh-models`, {});
    const instance = refreshed.instances.find((row: any) => row.instanceId === connection.instanceId);
    expect(instance.models.options.map((row: any) => row.id)).toEqual(models);
    expect(instance.capabilities.modelVariants).not.toBe(true);
    const before = bodies.length;
    await turn(bot, "Check after restart.");
    expect(bodies.slice(before).some(body => body.model === selection.model)).toBe(true);
    const saved = (await request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id);
    expect(saved.modelSelection).toEqual(selection);
    expect(saved.tasks.find((row: any) => row.threadId === bot.threadId).modelSelection).toEqual(selection);
  } finally { await fixture.close();provider.closeAllConnections();await new Promise<void>(resolve => provider.close(() => resolve())); }
}, 90_000);
