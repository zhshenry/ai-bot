import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../scripts/control-ai-bot.ts";
import type { HandoffView } from "./coordinator.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";
import { openSse } from "./testing/sse.ts";

const TEST_CAPABILITY_KEY = "notification-routing-fixture-capability";
const TAGGED_REPLY = "Draft is up.\n\n@you three open questions are blocking Section 2 & 3.";

const PEER_REPLY = "The fixture report is ready.";
let fixture: VerificationServer;
let tasks: ReturnType<typeof piTaskFixture>;
let base: string;

const api = async (
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: any }> => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, body: response.status === 204 ? null : await response.json() };
};

const capability = async (
  botId: string,
  threadId: string,
  kind: "agents" | "computer" = "agents",
): Promise<Record<string, string>> => {
  const minted = await api(
    "POST",
    "/api/testing/internal-capability",
    { botId, threadId, kind },
    { "x-ai-bot-test-capability": TEST_CAPABILITY_KEY },
  );
  expect(minted.status).toBe(201);
  return { authorization: `Bearer ${minted.body.token}` };
};

const state = async (messages = 40) => (await api("GET", `/api/bots?messages=${messages}`)).body;
const botState = async (botId: string) =>
  (await state(40)).bots.find((candidate: { id: string }) => candidate.id === botId);
const groupState = async (groupId: string) =>
  (await state(40)).groups.find((candidate: { id: string }) => candidate.id === groupId);

const createBot = async (name: string, behavior: "quick" | "tagger" | "stuck" | "curious" | "capped" = "quick") => {
  const created = await api("POST", "/api/bots", { name, notifications: true });
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  const bot = created.body.bot;
  const plan = behavior === "tagger" ? { reply: TAGGED_REPLY }
    : behavior === "stuck" ? { gateFile: join(fixture.info.dataDir, bot.id + ".gate") }
    : behavior === "capped" ? { error: "You have reached your usage limit." }
    : behavior === "curious" ? { steps: [{ tool: "ask_user", arguments: { questions: [{ question: "Which color?", options: [{ label: "Red" }, { label: "Blue" }] }] } }] }
    : { reply: PEER_REPLY };
  tasks.setPlan(bot.id, plan);
  return bot;
};

function coordinate(botId: string, peerId: string, consult: boolean, failed = false) {
  tasks.setPlan(botId, { turns: [
    { steps: [{ tool: "coordinate_bots", arguments: { bot_ids: [peerId], message: "Check the fixture report.", consult } }], reply: "Requested the report." },
    { expectContextIncludes: [failed ? "usage limit" : PEER_REPLY], reply: failed ? "Reviewed the delegation failure." : "Reviewed the result." },
  ] });
}

const cleanup = async (groupIds: Array<string | undefined>, botIds: string[]) => {
  for (const groupId of groupIds) {
    if (groupId) await api("POST", `/api/groups/${groupId}/interrupt`, {}).catch(() => undefined);
  }
  for (const botId of botIds) await api("POST", `/api/bots/${botId}/interrupt`, {}).catch(() => undefined);
  for (const groupId of groupIds) {
    if (groupId) await api("DELETE", `/api/groups/${groupId}`).catch(() => undefined);
  }
  for (const botId of botIds) await api("DELETE", `/api/bots/${botId}`).catch(() => undefined);
};

beforeAll(async () => {
  fixture = await launchVerificationServer({ AI_BOT_TEST_INTERNAL_CAPABILITY_KEY: TEST_CAPABILITY_KEY }, undefined, undefined, undefined, undefined, { scripted: true });
  base = fixture.info.url;
  tasks = piTaskFixture(fixture.info.dataDir, api);
}, 45_000);

afterAll(async () => { await fixture?.close(); });

describe("an ordinary turn still announces itself", () => {
  it("badges the bot and banners the person when a person asked", async () => {
    const bot = await createBot("Herald", "quick");
    const stream = await openSse(`${base}/api/events`);
    try {
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "how did it go?" })).status).toBe(202);

      const frame = await stream.until(
        (candidate) =>
          candidate.kind === "notify" &&
          candidate.notification?.kind === "done" &&
          candidate.notification?.botId === bot.id,
        20_000,
      );
      expect(frame.notification).toMatchObject({ threadId: bot.threadId, title: "Herald finished" });
      expect(frame.notification.body).toContain(PEER_REPLY);
      expect(frame.notification.groupId).toBeUndefined();
      await expect.poll(async () => (await botState(bot.id))?.unread, { timeout: 20_000 }).toBe(true);
    } finally {
      stream.close();
      await cleanup([], [bot.id]);
    }
  }, 40_000);
});

