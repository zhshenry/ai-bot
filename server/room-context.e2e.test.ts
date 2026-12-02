import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import type { WireBot, WireGroup } from "../shared/wire.ts";

const CONTEXT_TOKENS = 122_000;
const usage = { prompt_tokens: CONTEXT_TOKENS - 3, completion_tokens: 3, total_tokens: CONTEXT_TOKENS };

it("shows a bot's room context, compacts on request, and compacts before a turn above the threshold", async () => {
  const fixture = await launchVerificationServer({},
    undefined, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir } = fixture.info;
  const control = (...args: string[]) => runControlAiBot([...args, "--url", url]);
  const post = (path: string, body: unknown = {}) =>
    fetch(url + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  try {
    const bot = (await control("new-bot", "--name", "Editor") as { bot: Pick<WireBot, "id" | "name"> }).bot;
    const other = (await control("new-bot", "--name", "Outsider") as { bot: Pick<WireBot, "id"> }).bot;
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { reply: "Edited.", usage } }));
    const room = (await control("new-channel", "--name", "Edit bay", "--members", bot.id) as { channel: Pick<WireGroup, "id"> & { activeTaskId: string } }).channel;
    const read = async () => ((await (await fetch(url + "/api/bots?messages=0")).json()) as { groups: WireGroup[] })
      .groups.find(group => group.id === room.id)!;
    const chips = async () => ((await (await fetch(`${url}/api/threads/${room.activeTaskId}/messages`)).json()) as { messages: Array<{ kind: string; tool?: { name: string } }> })
      .messages.filter(message => message.kind === "activity" && /compacted/.test(message.tool?.name ?? "")).map(message => message.tool!.name);
    const send = async (text: string) => {
      await control("send-channel", "--channel", room.id, "--text", `@Editor ${text}`);
      expect(await control("wait", "--channel", room.id, "--timeout", "30")).toMatchObject({ status: "settled" });
    };

    expect((await post(`/api/groups/${room.id}/members/${bot.id}/compact`)).status).toBe(409);
    expect((await post(`/api/groups/${room.id}/members/${other.id}/compact`)).status).toBe(404);

    const turns = () => readFileSync(join(dataDir, "room-plan.json.evidence.jsonl"), "utf8").trim().split("\n")
      .map(line => JSON.parse(line) as { botId: string; threadId: string; sessionId: string; sessionReset?: boolean; resumeCursor?: string; prompt: unknown }).filter(turn => turn.botId === bot.id);
    const config = async (context: Record<string, unknown>) => expect((await fetch(url + "/api/config", {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ context }) })).ok).toBe(true);

    await config({ autoCompact: false });
    await send("Cut the intro.");
    await expect.poll(async () => (await read()).memberContext?.[bot.id]?.tokens, { timeout: 5_000 }).toBe(CONTEXT_TOKENS);
    const measured = (await read()).memberContext![bot.id]!;
    expect(measured.tokens / measured.window).toBeGreaterThanOrEqual(0.9);
    await send("Trim the middle.");
    expect(await chips()).toEqual([]);
    expect(turns()[1]!.threadId).toBe(turns()[0]!.threadId);

    const requested = await post(`/api/groups/${room.id}/members/${bot.id}/compact`);
    expect(requested.status).toBe(202);
    expect(((await requested.json()) as { group: WireGroup }).group.memberContext?.[bot.id]?.compactRequested).toBe(true);
    await send("Tighten the outro.");
    expect(await chips()).toEqual([expect.stringMatching(/^compacted Editor's context \(\d+% full\)/)]);
    expect(turns()[2]!.sessionReset).toBe(true);

    await config({ autoCompact: true });
    await expect.poll(async () => (await read()).memberContext?.[bot.id]?.compactRequested, { timeout: 5_000 }).toBeUndefined();
    await send("Export it.");
    expect((await chips()).at(-1)).toMatch(/^Editor's context was \d+% full: compacted/);
    expect(turns()[3]!.sessionReset).toBe(true);
  } finally { await fixture.close(); }
}, 90_000);

it("drops a member's reading when another member uses the same room connection", async () => {
  const fixture = await launchVerificationServer({},
    undefined, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir } = fixture.info;
  const control = (...args: string[]) => runControlAiBot([...args, "--url", url]);
  try {
    const first = (await control("new-bot", "--name", "Editor") as { bot: Pick<WireBot, "id"> }).bot;
    const second = (await control("new-bot", "--name", "Cutter") as { bot: Pick<WireBot, "id"> }).bot;
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [first.id]: { reply: "Edited.", usage }, [second.id]: { reply: "Cut.", usage } }));
    const room = (await control("new-channel", "--name", "Edit bay", "--members", `${first.id},${second.id}`) as { channel: Pick<WireGroup, "id"> }).channel;
    const read = async () => ((await (await fetch(url + "/api/bots?messages=0")).json()) as { groups: WireGroup[] })
      .groups.find(group => group.id === room.id)!;
    const send = async (text: string) => {
      await control("send-channel", "--channel", room.id, "--text", text);
      expect(await control("wait", "--channel", room.id, "--timeout", "30")).toMatchObject({ status: "settled" });
    };
    const turns = () => readFileSync(join(dataDir, "room-plan.json.evidence.jsonl"), "utf8").trim().split("\n")
      .map(line => JSON.parse(line) as { botId: string; threadId: string; sessionId: string; sessionReset?: boolean; resumeCursor?: string; prompt: unknown });
    await fetch(url + "/api/config", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ context: { autoCompact: false } }) });

    await send("@Editor Cut the intro.");
    await expect.poll(async () => (await read()).memberContext?.[first.id]?.tokens, { timeout: 5_000 }).toBe(CONTEXT_TOKENS);
    await send("@Cutter Trim the middle.");
    await expect.poll(async () => Object.keys((await read()).memberContext ?? {}), { timeout: 5_000 }).toEqual([second.id]);
    await send("@Editor Tighten the outro.");
    const editorTurns = turns().filter(turn => turn.botId === first.id);
    expect(editorTurns).toHaveLength(2);
    expect(editorTurns[1]!.resumeCursor).toBeUndefined();
    await expect.poll(async () => Object.keys((await read()).memberContext ?? {}), { timeout: 5_000 }).toEqual([first.id]);
  } finally { await fixture.close(); }
}, 90_000);
