import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";

it("uses the configured Haiku model for a delegated Claude CLI while Pi owns the conversation", async () => {
  const fixture = await launchVerificationServer({ FAKE_CLAUDE_VERSION: "2.1.296" });
  const model = "claude-haiku-5-5";
  writeFileSync(join(fixture.info.dataDir, ".claude", "settings.json"), JSON.stringify({ model }));
  const control = (args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]);
  try {
    const response = await fetch(`${fixture.info.url}/api/bots`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Haiku fixture" }),
    });
    const created = await response.json() as { bot: { id: string; threadId: string; modelSelection: unknown } };
    expect(response.status, JSON.stringify(created)).toBe(201);
    expect(created.bot.modelSelection).toMatchObject({ instanceId: "pi-agent" });
    const catalog = await fetch(fixture.info.url + "/api/instances").then(res => res.json()) as { instances: { instanceId: string; models: { options: { id: string }[] } }[] };
    expect(catalog.instances.find(entry => entry.instanceId === "claude")?.models.options).toContainEqual(expect.objectContaining({ id: model }));
    const { bot } = created;
    await control(["send", "--bot", bot.id, "--task", bot.threadId, "--text", "Reply with a greeting."]);
    expect(await control(["wait", "--bot", bot.id, "--task", bot.threadId, "--timeout", "30"]))
      .toMatchObject({ status: "settled" });
    const dump = JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")) as { argv: string[] };
    expect(dump.argv[dump.argv.indexOf("--model") + 1]).toBe(model);
  } finally {
    await fixture.close();
  }
}, 45_000);
