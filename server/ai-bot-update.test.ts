import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { serverUpdateChecker } from "./routes/update-check.ts";

afterEach(() => vi.unstubAllGlobals());

it("reports the server version without querying a release feed", async () => {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const fetch = vi.fn(() => { throw new Error("an upstream update feed was contacted"); });
  vi.stubGlobal("fetch", fetch);
  const check = serverUpdateChecker({ desktopManaged: false, managed: false });
  expect(await check()).toMatchObject({ current: version, available: false });
  expect(fetch).not.toHaveBeenCalled();
});