describe("a room turn belongs to the room", () => {
  it("leaves the speaking bot's own thread unread-free while the room lights up", async () => {
    const bot = await createBot("Roomie", "quick");
    let roomId: string | undefined;
    try {
      const room = (await api("POST", "/api/groups", {
        name: "Standup",
        memberIds: [bot.id],
        setup: { bulletin: "", defaultResponder: { kind: "everyone" } },
      })).body.group;
      roomId = room.id;
      expect((await api("POST", `/api/groups/${room.id}/messages`, { text: "status?" })).status).toBe(202);

      await expect.poll(async () => {
        const current = await groupState(room.id);
        const replied = (current?.messages ?? []).some(
          (message: { kind: string; role?: string }) => message.kind === "text" && message.role === "bot",
        );
        return { working: current?.working, replied };
      }, { timeout: 20_000 }).toEqual({ working: false, replied: true });

      expect((await groupState(room.id))?.unread).toBe(true);
      expect((await botState(bot.id))?.unread).toBeFalsy();
    } finally {
      await cleanup([roomId], [bot.id]);
    }
  }, 40_000);

  it("sends a sign-in request raised mid-room to the room, not to the bot's DM", async () => {
    const bot = await createBot("Handsy", "stuck");
    let roomId: string | undefined;
    try {
      // a sign-in needs a place to sign in on: this bot works in its built-in browser
      expect((await api("PATCH", "/api/config", { features: { browser: true } })).status).toBe(200);
      const placed = await api("PATCH", `/api/bots/${bot.id}`, { computer: "browser" });
      expect(placed.status, JSON.stringify(placed.body)).toBe(200);
      const room = (await api("POST", "/api/groups", {
        name: "War Room",
        memberIds: [bot.id],
        setup: { bulletin: "", defaultResponder: { kind: "everyone" } },
      })).body.group;
      roomId = room.id;
      expect((await api("POST", `/api/groups/${room.id}/messages`, { text: "take the wheel" })).status).toBe(202);
      // the room must actually own the bot before it asks the person to sign in
      await expect.poll(async () => (await groupState(room.id))?.busyBotId, { timeout: 20_000 }).toBe(bot.id);

      const stream = await openSse(`${base}/api/events`);
      try {
        const asked = await api(
          "POST",
          "/api/internal/request-sign-in",
          { site: "example.com", reason: "the login page wants a code" },
          await capability(bot.id, room.threadId),
        );
        expect(asked.status).toBe(201);

        const frame = await stream.until(
          (candidate) => candidate.kind === "notify" && candidate.notification?.kind === "sign-in",
          15_000,
        );
        expect(frame.notification).toMatchObject({
          botId: bot.id,
          threadId: room.threadId,
          groupId: room.id,
          title: "Handsy in War Room needs you to sign in to example.com",
          body: "the login page wants a code",
        });
        expect(frame.notification.threadId).not.toBe(bot.threadId);
      } finally {
        stream.close();
      }
    } finally {
      await api("PATCH", "/api/config", { features: { browser: false } }).catch(() => undefined);
      await cleanup([roomId], [bot.id]);
    }
  }, 45_000);
});

