import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

import { launchVerificationServer } from "../scripts/control-ai-bot.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;
let botId: string;
let saved: string;
let before: unknown;
const key = "bak_retired-fixture-key";

beforeAll(async () => {
  fixture = await launchVerificationServer({});
  const response = await fetch(`${fixture.info.url}/api/bots`, {
    method: "POST", headers: { origin: fixture.info.url, "content-type": "application/json" }, body: JSON.stringify({ name: "API retirement fixture" }),
  });
  expect(response.status).toBe(201);
  const { bot } = await response.json() as { bot: { id: string } };
  botId = bot.id;
  before = await (await fetch(`${fixture.info.url}/api/bots/${botId}`)).json();
  saved = JSON.stringify({ version: 1, bots: [{ botId, keyHash: createHash("sha256").update(key).digest("hex"), createdAt: 1, keyCreatedAt: 1, callCount: 0, actsAsOwner: true }], attempts: [] });
  writeFileSync(join(fixture.info.dataDir, "bot-api.json"), saved);
}, 90_000);

afterAll(async () => { await fixture?.close(); });

it.each([
  ["GET", ""], ["POST", ""], ["POST", "/new-key"], ["POST", "/acts-as-owner"],
])("retires the key management route: %s %s", async (method, suffix) => {
  const response = await fetch(`${fixture.info.url}/api/bots/${botId}/bot-api${suffix}`, {
    method, headers: { origin: fixture.info.url, "content-type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify({ enabled: true }) } : {}),
  });
  expect(response.status).toBe(410);
  expect(await response.json()).toMatchObject({ code: "bot_api_retired" });
});

it.each(["GET", "POST"])("rejects %s calls with a saved key without adding messages or changing the saved file", async (method) => {
  const url = new URL(fixture.info.url);
  url.port = String(Number(url.port) + 1);
  url.pathname = `/hooks/api/bots/${botId}/messages`;
  const response = await fetch(url, {
    method, headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    ...(method === "POST" ? { body: JSON.stringify({ message: "Do not run this request" }) } : {}),
  });
  expect(response.status).toBe(410);
  expect(await response.json()).toMatchObject({ code: "bot_api_retired" });
  expect(await (await fetch(`${fixture.info.url}/api/bots/${botId}`)).json()).toEqual(before);
  expect(readFileSync(join(fixture.info.dataDir, "bot-api.json"), "utf8")).toBe(saved);
});
