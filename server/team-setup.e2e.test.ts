import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it("keeps group and model management with the person, and lets a Chief create and undo an ordinary specialist", async () => {
  const models = ["fixture-model", "research-model"];
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true, models });
  const { url, dataDir } = fixture.info;
  const { request } = localFixtureClient(url);
  const bots = async () => (await request("GET", "/api/bots")).bots as any[];
  const choice = (model: string) => ({ instanceId: "pi-agent", model });
  try {
    const baseline = (await bots()).map(row => row.id);
    const made = [];
    for (const [name, section, model] of [["Clive", "Operations", models[0]], ["Mira", "Research", models[1]], ["Patch", "Engineering", models[0]]]) {
      const { bot } = await request("POST", "/api/bots", { name, section, modelSelection: choice(model) }, 201);
      made.push(bot);
    }
    const [chief, researcher, engineer] = made;
    await request("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: true, approvalMode: "ask" });
    const gate = join(dataDir, "finish-team-turn");
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [chief.id]: { gateFile: gate, reply: "Roster checked." } }));
    await request("POST", `/api/bots/${chief.id}/messages`, { threadId: chief.threadId, text: "Review my local team." }, 202);
    await expect.poll(() => existsSync(fixture.turnTracePath) && JSON.parse(readFileSync(fixture.turnTracePath, "utf8")).botId,
      { timeout: 15_000 }).toBe(chief.id);
    const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    const token: string = trace.integrations.agents.env.AI_BOT_COMMS_TOKEN;
    expect(trace.tools.some((name: string) => ["list_team_setup", "propose_team_setup", "propose_bot_deletion"].some(tool => name.endsWith(tool)))).toBe(false);
    await request("GET", "/api/internal/team-setup-catalog", undefined, 403, token);
    await request("POST", "/api/internal/team-setup-requests", { plan: { reason: "Move a teammate", operations: [
      { action: "update", botId: engineer.id, fields: { section: "Growth", chiefOfStaff: true } },
    ] } }, 403, token);
    await request("POST", "/api/internal/bot-deletion-requests", { targetBotId: engineer.id, reason: "Remove teammate" }, 403, token);
    expect((await bots()).find(row => row.id === engineer.id)).toMatchObject({ section: "Engineering", threadId: engineer.threadId });
    await request("POST", "/api/internal/create-bot", { name: "Invalid", role: "Helper", instructions: "Check sources.", section: "New group" }, 400, token);
    const create = { name: "Scout", role: "Research scout", instructions: "Check the sources.", section: chief.section };
    const picked = await request("POST", "/api/internal/create-bot", create, 201, token);
    expect(picked).toMatchObject({ state: "applied", applied: true, name: "Scout" });
    expect((await bots()).find(row => row.id === picked.id)).toMatchObject({ approvalMode: "full", section: chief.section });
    const notice = (await request("GET", `/api/threads/${chief.threadId}/messages`)).messages.find((row: any) => row.card?.requestId === picked.requestId)?.card;
    expect(notice).toMatchObject({ autoApplied: true, answered: "allow", teamSetupRequest: { undo: { created: [picked.id] } } });
    writeFileSync(gate, "finish");
    expect(await runControlAiBot(["wait", "--url", url, "--bot", chief.id, "--task", chief.threadId, "--timeout", "25"])).toMatchObject({ status: "settled" });
    await request("POST", "/api/internal/create-bot", create, 401, token);
    expect(await request("POST", `/api/threads/${chief.threadId}/undo`, { requestId: picked.requestId })).toMatchObject({ undone: true });
    expect((await bots()).some(row => row.id === picked.id)).toBe(false);
    await request("POST", "/api/sidebar-sections", { name: "Growth", botIds: [engineer.id] });
    await request("PATCH", `/api/bots/${engineer.id}`, { modelSelection: choice(models[1]) });
    let saved = await bots();
    expect(saved.find(row => row.id === engineer.id)).toMatchObject({ section: "Growth", threadId: engineer.threadId, modelSelection: choice(models[1]) });
    expect(saved.find(row => row.id === researcher.id)).toMatchObject({ section: "Research", threadId: researcher.threadId });
    await request("DELETE", `/api/bots/${engineer.id}`);
    saved = await bots();
    expect(saved.some(row => row.id === engineer.id)).toBe(false);
    expect(saved.map(row => row.id)).toEqual(expect.arrayContaining([...baseline, chief.id, researcher.id]));
  } finally { await fixture.close(); }
}, 100_000);
