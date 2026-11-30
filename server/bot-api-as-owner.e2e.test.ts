import { afterAll, beforeAll, expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";

let fixture: Awaited<ReturnType<typeof launchVerificationServer>>;

beforeAll(async () => { fixture = await launchVerificationServer({}); }, 90_000);
afterAll(async () => { await fixture?.close(); });

it("cannot restore owner-level external API access", async () => {
  const create = await fetch(`${fixture.info.url}/api/bots`, { method: "POST", headers: { origin: fixture.info.url, "content-type": "application/json" }, body: JSON.stringify({ name: "Owner API retirement" }) });
  expect(create.status).toBe(201);
  const { bot } = await create.json() as { bot: { id: string } };
  for (const enabled of [true, false]) {
    const response = await fetch(`${fixture.info.url}/api/bots/${bot.id}/bot-api/acts-as-owner`, {
      method: "POST", headers: { origin: fixture.info.url, "content-type": "application/json" }, body: JSON.stringify({ enabled }),
    });
    expect(response.status).toBe(410);
    expect(await response.json()).toMatchObject({ code: "bot_api_retired" });
  }
});
