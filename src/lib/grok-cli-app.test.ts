import { expect, test } from "vitest";
import type { InstanceInfo } from "@/state/store";
import { grokCliSources, preferredGrokCli } from "./grok-cli-app";

const instance = (instanceId: string, driverKind: string, cliConnected = false, version?: string) => ({
  instanceId, driverKind, cliConnected, snapshot: { state: "available", version },
}) as InstanceInfo;

test("keeps CLI identities separate from Desktop and preserves an existing connected source", () => {
  const grok = instance("grok", "grokAgent", false, "1.0.30"), cursor = instance("cursor", "cursorAgent", true);
  const sources = grokCliSources([cursor, instance("cursor-desktop", "cursorAgent", true), grok]);
  expect(sources).toEqual([grok, cursor]);
  expect(preferredGrokCli(sources)).toBe(cursor);
  expect(preferredGrokCli(sources, "grok")).toBe(grok);
});

test("automatically chooses an installed compatible CLI without replacing a saved connection", () => {
  const grok = instance("grok", "grokAgent"), cursor = instance("cursor", "cursorAgent", false, "2026.12.01");
  expect(preferredGrokCli([grok, cursor])).toBe(cursor);
  expect(preferredGrokCli([{ ...grok, cliConnected: true }, cursor])?.instanceId).toBe("grok");
  expect(preferredGrokCli([])).toBeUndefined();
});
