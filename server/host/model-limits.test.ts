import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { createModelLimits, signedOutStop } from "./model-limits.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const fixture = () => {
  const dir = mkdtempSync(join(tmpdir(), "ai-bot-model-limits-")); dirs.push(dir);
  const tell = vi.fn(), now = { at: Date.now() };
  const deps = { file: join(dir, "notices.json"), holdsFile: join(dir, "holds.json"), engineName: (id: string) => id, tell, now: () => now.at };
  return { deps, tell, now, limits: createModelLimits(deps) };
};
const primary = { instanceId: "pi-agent", model: "primary" };

it("persists model-specific limits without changing any model selection", () => {
  const { limits, deps, now } = fixture();
  limits.holdModel(primary, "model", now.at + 60_000);
  expect(createModelLimits(deps).modelHeld(primary)?.scope).toBe("model");
  expect(limits.modelHeld({ ...primary, model: "other" })).toBeNull();
  now.at += 60_001;
  expect(limits.modelHeld(primary)).toBeNull();
});

it("reports a limit once per stretch and clears it after a successful turn", () => {
  const { limits, tell } = fixture(), bot = { id: "fixture", name: "Fixture" };
  expect(limits.tell(bot, primary, {})).toContain("You can choose another model");
  expect(limits.tell(bot, primary, {})).toBeNull();
  expect(limits.firstIncident(bot.id, primary)).toBe(true);
  expect(limits.firstIncident(bot.id, primary)).toBe(false);
  limits.worked(bot.id, primary);
  expect(limits.tell(bot, primary, {})).not.toBeNull();
  expect(tell).toHaveBeenCalledTimes(2);
});

it("keeps sign-out state across restarts and clears it after sign-in", () => {
  const { limits, deps } = fixture();
  limits.noteSignedOut(primary.instanceId);
  const restored = createModelLimits(deps);
  expect(restored.stillSignedOut(primary.instanceId)).toBe(true);
  restored.signedIn(primary.instanceId);
  expect(createModelLimits(deps).stillSignedOut(primary.instanceId)).toBe(false);
});

it("keeps exhausted credits separate from a sign-out", () => {
  expect(signedOutStop("auth_required", "Your account has run out of credits")).toBe(false);
  expect(signedOutStop("auth_required", "Sign in again")).toBe(true);
});
