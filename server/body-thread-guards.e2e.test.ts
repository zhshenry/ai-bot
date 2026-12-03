import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it("refuses owner-only command grants from a paired client for both existing and missing bots", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { raw, request } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Private Scout" }, 201);
    const { code } = await request("POST", "/api/auth/pairing", { label: "Restricted client", scopes: ["client"] });
    const { token } = await request("POST", "/api/auth/pair", { code, label: "Restricted client" });
    const results = [];
    for (const id of [bot.id, "missing-bot"]) results.push(await raw("POST", `/api/bots/${id}/command-allowlist`, {}, token));
    expect(results[0].status).toBe(403);
    expect(results[1]).toEqual(results[0]);
    expect(JSON.stringify(results)).not.toContain(bot.name);
    expect((await request("GET", "/api/bots?messages=0")).bots.find((row: any) => row.id === bot.id)).not.toHaveProperty("reportsTo");
  } finally { await fixture.close(); }
}, 60_000);

it("rejects request-sized nested thread arrays from a local client while keeping the server responsive", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { raw, request } = localFixtureClient(fixture.info.url);
  try {
    const { code } = await request("POST", "/api/auth/pairing", { label: "Body guard client", scopes: ["client"] });
    const { token } = await request("POST", "/api/auth/pair", { code, label: "Body guard client" });
    const before = (await request("GET", "/api/bots?messages=0")).groups;
    for (const refs of [{ threadIds: Array<string>(200_000).fill("") }, { envelope: { threadIds: Array<string>(200_000).fill("") } }]) {
      const body = { memberIds: [], ...refs };
      expect(Buffer.byteLength(JSON.stringify(body))).toBeLessThan(1_000_000);
      expect((await raw("POST", "/api/groups", body, token)).status).toBe(400);
      expect((await request("GET", "/api/health")).app).toBe("ai-bot");
      expect((await request("GET", "/api/bots?messages=0")).groups).toEqual(before);
    }
  } finally { await fixture.close(); }
}, 60_000);
