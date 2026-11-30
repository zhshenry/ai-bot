import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;

beforeAll(async () => {
  fixture = await launchVerificationServer({});
}, 90_000);

afterAll(async () => { await fixture?.close(); });

it.each([
  ["GET", "/api/published-apps"],
  ["GET", "/api/published-apps/framing?url=https%3A%2F%2Fexample.com&origin=https%3A%2F%2Fexample.test"],
  ["POST", "/api/published-apps/delete"],
  ["POST", "/api/published-pages/abcdefghijklmnopqrstuvwxyz/unpublish"],
])("returns Gone for the old %s %s endpoint without a model or provider", async (method, path) => {
  const response = await fetch(`${fixture.info.url}${path}`, {
    method,
    headers: { origin: fixture.info.url, "content-type": "application/json" },
    ...(method === "POST" ? { body: "{}" } : {}),
  });
  expect(response.status).toBe(410);
  expect(await response.json()).toMatchObject({ code: "app_publishing_retired" });
});
