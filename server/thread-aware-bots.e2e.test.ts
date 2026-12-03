import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";
import { openSse } from "./testing/sse.ts";

async function setup() {
  const session = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir } = session.info;
  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(url + path, { method, headers: { origin: url, "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: response.status, body: await response.json() as any };
  };
  const tasks = piTaskFixture(dataDir, call);
  const bot = async (name: string) => {
    const result = await call("POST", "/api/bots", { name, section: "Local", notifications: true });
    expect(result.status).toBe(201);
    return result.body.bot as { id: string; threadId: string };
  };
  const messages = async (id: string) => (await call("GET", `/api/threads/${id}/messages?limit=100`)).body.messages as any[];
  const rows = () => readHandoffs(dataDir);
  const send = (id: string, threadId: string, text: string) => call("POST", `/api/bots/${id}/messages`, { threadId, text });
  const gate = (key: string) => join(dataDir, key + ".gate");
  const release = (key: string) => writeFileSync(gate(key), "release");
  const token = async (threadId: string) => {
    const trace = session.turnTracePath + "." + createHash("sha256").update(threadId).digest("hex");
    await expect.poll(() => existsSync(trace), { timeout: hostTimeout(10_000) }).toBe(true);
    return JSON.parse(readFileSync(trace, "utf8")).integrations.agents.env.AI_BOT_COMMS_TOKEN as string;
  };
  const hold = async (who: { id: string; threadId: string }) => {
    tasks.setPlan(who.id, { gateFile: gate(who.threadId), reply: "Assigned.", resumeReply: "Reviewed." });
    expect((await send(who.id, who.threadId, "Coordinate the local verification.")).status).toBe(202);
    return token(who.threadId);
  };
  const delegate = async (auth: string, id: string, message: string) => {
    const result = await call("POST", "/api/internal/coordinate-bots", { botIds: [id], message }, auth);
    expect(result.status, result.body.error).toBe(200);
    expect(result.body.receipts).toHaveLength(1);
    return rows().find(row => row.id === result.body.receipts[0].requestId)!;
  };
  return { session, url, dataDir, call, tasks, bot, messages, rows, send, gate, release, token, hold, delegate };
}

async function fixture(test: (f: Awaited<ReturnType<typeof setup>>) => Promise<void>) {
  const f = await setup();
  try { await test(f); } finally { await f.session.close(); }
}

it.each([1, 2])("delivers three assignments in order to one teammate work thread at capacity %i", capacity => fixture(async f => {
  const sender = await f.bot("Pam"), recipient = await f.bot("Quinn");
  expect((await f.call("PATCH", "/api/config", { threads: { maxConcurrentPerBot: capacity } })).status).toBe(200);
  const auth = await f.hold(sender);
  const before = await f.messages(recipient.threadId);
  const labels = ["Review A", "Review B", "Review C"];
  f.tasks.setPlan(recipient.id, { byPrompt: labels.map(label => ({ promptIncludes: label, plan: { gateFile: f.gate(label), reply: label + " completed" } })) });
  const stream = await openSse(f.url + "/api/events");
  try {
    const work = [];
    for (const label of labels) work.push(await f.delegate(auth, recipient.id, label));
    const threadId = work[0].threadId;
    expect(work.map(item => item.threadId)).toEqual([threadId, threadId, threadId]);
    expect(threadId).not.toBe(recipient.threadId);
    f.release(sender.threadId);
    for (const [index, item] of work.entries()) {
      await expect.poll(() => f.rows().filter(row => row.botId === recipient.id && row.status === "running").map(row => row.id)).toEqual([item.id]);
      expect(f.rows().filter(row => row.botId === recipient.id && row.status === "queued")).toHaveLength(work.length - index - 1);
      expect((await f.messages(threadId)).find(message => message.roomRequest?.id === item.id && message.roomRequest.phase === "request")).toMatchObject({ from: { botId: sender.id } });
      expect((await f.call("GET", "/api/internal/assignment-status", undefined, await f.token(threadId))).status).toBe(200);
      f.release(labels[index]);
      await expect.poll(() => f.rows().find(row => row.id === item.id)?.status, { timeout: hostTimeout(5_000) }).toBe("completed");
    }
    await expect.poll(async () => (await f.messages(sender.threadId)).filter(m => m.roomRequest?.phase === "result" && m.from?.botId === recipient.id)).toHaveLength(3);
    await expect.poll(async () => (await f.messages(sender.threadId)).some(m => m.text === "Reviewed.")).toBe(true);
    expect((await f.messages(sender.threadId)).filter(m => m.threadRef?.threadId === threadId && m.tool?.name === "Sent to Quinn")).toHaveLength(3);
    expect(stream.frames.filter(frame => frame.kind === "notify" && frame.notification?.botId === recipient.id)).toEqual([]);
    expect(await f.messages(recipient.threadId)).toEqual(before);
  } finally { stream.close(); }
}), 90_000);

it("retains one canonical chat and scopes task listing and closure to the active caller", () => fixture(async f => {
  const sender = await f.bot("Parker"), peer = await f.bot("Quinn"), observer = await f.bot("Rio"), chief = await f.bot("Charlie");
  expect((await f.call("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: true })).status).toBe(200);
  const auth = await f.hold(sender);
  f.tasks.setPlan(peer.id, { gateFile: f.gate("peer"), reply: "Reviewed." });
  const work = await f.delegate(auth, peer.id, "Review this request.");
  const list = async (key: string) => (await f.call("GET", "/api/internal/threads", undefined, key)).body.threads as any[];
  const mine = await list(auth);
  expect(mine.find(row => row.threadId === work.threadId)).toMatchObject({ botId: peer.id, own: false });
  expect(mine.find(row => row.threadId === sender.threadId)).toMatchObject({ own: true });
  expect(mine.map(row => row.threadId)).not.toContain(peer.threadId);
  expect((await list(await f.hold(observer))).map(row => row.threadId)).not.toContain(work.threadId);
  const chiefAuth = await f.hold(chief);
  expect((await list(chiefAuth)).find(row => row.threadId === work.threadId)).toMatchObject({ openedBy: "Parker", own: false });
  for (const key of [auth, chiefAuth]) {
    expect(await f.call("POST", "/api/internal/threads", { title: "Another chat", message: "Start a second chat." }, key)).toMatchObject({ status: 410, body: { code: "continuous_chat" } });
    for (const id of [sender.threadId, peer.threadId, work.threadId]) {
      expect(await f.call("POST", `/api/internal/threads/${id}/close`, {}, key)).toMatchObject({ status: 410, body: { code: "continuous_chat" } });
    }
  }
  for (const id of [sender.threadId, observer.threadId, chief.threadId, "peer"]) f.release(id);
  await expect.poll(() => f.rows().find(row => row.id === work.id)?.status).toBe("completed");
}), 60_000);

it("reports a removed queued destination without writing in the recipient's own chat", () => fixture(async f => {
  const sender = await f.bot("Pam"), peer = await f.bot("Quinn");
  expect((await f.call("PATCH", "/api/config", { threads: { maxConcurrentPerBot: 1 } })).status).toBe(200);
  const held = await f.tasks.completedTask(peer.id, "Another execution");
  const before = await f.messages(peer.threadId);
  f.tasks.setPlan(peer.id, { gateFile: f.gate("occupied"), reply: "Previous work done." });
  expect((await f.send(peer.id, held.threadId, "Continue the previous work.")).status).toBe(202);
  await expect.poll(() => f.tasks.traces().some(row => row.threadId === held.threadId)).toBe(true);
  const work = await f.delegate(await f.hold(sender), peer.id, "Read the queued report.");
  expect(work.status).toBe("queued");
  expect((await f.call("DELETE", `/api/bots/${peer.id}/tasks/${work.threadId}`)).status).toBe(200);
  f.release(sender.threadId); f.release("occupied");
  await expect.poll(() => f.rows().find(row => row.id === work.id)?.status).toBe("cancelled");
  await expect.poll(async () => (await f.messages(sender.threadId)).some(m => m.roomRequest?.id === work.id && m.roomRequest.phase === "result" && m.tool?.ok === false)).toBe(true);
  expect(await f.messages(peer.threadId)).toEqual(before);
}), 60_000);

it("delivers an Ask-mode teammate question with its work thread as the notification target", () => fixture(async f => {
  const sender = await f.bot("Pam"), peer = await f.bot("Sage");
  for (const b of [sender, peer]) expect((await f.call("PATCH", `/api/bots/${b.id}`, { approvalMode: "ask", applyToAllThreads: true })).status).toBe(200);
  f.tasks.setPlan(peer.id, { steps: [{ tool: "ask_user", arguments: { questions: [{ question: "Choose a colour.",
    options: [{ label: "Red" }, { label: "Blue" }] }] } }], reply: "Choice received." });
  const stream = await openSse(f.url + "/api/events");
  try {
    const work = await f.delegate(await f.hold(sender), peer.id, "Ask me which colour.");
    f.release(sender.threadId);
    const message = await stream.until(frame => frame.kind === "notify" && frame.notification?.botId === peer.id, 20_000);
    expect(message.notification).toMatchObject({ kind: "question", threadId: work.threadId });
    expect(work.threadId).not.toBe(peer.threadId);
    expect((await f.messages(work.threadId)).some(m => m.card && !m.card.answered)).toBe(true);
  } finally { stream.close(); }
}), 60_000);

it("keeps cross-thread posts attributed to their sender, deduplicates them and wakes only the chosen execution", () => fixture(async f => {
  const sender = await f.bot("Pam"), peer = await f.bot("Quinn");
  const notes = await f.tasks.completedTask(sender.id, "Notes");
  const auth = await f.hold(sender);
  const post = (body: Record<string, unknown>) => f.call("POST", "/api/internal/post-to-thread", body, auth);
  const input = { toThreadId: notes.threadId, message: "The build is green.", deliveryId: "build-1" };
  expect(await post(input)).toMatchObject({ status: 200, body: { woke: false } });
  expect(await post(input)).toMatchObject({ status: 200, body: { duplicate: true } });
  const noted = (await f.messages(notes.threadId)).filter(m => m.threadPost);
  expect(noted).toHaveLength(1);
  expect(noted[0]).toMatchObject({ role: "bot", kind: "activity", from: { botId: sender.id }, threadPost: { deliveryId: "build-1", fromBotId: sender.id } });
  expect(noted[0].threadPost.seen).toBeFalsy();
  const other = await f.bot("Archived colleague");
  expect((await f.call("PATCH", `/api/bots/${other.id}`, { hidden: true })).status).toBe(200);
  const earlier = await f.messages(other.threadId);
  expect((await post({ toThreadId: other.threadId, message: "Archived destination." })).status).toBeGreaterThanOrEqual(400);
  expect(await f.messages(other.threadId)).toEqual(earlier);
  f.tasks.setPlan(peer.id, { reply: "Disk reviewed." });
  const woken = await post({ toThreadId: peer.threadId, message: "Also check the disk.", wake: true });
  expect(woken, woken.body.error).toMatchObject({ status: 200, body: { threadId: peer.threadId, woke: true } });
  await expect.poll(async () => (await f.messages(peer.threadId)).some(m => m.text === "Disk reviewed.")).toBe(true);
  f.release(sender.threadId);
  f.tasks.setPlan(sender.id, { reply: "Read the note." });
  expect((await f.send(sender.id, notes.threadId, "Read the note in this execution.")).status).toBe(202);
  await expect.poll(async () => (await f.messages(notes.threadId)).find(m => m.threadPost)?.threadPost.seen).toBe(true);
}), 90_000);
