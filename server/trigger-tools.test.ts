import { describe, expect, it } from "vitest";

import { listTriggers, parseTriggerRequest, triggerTarget } from "./trigger-tools.ts";
import type { Routine, RoutineRun } from "./routines.ts";
import type { WebhookTrigger } from "./webhooks.ts";
import type { AppTrigger } from "../shared/app-triggers.ts";
import { addHeldSecretScrubber, redactSecretsInText } from "./redact.ts";

const now = Date.parse("2026-10-17T10:00:00Z");
const routine = (id: string, botId: string, prompt = "Summarize the inbox."): Routine => ({
  id, name: `Routine ${id}`, prompt, target: "bot", botId, runOn: "maus", enabled: true,
  schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, durationMinutes: 30, nextRunAt: now + 3_600_000, createdAt: now, updatedAt: now,
});
const webhook = (id: string, botId: string): WebhookTrigger => ({
  id, endpointId: `wh_${id}`, name: `Hook ${id}`, prompt: "Draft a reply.", botId, runOn: "maus", enabled: true,
  createdAt: now, updatedAt: now, deliveryCount: 2, lastReceivedAt: now - 60_000,
});
const run = (id: string, routineId: string, botId: string, output = "done"): RoutineRun => ({
  id, routineId, routineName: routineId, target: "bot", botId, runOn: "maus", scheduledFor: now, status: "completed", manual: false, output, createdAt: now,
});

