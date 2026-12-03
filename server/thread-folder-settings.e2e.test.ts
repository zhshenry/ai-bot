import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";
import { removeTempDir } from "./testing/cleanup.ts";

it("keeps Pi and delegated CLI work in the selected chat, assignment and room folders", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir } = fixture.info, { request } = localFixtureClient(url);
  const scratch = mkdtempSync(join(tmpdir(), "aibot-thread-folders-"));
  const project = join(scratch, "project"), chosen = join(scratch, "chosen");
  mkdirSync(project);mkdirSync(chosen);
  const tasks = piTaskFixture(dataDir, localFixtureClient(url).raw);
  const send = async (botId: string, threadId: string, text: string) => {
    await request("POST", `/api/bots/${botId}/messages`, { threadId, text }, 202);
    expect(await runControlAiBot(["wait", "--bot", botId, "--task", threadId, "--timeout", "30", "--url", url])).toMatchObject({ status: "settled" });
    const pi = JSON.parse(readFileSync(fixture.turnTracePath, "utf8")), cli = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8"));
    expect(realpathSync(cli.cwd)).toBe(realpathSync(pi.cwd));
    expect(cli.systemPromptFile).not.toContain("BOT_RULE_MOSS_42");
    expect(pi.systemStable).toContain("BOT_RULE_MOSS_42");
    return { pi, cli };
  };
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Guarded helper", soul: "BOT_RULE_MOSS_42" }, 201);
    await request("PATCH", `/api/bots/${bot.id}`, { soul: "BOT_RULE_MOSS_42" });
    tasks.setPlan(bot.id, { steps: [{ tool: "run_cli", arguments: { application: "claude", task: "Inspect the synthetic working folder." } }], reply: "Folder checked." });
    const first = await send(bot.id, bot.threadId, "Remember MOSS-42.");
    const own = realpathSync(first.pi.cwd);
    const second = await tasks.assignedTask(bot.id, "Sibling assignment");
    expect(second.threadId).not.toBe(bot.threadId);
    const sibling = await send(bot.id, second.threadId, "Inspect this assignment.");
    expect(realpathSync(sibling.pi.cwd)).not.toBe(own);
    writeFileSync(join(own, "notes.txt"), "Made before the move");
    await request("PATCH", `/api/bots/${bot.id}`, { cwd: project });
    const moved = await send(bot.id, bot.threadId, "What was the fixture code?");
    expect(realpathSync(moved.pi.cwd)).toBe(realpathSync(project));
    expect(JSON.stringify(moved.pi.messages)).toContain("MOSS-42");
    expect(readFileSync(join(own, "notes.txt"), "utf8")).toBe("Made before the move");
    const picked = await tasks.assignedTask(bot.id, "Chosen folder", chosen);
    await request("PATCH", `/api/bots/${bot.id}/tasks/${picked.threadId}`, { cwd: project }, 400);
    expect(realpathSync((await send(bot.id, picked.threadId, "Inspect the chosen folder.")).pi.cwd)).toBe(realpathSync(chosen));
    const { group } = await request("POST", "/api/groups", { name: "Guarded room", memberIds: [bot.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } } }, 201);
    await request("POST", `/api/groups/${group.id}/messages`, { text: "Inspect the room's working folder." }, 202);
    expect(await runControlAiBot(["wait", "--channel", group.id, "--timeout", "30", "--url", url])).toMatchObject({ status: "settled" });
    const room = JSON.parse(readFileSync(fixture.turnTracePath, "utf8")), cli = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8"));
    expect(realpathSync(room.cwd)).toBe(realpathSync(cli.cwd));
    expect(room.threadId).toBe(group.threadId);
    expect(room.systemStable).toContain("BOT_RULE_MOSS_42");
  } finally { await tasks.close();await fixture.close();await removeTempDir(scratch); }
}, 120_000);
