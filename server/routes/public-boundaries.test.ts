import { expect, it } from "vitest";
import { publicPageRequest, retiredDesktopPairingRequest } from "./public-boundaries.ts";

it.each(["/", "/chat", "/assets/app.js"])("keeps the existing GET page route for %s", path => {
  expect(publicPageRequest("GET", path)).toBe(true);
  expect(publicPageRequest("POST", path)).toBe(false);
});

it.each(["/api/health", "/api/bots", "/.well-known/openid-configuration"])("never sends %s to the public app shell", path => {
  expect(publicPageRequest("GET", path)).toBe(false);
});

it.each(["/api/auth/pair", "/api/pair", "/api/auth/pairing"])("keeps desktop pairing retired before authentication at %s", path => {
  expect(retiredDesktopPairingRequest(true, "POST", path)).toBe(true);
  expect(retiredDesktopPairingRequest(false, "POST", path)).toBe(false);
  expect(retiredDesktopPairingRequest(true, "GET", path)).toBe(false);
});

it.each(["/api/auth/login", "/api/cli-login", "/api/health"])("does not widen the retired pairing path set to %s", path => {
  expect(retiredDesktopPairingRequest(true, "POST", path)).toBe(false);
});
