import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-ai-bot.ts";

it("starts the default verification server on Pi and completes a real turn while retaining CLI applications", async () => {
  const session = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true });
  const request = async <T,>(path: string, body?: unknown) => {
    const response = await fetch(session.info.url + path, {
      headers: { origin: session.info.url, "content-type": "application/json" },
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as T };
  };
  try {
    const instances = (await request<{ instances: unknown[] }>("/api/instances")).body.instances;
    expect(instances).toContainEqual(expect.objectContaining({ instanceId: "pi-agent", driverKind: "pi-agent", snapshot: expect.objectContaining({ state: "available" }) }));
    expect(instances).toContainEqual(expect.objectContaining({ instanceId: "claude", driverKind: "claudeAgent" }));
    const bot = (await request<{ bots: Array<{ id: string; threadId: string; approvalMode: string; modelSelection: { instanceId: string; model: string } }> }>("/api/bots")).body.bots[0];
    expect(bot.modelSelection).toMatchObject({ instanceId: "pi-agent", model: "fixture-model" });
    expect(bot.approvalMode).toBe("full");
    expect((await request(`/api/bots/${bot.id}/messages`, { text: "Check the default verification runtime." })).status).toBe(202);
    await expect.poll(async () => (await request<{ messages: Array<{ role: string; text?: string }> }>(`/api/threads/${bot.threadId}/messages`)).body.messages
      .some((message: { role: string; text?: string }) => message.role === "bot" && message.text?.includes("Fixture task completed.")), { timeout: 15_000 }).toBe(true);
    const calls = readFileSync(join(session.info.dataDir, "fake-pi-requests.jsonl"), "utf8").trim().split("\n").map(line => JSON.parse(line));
    expect(calls).toContainEqual(expect.objectContaining({ model: "fixture-model", tools: expect.arrayContaining([expect.objectContaining({ function: expect.objectContaining({ name: expect.stringContaining("coordinate_bots") }) })]) }));
    const turn = JSON.parse(readFileSync(session.turnTracePath, "utf8"));
    expect(turn).toMatchObject({ botId: bot.id, threadId: bot.threadId, driverKind: "pi-agent", model: "fixture-model", prompt: { role: "user" } });
    expect(turn.tools).toContainEqual(expect.stringContaining("coordinate_bots"));
    expect(readFileSync(session.turnPromptsPath, "utf8").trim().split("\n")).toHaveLength(1);
  } finally {
    await session.close();
  }
});
