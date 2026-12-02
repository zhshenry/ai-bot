import { expect, it } from "vitest";

import en from "./en.json";

// The welcome is the first thing a new person reads, so it never uses the app's internal words.
// "computer" means only the person's own device there ("this computer", "your computer"); MCP servers keep their name.
const INTERNAL = /\b(?:engines?|instances?|workspaces?|Composio)\b|(?<!MCP )\bservers?\b|(?<!\b(?:this|your) )\bcomputers?\b/i;
// Pending, not yet guarded: "This computer" as a place name, "My Cloud", and "lent" / "lend" / "lending".

it("the welcome's English copy uses none of the app's internal words", () => {
  const offending = Object.entries(en)
    .filter(([key, value]) => /^(?:onboarding|cloudWelcome)\./.test(key) && INTERNAL.test(value))
    .map(([key]) => key);
  expect(offending).toEqual([]);
});

it("Settings has no welcome replay while first-run welcome copy remains available", async () => {
  const { readFileSync } = await import("node:fs");
  const settings = ["AppSettingsRows.tsx", "settings/pages/AppPages.tsx"].map(file => readFileSync(new URL(`../components/${file}`, import.meta.url), "utf8")).join("\n");
  expect(settings).not.toMatch(/replayWelcome|settings\.welcome\.replay/);
  expect(en["onboarding.meet.title"]).toBe("Meet {app}");
});
