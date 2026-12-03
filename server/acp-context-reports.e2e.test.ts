import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { runControlAiBot } from "../scripts/control-ai-bot.ts";
import { nativeAppFixture } from "./testing/native-app-fixture.ts";

const PLAN = [{ update: { sessionUpdate: "plan", entries: [
  { content: "Read the brief", priority: "high", status: "in_progress" },
  { content: "Write the tests", priority: "medium", status: "pending" },
] } }];
const open = () => nativeAppFixture("grok", dataDir => {
  writeFileSync(join(dataDir, "native-usage.json"), JSON.stringify([190_000]));
  writeFileSync(join(dataDir, "native-updates.json"), "[]");
  return { FAKE_ACP_MODELS: "fixture-model", FAKE_ACP_USAGE_UPDATES_FILE: join(dataDir, "native-usage.json"), FAKE_ACP_UPDATES_FILE: join(dataDir, "native-updates.json") };
});
const work = { steps: [{ tool: "run_cli", arguments: { application: "grok", task: "Inspect the synthetic report." } }], reply: "The native report is complete." };

it("keeps a delegated ACP context reading separate from the Pi conversation budget", async () => {
  const fixture = await open();
  try {
    const { bot } = await fixture.request("POST", "/api/bots", { name: "Context coordinator" }, 201);
    fixture.plan(bot.id, work);
    await fixture.turn(bot, "FIRST keep the report.");
    await fixture.turn(bot, "SECOND continue the report.");
    const saved = (await fixture.request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id);
    expect(saved.tasks.find((row: any) => row.threadId === bot.threadId).usage.context).toEqual({ tokens: 13, window: 128_000 });
    const rows = (await fixture.request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    expect(rows.filter((row: any) => row.kind === "compaction")).toEqual([]);
    const trace = JSON.parse(readFileSync(join(fixture.dataDir, "pi-turn.json"), "utf8"));
    expect(JSON.stringify(trace.messages)).toContain("FIRST keep the report.");
    expect(trace.sessionReset).not.toBe(true);
  } finally { await fixture.close(); }
}, 90_000);

it("does not reset a room's Pi context because its delegated ACP app reports a nearly full context", async () => {
  const fixture = await open();
  try {
    const { bot } = await fixture.request("POST", "/api/bots", { name: "Editor" }, 201);
    fixture.plan(bot.id, work);
    const { group } = await fixture.request("POST", "/api/groups", { name: "Edit bay", memberIds: [bot.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } } }, 201);
    for (const text of ["Cut the intro.", "Trim the middle."]) {
      await fixture.request("POST", `/api/groups/${group.id}/messages`, { text }, 202);
      expect(await runControlAiBot(["wait", "--channel", group.id, "--timeout", "30", "--url", fixture.url])).toMatchObject({ status: "settled" });
    }
    const rows = (await fixture.request("GET", `/api/threads/${group.threadId}/messages?limit=100`)).messages;
    expect(rows.filter((row: any) => row.text === work.reply)).toHaveLength(2);
    expect(rows.filter((row: any) => row.tool?.name?.includes("compacted"))).toEqual([]);
    const saved = (await fixture.request("GET", "/api/bots?messages=0")).groups.find((row: any) => row.id === group.id);
    expect(JSON.stringify(saved.memberContext)).not.toContain("190000");
  } finally { await fixture.close(); }
}, 90_000);

it("shows delegated ACP plan activity only while the device's plan-lines setting is enabled", async () => {
  const fixture = await open();
  try {
    writeFileSync(join(fixture.dataDir, "native-updates.json"), JSON.stringify(PLAN));
    for (const enabled of [false, true]) {
      await fixture.request("PATCH", "/api/config", { features: { acpPlanLines: enabled } });
      const { bot } = await fixture.request("POST", "/api/bots", { name: "Plan " + enabled }, 201);
      fixture.plan(bot.id, work);await fixture.turn(bot, "Plan the report.");
      const rows = (await fixture.request("GET", `/api/threads/${bot.threadId}/messages?limit=100`)).messages;
      expect(rows.filter((row: any) => row.tool?.name?.startsWith("Plan:")).map((row: any) => row.tool.name)).toEqual(enabled ? ["Plan: 0 of 2 done — Read the brief"] : []);
    }
  } finally { await fixture.close(); }
}, 90_000);
