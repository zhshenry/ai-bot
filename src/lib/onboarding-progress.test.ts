import { afterEach, expect, it, vi } from "vitest";
import { emailGateDone, setEmailGateDone } from "./onboarding-progress";

afterEach(() => vi.unstubAllGlobals());

it.each(["submitted", "skipped"] as const)("preserves the local %s onboarding answer", (answer) => {
  const saved = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value) });
  expect(emailGateDone()).toBe(false);
  setEmailGateDone(answer);
  expect(emailGateDone()).toBe(true);
  expect([...saved]).toEqual([["aibot-email-gate", answer]]);
});
