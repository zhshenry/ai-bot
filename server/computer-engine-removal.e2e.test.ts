import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { readRegistry, writeRegistry } from "./testing/registry.ts";

const removed = { instanceId: "computer", model: "claude-fable-5" };

it("migrates the removed Computer engine and defaults to Pi without losing history or permission boundaries", async () => {
  const fixture = await launchRestartableServer({ scripted: true });
  const { request, turn } = localFixtureClient(fixture.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Retained computer Bot" }, 201);
    await turn(bot, "HISTORY_COMPUTER_MOSS");
    const messages = (await request("GET", `/api/threads/${bot.threadId}/messages`)).messages;
    await fixture.stop();
    const rows = readRegistry(fixture.dataDir).bots;
    const saved = rows.find(row => row.id === bot.id);
    Object.assign(saved, { modelSelection: removed, approvalMode: "edits", autoApprove: true, computer: "off" });
    saved.tasks.find((task: any) => task.threadId === bot.threadId).modelSelection = removed;
    writeRegistry(fixture.dataDir, { bots: rows });
    const path = join(fixture.dataDir, "config.json"), config = JSON.parse(readFileSync(path, "utf8"));
    config.instances.computer = { driver: "boxAgent", config: {} };
    config.defaultModelSelection = removed;
    writeFileSync(path, JSON.stringify(config));
    await fixture.start();
    const migrated = (await request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id);
    expect(migrated).toMatchObject({ id: bot.id, threadId: bot.threadId, computer: "off", approvalMode: "ask", autoApprove: false, modelSelection: { instanceId: "pi-agent", model: "fixture-model" } });
    expect((await request("GET", `/api/threads/${bot.threadId}/messages`)).messages).toEqual(messages);
    const instances = (await request("GET", "/api/instances")).instances;
    expect(instances.some((row: any) => row.instanceId === "computer")).toBe(false);
    expect((await request("GET", "/api/bot-defaults")).modelSelection).toEqual({ instanceId: "pi-agent", model: "fixture-model" });
    const backup = readFileSync(join(fixture.dataDir, "bots-before-pi-runtime-v1.json"), "utf8");
    await turn(bot, "Continue with Pi.");
    await fixture.stop();await fixture.start();
    expect(readFileSync(join(fixture.dataDir, "bots-before-pi-runtime-v1.json"), "utf8")).toBe(backup);
  } finally { await fixture.close(); }
}, 90_000);

it("keeps Pi unconfigured until a model connection is supplied instead of falling back to a native CLI", async () => {
  const fixture = await launchRestartableServer({ scripted: true });
  const { request, turn } = localFixtureClient(fixture.url);
  try {
    const { bot } = await request("POST", "/api/bots", {}, 201);
    await fixture.stop();
    const configFile = join(fixture.dataDir, "config.json"), config = JSON.parse(readFileSync(configFile, "utf8"));
    const pi = config.instances["pi-agent"];
    delete config.instances["pi-agent"];
    config.instances.computer = { driver: "boxAgent", config: {} };
    config.defaultModelSelection = removed;
    const rows = readRegistry(fixture.dataDir).bots;
    rows.find(row => row.id === bot.id).modelSelection = removed;
    writeRegistry(fixture.dataDir, { bots: rows });writeFileSync(configFile, JSON.stringify(config));
    await fixture.start();
    expect((await request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id).modelSelection).toEqual({ instanceId: "pi-agent", model: "" });
    await request("POST", "/api/instances/pi-agent", { ...pi.config, instanceId: "pi-agent", displayName: "Restored Pi" });
    await request("PATCH", `/api/bots/${bot.id}/model`, { instanceId: "pi-agent", model: "fixture-model" });
    await turn(bot, "Configured without installing a CLI.");
    const trace = JSON.parse(readFileSync(join(fixture.dataDir, "pi-turn.json"), "utf8"));
    expect(trace).toMatchObject({ driverKind: "pi-agent", botId: bot.id });
  } finally { await fixture.close(); }
}, 90_000);

it("archives corrupt retired team context byte for byte without using it as local instructions", async () => {
  const fixture = await launchRestartableServer();
  try {
    await fixture.stop();
    const path = join(fixture.dataDir, "section-contexts.json"), broken = "{broken context";
    writeFileSync(path, broken);
    await fixture.start();
    expect(readFileSync(path, "utf8")).toBe(broken);
    expect(readFileSync(join(fixture.dataDir, "retired-group-context", "section-contexts.json"), "utf8")).toBe(broken);
    expect((await localFixtureClient(fixture.url).request("GET", "/api/health")).app).toBe("ai-bot");
  } finally { await fixture.close(); }
}, 60_000);

it("refuses the retired primary engine through the public API while retaining native applications", async () => {
  const fixture = await launchRestartableServer({ scripted: true });
  const { request, raw, turn } = localFixtureClient(fixture.url);
  try {
    const { bot } = await request("POST", "/api/bots", {}, 201);
    expect((await raw("PATCH", `/api/bots/${bot.id}/model`, removed)).status).toBe(400);
    expect((await request("GET", "/api/instances")).instances.some((row: any) => row.instanceId === "claude")).toBe(true);
    await turn(bot, "Use the configured primary model.");
    expect(JSON.parse(readFileSync(join(fixture.dataDir, "pi-turn.json"), "utf8")).driverKind).toBe("pi-agent");
  } finally { await fixture.close(); }
}, 60_000);
