import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdtempSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, verificationServerArgs, verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { removeTempDir, waitForExit } from "./testing/cleanup.ts";

it("ordinary Bots create within existing defaults and limits without gaining team management", async () => {
  const temp = mkdtempSync(join(tmpdir(), "aibot-create-all-"));
  const gate = join(temp, "finish");
  const ready = join(temp, "ready");
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  let restarted: ChildProcess | undefined;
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
    const instances = (await api("GET", "/api/instances")).instances;
    const pi = instances.find((item: any) => item.instanceId === "pi-agent");
    const modelSelection = { instanceId: "pi-agent", model: pi.models.default };
    await api("PATCH", "/api/config", { defaultModelSelection: modelSelection, newBotDefaults: { profile: { approvalMode: "ask" } } });
    const creator = (await api("POST", "/api/bots", { name: "Creator", section: "Design",
      modelSelection: { instanceId: "pi-agent", model: pi.models.default } }, 201)).bot;
    await api("POST", "/api/bots", { name: "Existing group peer", section: "Engineering", modelSelection }, 201);
    await api("PATCH", `/api/bots/${creator.id}`, { approvalMode: "full", connectorScopes: { apps: { gmail: "read" } } });
    expect(creator.chiefOfStaff).not.toBe(true);
    expect(creator.defaultBot).not.toBe(true);
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [creator.id]: {
      steps: [{ tool: "create_bot", arguments: { name: "First specialist", role: "Specialist", instructions: "Complete assigned work." } }],
      readyFile: ready, gateFile: gate,
    } }));
    await api("POST", `/api/bots/${creator.id}/messages`, { text: "Prepare a specialist." }, 202);
    await expect.poll(() => existsSync(ready), { timeout: 30_000 }).toBe(true);
    const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    const token = trace.integrations.agents.env.AI_BOT_COMMS_TOKEN;
    expect(trace.botId).toBe(creator.id);
    expect(trace.tools).not.toContain("agents_create_bot");
    expect(trace.tools).toContain("agents_use_tool");
    const create = (name: string, extra = {}, expected = 201) => api("POST", "/api/internal/create-bot", {
      name, role: "Specialist", instructions: "Complete assigned work.", ...extra,
    }, expected, token);
    let bots = (await api("GET", "/api/bots")).bots;
    const first = bots.find((bot: any) => bot.name === "First specialist");
    expect(first).toBeTruthy();
    const messages = (await api("GET", `/api/threads/${creator.threadId}/messages`)).messages;
    const card = messages.find((message: any) => message.card?.teamSetupRequest?.operations.some((operation: any) => operation.botId === first.id)).card;
    expect(card.teamSetupRequest).toMatchObject({ creationOnly: true, result: { state: "applied" } });
    const specialist = first;
    expect(specialist).toMatchObject({ section: "Design", approvalMode: "ask", modelSelection,
      title: "Specialist", soul: "Complete assigned work.", connectorScopes: { apps: { gmail: "read" } } });
    for (const bot of [bots.find((item: any) => item.id === creator.id), specialist]) {
      expect(bot.chiefOfStaff).not.toBe(true);
      expect(bot.defaultBot).not.toBe(true);
      expect(bot.managedSections ?? []).toEqual([]);
    }
    await create("First specialist", {}, 409);
    await create("Missing source specialist", { copyFromBotId: "missing" }, 404);
    await create("Invalid model", { modelSelection: { instanceId: "pi-agent", model: "invented-model" } }, 400);
    const chief = bots.find((bot: any) => bot.defaultBot);
    expect(chief).toBeTruthy();
    await create("Spoofed creator", { fromBotId: chief.id }, 403);
    await api("POST", "/api/internal/profile-requests", { fromBotId: creator.id, fromThreadId: creator.threadId,
      forBotId: first.id, changes: { title: "Changed" }, reason: "Change a teammate" }, 403, token);
    const plan = { reason: "Change team", operations: [
      { action: "update", botId: first.id, fields: { name: "Changed" } },
    ] };
    await api("POST", "/api/internal/team-setup-requests", { plan }, 403, token);
    await api("POST", "/api/internal/team-setup-requests", { creationOnly: true, plan }, 403, token);
    await api("POST", "/api/internal/bot-deletion-requests", { targetBotId: first.id, reason: "Delete teammate" }, 403, token);
    const second = await create("Second specialist", { chiefOfStaff: true, managedSections: ["Engineering"], approvalMode: "full", section: "Engineering" });
    expect(second).toMatchObject({ state: "applied", applied: true, modelSelection });
    const secondBot = (await api("GET", "/api/bots")).bots.find((bot: any) => bot.id === second.id);
    expect(secondBot).toMatchObject({ section: "Engineering", approvalMode: "ask" });
    expect(secondBot.chiefOfStaff).not.toBe(true);
    expect(secondBot.managedSections ?? []).toEqual([]);
    for (const name of ["Third specialist", "Fourth specialist"]) {
      expect(await create(name)).toMatchObject({ state: "applied", applied: true });
    }
    await create("Fifth specialist", {}, 429);
    writeFileSync(gate, "finish");
    await expect.poll(async () => (await api("GET", "/api/bots")).bots.every((bot: any) => !bot.busy), { timeout: 20_000 }).toBe(true);
    await create("Expired authority", {}, 401);
    bots = (await api("GET", "/api/bots")).bots;
    expect(bots.find((bot: any) => bot.id === first.id).name).toBe("First specialist");
    expect(bots.filter((bot: any) => bot.name.endsWith("specialist"))).toHaveLength(4);
    const saved = JSON.parse(readFileSync(join(fixture.info.dataDir, "bots.json"), "utf8"));
    expect(saved.find((bot: any) => bot.id === first.id)).toMatchObject({ section: "Design", approvalMode: "ask", modelSelection });
    expect(saved.find((bot: any) => bot.id === creator.id).chiefOfStaff).not.toBe(true);
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const env = verificationServerEnvironment({}, fixture.info.dataDir, Number(new URL(fixture.info.url).port));
    const log = openSync(fixture.info.logPath, "a", 0o600);
    restarted = spawn(process.execPath, verificationServerArgs(env), { cwd: process.cwd(), env, stdio: ["ignore", log, log] });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await api("GET", "/api/health")).app; } catch { return null; }
    }, { timeout: 30_000 }).toBe("ai-bot");
    bots = (await api("GET", "/api/bots")).bots;
    expect(bots.find((bot: any) => bot.id === first.id)).toMatchObject({ section: "Design", approvalMode: "ask", modelSelection });
    expect(bots.find((bot: any) => bot.id === creator.id).chiefOfStaff).not.toBe(true);
    await create("Restarted authority", {}, 401);
    expect(await api("POST", `/api/threads/${creator.threadId}/undo`, { requestId: card.requestId })).toMatchObject({ ok: true, undone: true });
    expect((await api("GET", "/api/bots")).bots.some((bot: any) => bot.id === first.id)).toBe(false);
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [chief.id]: {
      steps: [{ tool: "create_bot", arguments: { name: "Chief specialist", role: "Specialist", instructions: "Complete assigned work." } }],
    } }));
    await api("POST", `/api/bots/${chief.id}/messages`, { text: "Prepare another specialist." }, 202);
    await expect.poll(async () => (await api("GET", "/api/bots")).bots.some((bot: any) => bot.name === "Chief specialist"), { timeout: 20_000 }).toBe(true);
    expect(readFileSync(fixture.info.logPath, "utf8")).not.toMatch(/ReferenceError|change listener threw/);
  } finally {
    writeFileSync(gate, "finish");
    await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
    await removeTempDir(temp);
  }
}, 90_000);
