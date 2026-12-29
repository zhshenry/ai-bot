import { join } from "node:path";
import { existsSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { PERSON_STOPPED_TURN_NAME } from "../shared/client-cancel.ts";
import { failedTurnCause } from "../shared/failed-turn.ts";
import { openSse } from "./testing/sse.ts";

it("ends a stopped turn with one quiet stop, keeps what it said, and a second Stop on it leaves the queued message running", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { dataDir, url } = fixture.info;
  const held = join(dataDir, "first-prompt-held");
  const gate = join(dataDir, "second-prompt-gate");
  const secondStarted = join(dataDir, "second-prompt-started");
  let stream: Awaited<ReturnType<typeof openSse>> | undefined;
  const api = async (method: string, path: string, body?: unknown, status = 200) => {
    const response = await fetch(url + path, {
      method, headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(30_000),
    });
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBe(status);
    return value;
  };
  const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
  try {
    stream = await openSse(`${url}/api/events`, { origin: url });

    const { bot } = await api("POST", "/api/bots", { name: "Stopper" }, 201);
    const plans = join(dataDir, "room-plan.json");
    writeFileSync(plans, JSON.stringify({ [bot.id]: { turns: [
      { readyFile: held, gateFile: join(dataDir, "first-turn-release"), reply: "First reply." },
      { readyFile: secondStarted, gateFile: gate, reply: "Second reply." },
    ] } }));
    const threadId = bot.threadId;
    await api("POST", `/api/bots/${bot.id}/messages`, { threadId, text: "Hold this one, please." }, 202);
    await expect.poll(() => existsSync(held), { timeout: 20_000 }).toBe(true);
    const first = (await stream.until((frame) => frame.kind === "runtime" && frame.event?.type === "turn.started" && frame.event.threadId === threadId)).event.turnId;
    const queued = await api("POST", `/api/bots/${bot.id}/messages`, { threadId, text: "Second message", followUp: "queue" }, 202);
    expect(queued).toMatchObject({ queued: true });

    // The first Stop names the turn the person saw.
    await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId, turnId: first });
    await expect.poll(() => existsSync(secondStarted), { timeout: 20_000 }).toBe(true);
    const second = (await stream.until((frame) => frame.kind === "runtime" && frame.event?.type === "turn.started"
      && frame.event.threadId === threadId && frame.event.turnId !== first)).event.turnId;
    // The double click's second Stop names the same, finished turn: the queued message must keep running.
    expect(await api("POST", `/api/bots/${bot.id}/interrupt`, { threadId, turnId: first })).toEqual({ ok: true, outcome: "already-stopped" });
    writeFileSync(gate, "go");
    await stream.until((frame) => frame.kind === "runtime" && frame.event?.type === "turn.completed" && frame.event.turnId === second);
    await expect.poll(async () => (await messages(threadId)).some((message) => message.kind === "text" && message.text === "Second reply."), { timeout: 20_000 }).toBe(true);

    const rows = await messages(threadId);
    const stops = rows.filter((message) => message.kind === "activity" && message.tool?.name?.startsWith("stopped:"));
    expect(stops).toEqual([expect.objectContaining({ turnId: first, tool: { name: PERSON_STOPPED_TURN_NAME, ok: true } })]);
    expect(rows.filter((message) => message.tool && failedTurnCause(message.tool.name) !== null)).toEqual([]);
    expect(rows.find((message) => message.role === "user" && message.text === "Second message")?.requestCancelled).toBeUndefined();

    // A Stop after half an answer: the chat keeps the words, and so does the turn's digest.
    const partial = (await api("POST", "/api/bots", { name: "Halfway" }, 201)).bot;
    await api("PATCH", `/api/bots/${partial.id}`, { toolScope: { allow: [] } });
    writeFileSync(plans, JSON.stringify({ [partial.id]: { progress: "First paragraph of the answer.\n\nUnfinished draft", gateFile: join(dataDir, "partial-turn-release") } }));
    await api("POST", `/api/bots/${partial.id}/messages`, { threadId: partial.threadId, text: "Start, then stall." }, 202);
    const halfway = (await stream.until((frame) => frame.kind === "runtime" && frame.event?.type === "content.delta"
      && frame.event.threadId === partial.threadId)).event.turnId;
    await api("POST", `/api/bots/${partial.id}/interrupt`, { threadId: partial.threadId, turnId: halfway });
    const digest = await expect.poll(async () => (await messages(partial.threadId)).find((message) => message.kind === "digest"), { timeout: 20_000 }).toBeTruthy()
      .then(async () => (await messages(partial.threadId)).find((message) => message.kind === "digest"));
    expect(JSON.stringify(digest.digest)).toContain("First paragraph of the answer.");
    const after = await messages(partial.threadId);
    expect(JSON.stringify(after)).not.toContain("Unfinished draft");
    expect(after.filter((message) => message.tool?.name === PERSON_STOPPED_TURN_NAME)).toHaveLength(1);
    expect(after.some((message) => message.kind === "text" && message.text?.trim() === "First paragraph of the answer.")).toBe(true);
  } finally {
    stream?.close();
    await fixture.close();
  }
}, 120_000);
