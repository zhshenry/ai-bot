import { join } from "node:path";
import { existsSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { openSse } from "./testing/sse.ts";

it("stops a room's turn once per stopId: a resent Stop leaves the turn that started since running", async () => {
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
    const { group } = await api("POST", "/api/groups", { name: "Stop room", memberIds: [bot.id] }, 201);
    await api("PATCH", `/api/groups/${group.id}/setup`, { action: "complete", cwd: null, bulletin: "", defaultResponder: { kind: "member", botId: bot.id } });
    const threadId = group.threadId;
    await api("POST", `/api/groups/${group.id}/messages`, { threadId, text: "Hold this one, please." }, 202);
    await expect.poll(() => existsSync(held), { timeout: 20_000 }).toBe(true);
    const first = (await stream.until((frame) => frame.kind === "runtime" && frame.event?.type === "turn.started" && frame.event.threadId === threadId)).event.turnId;

    const stopId = "stop_room_0123456789abcdef";
    await api("POST", `/api/groups/${group.id}/interrupt`, { threadId, stopId });
    await stream.until((frame) => frame.kind === "runtime" && frame.event?.type === "turn.completed" && frame.event.turnId === first);
    await expect.poll(async () => (await api("GET", "/api/bots")).groups.find((room: any) => room.id === group.id)?.working ?? false, { timeout: 20_000 }).toBe(false);

    await api("POST", `/api/groups/${group.id}/messages`, { threadId, text: "Second message" }, 202);
    await expect.poll(() => existsSync(secondStarted), { timeout: 20_000 }).toBe(true);
    const second = (await stream.until((frame) => frame.kind === "runtime" && frame.event?.type === "turn.started"
      && frame.event.threadId === threadId && frame.event.turnId !== first)).event.turnId;

    expect(await api("POST", `/api/groups/${group.id}/interrupt`, { threadId, stopId })).toEqual({ ok: true });
    writeFileSync(gate, "go");
    const done = await stream.until((frame) => frame.kind === "runtime" && frame.event?.type === "turn.completed" && frame.event.turnId === second);
    expect(done.event.stopReason, "the resent Stop cancelled the second turn").not.toBe("cancelled");
    await expect.poll(async () => (await messages(threadId)).some((message) => message.kind === "text" && message.text === "Second reply."), { timeout: 20_000 }).toBe(true);

    expect(await api("POST", `/api/groups/${group.id}/interrupt`, { threadId, stopId: "not an id" }, 400)).toEqual({ error: "stopId must be a client-generated id" });
  } finally {
    stream?.close();
    await fixture.close();
  }
}, 120_000);
