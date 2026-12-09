import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import type { Bot, InstanceInfo, Message } from "@/state/store";
import { RoomContextWarningsView, ThreadContextWarningView } from "@/components/ContextWarning";
import { CONTEXT_WARNING_PERCENT, compactedSinceReading, roomContextWarnings, threadContextWarning } from "./context-warning";

const usage = (tokens: number, window?: number) => ({ input: 0, output: 0, costUsd: null, turns: 1, context: { tokens, ...(window ? { window } : {}) } });
const line = (role: Message["role"], kind: Message["kind"]) => ({ role, kind });
const bot = (id: string) => ({ id, name: id }) as Bot;
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ").trim();

describe("context warning", () => {
  it("warns a 1:1 thread from 80% of a known window with its tokens, and not after a compaction", () => {
    expect(CONTEXT_WARNING_PERCENT).toBe(80);
    const history = [line("user", "text"), line("bot", "text")];
    expect(threadContextWarning(usage(157_000, 200_000), history)).toBeNull();
    expect(threadContextWarning(usage(180_000, 200_000), history)).toEqual({ tokens: 180_000, window: 200_000, percent: 90 });
    expect(threadContextWarning(usage(180_000), history)).toBeNull();
    expect(threadContextWarning(undefined, history)).toBeNull();
    const compacted = [...history, line("bot", "compaction")];
    expect(compactedSinceReading(compacted)).toBe(true);
    expect(threadContextWarning(usage(180_000, 200_000), compacted)).toBeNull();
    expect(compactedSinceReading([...compacted, line("user", "text"), line("bot", "activity"), line("bot", "text")])).toBe(false);
  });

  it("lists room members at 80% or more in roster order, with a pending Compact now", () => {
    const members = [bot("Scout"), bot("Pixel"), bot("Quill")];
    const warnings = roomContextWarnings({ memberContext: {
      Quill: { tokens: 190_000, window: 200_000, compactRequested: true },
      Scout: { tokens: 170_000, window: 200_000 },
      Pixel: { tokens: 100_000, window: 200_000 },
    } }, members);
    expect(warnings.map(({ bot: member, tokens, requested }) => [member.id, tokens, requested]))
      .toEqual([["Scout", 170_000, false], ["Quill", 190_000, true]]);
    expect(roomContextWarnings({ memberContext: null }, members)).toEqual([]);

    const onCompact = vi.fn();
    const markup = renderToStaticMarkup(createElement(RoomContextWarningsView, { warnings, pendingBotId: null, onCompact }));
    expect(text(markup)).toBe("Scout's context in this room is 170k. Compact now Quill's context in this room is 190k. Compacts before its next turn.");
  });

  it("recalculates a thread warning from the current budget without changing its historical measurement", () => {
    const measured = usage(79_000, 128_000), history = [line("user", "text"), line("bot", "text")];
    expect(threadContextWarning(measured, history, 500_000)).toBeNull();
    expect(threadContextWarning(measured, history, 64_000)).toEqual({ tokens: 79_000, window: 64_000, percent: 123 });
    expect(measured.context.window).toBe(128_000);
  });

  it("recalculates room warnings for each member's own model budget", () => {
    const members = [{ ...bot("Scout"), modelSelection: { instanceId: "pi-fixture", model: "large" } }, { ...bot("Pixel"), modelSelection: { instanceId: "pi-fixture", model: "small" } }];
    const instances: InstanceInfo[] = [{
      instanceId: "pi-fixture", driverKind: "pi-agent", displayName: "Fixture", snapshot: { state: "available" },
      models: { default: "large", options: [] },
      modelConnection: { url: "http://127.0.0.1:54321/v1", protocol: "openai-completions", hasKey: false, models: ["large", "small"], contextWindow: 128_000, maxTokens: 16_384, contextBudgets: { large: 500_000, small: 64_000 } },
    }];
    const group = { memberContext: { Scout: { tokens: 110_000, window: 128_000 }, Pixel: { tokens: 79_000, window: 128_000, compactRequested: true as const } } };
    expect(roomContextWarnings(group, members, instances)).toEqual([{ bot: members[1], tokens: 79_000, percent: 123, requested: true }]);
    expect(group.memberContext.Scout.window).toBe(128_000);expect(group.memberContext.Pixel.window).toBe(128_000);
  });

  it("shows the reading in a quiet pill, turns it into a warning at 80%, and locks Compact now while the bot works", () => {
    const calm = renderToStaticMarkup(createElement(ThreadContextWarningView, { name: "Scout", tokens: 678_000, window: 1_000_000, percent: 68, busy: false, pending: false, onCompact: vi.fn() }));
    expect(text(calm)).toBe("Context 678k (68% of 1M) Compact now");
    expect(calm).not.toContain("bg-warning/10");
    expect(calm).not.toContain("disabled=\"\"");

    const full = renderToStaticMarkup(createElement(ThreadContextWarningView, { name: "Scout", tokens: 180_000, window: 200_000, percent: 90, busy: false, pending: false, onCompact: vi.fn() }));
    expect(full).toContain("bg-warning/10");

    const busy = renderToStaticMarkup(createElement(ThreadContextWarningView, { name: "Scout", tokens: 180_000, window: 200_000, percent: 90, busy: true, pending: false, onCompact: vi.fn() }));
    expect(busy).toContain("disabled=\"\"");
    expect(busy).toContain("Stop this bot&#x27;s turn first");
  });
});