describe("listTriggers", () => {
  it("strictly projects another bot's automation summaries without prompts, outputs or addresses", () => {
    const input = { botId: "peer", routines: [routine("r1", "peer", "PRIVATE PROMPT")],
      webhooks: [{ ...webhook("w1", "peer"), payloadFilter: { secret: "PRIVATE FILTER" } }],
      runs: [run("x1", "r1", "peer", "PRIVATE OUTPUT")], timeZone: "UTC", now, summaryOnly: true };
    const listed = listTriggers(input);
    expect(listed.triggers).toHaveLength(2);
    expect(Object.keys(listed.triggers![0]!).sort()).toEqual(["id", "kind", "name", "enabled", "schedule", "nextRunAt"].sort());
    expect(Object.keys(listed.triggers![1]!).sort()).toEqual(["id", "kind", "name", "enabled"].sort());
    expect(JSON.stringify(listed)).not.toMatch(/PRIVATE|instructions|Fires|endpoint|eventTypes|payloadFilter|latestRun/);
    expect(listTriggers({ ...input, triggerId: "r1" }).trigger).not.toHaveProperty("recentFires");
    expect(listTriggers({ ...input, triggerId: "missing" }).missing).toBe(true);
  });

  it.each(["schedule", "webhook", "app_event"])("reads complete %s instructions only for an owned trigger id", (kind) => {
    const prompt = "Review the queue.\n".repeat(250) + "Keep this final instruction.";
    const input = {
      botId: "bot-a", routines: kind === "schedule" ? [routine("r1", "bot-a", prompt)] : [],
      webhooks: kind === "webhook" ? [{ ...webhook("r1", "bot-a"), prompt }] : [],
      appTriggers: kind === "app_event" ? [{ id: "r1", botId: "bot-a", prompt, name: "Mail", app: "gmail", event: "GMAIL_NEW_GMAIL_MESSAGE", delivery: "poll" } as AppTrigger] : [],
      runs: [], timeZone: "UTC", now,
    };
    const preview = listTriggers(input).triggers![0]!;
    expect(preview.instructionsTruncated).toBe(true);
    expect(prompt.startsWith(preview.instructions)).toBe(true);
    expect(preview.instructions.length).toBeLessThan(prompt.length);
    const full = listTriggers({ ...input, triggerId: "r1" }).trigger!;
    expect(full).toMatchObject({ instructions: prompt, instructionsTruncated: false, instructionsRedacted: false });
    expect(listTriggers({ ...input, triggerId: "r1", botId: "bot-b" })).not.toHaveProperty("trigger");
  });

  it("redacts the entire detailed instruction text, including held secrets beyond the preview", () => {
    const secret = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";
    const prompt = "Keep checking.\n".repeat(250) + `Use ${secret} and fixture-password.`;
    const remove = addHeldSecretScrubber(text => text.replaceAll("fixture-password", "••••••"));
    try {
      const input = { botId: "bot-a", routines: [routine("r1", "bot-a", prompt)], webhooks: [], runs: [], timeZone: "UTC", now };
      const full = listTriggers({ ...input, triggerId: "r1" }).trigger!;
      expect(full).toMatchObject({ instructions: redactSecretsInText(prompt), instructionsTruncated: false, instructionsRedacted: true });
      expect(JSON.stringify(full)).not.toContain(secret);
      expect(JSON.stringify(full)).not.toContain("fixture-password");
      expect(listTriggers(input).triggers![0]!.instructionsRedacted).toBe(true);
    } finally { remove(); }
  });

  it("lists only the bot's own schedules and webhooks, each with its kind, and scrubs credentials", () => {
    const listed = listTriggers({
      botId: "bot-a", routines: [routine("r1", "bot-a", "Use token sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789 to check."), routine("r2", "bot-b")],
      webhooks: [webhook("w1", "bot-a"), webhook("w2", "bot-b")], runs: [run("x1", "w1", "bot-a")], timeZone: "Asia/Kolkata", now,
    });
    expect(listed).toMatchObject({ now: "2026-10-17T10:00:00.000Z", timeZone: "Asia/Kolkata" });
    expect(listed.triggers!.map((trigger) => [trigger.id, trigger.kind])).toEqual([["r1", "schedule"], ["w1", "webhook"]]);
    expect(JSON.stringify(listed)).not.toContain("sk-ant-api03");
    expect(listed.triggers![1]).toMatchObject({ calls: 2, latestRun: { id: "x1", status: "completed" } });
    // A listing never carries the address; the bot asks for it with include_address.
    expect(JSON.stringify(listed.triggers![1])).toContain("call trigger_info with this trigger_id and include_address");
    expect(listed.triggers![1]).not.toHaveProperty("address");
    expect(listed.triggers![0]).toMatchObject({ schedule: { type: "weekly", time: "09:00", weekdays: ["monday", "tuesday", "wednesday", "thursday", "friday"] } });
  });

  it("omits retired scheduled continuity while preserving event continuity", () => {
    const listed = listTriggers({
      botId: "bot-a", routines: [{ ...routine("r1", "bot-a"), sameConversation: true }],
      webhooks: [{ ...webhook("w1", "bot-a"), sameConversation: true }, webhook("w2", "bot-a")],
      appTriggers: [
        { id: "a1", botId: "bot-a", prompt: "Sort mail.", name: "Mail", app: "gmail", event: "GMAIL_NEW_GMAIL_MESSAGE", delivery: "poll", sameConversation: true } as AppTrigger,
        { id: "a2", botId: "bot-a", prompt: "Sort mail.", name: "Mail 2", app: "gmail", event: "GMAIL_NEW_GMAIL_MESSAGE", delivery: "poll" } as AppTrigger,
      ],
      runs: [], timeZone: "UTC", now,
    });
    expect(Object.fromEntries(listed.triggers!.map((trigger) => [trigger.id, "sameConversation" in trigger ? trigger.sameConversation : undefined])))
      .toEqual({ r1: undefined, w1: true, w2: false, a1: true, a2: false });
  });

  it("gives one trigger with its recent fires, and says plainly when the id is not the bot's", () => {
    const runs = Array.from({ length: 12 }, (_, index) => run(`run-${index}`, "r1", "bot-a", `report ${index}`));
    const one = listTriggers({ botId: "bot-a", triggerId: "r1", routines: [routine("r1", "bot-a")], webhooks: [], runs, timeZone: "UTC", now });
    expect(one.trigger).toMatchObject({ id: "r1", kind: "schedule" });
    expect(one.trigger!.recentFires).toHaveLength(10);
    expect(listTriggers({ botId: "bot-b", triggerId: "r1", routines: [routine("r1", "bot-a")], webhooks: [], runs, timeZone: "UTC", now }).error)
      .toContain("No trigger with that id belongs to this bot");
  });
});

