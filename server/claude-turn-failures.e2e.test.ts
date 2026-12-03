import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";

const limited = () => nativeAppFixture("claude", () => ({
  FAKE_CLAUDE_MODE: "usage-limit",
  FAKE_CLAUDE_RATE_LIMIT: JSON.stringify({ status: "rejected", resetsAt: Math.floor(Date.now() / 1000) + 3 * 86_400, rateLimitType: "seven_day", overageStatus: "rejected", isUsingOverage: false }),
}));
const limitedPlan = { steps: [{ tool: "run_cli", arguments: { application: "claude", task: "Draft the synthetic launch note." }, expectError: true,
  capture: { limit: "(This Claude account has reached its weekly limit[^\\\\n]+)" } }], reply: "{{limit}}" };

it("reports the native account's weekly limit and reset without marking Pi as signed out", async () => {
  const fixture = await limited();
  try {
    const { bot } = await fixture.request("POST", "/api/bots", { name: "Pesto" }, 201);
    fixture.plan(bot.id, limitedPlan);
    await fixture.turn(bot, "Draft the launch note with Claude.");
    const { messages } = await fixture.request("GET", `/api/threads/${bot.threadId}/messages`);
    expect(messages.filter((row: any) => row.tool?.name === "run_cli")).toEqual([expect.objectContaining({ tool: expect.objectContaining({ ok: false, output: expect.stringMatching(/weekly limit, which resets/) }) })]);
    expect(messages.findLast((row: any) => row.role === "bot" && row.kind === "text").text).toMatch(/weekly limit, which resets/);
    expect(JSON.stringify(messages)).not.toMatch(/stop_sequence|update_required/);
    expect((await fixture.request("GET", "/api/instances")).instances.find((row: any) => row.instanceId === "pi-agent").snapshot.authenticated).toBe(true);
  } finally { await fixture.close(); }
}, 90_000);

it.each([false, true])("delivers a native limit through the worker report to its coordinator (room: %s)", async room => {
  const fixture = await limited();
  try {
    const { bot: parent } = await fixture.request("POST", "/api/bots", { name: "Tango" }, 201);
    const { bot: worker } = await fixture.request("POST", "/api/bots", { name: "Pesto" }, 201);
    fixture.plan(worker.id, limitedPlan);
    fixture.plan(parent.id, { steps: [{ arguments: { bot_ids: [worker.id], message: "Draft the launch note using Claude." } }], reply: "Assigned.", resumeReply: "The worker reported its native account limit." });
    let thread = parent.threadId;
    if (room) {
      const { group } = await fixture.request("POST", "/api/groups", { name: "Launch", memberIds: [parent.id, worker.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: parent.id } } }, 201);
      thread = group.threadId;
      await fixture.request("POST", `/api/groups/${group.id}/messages`, { text: "@Tango ask Pesto to draft the note." }, 202);
    } else await fixture.request("POST", `/api/bots/${parent.id}/messages`, { text: "Ask Pesto to draft the note." }, 202);
    const file = join(fixture.dataDir, "pi-prompts.jsonl");
    await expect.poll(() => {
      const rows = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
      return rows.filter(row => row.botId === parent.id && row.threadId === thread).some(row => row.text.includes("weekly limit, which resets"));
    }, { timeout: 40_000 }).toBe(true);
    const rows = readFileSync(file, "utf8").trim().split("\n").map(line => JSON.parse(line));
    const report = rows.findLast(row => row.botId === parent.id && row.threadId === thread && row.text.includes("weekly limit"));
    expect(report.text).not.toMatch(/stop_sequence|update_required/);
  } finally { await fixture.close(); }
}, 90_000);

it("keeps the Pi conversation while each native delegation uses a fresh session", async () => {
  const fixture = await nativeAppFixture("claude", dataDir => ({ FAKE_CLAUDE_MODE: "stale-session", FAKE_CLAUDE_DUMP: join(dataDir, "claude.json"), FAKE_CLAUDE_TOOL_CALLS: "[]" }));
  try {
    const { bot } = await fixture.request("POST", "/api/bots", {}, 201);
    fixture.plan(bot.id, { steps: [{ tool: "run_cli", arguments: { application: "claude", task: "Check the current fixture task." } }], reply: "Checked." });
    await fixture.turn(bot, "Remember: Friday.");
    const first = JSON.parse(readFileSync(join(fixture.dataDir, "pi-turn.json"), "utf8"));
    const native = JSON.parse(readFileSync(join(fixture.dataDir, "claude.json"), "utf8"));
    await fixture.turn(bot, "Continue after idle.");
    const second = JSON.parse(readFileSync(join(fixture.dataDir, "pi-turn.json"), "utf8"));
    const again = JSON.parse(readFileSync(join(fixture.dataDir, "claude.json"), "utf8"));
    expect(second.sessionId).toBe(first.sessionId);
    expect(JSON.stringify(second.messages)).toContain("Remember: Friday.");
    expect(again.pid).not.toBe(native.pid);
    expect(again.argv).not.toContain("--resume");
  } finally { await fixture.close(); }
}, 90_000);
