import { afterEach, expect, it, vi } from "vitest";
import { fixtureBotDefaults, fixtureReady } from "./fixture-profile";

afterEach(() => { vi.unstubAllGlobals(); });

it("leaves product defaults unset and isolates explicitly scripted permission modes", () => {
  expect(fixtureBotDefaults("product")).toEqual({ profile: {} });
  for (const mode of ["ask", "full"] as const) expect(fixtureBotDefaults(mode)).toEqual({ profile: { approvalMode: mode } });
});

it("rejects a stale process, a different app and a failed health response", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const [app, pid, status, ready] of [
    ["ai-bot", 11, 200, false], ["other", 12, 200, false], ["ai-bot", 12, 503, false], ["ai-bot", 12, 200, true],
  ] as const) {
    fetch.mockResolvedValueOnce(Response.json({ app, pid }, { status }));
    expect(await fixtureReady("http://127.0.0.1", 12)).toBe(ready);
  }
});
