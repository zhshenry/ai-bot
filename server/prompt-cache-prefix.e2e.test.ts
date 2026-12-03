// Providers cache a prompt from its start: tools, then the system prompt. Anything in there that differs between two threads
// of one bot makes each new thread write the rest again at the cache-write rate.
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";

it("keeps a bot's stable prefix when its main chat moves to a new working folder", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const control = (args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]) as Promise<any>;
  const api = async (method: string, path: string, body: unknown) => {
    const response = await fetch(`${fixture.info.url}${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    expect(response.ok).toBe(true);
    return await response.json() as any;
  };
  const turn = async (botId: string, threadId: string) => {
    await control(["send", "--bot", botId, "--task", threadId, "--text", "hi"]);
    expect((await control(["wait", "--bot", botId, "--task", threadId, "--timeout", "30"])).status).toBe("settled");
    const dump = JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    expect(dump.systemPrompt.startsWith(dump.systemStable)).toBe(true);
    return { launched: dump.systemStable as string, cwd: dump.cwd, message: JSON.stringify({ prompt: dump.prompt, systemPrompt: dump.systemPrompt }) };
  };
  // A path as the first message holds it: JSON in the prompt, inside the JSON of the message.
  const folder = (path: string) => JSON.stringify(JSON.stringify(path)).slice(1, -1);
  try {
    const { bot } = await api("POST", "/api/bots", { name: "Garden helper" });
    const chosen = join(fixture.info.dataDir, "chosen-workspace");
    mkdirSync(chosen);
    const first = await turn(bot.id, bot.threadId);
    await api("PATCH", `/api/bots/${bot.id}`, { cwd: chosen });
    const other = await turn(bot.id, bot.threadId);
    expect(first.cwd).toBe(join(fixture.info.dataDir, "task-workspaces", bot.id, bot.threadId));
    expect(other.cwd).toBe(chosen);
    expect(first.launched).toContain("You are Garden helper");
    expect(other.launched).toBe(first.launched);
    expect(first.launched).not.toContain(bot.threadId);
    expect(first.message).toContain(folder(join(fixture.info.dataDir, "task-workspaces", bot.id, bot.threadId)));
    expect(other.message).toContain(folder(chosen));
  } finally {
    await fixture.close();
  }
}, 120_000);
