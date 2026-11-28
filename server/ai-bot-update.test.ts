import { afterEach, expect, it, vi } from "vitest";
import { serverUpdateChecker } from "./routes/update-check.ts";

afterEach(() => vi.unstubAllGlobals());

it("never queries or advertises OpenMausBot releases for AI Bot", async () => {
  const fetch = vi.fn(() => { throw new Error("an upstream update feed was contacted"); });
  vi.stubGlobal("fetch", fetch);
  const check = serverUpdateChecker({ desktopManaged: false, managed: false });
  expect(await check()).toMatchObject({ current: "0.1.0", available: false });
  expect(fetch).not.toHaveBeenCalled();
});
