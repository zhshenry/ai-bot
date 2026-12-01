import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { launchVerificationServer, runControlAiBot, verificationServerArgs, verificationServerEnvironment } from "../scripts/control-ai-bot.ts";
import { waitForExit } from "./testing/cleanup.ts";

it("survives a real server crash: queued sends keep receipts, cancellation and uncertain dispatch never replay", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir, logPath } = fixture.info;
  let restarted: ChildProcess | undefined;
  const evidence: unknown[] = [];
  const api = async (method: string, path: string, body?: unknown, status = 200) => {
    const response = await fetch(`${url}${path}`, {
      method, headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(5_000),
    });
    const result = await response.json() as any;
    if (method !== "GET") evidence.push({ method, path, body, status: response.status, result });
    expect(response.status, JSON.stringify(result)).toBe(status);
    return result;
  };
  // A second person on a paired device: what they queue stays theirs through the wait, the crash and the restart. A row
  // written straight to the database below keeps the older name-only shape.
  const PAIRED = { name: "Chrome on Windows", id: expect.stringMatching(/^p_[\w-]{22}$/) };
  const PAIRED_ROW = { name: "Chrome on Windows" };
  let pairedToken = "";
  const asPairedPerson = async (path: string, body: unknown) => {
    const response = await fetch(`${url}${path}`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${pairedToken}` },
      body: JSON.stringify(body), signal: AbortSignal.timeout(5_000),
    });
    const result = await response.json() as any;
    evidence.push({ method: "POST", as: PAIRED.name, path, body, status: response.status, result });
    expect(response.status, JSON.stringify(result)).toBe(202);
    return result;
  };
  const messages = async (thread: string) => (await api("GET", `/api/threads/${thread}/messages?limit=100`)).messages as any[];
  const prompts = (thread: string): any[] => {
    try {
      return readFileSync(fixture.turnPromptsPath, "utf8").trim().split("\n")
        .map(line => JSON.parse(line)).filter(row => row.threadId === thread);
    }
    catch (error) {
      if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  };
  const journal = () => {
    const db = new DatabaseSync(join(dataDir, "messages.db"), { readOnly: true });
    try { return db.prepare("SELECT id, status FROM chat_followups ORDER BY rowid").all(); }
    finally { db.close(); }
  };
  const restart = async () => {
    const env = verificationServerEnvironment({}, dataDir, Number(new URL(url).port));
    const log = openSync(logPath, "a", 0o600);
    restarted = spawn(process.execPath, verificationServerArgs(env), {
      cwd: fileURLToPath(new URL("..", import.meta.url)), env, stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      expect(restarted?.exitCode, `see ${logPath}`).toBeNull();
      try {
        const health = await fetch(`${url}/api/health`, { signal: AbortSignal.timeout(1_000) }).then(response => response.json()) as { pid?: number };
        return health.pid === restarted?.pid;
      }
      catch { return false; }
    }, { timeout: 20_000 }).toBe(true);
  };
  try {
    await api("PATCH", "/api/config", { language: "en", threads: { maxConcurrentPerBot: 1 } });
    const pairing = await fetch(`${url}/api/auth/pair`, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0.0.0" },
      body: JSON.stringify({ code: (await api("POST", "/api/auth/pairing", {})).code }),
    });
    const paired = await pairing.json() as any;
    expect(pairing.status, JSON.stringify(paired)).toBe(200);
    expect(paired.session.label).toBe(PAIRED.name);
    pairedToken = paired.token;
    const bot = (await api("POST", "/api/bots", { name: "Durable follow-ups" }, 201)).bot;
    const uncertain = (await api("POST", "/api/bots", { name: "Uncertain follow-up" }, 201)).bot;
    const stopped = (await api("POST", "/api/bots", { name: "Stopped follow-up" }, 201)).bot;
    const worker = (await api("POST", "/api/bots", { name: "Channel worker" }, 201)).bot;
    const lostWorker = (await api("POST", "/api/bots", { name: "Lost reply worker" }, 201)).bot;
    const gate = (name: string) => join(dataDir, name + ".gate");
    const ready = (name: string) => gate(name) + ".ready";
    const waitForGate = (name: string) => expect.poll(() => existsSync(ready(name)), { timeout: 15_000 }).toBe(true);
    const holds = (...names: string[]) => ({ script: [
      ...names.map(prompt => ({ key: prompt, match: [prompt], gateFile: gate(prompt), readyFile: ready(prompt) })),
      { key: "reply", match: [], repeat: true, reply: "Fixture task completed." },
    ] });
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({
      [bot.id]: holds("Working before restart"),
      [uncertain.id]: holds("Hold capacity", "A possibly executed action"),
      [stopped.id]: holds("Hold capacity before Stop", "Stop this dispatched follow-up"),
      [worker.id]: holds("Working channel"),
      [lostWorker.id]: holds("Working before the reply target is lost"),
    }));
    const channel = (await api("POST", "/api/groups", {
      name: "Durable channel", memberIds: [worker.id],
      setup: { bulletin: "", defaultResponder: { kind: "member", botId: worker.id } },
    }, 201)).group;

    await api("POST", `/api/bots/${bot.id}/messages`, { text: "Working before restart", threadId: bot.threadId }, 202);
    await waitForGate("Working before restart");
    expect(prompts(bot.threadId)).toHaveLength(1);
    const replyToId = (await messages(bot.threadId)).find((message) => message.role === "user").id;
    const attachments = join(dataDir, "attachments");
    mkdirSync(attachments, { recursive: true });
    const image = join(attachments, "123e4567-e89b-42d3-a456-426614174000.png");
    writeFileSync(image, Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j7f8AAAAASUVORK5CYII=", "base64"));
    const text = `Inspect screenshot after the first task\n\n<attached-image path="${image}" name="fixture.png" />`;
    const body = { text, threadId: bot.threadId, replyToId, sendId: "durable_bot_send_123456", followUp: "queue" };
    const queued = await asPairedPerson(`/api/bots/${bot.id}/messages`, body);
    expect(queued).toMatchObject({ queued: true, queueId: expect.any(String), threadId: bot.threadId });
    const cancelledBody = { ...body, text: `${text}\n\nCancelled task`, sendId: "cancelled_bot_send_123456" };
    const cancelled = await api("POST", `/api/bots/${bot.id}/messages`, cancelledBody, 202);
    await api("DELETE", `/api/bots/${bot.id}/queue/${cancelled.queueId}`, { threadId: bot.threadId });

    await api("POST", `/api/bots/${uncertain.id}/messages`, { threadId: uncertain.threadId, text: "Hold capacity" }, 202);
    await waitForGate("Hold capacity");
    const uncertainBody = { threadId: uncertain.threadId, text: "A possibly executed action", sendId: "uncertain_bot_send_123456", followUp: "queue" };
    const claimed = await api("POST", `/api/bots/${uncertain.id}/messages`, uncertainBody, 202);
    expect(claimed).toMatchObject({ queued: true, threadId: uncertain.threadId });
    writeFileSync(gate("Hold capacity"), "finish first turn");
    await waitForGate("A possibly executed action");
    expect(prompts(uncertain.threadId)).toHaveLength(2);

    // Stop revokes provider credentials before the provider reports completion;
    // it must still retire the already-dispatched queue receipt exactly once.
    await api("POST", `/api/bots/${stopped.id}/messages`, { threadId: stopped.threadId, text: "Hold capacity before Stop" }, 202);
    await waitForGate("Hold capacity before Stop");
    const stoppedBody = { threadId: stopped.threadId, text: "Stop this dispatched follow-up", sendId: "stopped_bot_send_123456", followUp: "queue" };
    const stoppedReceipt = await api("POST", `/api/bots/${stopped.id}/messages`, stoppedBody, 202);
    expect(stoppedReceipt).toMatchObject({ queued: true, threadId: stopped.threadId });
    writeFileSync(gate("Hold capacity before Stop"), "finish first turn");
    await waitForGate("Stop this dispatched follow-up");
    expect(prompts(stopped.threadId)).toHaveLength(2);
    expect(journal()).toContainEqual({ id: stoppedReceipt.queueId, status: "dispatching" });
    await api("POST", `/api/bots/${stopped.id}/interrupt`, { threadId: stopped.threadId });
    await expect.poll(() => journal().some((row) => row.id === stoppedReceipt.queueId), { timeout: 5_000 }).toBe(false);
    expect((await api("POST", `/api/bots/${stopped.id}/messages`, stoppedBody, 202)).message.queueId).toBe(stoppedReceipt.queueId);

    const initial = await api("POST", `/api/groups/${channel.id}/messages`, { text: "Working channel" }, 202);
    await waitForGate("Working channel");
    const channelBody = { text: "Channel follow-up after restart", threadId: channel.threadId,
      replyToId: initial.message.id, sendId: "durable_channel_send_123456", mode: "chat", followUp: "queue" };
    const channelQueued = await api("POST", `/api/groups/${channel.id}/messages`, channelBody, 202);
    expect(channelQueued).toMatchObject({ queued: true, queueId: expect.any(String) });
    const channelCancelledBody = { ...channelBody, text: "Never run cancelled channel task", sendId: "cancelled_channel_send_123456" };
    const channelCancelled = await api("POST", `/api/groups/${channel.id}/messages`, channelCancelledBody, 202);
    await api("DELETE", `/api/groups/${channel.id}/queue/${channelCancelled.queueId}`);
    // A queued room reply whose target is gone by the time it can run: the
    // drain cannot start the turn, and keeps the person's words in their name.
    const lost = (await api("POST", "/api/groups", {
      name: "Lost reply channel", memberIds: [lostWorker.id],
      setup: { bulletin: "", defaultResponder: { kind: "member", botId: lostWorker.id } },
    }, 201)).group;
    const lostTarget = await api("POST", `/api/groups/${lost.id}/messages`, { text: "Working before the reply target is lost" }, 202);
    await waitForGate("Working before the reply target is lost");
    const lostQueued = await asPairedPerson(`/api/groups/${lost.id}/messages`, {
      text: "Reply to a message that disappears", threadId: lost.threadId, replyToId: lostTarget.message.id, sendId: "lost_reply_channel_send_123456", followUp: "queue",
    });
    expect(lostQueued).toMatchObject({ queued: true, queueId: expect.any(String) });
    const unappended = (await api("POST", "/api/bots", { name: "Claimed before append" }, 201)).bot;
    expect(journal()).toEqual(expect.arrayContaining([
      { id: queued.queueId, status: "pending" }, { id: cancelled.queueId, status: "cancelled" },
      { id: claimed.queueId, status: "dispatching" }, { id: channelQueued.queueId, status: "pending" },
    ]));

    await waitForExit(fixture.child, { signal: "SIGKILL" });
    const crashed = new DatabaseSync(join(dataDir, "messages.db"));
    try {
      // The narrowest crash window: the dispatch claim reached disk, the transcript line did not. One row names its sender, one
      // is from a build that kept none, one was spoken in a Live call, and one typed row carries a stray call id.
      const claim = crashed.prepare(
        "INSERT INTO chat_followups(id, kind, owner_id, thread_id, send_id, status, payload) VALUES (?, 'bot', ?, ?, NULL, 'dispatching', ?)",
      );
      claim.run("claimed_before_append_named", unappended.id, unappended.threadId, JSON.stringify({ text: "Claimed, never appended", sender: PAIRED_ROW }));
      claim.run("claimed_before_append_legacy", unappended.id, unappended.threadId, JSON.stringify({ text: "Claimed by an older build" }));
      claim.run("claimed_before_append_call", unappended.id, unappended.threadId, JSON.stringify({ text: "Claimed from a call", via: "call", callId: "call-restart-fixture" }));
      claim.run("claimed_before_append_stray", unappended.id, unappended.threadId, JSON.stringify({ text: "Typed, with a stray call id", callId: "call-stray" }));
      crashed.prepare("UPDATE messages SET json = json_set(json, '$.text', '') WHERE thread_id = ? AND id = ?")
        .run(lost.threadId, lostTarget.message.id);
    } finally { crashed.close(); }
    await restart();
    expect((await messages(stopped.threadId)).some((message) => message.queueId === stoppedReceipt.queueId && message.kind === "activity")).toBe(false);
    expect(prompts(stopped.threadId)).toHaveLength(2);
    await expect.poll(async () => (await messages(bot.threadId)).filter((message) => message.sendId === body.sendId).length, { timeout: 15_000 }).toBe(1);
    const settled = await runControlAiBot(["wait", "--bot", bot.id, "--task", bot.threadId, "--url", url]);
    evidence.push({ settled, journal: journal(), recoveredBot: await messages(bot.threadId) });
    expect(settled).toMatchObject({ status: "settled" });
    expect((await messages(bot.threadId)).filter(message => message.kind === "text" && message.text === "Fixture task completed.")).toHaveLength(1);
    expect((await api("POST", `/api/bots/${bot.id}/messages`, body, 202)).message).toMatchObject({
      sendId: body.sendId, queueId: queued.queueId, replyToId, text, sender: PAIRED,
    });
    expect((await messages(unappended.threadId)).filter((message) => message.role === "user").map((message) => [message.queueId, message.text, message.sender, message.via, message.callId])).toEqual([
      ["claimed_before_append_named", "Claimed, never appended", PAIRED_ROW, undefined, undefined],
      ["claimed_before_append_legacy", "Claimed by an older build", undefined, undefined, undefined],
      ["claimed_before_append_call", "Claimed from a call", undefined, "call", "call-restart-fixture"],
      ["claimed_before_append_stray", "Typed, with a stray call id", undefined, undefined, undefined],
    ]);
    await expect.poll(async () => (await messages(lost.threadId)).some((message) => message.tool?.name?.includes("queued channel message could not start")), { timeout: 15_000 }).toBe(true);
    expect((await messages(lost.threadId)).filter((message) => message.queueId === lostQueued.queueId)).toEqual([
      expect.objectContaining({ role: "user", text: "Reply to a message that disappears", sender: PAIRED }),
    ]);
    expect((await api("POST", `/api/bots/${bot.id}/messages`, cancelledBody, 409)).error).toContain("cancelled");
    expect(prompts(bot.threadId)).toHaveLength(2);
    expect(prompts(bot.threadId)[1].prompt.content).toEqual(expect.arrayContaining([expect.objectContaining({ type: "image" })]));

    await expect.poll(async () => (await messages(channel.threadId)).filter((message) => message.sendId === channelBody.sendId).length, { timeout: 15_000 }).toBe(1);
    expect((await api("POST", `/api/groups/${channel.id}/messages`, channelBody, 202)).message).toMatchObject({
      text: channelBody.text, queueId: channelQueued.queueId, replyToId: initial.message.id, channelMode: "chat", via: "api",
    });
    expect((await api("POST", `/api/groups/${channel.id}/messages`, channelCancelledBody, 409)).error).toContain("cancelled");
    const channelSettled = await runControlAiBot(["wait", "--channel", channel.id, "--url", url]);
    evidence.push({ channelSettled, recoveredChannel: await messages(channel.threadId) });
    expect(channelSettled).toMatchObject({ status: "settled" });
    expect((await messages(channel.threadId)).filter(message => message.kind === "text" && message.text === "Fixture task completed.")).toHaveLength(1);
    await expect.poll(() => journal().some((row) => row.id === queued.queueId || row.id === channelQueued.queueId)).toBe(false);
    const interrupted = await messages(uncertain.threadId);
    expect(interrupted.filter((message) => message.queueId === claimed.queueId)).toEqual([
      expect.objectContaining({ role: "user", text: uncertainBody.text, sendId: uncertainBody.sendId }),
      expect.objectContaining({ kind: "activity", tool: { name: expect.stringContaining("Review the result"), ok: false, nameCode: "chat.notice.followupInterrupted" } }),
    ]);
    expect((await api("POST", `/api/bots/${uncertain.id}/messages`, uncertainBody, 202)).message.queueId).toBe(claimed.queueId);
    expect(prompts(uncertain.threadId)).toHaveLength(2);
    await waitForExit(restarted, { signal: "SIGTERM" });
    await restart();
    expect((await messages(uncertain.threadId)).filter((message) => message.queueId === claimed.queueId)).toEqual(interrupted.filter((message) => message.queueId === claimed.queueId));
    expect(prompts(uncertain.threadId)).toHaveLength(2);
    evidence.push({ journal: journal(), interrupted });
  } finally {
    await waitForExit(restarted, { signal: "SIGTERM" });
    const evidencePath = `${logPath}.chat-followups-restart.json`;
    writeFileSync(evidencePath, JSON.stringify({ fixture: fixture.info, evidence }, null, 2));
    console.log(JSON.stringify({ logPath, evidencePath }));
    await fixture.close();
  }
}, 90_000);
