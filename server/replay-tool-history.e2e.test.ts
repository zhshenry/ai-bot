import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { withoutPiContext } from "./testing/launch-note.ts";

it("rebuilds Pi with compact tool history only when enabled and keeps raw tool bodies out of replay", async () => {
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_TOOL_CALLS: JSON.stringify([
    { name: "Bash", input: { command: "pnpm test", description: "INPUT_PREVIEW_ONLY" }, output: "RESULT_BODY 3 failed", ok: false },
    { name: "Read", input: { file_path: "/fixture/notes.md", limit: 40 }, output: "RESULT_BODY notes", ok: true },
  ]) }, undefined, undefined, undefined, undefined, { scripted: true });
  const { request, turn } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Replay probe" }, 201);
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: [{ tool: "run_cli", arguments: { application: "claude", task: "Run only the current synthetic tests." } }], reply: "The test results are recorded." } }));
    const trace = () => JSON.parse(readFileSync(fixture.turnTracePath, "utf8"));
    const breakSession = () => rmSync(join(fixture.info.dataDir, "pi-agent-sessions", trace().sessionId + ".json"), { force: true });
    await turn(bot, "FIRST_REQUEST run the tests.");
    const { messages } = await request("GET", `/api/threads/${bot.threadId}/messages`);
    expect(messages.filter((row: any) => ["Bash", "Read"].includes(row.tool?.name)).map((row: any) => [row.tool.name, row.tool.ok])).toEqual([["Bash", false], ["Read", true]]);
    await turn(bot, "SECOND_REQUEST anything else?");
    expect(withoutPiContext(String(trace().prompt.content))).not.toContain("[ran:");
    breakSession();await turn(bot, "REBUILD_OFF");
    const off = withoutPiContext(String(trace().prompt.content));
    expect(off).toContain("FIRST_REQUEST");
    expect(off).not.toContain("[ran:");
    await request("PATCH", "/api/config", { context: { replayToolHistory: true } });
    breakSession();await turn(bot, "REBUILD_ON");
    const on = withoutPiContext(String(trace().prompt.content));
    expect(on).toContain("Assistant: [ran: Bash: pnpm test — failed]");
    expect(on).toContain("Assistant: [ran: Read: /fixture/notes.md — ok]");
    expect(on).not.toContain("RESULT_BODY");expect(on).not.toContain("INPUT_PREVIEW_ONLY");
    expect(JSON.stringify((await request("GET", `/api/threads/${bot.threadId}/messages`)).messages)).not.toContain("[ran:");
  } finally { await fixture.close(); }
  expect(existsSync(fixture.info.dataDir)).toBe(false);
}, 120_000);
