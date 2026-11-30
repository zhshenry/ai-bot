import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { appendUsage, flushUsageLedger } from "./usage-ledger.ts";
import type { TraceList } from "../shared/usage-trace.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
const at = Date.now() - 60_000;

beforeAll(async () => {
  fixture = await launchVerificationServer({});
  for (const [botId, turnId, delta] of [["other", "latest", 20_000], ["target", "second", 10_000], ["target", "first", 0]] as const) {
    await appendUsage(fixture.info.dataDir, {
      at: new Date(at + delta + 1_000).toISOString(), startedAt: new Date(at + delta).toISOString(), endedAt: new Date(at + delta + 1_000).toISOString(),
      threadId: `${botId}-thread`, botId, botName: botId, turnId, instanceId: "fixture", driverKind: "claude", model: "fixture",
      input: 10, cachedInput: 0, output: 2, costUsd: null, trigger: { kind: "owner" }, usageStatus: "complete", tools: 1, steps: 1,
    });
  }
  await flushUsageLedger(fixture.info.dataDir);
}, 90_000);
afterAll(async () => { await fixture?.close(); });

async function get(query: string) {
  const from = new Date(at - 86_400_000).toISOString().slice(0, 10), to = new Date().toISOString().slice(0, 10);
  const response = await fetch(`${fixture.info.url}/api/usage/traces?from=${from}&to=${to}&${query}`, { headers: { origin: fixture.info.url } });
  return { status: response.status, body: await response.json() as TraceList };
}

it("scopes the actual trace endpoint before pagination and keeps totals within that bot", async () => {
  const first = await get("botId=target&limit=1");
  expect(first.status).toBe(200);
  expect(first.body.roots.map((root: { id: string }) => root.id)).toEqual(["target-thread~second"]);
  expect(first.body).toMatchObject({ next: 1, totals: { tokens: 24, tools: 2 } });
  const second = await get("botId=target&limit=1&offset=1");
  expect(second.body.roots.map((root: { id: string }) => root.id)).toEqual(["target-thread~first"]);
  expect(second.body.next).toBeUndefined();
});

it("returns an empty scoped list without falling back to another bot", async () => {
  const result = await get("botId=missing&limit=50");
  expect(result.status).toBe(200);
  expect(result.body).toMatchObject({ roots: [], totals: { tokens: 0, tools: 0 } });
});

it("rejects malformed scope values on the actual endpoint", async () => {
  expect((await get("botId=bad%2Fscope")).status).toBe(400);
});