describe("a reply that tags the person", () => {
  it("buzzes once from a room, as a mention that names the room", async () => {
    const bot = await createBot("Tagger", "tagger");
    let roomId: string | undefined;
    const stream = await openSse(`${base}/api/events`);
    try {
      const room = (await api("POST", "/api/groups", {
        name: "Spec Review",
        memberIds: [bot.id],
        setup: { bulletin: "", defaultResponder: { kind: "everyone" } },
      })).body.group;
      roomId = room.id;
      expect((await api("POST", `/api/groups/${room.id}/messages`, { text: "where are we?" })).status).toBe(202);

      const frame = await stream.until(
        (candidate) => candidate.kind === "notify" && candidate.notification?.botId === bot.id,
        20_000,
      );
      expect(frame.notification).toEqual({
        kind: "mention",
        botId: bot.id,
        botName: "Tagger",
        threadId: room.threadId,
        groupId: room.id,
        title: "Tagger in Spec Review mentioned you",
        body: "@you three open questions are blocking Section 2 & 3.",
        id: expect.any(String),
        at: expect.any(Number),
        read: false,
      });
      await expect.poll(async () => (await groupState(room.id))?.working, { timeout: 20_000 }).toBe(false);
      const frames = stream.frames.filter(
        (candidate) => candidate.kind === "notify" && candidate.notification?.botId === bot.id,
      );
      expect(frames.map((candidate) => candidate.notification.kind)).toEqual(["mention"]);
    } finally {
      stream.close();
      await cleanup([roomId], [bot.id]);
    }
  }, 45_000);

  it("stays an ordinary finished notice in a 1:1 thread", async () => {
    const bot = await createBot("Solo Tagger", "tagger");
    const stream = await openSse(`${base}/api/events`);
    try {
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "where are we?" })).status).toBe(202);
      const frame = await stream.until(
        (candidate) =>
          candidate.kind === "notify" &&
          candidate.notification?.kind === "done" &&
          candidate.notification?.botId === bot.id,
        20_000,
      );
      expect(frame.notification.body).toContain("@you three open questions");
      await expect.poll(async () => (await botState(bot.id))?.busy, { timeout: 20_000 }).toBeFalsy();
      const kinds = stream.frames
        .filter((candidate) => candidate.kind === "notify" && candidate.notification?.botId === bot.id)
        .map((candidate) => candidate.notification.kind);
      expect(kinds).toEqual(["done"]);
    } finally {
      stream.close();
      await cleanup([], [bot.id]);
    }
  }, 45_000);
});

