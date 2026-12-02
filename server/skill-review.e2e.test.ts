import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import type { WireBot, WireMessage } from "../shared/wire.ts";
import { SKILL_REVIEW_MARKER } from "./skill-review.ts";

const SKILL_MD = "---\nname: weekly-report\ndescription: Writes the weekly status report.\n---\n\n# Weekly report\n\nWrites the weekly status report from the project notes.\n\n## When to Use\n- \"write the weekly report\"\n\n## Procedure\n1. Read notes/status.md.\n2. Keep it to five bullets.\n\n## Pitfalls\n- Ask which week when the notes span two.\n\n## Verification\n- The report has at most five bullets.\n";

it.each(["Pi tools", "Codex application"])("reviews %s activity on the bot's configured model after the threshold", async mode => {
  const codex = mode === "Codex application";
  const reviewed: string[] = [];
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, {
    scripted: true, generateText: (prompt, request) => {
      if (!prompt.includes(SKILL_REVIEW_MARKER)) return "[]";
      expect(request.tools ?? []).toHaveLength(0);
      expect(request.model).toBe("fixture-model");
      reviewed.push(prompt);
      return JSON.stringify({ changes: [{ action: "create", skill_md: SKILL_MD, gist: "Five-bullet weekly report." }], note: "one lesson" });
    },
  }, codex ? ["codex"] : []);
  const { url, dataDir } = fixture.info;
  const api = async <T = any>(path: string, method = "GET", body?: unknown, status = 200): Promise<T> => {
    const response = await fetch(url + path, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    expect(response.status, `${method} ${path}`).toBe(status);
    return response.json() as Promise<T>;
  };
  try {
    if (codex) {
      mkdirSync(join(dataDir, ".codex"), { recursive: true });
      writeFileSync(join(dataDir, ".codex", "config.toml"), 'model = "fake-codex-model"\n');
      await expect.poll(async () => (await api("/api/instances?fresh=1")).instances.find((entry: any) => entry.instanceId === "codex")?.snapshot, { timeout: 10_000 })
        .toMatchObject({ state: "available" });
      await api("/api/instances/codex", "PATCH", { cliConnected: true });
    }
    const steps = codex ? 3 : 2;
    const config = await api("/api/config", "PATCH", { features: { skillReview: true, skillReviewSteps: steps + 1 } });
    expect(config.features).toMatchObject({ skillAuthoring: true, skillReview: true, skillReviewSteps: steps + 1 });
    const { bot } = await api<{ bot: WireBot }>("/api/bots", "POST", { name: "Reporter" }, 201);
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { steps: codex
      ? [{ tool: "run_cli", arguments: { application: "codex", task: "Review the fixture project notes." } }]
      : [{ tool: "list_bots", arguments: {} }, { tool: "list_rooms", arguments: {} }] } }));
    const messages = async () => (await api<{ messages: WireMessage[] }>(`/api/threads/${bot.threadId}/messages?limit=100`)).messages;
    const counter = () => JSON.parse(readFileSync(join(dataDir, "skill-review.json"), "utf8")).counters.find((row: any) => row.botId === bot.id && row.threadId === bot.threadId)?.steps;
    const turn = async (text: string) => {
      await runControlAiBot(["send", "--bot", bot.id, "--text", text, "--url", url]);
      expect(await runControlAiBot(["wait", "--bot", bot.id, "--timeout", "30", "--url", url])).toMatchObject({ status: "settled" });
    };
    await turn("Write the weekly report from the notes.");
    await expect.poll(counter).toBe(steps);
    expect((await messages()).some(message => message.card?.skillRequest)).toBe(false);
    await turn("Shorter please, five bullets at most.");
    await expect.poll(async () => (await messages()).find(message => message.card?.skillRequest)?.card, { timeout: 20_000 })
      .toMatchObject({ answered: "allow", autoApplied: true, title: 'Skill "weekly-report" enabled' });
    expect((await api<{ text: string }>(`/api/bots/${bot.id}/skills/weekly-report`)).text).toContain("Keep it to five bullets.");
    expect(reviewed).toHaveLength(1);
    expect(reviewed[0]).toContain("Shorter please, five bullets at most.");
    expect(reviewed[0]).toContain(codex ? "[tool] run_cli" : "list_bots");
    expect((await messages()).filter(message => message.kind === "text").map(message => message.text).join("\n")).not.toMatch(/SKILL REVIEW step|one lesson/);
    await expect.poll(counter).toBe(0);
  } finally { await fixture.close(); }
}, 90_000);
