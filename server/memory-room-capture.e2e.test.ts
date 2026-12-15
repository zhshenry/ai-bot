import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { fixtureApi } from "../scripts/testing/preview-fixture.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";

it.each(["Pi", "Codex application"])("captures a member bot's %s work in the room's memory journal using its selected model", async mode => {
  const capture: Array<{ prompt: string; model?: string; tools: number }> = [];
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, {
    scripted: true, models: ["fixture-model", "capture-model"], generateText: (prompt, request) => {
      if (!prompt.includes(CAPTURE_MARKER)) return "[]";
      capture.push({ prompt, model: request.model, tools: request.tools?.length ?? 0 });
      return JSON.stringify([{ text: "The garden launch moved to Friday", kind: "decision", confidence: 0.9 }]);
    },
  }, mode === "Codex application" ? ["codex"] : []);
  const { url, dataDir } = fixture.info, api = fixtureApi(url);
  try {
    if (mode === "Codex application") {
      mkdirSync(join(dataDir, ".codex"), { recursive: true });
      writeFileSync(join(dataDir, ".codex", "config.toml"), 'model = "fake-codex-model"\n');
      await expect.poll(async () => (await api("GET", "/api/instances?fresh=1")).instances.find((row: any) => row.instanceId === "codex")?.snapshot, { timeout: 10_000 }).toMatchObject({ state: "available" });
      await api("PATCH", "/api/instances/codex", { cliConnected: true });
    }
    const { bot: lead } = await api("POST", "/api/bots", { name: "Lead", modelSelection: { instanceId: "pi-agent", model: "capture-model" } });
    const { bot: helper } = await api("POST", "/api/bots", { name: "Helper" });
    const steps = mode === "Codex application" ? [{ tool: "run_cli", arguments: { application: "codex", task: "Read the garden launch notes." } }] : [];
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [lead.id]: { steps, reply: "The garden launch moved to Friday." } }));
    expect(await api("GET", `/api/bots/${lead.id}/memory/upkeep`)).toMatchObject({ enabled: true, modelSteps: true });
    expect((await api("GET", "/api/config")).features.roomMemoryCapture).toBe(false);
    const config = await api("PATCH", "/api/config", { features: { roomMemoryCapture: true }, memory: { captureQuietMs: 1_000 } });
    expect(config.features.roomMemoryCapture).toBe(true);
    const { group } = await api("POST", "/api/groups", { name: "Garden room", memberIds: [lead.id, helper.id], setup: { bulletin: "", defaultResponder: { kind: "member", botId: lead.id } } });
    await api("POST", `/api/groups/${group.id}/messages`, { text: "Lead, the garden launch moved to Friday." });
    const wait = () => runControlAiBot(["wait", "--channel", group.id, "--timeout", "30", "--url", url]);
    let finished = await wait() as { status: string };
    if (finished.status === "needs-user") {
      const { messages } = await api("GET", `/api/threads/${group.threadId}/messages?limit=100`);
      const card = messages.find((message: any) => message.card?.tool === "run_cli" && !message.card.answered)?.card;
      expect(card?.subtitle).toContain("Read the garden launch notes.");
      await api("POST", `/api/threads/${group.threadId}/respond`, { requestId: card.requestId, behavior: "allow" });
      finished = await wait() as { status: string };
    }
    expect(finished, JSON.stringify(await api("GET", `/api/threads/${group.threadId}/messages?limit=100`))).toMatchObject({ status: "settled" });
    await expect.poll(async () => (await api("GET", `/api/bots/${lead.id}/memory/file?path=MEMORY.md`)).text, { timeout: 30_000 })
      .toMatch(/- \d{4}-\d{2}-\d{2} · from room "Garden room" \(noticed\) · The garden launch moved to Friday/);
    expect(capture).toHaveLength(1);
    expect(capture[0]).toMatchObject({ model: "capture-model", tools: 0 });
    expect(capture[0].prompt).toContain("Person: Lead, the garden launch moved to Friday.");
    expect(capture[0].prompt).toContain('This is a group chat ("room") Lead is a member of.');
    await expect.poll(async () => (await api("GET", `/api/bots/${lead.id}/memory/journal`)).entries.filter((entry: { path: string }) => entry.path.startsWith("memory/log/")), { timeout: 10_000 })
      .toEqual([expect.objectContaining({ actor: "bot", via: "turn", threadId: group.threadId })]);
  } finally { await fixture.close(); }
}, 120_000);