describe("parseTriggerRequest", () => {
  const source = { fromBotId: "bot-a", fromThreadId: "thread-a" };
  const isSchedule = (id: string) => id.startsWith("r") ? "schedule" as const : id.startsWith("a") ? "app" as const : "webhook" as const;

  it("routes a create by its kind and a change by whose id it is", () => {
    expect(parseTriggerRequest({ ...source, action: "create", kind: "schedule", routine: { name: "x" } }, isSchedule))
      .toMatchObject({ ok: true, kind: "schedule", proposal: { action: "create", routine: { name: "x" } } });
    expect(parseTriggerRequest({ ...source, action: "create", kind: "webhook", webhook: { name: "x" } }, isSchedule))
      .toMatchObject({ ok: true, kind: "webhook", operation: { action: "create", webhook: { name: "x" } } });
    expect(parseTriggerRequest({ ...source, action: "pause", triggerId: "r1" }, isSchedule))
      .toMatchObject({ ok: true, kind: "schedule", proposal: { action: "pause", routineId: "r1" } });
    expect(parseTriggerRequest({ ...source, action: "update", triggerId: "w1", changes: { name: "y" } }, isSchedule))
      .toMatchObject({ ok: true, kind: "webhook", operation: { action: "update", webhookId: "w1", changes: { name: "y" } } });
    expect(parseTriggerRequest({ ...source, action: "create", kind: "app", trigger: { name: "x" } }, isSchedule))
      .toMatchObject({ ok: true, kind: "app", operation: { action: "create", trigger: { name: "x" } } });
    expect(parseTriggerRequest({ ...source, action: "update", triggerId: "a1", changes: { filter: { from: "acme" } } }, isSchedule))
      .toMatchObject({ ok: true, kind: "app", operation: { action: "update", triggerId: "a1", changes: { filter: { from: "acme" } } } });
    expect(parseTriggerRequest({ ...source, action: "update", triggerId: "a1", changes: { sameConversation: true } }, isSchedule))
      .toMatchObject({ ok: true, kind: "app", operation: { changes: { sameConversation: true } } });
    expect(parseTriggerRequest({ ...source, action: "update", triggerId: "w1", changes: { sameConversation: false } }, isSchedule))
      .toMatchObject({ ok: true, kind: "webhook", operation: { webhookId: "w1", changes: { sameConversation: false } } });
  });

  it("refuses a field the trigger's kind does not have, and unknown shapes", () => {
    expect(parseTriggerRequest({ ...source, action: "update", triggerId: "w1", changes: { schedule: {} } }, isSchedule))
      .toMatchObject({ ok: false, error: expect.stringContaining("has no schedule") });
    expect(parseTriggerRequest({ ...source, action: "update", triggerId: "r1", changes: { eventTypes: ["push"] } }, isSchedule))
      .toMatchObject({ ok: false });
    expect(parseTriggerRequest({ ...source, action: "update", triggerId: "a1", changes: { event: "SLACK_X" } }, isSchedule))
      .toMatchObject({ ok: false, error: expect.stringContaining("delete it and create a new one") });
    expect(parseTriggerRequest({ ...source, action: "update", triggerId: "r1", changes: { sameConversation: true } }, isSchedule))
      .toMatchObject({ ok: false, error: expect.stringContaining("no longer configurable") });
    expect(parseTriggerRequest({ ...source, action: "create", kind: "email", routine: {} }, isSchedule)).toMatchObject({ ok: false });
    expect(parseTriggerRequest({ ...source, action: "create", kind: "schedule", routine: {}, extra: 1 }, isSchedule)).toMatchObject({ ok: false });
  });

  it("routes timing and silent delivery only to schedules and rejects manual runs", () => {
    const changes = { timing: { type: "flexible", earlyMinutes: 0, lateMinutes: 7 }, resultMode: "silent" };
    expect(parseTriggerRequest({ ...source, action: "update", triggerId: "r1", changes }, isSchedule))
      .toMatchObject({ ok: true, kind: "schedule", proposal: { action: "update", changes } });
    expect(parseTriggerRequest({ ...source, action: "update", triggerId: "w1", changes }, isSchedule)).toMatchObject({ ok: false });
    expect(parseTriggerRequest({ ...source, action: "run_now", triggerId: "r1" }, isSchedule)).toMatchObject({ ok: false });
    expect(parseTriggerRequest({ ...source, action: "retry", triggerId: "r1" }, isSchedule)).toMatchObject({ ok: true, kind: "schedule" });
    expect(parseTriggerRequest({ ...source, action: "retry", triggerId: "w1" }, isSchedule)).toMatchObject({ ok: false });
    expect(parseTriggerRequest({ ...source, action: "retry", triggerId: "r1", forBotId: "peer" }, isSchedule)).toMatchObject({ ok: false });
  });
});

describe("triggerTarget", () => {
  const bots = {
    a: { id: "bot-a", name: "A", section: "Ops" },
    b: { id: "bot-b", name: "B", section: "Ops" },
    c: { id: "bot-c", name: "C", section: "Sales" },
  };
  const lookup = (id: string) => Object.values(bots).find((bot) => bot.id === id);
  it("writes only the sender's triggers, even when a peer shares its section", () => {
    expect(triggerTarget(bots.a, undefined, lookup)).toEqual({});
    expect(triggerTarget(bots.a, "bot-a", lookup)).toEqual({});
    expect(triggerTarget(bots.a, "bot-b", lookup)).toMatchObject({ status: 403 });
    const chief = { ...bots.a, chiefOfStaff: true };
    expect(triggerTarget(chief, "bot-b", (id) => lookup(id) ?? chief)).toMatchObject({ status: 403 });
    expect(triggerTarget(bots.a, "bot-c", lookup)).toMatchObject({ status: 403 });
    expect(triggerTarget(bots.a, "bot-zzz", lookup)).toMatchObject({ status: 404 });
    expect(triggerTarget(bots.a, "  ", lookup)).toMatchObject({ status: 400 });
  });
});
