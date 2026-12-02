import { existsSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { removeTempDir } from "./testing/cleanup.ts";

it("Chief creation uses the workspace default or a validated explicit model without inheriting permissions", async () => {
  const temp = mkdtempSync(join(tmpdir(), "aibot-create-model-"));
  const gate = join(temp, "finish");
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true, models: ["default-model", "chief-model", "specialist-model"] });
  const api = async (method: string, path: string, body?: unknown, expected = 200, token?: string) => {
    const response = await fetch(fixture.info.url + path, { method,
      headers: { "content-type": "application/json", origin: fixture.info.url,
        ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json() as any;
    expect(response.status, JSON.stringify(result)).toBe(expected);
    return result;
  };
  try {
    const defaultModel = { instanceId: "pi-agent", model: "default-model" };
    const explicit = { instanceId: "pi-agent", model: "specialist-model" };
    const chiefModel = { instanceId: "pi-agent", model: "chief-model" };
    await api("PATCH", "/api/config", { defaultModelSelection: defaultModel });
    const extra = { displayName: "Retiring catalog", url: fixture.info.url + "/unused", key: "fixture-only" };
    const connection = await api("POST", "/api/instances/pi-agent", { ...extra, models: ["retired", "remaining"] }, 201);
    const staleModel = { instanceId: connection.instanceId, model: "retired" };
    const stale = (await api("POST", "/api/bots", { name: "Stale specialist", section: "Design", modelSelection: staleModel }, 201)).bot;
    await api("POST", "/api/instances/pi-agent", { ...extra, instanceId: connection.instanceId, models: ["remaining"] });
    const chief = (await api("POST", "/api/bots", { name: "Chief", section: "Design", modelSelection: chiefModel }, 201)).bot;
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [chief.id]: { gateFile: gate, reply: "Created." } }));
    await api("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: true, approvalMode: "ask", autoApprove: true });
    await api("POST", `/api/bots/${chief.id}/messages`, { text: "Prepare a specialist." }, 202);
    await expect.poll(() => existsSync(fixture.turnTracePath), { timeout: 15_000 }).toBe(true);
    const dump = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    let token = dump.integrations.agents.env.AI_BOT_COMMS_TOKEN;
    const create = (name: string, modelSelection?: unknown, expected = 201) => api("POST", "/api/internal/create-bot", {
      fromBotId: chief.id, fromThreadId: chief.threadId, name,
      role: "Specialist", instructions: "Complete assigned work.",
      ...(modelSelection === undefined ? {} : { modelSelection }),
    }, expected, token);
    const idle = () => expect.poll(async () => (await api("GET", "/api/bots")).bots.every((bot: any) => !bot.busy), { timeout: 20_000 }).toBe(true);
    const applied = (result: any) => {
      expect(result).toMatchObject({ state: "applied", applied: true });
      return { id: result.id as string, modelSelection: result.modelSelection };
    };
    const before = (await api("GET", "/api/bots")).bots.length;
    const first = applied(await create("Default specialist"));
    const second = applied(await create("Chosen specialist", explicit));
    expect((await api("GET", "/api/bots")).bots.length).toBe(before + 2);
    for (const invalid of [null, {}, { instanceId: "missing", model: "missing" },
      { ...explicit, model: "not-in-catalog" }, { ...explicit, effort: "invalid" },
      { ...explicit, variant: "a-variant" }, staleModel]) {
      await create("Invalid specialist", invalid, 400);
    }
    // A replacement copies a managed bot's soul, role and model; extra instructions come after.
    const copyOf = (copyFromBotId: string, expected = 201, extra = {}) => api("POST", "/api/internal/create-bot", {
      fromBotId: chief.id, fromThreadId: chief.threadId, name: "Fourth specialist", copyFromBotId, instructions: "Pick up the open work.", ...extra,
    }, expected, token);
    const staleCopy = applied(await copyOf(stale.id, 201, { name: "Third specialist", role: "Specialist" }));
    expect(staleCopy.modelSelection).toEqual(defaultModel);
    await copyOf("missing-bot", 404);
    const copy = applied(await copyOf(second.id));
    await create("Fifth specialist", undefined, 429);
    writeFileSync(gate, "finish");
    await idle();
    await create("Expired authority", undefined, 401);
    expect(first.modelSelection).toEqual(defaultModel);
    expect(second.modelSelection).toEqual(explicit);
    const bots = (await api("GET", "/api/bots")).bots;
    expect(bots.length).toBe(before + 4);
    expect(bots.find((bot: any) => bot.id === chief.id).modelSelection).toEqual(chiefModel);
    for (const [id, modelSelection] of [[first.id, defaultModel], [second.id, explicit]]) {
      expect(bots.find((bot: any) => bot.id === id)).toMatchObject({
        section: "Design", modelSelection, approvalMode: "full", autoApprove: false,
        soul: "Complete assigned work.",
      });
    }
    expect(bots.find((bot: any) => bot.id === copy.id)).toMatchObject({
      title: "Specialist", modelSelection: explicit, soul: "Complete assigned work.\n\nPick up the open work.",
    });
    await api("PATCH", "/api/config", { defaultModelSelection: explicit });
    unlinkSync(gate);
    unlinkSync(fixture.turnTracePath);
    await api("POST", `/api/bots/${chief.id}/messages`, { text: "Prepare the next specialist." }, 202);
    await expect.poll(() => existsSync(fixture.turnTracePath), { timeout: 15_000 }).toBe(true);
    token = JSON.parse(readFileSync(fixture.turnTracePath, "utf8")).integrations.agents.env.AI_BOT_COMMS_TOKEN;
    const updated = applied(await create("Updated default specialist"));
    writeFileSync(gate, "finish");
    await idle();
    expect(updated.modelSelection).toEqual(explicit);
    expect((await api("GET", "/api/bots")).bots.find((bot: any) => bot.id === first.id).modelSelection).toEqual(defaultModel);
  } finally {
    writeFileSync(gate, "finish");
    await fixture.close();
    await removeTempDir(temp);
  }
}, 60_000);
