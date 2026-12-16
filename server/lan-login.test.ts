import { expect, it } from "vitest";
import { loginPagePolicy } from "./lan-login.ts";

it("requires exclusively private addresses for a named intranet site", async () => {
  const page = "http://portal.internal.test:8080/login";
  expect(await loginPagePolicy(page, async () => ["10.1.0.2", "fd00::1"])).toMatchObject({ intranetOrigin: "http://portal.internal.test:8080" });
  for (const addresses of [[], ["10.1.0.2", "203.0.113.1"], ["127.0.0.1"], ["169.254.169.254"]]) {
    expect((await loginPagePolicy(page, async () => addresses)).ok).toBe(false);
  }
  expect((await loginPagePolicy(page, async () => { throw new Error("DNS unavailable"); })).ok).toBe(false);
});
