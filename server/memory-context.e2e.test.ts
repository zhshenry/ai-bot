import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

import type { WireBot } from "../shared/wire.ts";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { memoryContextText } from "./memory-entries.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it("sends compact memory through the real Pi SDK while the memory API retains the original source", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true, generateText: () => "Context verified." }, ["pi"]);
  const api = localFixtureClient(fixture.info.url);
  const rows = (): Array<{ botId: string; systemPrompt: string; prompt: unknown }> => existsSync(fixture.turnPromptsPath)
    ? readFileSync(fixture.turnPromptsPath, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
  try {
    const { bot } = await api.request("POST", "/api/bots", { name: "Context verification" }, 201) as { bot: WireBot };
    await api.request("PATCH", "/api/bots/" + bot.id, { memoryUpkeep: false, computer: "off" });
    const prefix = '- 2026-12-13 · from chat "Context verification and repeated WorkBuddy provenance" (noticed) · ';
    const original = prefix + "~~Old warehouse setting~~ · superseded 2026-12-14\n" +
      Array.from({ length: 12 }, (_, index) => prefix + "Warehouse item " + index + " is verified for 2026-12-20. · until 2099-12-31").join("\n");
    await api.request("PUT", "/api/bots/" + bot.id + "/memory/file", { path: "MEMORY.md", text: original });
    const before = await api.request("GET", "/api/bots/" + bot.id + "/memory/file?path=MEMORY.md");
    const preview = JSON.stringify(await api.request("GET", "/api/bots/" + bot.id + "/system-prompt"));
    expect(preview).toContain("[recorded 2026-12-13]");
    expect(preview).not.toContain("repeated WorkBuddy provenance");
    const count = rows().length;
    await api.turn(bot, "Confirm the warehouse item 0 information and its date.");
    const turns = rows().slice(count).filter(row => row.botId === bot.id);
    expect(turns.length).toBeGreaterThan(0);
    const sent = JSON.stringify(turns.map(row => ({ systemPrompt: row.systemPrompt, prompt: row.prompt })));
    expect(sent).toContain("[recorded 2026-12-13]");
    expect(sent).toContain("Warehouse item 0 is verified for 2026-12-20.");
    expect(sent).toContain("until 2099-12-31");
    expect(sent).not.toContain("repeated WorkBuddy provenance");
    expect(sent).not.toContain("(noticed)");
    expect(sent).not.toContain("Old warehouse setting");
    const after = await api.request("GET", "/api/bots/" + bot.id + "/memory/file?path=MEMORY.md");
    expect(after.text).toBe(original);
    expect(after.hash).toBe(before.hash);
    const rawBytes = Buffer.byteLength(original), contextBytes = Buffer.byteLength(memoryContextText(original));
    expect(contextBytes).toBeLessThan(rawBytes);
  } finally {
    await fixture.close();
  }
}, 60_000);
