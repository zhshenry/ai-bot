import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";

it("runs a bot's memory capture on the bot's own model instead of the connection default", async () => {
  const model = "garden-memory";
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, {
    scripted: true, models: ["garden-default", model], generateText: () => "[]",
  });
  const { url, dataDir } = fixture.info;
  const control = (...args: string[]) => runControlAiBot([...args, "--url", url]) as Promise<any>;
  const requests = () => {
    const file = join(dataDir, "fake-pi-requests.jsonl");
    return existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
  };
  try {
    const configured = await fetch(url + "/api/config", { method: "PUT", headers: { "content-type": "application/json", origin: url },
      body: JSON.stringify({ memory: { captureQuietMs: 1_000 } }) });
    expect(configured.status).toBe(200);
    const { bot } = await control("new-bot", "--name", "Local model");
    await control("set-model", "--bot", bot.id, "--instance", "pi-agent", "--model", model);
    const text = "I keep the garden shed key under the blue pot.";
    await control("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
    expect((await control("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30")).status).toBe("settled");
    const matching = () => requests().filter(request => JSON.stringify(request.messages).includes(text));
    await expect.poll(() => matching().some(request => JSON.stringify(request.messages).includes(CAPTURE_MARKER)), { timeout: 30_000 }).toBe(true);
    const turns = matching();
    expect(turns.filter(request => request.tools?.length).map(request => request.model)).toEqual([model]);
    expect(turns.filter(request => JSON.stringify(request.messages).includes(CAPTURE_MARKER)).map(request => request.model)).toEqual([model]);
  } finally { await fixture.close(); }
}, 90_000);
