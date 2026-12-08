import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { request } from "../scripts/mcp-server.ts";
import { readRegistry } from "./testing/registry.ts";

it("updates shared model budgets across in-flight chats and group responders", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true, models: ["fixture-model", "fixture-alternative"] });
  const evidence: unknown[] = [];
  const api = async (path: string, body?: unknown) => {
    const result = await request(path, body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }, fixture.info.url) as any;
    evidence.push({ path, result });return result;
  };
  const cli = async (...args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]) as Promise<any>;
  const gate = join(fixture.info.dataDir, "model-budget-release"), ready = join(fixture.info.dataDir, "model-budget-ready");
  try {
    const first = (await cli("new-bot", "--name", "Budget A")).bot;
    const second = (await cli("new-bot", "--name", "Budget B")).bot;
    const plan = join(fixture.info.dataDir, "room-plan.json");
    writeFileSync(plan, JSON.stringify({ [first.id]: { reply: "First budget reply", readyFile: ready, gateFile: gate }, [second.id]: { reply: "Second budget reply" } }));
    const connection = (await api("/api/instances")).instances.find((item: { instanceId: string }) => item.instanceId === "pi-agent");
    const save = (contextBudgets: Record<string, number>) => api("/api/instances/pi-agent", {
      instanceId: "pi-agent", displayName: connection.displayName, url: connection.modelConnection.url,
      protocol: connection.modelConnection.protocol, models: connection.modelConnection.models, contextBudgets,
    });
    const send = (bot: any, text: string) => cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
    const wait = async (bot: any) => expect((await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe("settled");
    const window = (bot: any) => readRegistry(fixture.info.dataDir).bots.find((item: any) => item.id === bot.id).tasks.find((task: any) => task.threadId === bot.activeTaskId).usage.context.window;

    await save({ "fixture-model": 96_000 });
    await send(first, "Hold this first response while the model budget changes.");
    await expect.poll(() => existsSync(ready), { timeout: 15_000 }).toBe(true);
    await save({ "fixture-model": 64_000 });
    const current = (await api("/api/instances")).instances.find((item: { instanceId: string }) => item.instanceId === "pi-agent");
    expect(current.modelConnection.contextBudgets).toEqual({ "fixture-model": 64_000 });
    expect(current.models.options.map((item: { contextWindow: number }) => item.contextWindow)).toEqual([64_000, 128_000]);
    await send(second, "Use the newly saved budget in this other conversation.");await wait(second);
    expect(window(second)).toBe(64_000);
    writeFileSync(gate, "release");await wait(first);
    expect(window(first)).toBe(96_000);

    writeFileSync(plan, JSON.stringify({ [first.id]: { reply: "First follows updated model" }, [second.id]: { reply: "Automatic budget restored" } }));
    await send(first, "Continue using the new model budget.");await wait(first);expect(window(first)).toBe(64_000);
    await save({});
    await send(second, "Continue with the automatic budget.");await wait(second);expect(window(second)).toBe(128_000);

    await save({ "fixture-model": 64_000, "fixture-alternative": 96_000 });
    await request(`/api/bots/${second.id}`, { method: "PATCH", body: JSON.stringify({ modelSelection: { instanceId: "pi-agent", model: "fixture-alternative" } }) }, fixture.info.url);
    const groups: Array<{ id: string }> = [];
    for (const bot of [first, second]) {
      const group = (await cli("new-channel", "--name", `Budget group ${bot.id}`, "--members", bot.id)).channel;
      groups.push(group);
      await cli("send-channel", "--channel", group.id, "--text", "Reply briefly using your model budget.");
      expect((await cli("wait", "--channel", group.id, "--timeout", "30")).status).toBe("settled");
    }
    const state = await api("/api/bots?messages=0");
    expect(state.groups.find((group: any) => group.id === groups[0].id).memberContext[first.id].window).toBe(64_000);
    expect(state.groups.find((group: any) => group.id === groups[1].id).memberContext[second.id].window).toBe(96_000);
    await save({});
    const stored = JSON.parse(readFileSync(join(fixture.info.dataDir, "config.json"), "utf8"));
    expect(stored.instances["pi-agent"].config.contextBudgets).toEqual({});
    expect(JSON.stringify(evidence)).not.toContain("fixture-pi-key");
  } finally {
    writeFileSync(gate, "release");
    writeFileSync(`${fixture.info.logPath}.model-context-budget.json`, JSON.stringify(evidence, null, 2));
    console.info(`Model budget evidence: ${fixture.info.logPath}.model-context-budget.json`);
    await fixture.close();
  }
}, 120_000);
