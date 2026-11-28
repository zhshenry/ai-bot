import { expect, it } from "vitest";
import { retiredPhonePath } from "./phone-pairing-retired.ts";

it.each(["/api/companion", "/api/companion/endpoints", "/api/bots/b/secret-cards/card/provide", "/api/phones", "/api/phones/self", "/api/phones/self/jobs", "/api/phones/old-phone", "/api/team/phone-pairing", "/api/team/phones", "/api/team/phones/old-phone", "/api/push/device", "/api/push/activity"])("retires mobile endpoint %s", (path) => {
  expect(retiredPhonePath(path)).toBe(true);
});
it.each(["/api/auth/pairing", "/api/auth/pair", "/pair", "/api/shared-computers", "/api/usb-phones", "/api/config", "/api/events", "/api/computer-control"])("preserves computer and server endpoint %s", (path) => {
  expect(retiredPhonePath(path)).toBe(false);
});
