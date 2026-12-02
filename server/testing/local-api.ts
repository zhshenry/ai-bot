import { expect } from "vitest";
import { runControlAiBot } from "../../scripts/control-ai-bot.ts";

export function localFixtureClient(url: string) {
  async function raw(method: string, path: string, body?: unknown, token?: string) {
    const response = await fetch(url + path, {
      method, headers: { origin: url, "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as any };
  }
  async function request(method: string, path: string, body?: unknown, status = 200, token?: string) {
    const result = await raw(method, path, body, token);
    expect(result.status, `${method} ${path}: ${result.body.error ?? result.status}`).toBe(status);
    return result.body;
  }
  async function turn(bot: { id: string; threadId: string }, text: string, threadId = bot.threadId) {
    await request("POST", `/api/bots/${bot.id}/messages`, { threadId, text }, 202);
    const result = await runControlAiBot(["wait", "--url", url, "--bot", bot.id, "--task", threadId, "--timeout", "30"]);
    expect(result, text).toMatchObject({ status: "settled" });
  }
  return { request, raw, turn };
}