describe("bot-to-bot coordination is recorded, not announced", () => {
  const handoffs = () => readHandoffs(fixture.info.dataDir);
  const consultation = async (requestId: string) => {
    await expect.poll(() => handoffs().some((node) => node.id === requestId), { timeout: 15_000 }).toBe(true);
    return handoffs().find((node) => node.id === requestId)!;
  };

  it("runs a consultation round trip with no badge or banner for the peer, and resumes the asker once", async () => {
    const peer = await createBot("Ink", "quick");
    const asker = await createBot("Pen");
    coordinate(asker.id, peer.id, true);
    const stream = await openSse(`${base}/api/events`);
    try {
      // Seeded unread, or the "no badge" checks below would pass for a hop that had just cleared it.
      expect((await api("PATCH", `/api/bots/${peer.id}`, { unread: true })).status).toBe(200);
      expect((await botState(peer.id))?.unread).toBe(true);
      const peerConversation = (await botState(peer.id)).messages;

      expect((await api("POST", `/api/bots/${asker.id}/messages`, { text: "Pen, ask Ink whether it can take the deploy." })).status).toBe(202);
      await expect.poll(async () => ((await botState(asker.id))?.messages ?? []).some(
        (message: { text?: string }) => message.text === "Reviewed the result.",
      ), { timeout: 40_000 }).toBe(true);
      const exchange = () => handoffs().filter((node) => node.botId === asker.id || node.botId === peer.id);
      await expect.poll(() => exchange().map((node) => node.status), { timeout: 20_000 }).toEqual(["completed", "completed"]);
      const [root, consult] = exchange() as [HandoffView, HandoffView];
      expect(root).toMatchObject({ botId: asker.id, threadId: asker.threadId });
      expect(root.parentId).toBeUndefined();
      expect(consult).toMatchObject({ botId: peer.id, parentId: root.id, mode: "consult", reply: "resume", result: expect.stringContaining(PEER_REPLY) });

      const current = await state(40);
      const ink = current.bots.find((candidate: { id: string }) => candidate.id === peer.id);
      expect(consult.threadId).not.toBe(peer.threadId);
      expect(ink.tasks.find((task: { threadId: string }) => task.threadId === consult.threadId)?.openedBy)
        .toMatchObject({ botId: asker.id, kind: "work" });
      expect(ink.messages).toEqual(peerConversation);
      expect(current.groups.find((group: { dm?: boolean }) => group.dm === true)).toBeUndefined();
      const pen = current.bots.find((candidate: { id: string }) => candidate.id === asker.id);
      const replied = pen.messages.find(
        (message: { kind: string; tool?: { name?: string } }) => message.kind === "activity" && message.tool?.name === "Ink replied",
      );
      expect(replied?.tool?.output).toContain(PEER_REPLY);
      expect(replied?.threadRef).toMatchObject({ botId: peer.id, threadId: consult.threadId });
      expect(ink.unread).toBe(true);

      // A unique bot patch is an SSE ordering barrier: once seen, every notification this exchange raised is in `frames`.
      expect((await api("PATCH", `/api/bots/${asker.id}`, { name: "Pen observed" })).status).toBe(200);
      await stream.until(
        (candidate) => candidate.kind === "bot" && candidate.bot?.id === asker.id && candidate.bot?.name === "Pen observed",
      );
      const notified = stream.frames.filter((candidate) => candidate.kind === "notify").map((candidate) => candidate.notification);
      expect(notified.filter((notification) => notification?.botId === peer.id), JSON.stringify(notified)).toEqual([]);
      expect(notified.every((notification) => notification?.botId === asker.id && notification?.threadId === asker.threadId), JSON.stringify(notified)).toBe(true);
      // The hand-off turn is not the end of the job: no "done" then, and none when the results come back to the bot that
      // asked. One "done", with the reviewed answer.
      expect(notified.map((notification) => notification?.kind), JSON.stringify(notified)).toEqual(["done"]);
      expect(notified[0]).toMatchObject({ title: "Pen finished", body: expect.stringContaining("Reviewed the result.") });
    } finally {
      stream.close();
      await cleanup([], [asker.id, peer.id]);
    }
  }, 60_000);

  const delegate = async (behavior: "quick" | "capped") => {
    const employee = await createBot("Ink", behavior);
    const lead = await createBot("Pen");
    coordinate(lead.id, employee.id, false, behavior === "capped");
    const stream = await openSse(`${base}/api/events`);
    expect((await api("POST", `/api/bots/${lead.id}/messages`, { text: "Pen, hand the export to Ink." })).status).toBe(202);
    const work = () => handoffs().find((node) => node.botId === employee.id);
    await expect.poll(() => work()?.status, { timeout: 30_000 }).toMatch(/^(completed|failed)$/);
    await stream.until((candidate) => candidate.kind === "notify" && candidate.notification?.botId === lead.id && candidate.notification?.kind === "done", 30_000);
    // A unique bot patch is an SSE ordering barrier: once seen, every notification this job raised is in `frames`.
    expect((await api("PATCH", `/api/bots/${lead.id}`, { name: "Pen observed" })).status).toBe(200);
    await stream.until((candidate) => candidate.kind === "bot" && candidate.bot?.id === lead.id && candidate.bot?.name === "Pen observed");
    const notified = stream.frames.filter((candidate) => candidate.kind === "notify").map((candidate) => candidate.notification);
    stream.close();
    return { lead, employee, work: work()!, notified };
  };

  it("tells the person once, from the lead, when work a lead handed an employee is done", async () => {
    const { lead, employee, work, notified } = await delegate("quick");
    try {
      expect(work).toMatchObject({ mode: "work", status: "completed" });
      expect(notified.filter((notification) => notification?.botId === employee.id), JSON.stringify(notified)).toEqual([]);
      expect(notified.map((notification) => [notification?.botId, notification?.kind]), JSON.stringify(notified)).toEqual([[lead.id, "done"]]);
      expect(notified[0]).toMatchObject({ threadId: lead.threadId, title: "Pen finished", body: expect.stringContaining("Reviewed the result.") });
    } finally {
      await cleanup([], [lead.id, employee.id]);
    }
  }, 60_000);

  it("reports an employee stopped by its usage cap to the lead's conversation, and the person still hears of the cap", async () => {
    const { lead, employee, work, notified } = await delegate("capped");
    try {
      expect(work).toMatchObject({ status: "failed" });
      const leadLines = (await api("GET", `/api/threads/${lead.threadId}/messages`)).body.messages as Array<{ kind: string; text?: string; tool?: { name?: string; ok?: boolean } }>;
      expect(leadLines.some((line) => line.kind === "activity" && line.tool?.name?.startsWith("Ink — failed") && /usage limit/.test(line.tool.name)), JSON.stringify(leadLines)).toBe(true);
      expect(leadLines.at(-1)?.kind === "digest" ? leadLines.at(-2)?.text : leadLines.at(-1)?.text).toContain("Reviewed the delegation failure.");
      const fromEmployee = notified.filter((notification) => notification?.botId === employee.id);
      expect(fromEmployee.map((notification) => notification?.kind), JSON.stringify(notified)).toEqual(["notice"]);
      expect(fromEmployee[0]?.body).toContain("reached its limit");
      expect(notified.filter((notification) => notification?.botId === lead.id).map((notification) => notification?.kind), JSON.stringify(notified)).toEqual(["done"]);
    } finally {
      await cleanup([], [lead.id, employee.id]);
    }
  }, 60_000);

  it("does not announce results coming back into a thread a bot opened", async () => {
    const boss = await createBot("Ledger", "quick");
    const asker = await createBot("Stylus");
    const peer = await createBot("Quill", "quick");
    coordinate(asker.id, peer.id, true);
    const stream = await openSse(`${base}/api/events`);
    try {
      const assigned = await api(
        "POST",
        "/api/internal/coordinate-bots",
        { botIds: [asker.id], message: "Stylus, ask Quill whether the deploy can go.", thread: "standing" },
        await capability(boss.id, boss.threadId),
      );
      expect(assigned.status, JSON.stringify(assigned.body)).toBe(200);
      const work = await consultation(assigned.body.receipts[0].requestId);
      expect(work.threadId).not.toBe(asker.threadId);
      await expect.poll(() => handoffs().some((node) => node.parentId === work.id && node.botId === peer.id), { timeout: 30_000 }).toBe(true);
      await expect.poll(async () => ((await state(40)).bots.find((bot: { id: string }) => bot.id === asker.id)?.tasks ?? [])
        .find((task: { threadId: string }) => task.threadId === work.threadId)?.busy, { timeout: 30_000 }).toBeFalsy();
      await expect.poll(() => handoffs().find((node) => node.id === work.id)?.status, { timeout: 30_000 }).toBe("completed");

      expect((await api("PATCH", `/api/bots/${asker.id}`, { name: "Stylus observed" })).status).toBe(200);
      await stream.until(
        (candidate) => candidate.kind === "bot" && candidate.bot?.id === asker.id && candidate.bot?.name === "Stylus observed",
      );
      const notified = stream.frames.filter((candidate) => candidate.kind === "notify").map((candidate) => candidate.notification);
      expect(notified.filter((notification) => notification?.threadId === work.threadId), JSON.stringify(notified)).toEqual([]);
    } finally {
      stream.close();
      await cleanup([], [boss.id, asker.id, peer.id]);
    }
  }, 90_000);

  it("a retired self-thread raises no notification and a person writing in the main chat still receives one", async () => {
    const bot = await createBot("Margin", "quick");
    const stream = await openSse(`${base}/api/events`);
    try {
      const opened = await api("POST", "/api/internal/threads", { title: "Sort the notes", message: "Sort the notes by date." }, await capability(bot.id, bot.threadId));
      expect(opened).toMatchObject({ status: 410, body: { code: "continuous_chat" } });

      expect((await api("PATCH", `/api/bots/${bot.id}`, { name: "Margin observed" })).status).toBe(200);
      await stream.until((candidate) => candidate.kind === "bot" && candidate.bot?.id === bot.id && candidate.bot?.name === "Margin observed");
      const notified = stream.frames.filter((candidate) => candidate.kind === "notify").map((candidate) => candidate.notification);
      expect(notified.filter(notification => notification?.botId === bot.id)).toEqual([]);
      expect((await api("POST", `/api/bots/${bot.id}/messages`, { text: "and the old ones?", threadId: bot.threadId })).status).toBe(202);
      const frame = await stream.until(candidate => candidate.kind === "notify" && candidate.notification?.threadId === bot.threadId, 20_000);
      expect(frame.notification).toMatchObject({ kind: "done", title: "Margin observed finished" });
    } finally {
      stream.close();
      await cleanup([], [bot.id]);
    }
  }, 45_000);

  it("still announces the person's own next message after a hop that finished", async () => {
    const asker = await createBot("Nib", "quick");
    const peer = await createBot("Vellum", "quick");
    const stream = await openSse(`${base}/api/events`);
    try {
      const asked = await api(
        "POST",
        "/api/internal/coordinate-bots",
        { botIds: [peer.id], message: "Vellum, is the branch green?", consult: true },
        await capability(asker.id, asker.threadId),
      );
      expect(asked.status, JSON.stringify(asked.body)).toBe(200);
      expect(asked.body.receipts[0]).toMatchObject({ botId: peer.id, outcome: "queued" });
      const consult = await consultation(asked.body.receipts[0].requestId);
      expect(consult.threadId).not.toBe(peer.threadId);
      await expect.poll(() => handoffs().find((node) => node.id === consult.id)?.status, { timeout: 20_000 }).toBe("completed");
      expect((await botState(peer.id))?.unread).toBeFalsy();

      expect((await api("POST", `/api/bots/${peer.id}/messages`, { text: "and for me?" })).status).toBe(202);
      const frame = await stream.until(
        (candidate) =>
          candidate.kind === "notify" &&
          candidate.notification?.kind === "done" &&
          candidate.notification?.botId === peer.id,
        20_000,
      );
      expect(frame.notification.threadId).toBe(peer.threadId);
      await expect.poll(async () => (await botState(peer.id))?.unread, { timeout: 20_000 }).toBe(true);
    } finally {
      stream.close();
      await cleanup([], [asker.id, peer.id]);
    }
  }, 45_000);

  it("still announces the person's own next message after a hop that never started", async () => {
    const asker = await createBot("Quire", "quick");
    const peer = await createBot("Folio", "quick");
    const stream = await openSse(`${base}/api/events`);
    try {
      // An engine that is not there: the consultation is accepted, and its turn cannot start.
      expect((await api("PATCH", `/api/bots/${peer.id}`, {
        modelSelection: { instanceId: "ghost", model: "ghost-1" },
      })).status).toBe(200);
      const asked = await api(
        "POST",
        "/api/internal/coordinate-bots",
        { botIds: [peer.id], message: "Folio, still there?", consult: true },
        await capability(asker.id, asker.threadId),
      );
      expect(asked.status, JSON.stringify(asked.body)).toBe(200);
      expect(asked.body.receipts[0]).toMatchObject({ botId: peer.id, outcome: "queued" });
      const consult = await consultation(asked.body.receipts[0].requestId);
      expect(consult.threadId).not.toBe(peer.threadId);
      expect((await botState(peer.id))?.unread).toBeFalsy();

      expect((await api("PATCH", `/api/bots/${peer.id}`, {
        modelSelection: { instanceId: "pi-agent", model: "fixture-model" },
      })).status).toBe(200);
      expect((await api("POST", `/api/bots/${peer.id}/messages`, { text: "back? tell me when" })).status).toBe(202);
      const frame = await stream.until(
        (candidate) =>
          candidate.kind === "notify" &&
          candidate.notification?.kind === "done" &&
          candidate.notification?.botId === peer.id,
        20_000,
      );
      expect(frame.notification.threadId).toBe(peer.threadId);
      await expect.poll(async () => (await botState(peer.id))?.unread, { timeout: 20_000 }).toBe(true);
    } finally {
      stream.close();
      await cleanup([], [asker.id, peer.id]);
    }
  }, 45_000);

  it("still buzzes when a peer's turn stops to ask the person a question", async () => {
    const asker = await createBot("Quill", "quick");
    const peer = await createBot("Sage", "curious");
    // On "Ask for approval" a peer's question is the person's; at Full access its asker answers it instead.
    for (const bot of [asker, peer]) expect((await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "ask", applyToAllThreads: true })).status).toBe(200);
    const stream = await openSse(`${base}/api/events`);
    try {
      const asked = await api(
        "POST",
        "/api/internal/coordinate-bots",
        { botIds: [peer.id], message: "Sage, which colour?", consult: true },
        await capability(asker.id, asker.threadId),
      );
      expect(asked.status, JSON.stringify(asked.body)).toBe(200);
      const workThread = asked.body.receipts[0].threadId as string;
      expect(workThread).not.toBe(peer.threadId);
      const frame = await stream.until(
        (candidate) => candidate.kind === "notify" && candidate.notification?.botId === peer.id,
        20_000,
      );
      expect(frame.notification).toMatchObject({
        kind: "question",
        botId: peer.id,
        threadId: workThread,
        title: "Sage has a question",
      });
      // A new bot's onboarding card sits above it, so take the turn's own.
      const card = ((await api("GET", `/api/threads/${workThread}/messages`)).body.messages as any[]).findLast(
        (message: { kind: string; card?: { title?: string } }) => message.kind === "options" && Boolean(message.card),
      );
      expect(card?.card).toMatchObject({ title: "Your bot has a question", subtitle: "Which color?" });
      expect(((await botState(peer.id))?.messages ?? []).some(
        (message: { kind: string; card?: { subtitle?: string } }) => message.kind === "options" && message.card?.subtitle === "Which color?",
      )).toBe(false);
    } finally {
      stream.close();
      await api("POST", `/api/bots/${peer.id}/interrupt`, {}).catch(() => undefined);
      await cleanup([], [asker.id, peer.id]);
    }
  }, 45_000);
});
