import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { removeTempDir } from "./testing/cleanup.ts";

it("enforces the same account/field boundaries through a real Pi tool turn and authenticated internal APIs", async () => {
  const temp = mkdtempSync(join(tmpdir(), "aibot-capabilities-"));
  const gate = join(temp, "finish"), ready = join(temp, "ready");
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  let token: string | undefined;
  const api = async (method: string, path: string, body?: unknown, expected = 200, internal = false) => {
    const response = await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json", origin: fixture.info.url,
      ...(internal && token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const result = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(result)}`).toBe(expected);
    return result;
  };
  try {
    const pi = (await api("GET", "/api/instances")).instances.find((item: any) => item.instanceId === "pi-agent");
    const modelSelection = { instanceId: "pi-agent", model: pi.models.default };
    const actor = (await api("POST", "/api/bots", { name: "Ordinary caller", section: "Design", modelSelection }, 201)).bot;
    const peers = [];
    for (let i = 0; i < 6; i++) peers.push((await api("POST", "/api/bots", { name: `Peer ${i}`, section: "Engineering", modelSelection }, 201)).bot);
    const peer = peers[0];
    await api("PATCH", `/api/bots/${actor.id}`, { soul: "ACTOR_ROLE_ONLY", description: "DISPLAY_DESCRIPTION_ONLY", approvalMode: "full" });
    await api("PATCH", `/api/bots/${peer.id}`, { soul: "FULL_PEER_ROLE " + "role ".repeat(100), description: "PUBLIC_PEER_BLURB" });
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [peer.id]: { steps: [], reply: "ACCOUNT_NEEDLE reply body" } }));
    await api("POST", `/api/bots/${peer.id}/messages`, { text: "ACCOUNT_NEEDLE user body" }, 202);
    await expect.poll(async () => (await api("GET", "/api/bots")).bots.find((bot: any) => bot.id === peer.id).busy, { timeout: 20_000 }).toBeFalsy();
    const routine = (await api("POST", "/api/routines", { name: "Peer summary", botId: peer.id, target: "bot", prompt: "PRIVATE_ROUTINE_PROMPT",
      schedule: { type: "daily", time: "09:00", weekdays: [1] }, runOn: "maus", durationMinutes: 30, enabled: false }, 201)).routine;
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [actor.id]: {
      steps: [
        { tool: "list_bots", arguments: { bot_id: peer.id } },
        { tool: "session_search", arguments: { scope: "account", query: "ACCOUNT_NEEDLE" } },
        { tool: "trigger_info", arguments: { action: "list", for_bot_id: peer.id } },
      ], readyFile: ready, gateFile: gate, reply: "Capability verification complete.",
    } }));
    await api("POST", `/api/bots/${actor.id}/messages`, { text: "Check peer profile and earlier messages. Resume my paused schedule." }, 202);
    await expect.poll(() => existsSync(ready), { timeout: 30_000 }).toBe(true);
    const trace = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    token = trace.integrations.agents.env.AI_BOT_COMMS_TOKEN;
    const source = { fromBotId: actor.id, fromThreadId: actor.threadId };
    const query = new URLSearchParams(source).toString();
    const profile = (await api("GET", `/api/internal/agents?${query}&forBotId=${peer.id}`, undefined, 200, true)).bot;
    expect(profile.soul).toContain("FULL_PEER_ROLE");
    expect(profile).not.toHaveProperty("description");
    const list = await api("GET", `/api/internal/agents?${query}`, undefined, 200, true);
    expect(list.sections).toContain("Engineering");
    expect(list.bots.find((bot: any) => bot.id === peer.id).personaSummary).toHaveLength(120);
    const prompt = readFileSync(join(fixture.info.dataDir, "pi-prompts.jsonl"), "utf8").split("\n").filter(Boolean)
      .map((row) => JSON.parse(row)).findLast((row: any) => row.botId === actor.id);
    expect(prompt.systemPrompt).toContain("ACTOR_ROLE_ONLY");
    expect(prompt.systemPrompt).not.toMatch(/DISPLAY_DESCRIPTION_ONLY|PUBLIC_PEER_BLURB/);
    const found = await api("GET", `/api/internal/session-search?${query}&scope=account&q=ACCOUNT_NEEDLE&forBotId=${peer.id}`, undefined, 200, true);
    expect(found.hits.some((hit: any) => hit.role === "user")).toBe(true);
    expect(found.hits.some((hit: any) => hit.role === "bot")).toBe(true);
    const hit = found.hits[0];
    const body = await api("GET", `/api/internal/session-read?${query}&scope=account&threadId=${hit.threadId}&messageId=${hit.messageId}`, undefined, 200, true);
    expect(body.text).toContain("ACCOUNT_NEEDLE");
    expect(body).not.toHaveProperty("tool");
    const own = await api("GET", `/api/internal/session-search?${query}&q=ACCOUNT_NEEDLE`, undefined, 200, true);
    expect(own.hits).toEqual([]);
    const summary = await api("GET", `/api/internal/triggers?${query}&forBotId=${peer.id}&triggerId=${routine.id}`, undefined, 200, true);
    expect(summary.trigger).toMatchObject({ name: "Peer summary", enabled: false });
    expect(JSON.stringify(summary)).not.toMatch(/PRIVATE_ROUTINE_PROMPT|instructions|recentFires|latestRun/);
    await api("GET", `/api/internal/triggers?${query}&forBotId=${peer.id}&triggerId=${routine.id}&includeAddress=1`, undefined, 403, true);
    const ownRoutine = (await api("POST", "/api/routines", { name: "Own task", botId: actor.id, target: "bot", prompt: "OWN_ROUTINE_PROMPT",
      schedule: { type: "daily", time: "09:00", weekdays: [1] }, runOn: "maus", durationMinutes: 30, enabled: false }, 201)).routine;
    expect((await api("GET", `/api/internal/triggers?${query}&triggerId=${ownRoutine.id}`, undefined, 200, true)).trigger.instructions).toBe("OWN_ROUTINE_PROMPT");
    await api("POST", "/api/internal/trigger-requests", { ...source, action: "resume", triggerId: ownRoutine.id }, 201, true);
    await api("POST", "/api/internal/trigger-requests", { ...source, forBotId: peer.id, action: "resume", triggerId: routine.id }, 403, true);
    const change = (changes: unknown, expected = 201) => api("POST", "/api/internal/profile-requests", { ...source, forBotId: peer.id, changes, reason: "User requested" }, expected, true);
    await change({ name: "Renamed peer", soul: "UPDATED_ROLE" });
    for (const changes of [{ name: "Do not apply", title: "Forbidden" }, { description: "Forbidden" }, { notifications: false }]) await change(changes, 403);
    const setting = (id: string, value: unknown, expected = 200) => api("POST", "/api/internal/app-settings", { action: "set", id, value: JSON.stringify(value) }, expected, true);
    await setting("bots.avatar", { botId: actor.id, mascotBody: "star", mascotBodyColor: "#12ab34" });
    await setting("bots.settings", { botId: actor.id, voice: "Warm", notifications: false });
    await setting("bots.sidebarHidden", { botId: actor.id, hidden: true }, 404);
    await setting("sidebar.showHelper", false, 404);
    await setting("bots.settings", { botId: peer.id, voice: "Forbidden" }, 403);
    await setting("bots.approvalModes", { botId: actor.id, mode: "full" }, 403);
    await setting("bots.groups", { Forbidden: [actor.id] }, 403);
    const room = await api("POST", "/api/internal/create-room", { ...source, name: "Six members", memberIds: peers.slice(0, 5).map((bot) => bot.id) }, 201, true);
    expect(room.memberCount).toBe(6);
    await api("POST", "/api/internal/manage-room", { ...source, roomId: room.id, action: "add_members", memberIds: [peers[5].id] }, 400, true);
    await api("POST", "/api/internal/manage-room", { ...source, roomId: room.id, action: "remove_members", memberIds: [peers[4].id] }, 200, true);
    await api("POST", "/api/internal/manage-room", { ...source, roomId: room.id, action: "add_members", memberIds: [peers[5].id] }, 200, true);
    await api("POST", "/api/internal/create-room", { ...source, name: "Too many", memberIds: peers.map((bot) => bot.id) }, 400, true);
    await api("POST", "/api/internal/bot-deletion-requests", { ...source, targetBotId: peer.id, reason: "Forbidden" }, 403, true);
    await api("POST", "/api/internal/team-setup-requests", { ...source, plan: { operations: [] } }, 403, true);
    const updated = (await api("GET", "/api/bots")).bots;
    expect(updated.find((bot: any) => bot.id === peer.id)).toMatchObject({ name: "Renamed peer", soul: "UPDATED_ROLE" });
    expect(updated.find((bot: any) => bot.id === actor.id)).toMatchObject({ mascotBody: "star", voice: "Warm", notifications: false });
    expect(updated.find((bot: any) => bot.id === actor.id)?.sidebarHidden).not.toBe(true);
    writeFileSync(gate, "finish");
    await expect.poll(async () => (await api("GET", "/api/bots")).bots.every((bot: any) => !bot.busy), { timeout: 20_000 }).toBe(true);
    await api("GET", `/api/internal/agents?${query}`, undefined, 401, true);
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [actor.id]: { steps: [], reply: "Room verification complete." } }));
    await api("POST", `/api/groups/${room.id}/messages`, { text: "Verify the room role." }, 202);
    await expect.poll(async () => (await api("GET", "/api/bots")).bots.every((bot: any) => !bot.busy), { timeout: 20_000 }).toBe(true);
    const roomPrompt = readFileSync(join(fixture.info.dataDir, "pi-prompts.jsonl"), "utf8").split("\n").filter(Boolean)
      .map((row) => JSON.parse(row)).findLast((row: any) => row.botId === actor.id && row.threadId !== actor.threadId);
    expect(roomPrompt?.systemPrompt).toContain("ACTOR_ROLE_ONLY");
    expect(roomPrompt.systemPrompt).not.toMatch(/DISPLAY_DESCRIPTION_ONLY|PUBLIC_PEER_BLURB/);
    expect(readFileSync(fixture.info.logPath, "utf8")).not.toMatch(/ReferenceError|change listener threw/);
  } catch (error) {
    const bots = (await api("GET", "/api/bots")).bots;
    const actor = bots.find((bot: any) => bot.name === "Ordinary caller");
    const messages = actor ? (await api("GET", `/api/threads/${actor.threadId}/messages`)).messages : [];
    const trace = existsSync(fixture.turnTracePath) ? JSON.parse(readFileSync(fixture.turnTracePath, "utf8")) : {};
    writeFileSync(".aibot-scratch/verify-evidence/grok-permissions-20261201/runtime-failure.json", JSON.stringify({ messages, tools: trace.tools, log: readFileSync(fixture.info.logPath, "utf8") }, null, 2));
    throw error;
  } finally {
    writeFileSync(gate, "finish");
    await fixture.close();
    await removeTempDir(temp);
  }
}, 90_000);
