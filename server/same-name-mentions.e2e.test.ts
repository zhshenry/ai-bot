import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer, type VerificationServer } from "../scripts/control-ai-bot.ts";
import { hostTimeout } from "./testing/host-timeout.ts";

const REFUSED = 'Two bots here are named "Marlowe": Marlowe, Analyst and Marlowe, Chief of Staff. Pick the one you mean from the @ list.';
const HOLD = "hold the room for a moment";
const POST = "post the launch update";
const ASK = "ask the Marlowes about the numbers";
const UPDATE = "@Marlowe the launch numbers are in.";
const TAGGED = "@Marlowe can you check the numbers?";

type Bot = { id: string; name: string; threadId: string };
type Message = { role: string; kind?: string; text?: string; from?: { botId: string }; tool?: { name: string } };
type Turn = { botId: string; system: string; prompt: unknown; evidence: Array<{ event: { ok: boolean; output: string } }> };

let fx: VerificationServer;
async function api(method: string, path: string, body?: unknown, app = true) {
  const res = await fetch(fx.info.url + path, { method, headers: { "content-type": "application/json", ...(app ? { origin: fx.info.url } : {}) }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() as any };
}

let lead: Bot, analyst: Bot, chief: Bot;
let room: { id: string; threadId: string }, ops: { id: string; threadId: string };

const planPath = () => join(fx.info.dataDir, "room-plan.json");
const leadGo = () => join(fx.info.dataDir, "lead-go");
const turns = (): Turn[] => existsSync(`${planPath()}.evidence.jsonl`)
  ? readFileSync(`${planPath()}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Turn) : [];
const ran = (bot: Bot) => turns().filter((turn) => turn.botId === bot.id).length;
const create = async (body: Record<string, unknown>) => {
  const created = await api("POST", "/api/bots", body);
  expect(created.status, JSON.stringify(created.body)).toBe(201);
  return created.body.bot as Bot;
};
const transcript = async () =>
  ((await api("GET", `/api/threads/${room.threadId}/messages?limit=200`)).body.messages ?? []) as Message[];
const repliesFrom = async (bot: Bot) => (await transcript()).filter((message) => message.kind === "text" && message.from?.botId === bot.id).length;
const roomNow = async () => ((await api("GET", "/api/bots?messages=0")).body.groups as Array<{ id: string; busyBotId?: string | null; working?: boolean }>)
  .find((group) => group.id === room.id);
const settled = async () => {
  const listed = (await api("GET", "/api/bots?messages=0")).body as { bots: Array<{ busy?: boolean; tasks?: Array<{ busy?: boolean }> }>; groups: Array<{ id: string; working?: boolean; busyBotId?: string | null }> };
  const group = listed.groups.find((one) => one.id === room.id);
  return listed.bots.every((one) => !one.busy && !(one.tasks ?? []).some((task) => task.busy)) && !group?.working && !group?.busyBotId;
};
const say = (text: string, extra: Record<string, unknown> = {}) =>
  api("POST", `/api/groups/${room.id}/messages`, { text, sendId: randomUUID(), ...extra });

beforeAll(async () => {
  fx = await launchVerificationServer(undefined, undefined, undefined, undefined, undefined, { scripted: true });
  lead = await create({ name: "Tessaly", title: "Support lead" });
  analyst = await create({ name: "Marlowe", title: "Analyst" });
  chief = await create({ name: "Marlowe" });
  expect((await api("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: true })).status).toBe(200);
  const made = await api("POST", "/api/groups", { name: "Launch", memberIds: [lead.id, analyst.id, chief.id],
    setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.id } } });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  room = made.body.group;
  const opened = await api("POST", "/api/groups", { name: "Ops", memberIds: [lead.id],
    setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.id } } });
  expect(opened.status, JSON.stringify(opened.body)).toBe(201);
  ops = opened.body.group;
  const post = (extra: Record<string, unknown>) => ({ tool: "post_to_room", arguments: { group_id: room.id, message: UPDATE, ...extra } });
  writeFileSync(planPath(), JSON.stringify({
    [lead.id]: { byPrompt: [
      { promptIncludes: ASK, plan: { reply: TAGGED } },
      { promptIncludes: POST, plan: { steps: [{ ...post({}), expectError: true }, post({ mention_ids: [analyst.id] })], reply: "Posted it." } },
      { promptIncludes: HOLD, plan: { reply: "Holding.", gateFile: leadGo() } },
    ], reply: "Tessaly here." },
    [analyst.id]: { reply: "The analyst here." },
    [chief.id]: { reply: "The chief here." },
  }));
}, hostTimeout(120_000));

afterAll(async () => {
  await fx?.close();
});

it("sends a line with a picked bot to that bot alone, never the older one of the same name", async () => {
  const sent = await say("@Marlowe please check the launch numbers", { mentions: [chief.id] });
  expect(sent.status, JSON.stringify(sent.body)).toBe(202);
  await expect.poll(() => repliesFrom(chief), { timeout: 60_000 }).toBe(1);
  await expect.poll(settled, { timeout: 30_000 }).toBe(true);
  expect(ran(chief)).toBe(1);
  expect(ran(analyst)).toBe(0);
  expect(ran(lead)).toBe(0);
}, hostTimeout(120_000));

it("refuses the shared name typed with no pick, in plain words, before anything is queued", async () => {
  const opened = await say(`@Tessaly ${HOLD}`);
  expect(opened.status, JSON.stringify(opened.body)).toBe(202);
  await expect.poll(async () => (await roomNow())?.busyBotId, { timeout: 30_000 }).toBe(lead.id);

  const refused = await say("@Marlowe are you there?");
  expect(refused.status).toBe(409);
  expect(refused.body.error).toBe(REFUSED);
  const waiting = await say("@Marlowe are the numbers in?", { mentions: [analyst.id] });
  expect(waiting.status, JSON.stringify(waiting.body)).toBe(202);
  expect(waiting.body.queued).toBe(true);

  writeFileSync(leadGo(), "go");
  await expect.poll(() => repliesFrom(analyst), { timeout: 60_000 }).toBe(1);
  await expect.poll(settled, { timeout: 30_000 }).toBe(true);
  const lines = await transcript();
  expect(lines.some((message) => message.text?.includes("are you there?"))).toBe(false);
  expect(lines.filter((message) => message.role === "user").map((message) => message.text)).toEqual([
    "@Marlowe please check the launch numbers", `@Tessaly ${HOLD}`, "@Marlowe are the numbers in?",
  ]);
  expect(ran(analyst)).toBe(1);
  expect(ran(chief)).toBe(1);
}, hostTimeout(120_000));

it("still sends a name only one bot has, and refuses picks that are not a list of ids", async () => {
  const before = ran(lead);
  const sent = await say("@Tessaly how are we doing?");
  expect(sent.status, JSON.stringify(sent.body)).toBe(202);
  await expect.poll(() => ran(lead), { timeout: 60_000 }).toBe(before + 1);
  await expect.poll(settled, { timeout: 30_000 }).toBe(true);
  for (const mentions of ["not-a-list", [42], Array.from({ length: 21 }, (_, i) => `bot-${i}`)]) {
    const bad = await say("@Marlowe hello", { mentions });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toBe("mentions must be a list of up to 20 bot ids");
  }
}, hostTimeout(120_000));

it("tells a bot in a one-to-one chat about the teammate picked, and about both when the name was typed", async () => {
  const chat = lead.threadId;
  const asked = async (text: string, mentions?: string[]) => {
    const before = ran(lead);
    const sent = await api("POST", `/api/bots/${lead.id}/messages`, { text, threadId: chat, ...(mentions ? { mentions } : {}) });
    expect(sent.status, JSON.stringify(sent.body)).toBe(202);
    await expect.poll(() => ran(lead), { timeout: 60_000 }).toBe(before + 1);
    await expect.poll(settled, { timeout: 30_000 }).toBe(true);
    const turn = turns().filter((one) => one.botId === lead.id).at(-1)!;
    return `${turn.system}\n${JSON.stringify(turn.prompt)}`;
  };
  const picked = await asked("can you ask @Marlowe for the launch numbers?", [analyst.id]);
  expect(picked).toContain(`The user named these existing teammates: Marlowe (${analyst.id})`);
  expect(picked).not.toContain(`Marlowe (${chief.id})`);
  const typed = (await asked("can you ask @Marlowe for the launch numbers again?")).match(/The user named these existing teammates: [^.]*\./)?.[0];
  expect(typed).toContain(`Marlowe (${analyst.id})`);
  expect(typed).toContain(`Marlowe (${chief.id})`);
}, hostTimeout(120_000));

it("refuses a bot's post_to_room that tags the shared name, with each bot's id, and posts it again by id", async () => {
  const before = { analyst: ran(analyst), chief: ran(chief), posts: (await transcript()).length };
  const sent = await api("POST", `/api/groups/${ops.id}/messages`, { text: `@Tessaly ${POST}`, sendId: randomUUID() });
  expect(sent.status, JSON.stringify(sent.body)).toBe(202);
  await expect.poll(() => turns().some((turn) => turn.botId === lead.id && JSON.stringify(turn.prompt).includes(POST)), { timeout: 60_000 }).toBe(true);
  await expect.poll(settled, { timeout: 30_000 }).toBe(true);
  const turn = turns().filter((one) => one.botId === lead.id).at(-1)!;
  const [refused, posted] = turn.evidence.map(entry => entry.event);
  expect(refused!.ok).toBe(false);
  expect(refused!.output).toBe(`2 bots in the room "Launch" are named "Marlowe", so nothing was posted: Marlowe, Analyst (id ${analyst.id}); `
    + `Marlowe, Chief of Staff (id ${chief.id}). Post it again with the id of the one you mean in mention_ids.`);
  expect(posted!.ok).toBe(true);
  const lines = await transcript();
  expect(lines.filter((message) => message.text === UPDATE).map((message) => message.from?.botId)).toEqual([lead.id]);
  expect(lines.length).toBe(before.posts + 1);
  expect({ analyst: ran(analyst), chief: ran(chief) }).toEqual({ analyst: before.analyst, chief: before.chief });
}, hostTimeout(120_000));

it("wakes neither bot when a bot's reply tags the shared name, tells the person, and tells every bot here who they are by id", async () => {
  const before = { analyst: ran(analyst), chief: ran(chief) };
  const sent = await say(`@Tessaly ${ASK}`);
  expect(sent.status, JSON.stringify(sent.body)).toBe(202);
  await expect.poll(async () => (await transcript()).some((message) => message.text === TAGGED), { timeout: 60_000 }).toBe(true);
  await expect.poll(settled, { timeout: 30_000 }).toBe(true);
  const lines = await transcript();
  const reply = lines.findIndex((message) => message.text === TAGGED);
  expect(lines.slice(reply + 1).map((message) => message.tool?.name)).toContain('More than one bot here is named "Marlowe", so that mention reached none of them.');
  expect({ analyst: ran(analyst), chief: ran(chief) }).toEqual(before);
  const system = turns().filter((turn) => turn.botId === lead.id && JSON.stringify(turn.prompt).includes(ASK)).at(-1)!.system;
  expect(system).toContain(`Some members here share a name, so an @mention of that name reaches none of them: "Marlowe" is Marlowe, Analyst (id ${analyst.id}); `
    + `Marlowe, Chief of Staff (id ${chief.id}). To bring one in, use coordinate_bots with its id.`);
}, hostTimeout(120_000));

it("refuses a program on the machine with each bot's id, and takes the line again by id", async () => {
  const local = async (method: string, path: string, body?: unknown) => {
    const answer = await api(method, path, body, false);
    expect(answer.status, JSON.stringify(answer.body)).toBeLessThan(300);
    return answer.body;
  };
  const one = (await local("POST", "/api/bots", { name: "Marlowe", title: "Analyst" })).bot as Bot;
  const two = (await local("POST", "/api/bots", { name: "Marlowe", title: "Writer" })).bot as Bot;
  const desk = (await local("POST", "/api/groups", { name: "Desk", memberIds: [one.id, two.id],
    setup: { bulletin: "", defaultResponder: { kind: "mentions" } } })).group as { id: string; threadId: string };
  const refused = await api("POST", `/api/groups/${desk.id}/messages`, { text: "@Marlowe status?" }, false);
  expect(refused.status).toBe(409);
  expect(refused.body.error).toBe(`2 bots in the room "Desk" are named "Marlowe", so nothing was sent: Marlowe, Analyst (id ${one.id}); `
    + `Marlowe, Writer (id ${two.id}). Send it again with the id of the one you mean in mentions.`);
  expect((await local("GET", `/api/threads/${desk.threadId}/messages?limit=50`)).messages).toEqual([]);
  const taken = await api("POST", `/api/groups/${desk.id}/messages`, { text: "@Marlowe status?", mentions: [two.id] }, false);
  expect(taken.status, JSON.stringify(taken.body)).toBe(202);
  await expect.poll(async () => ((await local("GET", "/api/bots?messages=0")).groups as Array<{ id: string; working?: boolean; busyBotId?: string | null }>)
    .some((group) => group.id === desk.id && !group.working && !group.busyBotId), { timeout: 60_000 }).toBe(true);
}, hostTimeout(120_000));
