import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../scripts/control-ai-bot.ts";
import type { PiBotPlan } from "../scripts/testing/pi-fixture-plan.ts";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";

const HELD = (name: string) => `${name} is held (stopped by you) — @mention it or say resume`;
let fixture: VerificationServer;
let tasks: ReturnType<typeof piTaskFixture>;
let slowGate: string;

type StateMessage = {
  id: string;
  kind: string;
  role?: string;
  text?: string;
  turnTerminal?: boolean;
  from?: { botId?: string; name?: string };
  tool?: { name?: string; ok?: boolean };
};

const api = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
  const response = await fetch(fixture.info.url + path, {
    method,
    headers: body ? { "content-type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
};

beforeAll(async () => {
  fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  tasks = piTaskFixture(fixture.info.dataDir, api);
  slowGate = join(fixture.info.dataDir, "slow-finish");
});
afterAll(async () => { await fixture?.close(); });

const createBot = async (name: string, behavior: "quick" | "patient" | "narrator" | "passer") => {
  const result = await api("POST", "/api/bots", { name, modelSelection: { instanceId: "pi-agent", model: "fixture-model" }, requireAvailableModel: true });
  expect(result.status, JSON.stringify(result.body)).toBe(201);
  const plans: Record<typeof behavior, PiBotPlan> = {
    quick: { reply: "Ready." },
    patient: { gateFile: slowGate, reply: "Work resumed." },
    narrator: { steps: [
      { tool: "trigger_info", arguments: { action: "list" }, text: "Let me check with @Ann later." },
      { tool: "trigger_info", arguments: { action: "list" }, text: "Should I ask @Ann later?" },
    ], reply: "All done here." },
    passer: { turns: [{ reply: "(pass)" }, { reply: "Result: the title is fixed." }] },
  };
  tasks.setPlan(result.body.bot.id, plans[behavior]);
  return result.body.bot;
};

const createRoom = async (name: string, memberIds: string[], defaultResponder: unknown) =>
  (await api("POST", "/api/groups", { name, memberIds, setup: { bulletin: "", defaultResponder } })).body.group;

const snapshot = async (groupId: string) => {
  const state = (await api("GET", "/api/bots?messages=60")).body;
  const room = state.groups.find((group: { id: string }) => group.id === groupId);
  const messages: StateMessage[] = room?.messages ?? [];
  return { state, room, messages };
};

const send = async (roomId: string, text: string) =>
  expect((await api("POST", `/api/groups/${roomId}/messages`, { text })).status).toBe(202);

const botTexts = (messages: StateMessage[], botId: string) =>
  messages.filter((message) => message.kind === "text" && message.role === "bot" && message.from?.botId === botId);

const chips = (messages: StateMessage[], name: string) =>
  messages.filter((message) => message.kind === "activity" && message.tool?.name === name);

const cleanup = async (roomId: string | undefined, botIds: string[]) => {
  writeFileSync(slowGate, "cleanup");
  if (roomId) await api("POST", `/api/groups/${roomId}/interrupt`, {}).catch(() => undefined);
  if (roomId) await api("DELETE", `/api/groups/${roomId}`).catch(() => undefined);
  for (const botId of botIds) await api("DELETE", `/api/bots/${botId}`).catch(() => undefined);
};

describe("stop @Bot holds one room member", { timeout: 60_000 }, () => {
  it("ends that member's turn, skips it on every route, saves the hold, and brings it back with what it missed", async () => {
    const ann = await createBot("Ann", "quick");
    const bee = await createBot("Bee", "patient");
    const room = await createRoom("Hold room", [ann.id, bee.id], { kind: "everyone" });
    try {
      rmSync(slowGate, { force: true });
      await send(room.id, "@Bee start the long job");
      await expect.poll(async () => (await snapshot(room.id)).room?.busyBotId, { timeout: 15_000 }).toBe(bee.id);

      await send(room.id, "stop @Bee");
      await expect.poll(async () => {
        const { room: current, messages } = await snapshot(room.id);
        return {
          held: Object.keys(current?.holds ?? {}),
          working: current?.working,
          heldChips: chips(messages, HELD("Bee")).length,
          annSpoke: botTexts(messages, ann.id).length > 0,
        };
      }, { timeout: 15_000 }).toEqual({ held: [bee.id], working: false, heldChips: 1, annSpoke: false });

      await send(room.id, "Hello team");
      await expect.poll(async () => {
        const { room: current, messages } = await snapshot(room.id);
        return { working: current?.working, ann: botTexts(messages, ann.id).length, heldChips: chips(messages, HELD("Bee")).length };
      }, { timeout: 15_000 }).toEqual({ working: false, ann: 1, heldChips: 1 });
      const beforeResume = await snapshot(room.id);
      const beeTextsWhileHeld = botTexts(beforeResume.messages, bee.id).length;

      const saved = JSON.parse(readFileSync(join(fixture.info.dataDir, "groups.json"), "utf8"));
      const savedRoom = saved.find((group: { id: string }) => group.id === room.id);
      expect(Object.keys(savedRoom.holds)).toEqual([bee.id]);
      expect(savedRoom.heldMessages[bee.id]).toHaveLength(1);

      writeFileSync(slowGate, "finish");
      await send(room.id, "@Bee resume");
      await expect.poll(async () => {
        const { room: current, messages } = await snapshot(room.id);
        return {
          working: current?.working,
          held: Object.keys(current?.holds ?? {}),
          beeSpoke: botTexts(messages, bee.id).length > beeTextsWhileHeld,
        };
      }, { timeout: 15_000 }).toEqual({ working: false, held: [], beeSpoke: true });
      const resumed = tasks.traces().findLast(row => row.botId === bee.id);
      expect(resumed?.text).toContain("While you were held");
      expect(resumed?.text).toContain("Hello team");
      expect((await snapshot(room.id)).room?.heldMessages?.[bee.id]).toBeUndefined();
    } finally {
      await cleanup(room?.id, [ann.id, bee.id]);
    }
  });

  it("holds and releases one member from its own control", async () => {
    const ann = await createBot("Ann", "quick");
    const bee = await createBot("Bee", "quick");
    const room = await createRoom("Control room", [ann.id, bee.id], { kind: "member", botId: bee.id });
    try {
      const held = await api("POST", `/api/groups/${room.id}/holds`, { botId: bee.id, held: true });
      expect(held.status).toBe(200);
      expect(Object.keys(held.body.group.holds)).toEqual([bee.id]);
      await send(room.id, "Anyone there?");
      await expect.poll(async () => chips((await snapshot(room.id)).messages, HELD("Bee")).length, { timeout: 15_000 }).toBe(1);
      const { messages } = await snapshot(room.id);
      expect(botTexts(messages, bee.id)).toHaveLength(0);
      expect(botTexts(messages, ann.id)).toHaveLength(0);

      expect((await api("POST", `/api/groups/${room.id}/holds`, { botId: "nobody", held: true })).status).toBe(404);
      expect((await api("POST", `/api/groups/${room.id}/holds`, { botId: bee.id })).status).toBe(400);
      const released = await api("POST", `/api/groups/${room.id}/holds`, { botId: bee.id, held: false });
      expect(released.body.group.holds).toEqual({});
      await send(room.id, "Now?");
      await expect.poll(async () => botTexts((await snapshot(room.id)).messages, bee.id).length, { timeout: 15_000 }).toBe(1);
    } finally {
      await cleanup(room?.id, [ann.id, bee.id]);
    }
  });
});

describe("a member's room reply is its final message", { timeout: 60_000 }, () => {
  it("keeps working notes out of the reply: a teammate named in one is not summoned", async () => {
    const nora = await createBot("Nora", "narrator");
    const ann = await createBot("Ann", "quick");
    const room = await createRoom("Notes room", [nora.id, ann.id], { kind: "member", botId: nora.id });
    try {
      await send(room.id, "How is it going?");
      await expect.poll(async () => {
        const { room: current, messages } = await snapshot(room.id);
        return { working: current?.working, final: botTexts(messages, nora.id).find((message) => message.turnTerminal)?.text };
      }, { timeout: 15_000 }).toEqual({ working: false, final: "All done here." });
      const { messages } = await snapshot(room.id);
      const nora_ = botTexts(messages, nora.id);
      expect(nora_.map((message) => [message.text, Boolean(message.turnTerminal)])).toEqual([
        ["Should I ask @Ann later?", false],
        ["All done here.", true],
      ]);
      expect(botTexts(messages, ann.id)).toHaveLength(0);
    } finally {
      await cleanup(room?.id, [nora.id, ann.id]);
    }
  });

  it("re-asks once for a short result when a turn ends without one", async () => {
    const pat = await createBot("Pat", "passer");
    const ann = await createBot("Ann", "quick");
    const room = await createRoom("Pass room", [pat.id, ann.id], { kind: "member", botId: pat.id });
    try {
      await send(room.id, "Did the title get fixed?");
      await expect.poll(async () => {
        const { room: current, messages } = await snapshot(room.id);
        return {
          working: current?.working,
          chip: chips(messages, "Pat finished without a summary — asking for a short result").length,
          final: botTexts(messages, pat.id).at(-1)?.text,
        };
      }, { timeout: 15_000 }).toEqual({ working: false, chip: 1, final: "Result: the title is fixed." });
      expect(botTexts((await snapshot(room.id)).messages, ann.id)).toHaveLength(0);
    } finally {
      await cleanup(room?.id, [pat.id, ann.id]);
    }
  });
});
