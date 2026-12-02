import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../scripts/control-ai-bot.ts";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";

const WAIT_CHIP = (name: string) => `${name} is finishing another conversation — will reply here when free`;

let fixture: VerificationServer;
let tasks: ReturnType<typeof piTaskFixture>;
let patientFinishGate: string;

type StateMessage = {
  id: string;
  kind: string;
  role?: string;
  text?: string;
  from?: { botId?: string; name?: string };
  tool?: { name?: string; ok?: boolean; spoken?: string };
};

const api = async (
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: any }> => {
  const response = await fetch(fixture.info.url + path, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: await response.json() };
};

beforeAll(async () => {
  fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  tasks = piTaskFixture(fixture.info.dataDir, api);
  patientFinishGate = join(fixture.info.dataDir, "patient-finish");
  writeFileSync(patientFinishGate, "ready");
});
afterAll(async () => { await fixture?.close(); });

const createBot = async (name: string, behavior: "quick" | "patient" | "summoner") => {
  const result = await api("POST", "/api/bots", { name });
  expect(result.status).toBe(201);
  const bot = result.body.bot;
  tasks.setPlan(bot.id, behavior === "patient" ? { gateFile: patientFinishGate, reply: "Direct and room work completed." }
    : { reply: behavior === "summoner" ? "Let me pull in @Bee for this." : "Ready." });
  return bot;
};

const snapshot = async (groupId: string) => {
  const state = (await api("GET", "/api/bots?messages=40")).body;
  const room = state.groups.find((group: { id: string }) => group.id === groupId);
  const messages: StateMessage[] = room?.messages ?? [];
  return { state, room, messages };
};

const botBusy = async (botId: string) => {
  const state = (await api("GET", "/api/bots?messages=0")).body;
  return state.bots.find((bot: { id: string }) => bot.id === botId)?.busy;
};

const holdBusy = async (botId: string, text: string) => {
  // This file belongs to this disposable fixture, and every patient turn from the preceding case has settled.
  rmSync(patientFinishGate, { force: true });
  expect((await api("POST", `/api/bots/${botId}/messages`, { text })).status).toBe(202);
  await expect.poll(() => botBusy(botId)).toBe(true);
};

const roundSummary = (messages: StateMessage[], waitedBotId: string) => {
  const waitChip = messages.find((message) =>
    message.kind === "activity" && message.from?.botId === waitedBotId && /another conversation/i.test(message.tool?.name ?? "")
  );
  return {
    waitChip: waitChip?.tool?.name,
    waitChipOk: waitChip?.tool?.ok,
    waitChips: messages.filter((message) =>
      message.kind === "activity" && message.from?.botId === waitedBotId && /another conversation/i.test(message.tool?.name ?? "")
    ).length,
    skipped: messages.some((message) => /skipped this round/i.test(message.tool?.name ?? "")),
    // The slow fixture splits one turn into two text items, so consecutive repeats collapse to the speaker.
    speakers: messages
      .filter((message) => message.kind === "text" && message.role === "bot")
      .map((message) => message.from?.name)
      .filter((name, index, names) => index === 0 || name !== names[index - 1]),
  };
};

const directReply = async (botId: string, text: string) => {
  const bot = (await api("GET", "/api/bots?messages=60")).body.bots.find((item: any) => item.id === botId);
  return tasks.traces().some(row => row.botId === botId && row.threadId === bot.threadId && row.text.includes(text))
    && bot.messages.some((row: StateMessage) => row.role === "bot" && row.text === "Direct and room work completed.");
};

const cleanup = async (roomId: string | undefined, botIds: string[]) => {
  if (roomId) await api("POST", `/api/groups/${roomId}/interrupt`, {}).catch(() => undefined);
  for (const botId of botIds) await api("POST", `/api/bots/${botId}/interrupt`, {}).catch(() => undefined);
  if (roomId) await api("DELETE", `/api/groups/${roomId}`).catch(() => undefined);
  for (const botId of botIds) await api("DELETE", `/api/bots/${botId}`).catch(() => undefined);
  writeFileSync(patientFinishGate, "cleanup complete");
};

const releaseAfterRoomWait = async (roomId: string, botId: string, name: string) => {
  await expect.poll(async () => {
    const { state, room, messages } = await snapshot(roomId);
    const { speakers: _speakers, ...wait } = roundSummary(messages, botId);
    return { working: room?.working, busy: state.bots.find((bot: { id: string }) => bot.id === botId)?.busy, ...wait };
  }, { timeout: 15_000 }).toEqual({
    working: true, busy: true, waitChip: WAIT_CHIP(name), waitChipOk: undefined, waitChips: 1, skipped: false,
  });
  writeFileSync(patientFinishGate, "observed room waiting; finish the direct turn");
};

/** Deliberately slow (real turns held open through a real server): the inner polls take 15s, leaving no headroom in vitest's 20s default. */
describe("chat rooms wait for a member busy elsewhere", { timeout: 45_000 }, () => {
  it("parks on a responder busy in a 1:1, then lets them reply once that turn settles, in order", async () => {
    const busy = await createBot("Busy", "patient");
    const quick = await createBot("Quick", "quick");
    const room = (await api("POST", "/api/groups", {
      name: "Wait chat",
      memberIds: [busy.id, quick.id],
      setup: { bulletin: "", defaultResponder: { kind: "everyone" } },
    })).body.group;

    try {
      await holdBusy(busy.id, "Finish this first");
      expect((await api("POST", `/api/groups/${room.id}/messages`, { text: "Hello team" })).status).toBe(202);
      await releaseAfterRoomWait(room.id, busy.id, "Busy");

      await expect.poll(async () => {
        const { room: current, messages } = await snapshot(room.id);
        return { working: current?.working, ...roundSummary(messages, busy.id) };
      }, { timeout: 15_000 }).toEqual({
        working: false,
        waitChip: WAIT_CHIP("Busy"),
        waitChipOk: true,
        waitChips: 1,
        skipped: false,
        speakers: ["Busy", "Quick"],
      });

      expect(await directReply(busy.id, "Finish this first")).toBe(true);
      expect(await botBusy(busy.id)).toBe(false);
    } finally {
      await cleanup(room?.id, [busy.id, quick.id]);
    }
  });

  it("waits for a teammate summoned by a chained @mention who is busy elsewhere", async () => {
    const ace = await createBot("Ace", "summoner");
    const bee = await createBot("Bee", "patient");
    const room = (await api("POST", "/api/groups", {
      name: "Chained chat",
      memberIds: [ace.id, bee.id],
      setup: { bulletin: "", defaultResponder: { kind: "member", botId: ace.id } },
    })).body.group;

    try {
      await holdBusy(bee.id, "Bee, finish this first");
      expect((await api("POST", `/api/groups/${room.id}/messages`, { text: "Ace, please bring Bee in" })).status).toBe(202);
      await releaseAfterRoomWait(room.id, bee.id, "Bee");

      await expect.poll(async () => {
        const { room: current, messages } = await snapshot(room.id);
        return { working: current?.working, ...roundSummary(messages, bee.id) };
      }, { timeout: 15_000 }).toEqual({
        working: false,
        waitChip: WAIT_CHIP("Bee"),
        waitChipOk: true,
        waitChips: 1,
        skipped: false,
        speakers: ["Ace", "Bee"],
      });

      expect(await directReply(bee.id, "Bee, finish this first")).toBe(true);
    } finally {
      await cleanup(room?.id, [ace.id, bee.id]);
    }
  });
});
