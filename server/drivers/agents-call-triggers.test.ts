import { describe, expect, it } from "vitest";

import { callTool, type ToolCallContext } from "./agents-call.ts";

function context(answers: { api?: unknown; response?: { ok: boolean; status: number; body: Record<string, unknown> } } = {}) {
  const calls: Array<{ path: string; body?: unknown }> = [];
  const client = {
    api: async (path: string) => { calls.push({ path }); return answers.api ?? {}; },
    apiResponse: async (path: string, init: RequestInit) => {
      calls.push({ path, body: JSON.parse(String(init.body)) });
      return answers.response ?? { ok: true, status: 201, body: { resultId: "t-1", summary: "When an email arrives in Gmail from acme.com, Scout follows: Draft." } };
    },
  };
  return { calls, context: { botId: "scout", threadId: "thread-1", externalRuntime: false, sharedComputers: false, client } as unknown as ToolCallContext };
}

it("sends one normalized group, or nothing if any item is invalid", async () => {
  const { calls, context: ctx } = context({ response: { ok: true, status: 200, body: { outcomes: [{ state: "saved" }, { state: "failed" }] } } });
  const create = { action: "create", when: "schedule", name: "News", instructions: "Read the news", schedule: { type: "daily", time: "10:00" } };
  const submit = (next: object) => callTool("trigger", { action: "batch", items: [create, next] }, ctx);
  expect((await submit({ action: "delete", trigger_id: "a" })).isError).toBe(true);
  expect(calls).toHaveLength(0);
  expect((await submit({ action: "update", trigger_id: "a", name: "Reports" })).text).toContain("failed");
  expect(calls).toHaveLength(1);
  expect(calls[0].body).toMatchObject({ action: "batch", items: [{ kind: "schedule" }, { triggerId: "a", changes: { name: "Reports" } }] });
});

describe("retired app events", () => {
  it("refuses event discovery, creation and updates before sending a request", async () => {
    const { calls, context: ctx } = context();
    expect(await callTool("list_trigger_events", {}, ctx)).toEqual({ text: "Unknown tool: list_trigger_events", isError: true });
    for (const [name, args] of [
      ["create_trigger", { when: "app_event", name: "A", instructions: "B", app: "gmail", event: "X" }],
      ["manage_trigger", { trigger_id: "old", action: "update", changes: { filter: { contains: "urgent" } } }],
    ] as const) {
      const result = await callTool(name, args, ctx);
      expect(result.isError).toBe(true);
      expect(result.text).toContain("Connected-app events have been removed");
    }
    expect(calls).toEqual([]);
  });
});

describe("a schedule's confirmation, in the person's words", () => {
  // tomorrow at 9:00 in India, from today's date there
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(Date.now());
  const nextRunAt = Date.parse(`${today}T03:30:00Z`) + 86_400_000;
  const applied = (action: string) => context({ response: { ok: true, status: 201, body: {
    result: { resultId: "r-1" }, nextRunAt, timeZone: "Asia/Calcutta",
    summary: `${action === "create" ? "Create routine" : "Update routine"} “AI news” · weekdays at 9:00 India time · Bot’s current model, where it usually works · no run limit`,
  } } });
  const schedule = { type: "weekly", time: "09:00", weekdays: ["monday", "tuesday", "wednesday", "thursday", "friday"] };

  it("asks for what was assumed, with the time zone as people say it and the first run in words", async () => {
    const result = await callTool("create_trigger", { when: "schedule", name: "AI news", instructions: "Send five bullets of AI news.", schedule }, applied("create").context);
    expect(result.isError).toBeUndefined();
    expect(result.text).not.toContain("Asia/Calcutta");
    expect(result.text).toMatch(/tell the person what you set up and what you assumed: when it runs, saying the time zone as "India time", never as a zone id; where configured results will appear, or that this task runs silently; what each run covers; and that the first run is tomorrow \(\w+, \w+ \d+\) at 9:00 AM India time\.$/);
  });

  it("says what changed and the next run for an update, and one sentence for the rest", async () => {
    const update = await callTool("manage_trigger", { trigger_id: "r-1", action: "update", changes: { schedule } }, applied("update").context);
    expect(update.text).toMatch(/Tell the person in one plain sentence what changed, saying the time zone as "India time", and that the next run is tomorrow/);
    const paused = await callTool("manage_trigger", { trigger_id: "r-1", action: "pause" }, context({ response: { ok: true, status: 201, body: { result: { resultId: "r-1" }, nextRunAt: null, timeZone: "Asia/Calcutta" } } }).context);
    expect(paused.text).toMatch(/Tell the person in one sentence what will happen\.$/);
  });
});

describe("the trigger tool's actions", () => {
  it("forwards the fixed application action and reports a pending grant instead of claiming it was enabled", async () => {
    const { calls, context: ctx } = context({ response: { ok: true, status: 202, body: { state: "confirmation-required", requestId: "grant-1", summary: "Authorize Fixture account" } } });
    const app_action = { kind: "app-checkin", connectionId: "workbuddy-desktop" };
    const value = await callTool("create_trigger", { when: "schedule", name: "Check-in", instructions: "Claim once", schedule: { type: "daily", time: "10:00" }, app_action }, ctx);
    expect(calls[0].body).toMatchObject({ routine: { appAction: app_action } });
    expect(value.text).toContain("Waiting for confirmation");
    expect((await callTool("create_trigger", { when: "webhook", name: "Check-in", instructions: "Claim once", app_action }, ctx)).isError).toBe(true);
  });

  it("passes execution windows, result delivery and an explicit user timezone through creation and updates", async () => {
    const { calls, context: ctx } = context();
    const timing = { type: "flexible", earlyMinutes: 0, lateMinutes: 7 };
    await callTool("trigger", { action: "create", when: "schedule", name: "Brief", instructions: "Summarize.", schedule: { type: "daily", time: "09:00", timeZone: "Asia/Shanghai" }, timing, result_mode: "silent" }, ctx);
    expect(calls[0]!.body).toMatchObject({ action: "create", kind: "schedule", routine: { timing, resultMode: "silent", schedule: { type: "weekly", time: "09:00", timeZone: "Asia/Shanghai" } } });
    await callTool("trigger", { action: "update", trigger_id: "r-1", timing: { type: "exact" }, result_mode: "chat" }, ctx);
    expect(calls[1]!.body).toMatchObject({ action: "update", triggerId: "r-1", changes: { timing: { type: "exact" }, resultMode: "chat" } });
  });

  it("refuses retired controls, invalid windows and webhook schedule fields before sending a request", async () => {
    const { calls, context: ctx } = context();
    const base = { action: "create", when: "schedule", name: "Brief", instructions: "Summarize.", schedule: { type: "daily", time: "09:00" } };
    for (const [key, value] of Object.entries({ timeout_minutes: 10, clear_timeout: true, continuity: true, overlap: "queue", run_on_startup: true, attachments: [], bot_id: "other", for_bot_id: "other" })) {
      expect((await callTool("trigger", { ...base, [key]: value }, ctx)).isError).toBe(true);
    }
    expect((await callTool("trigger", { action: "run_now", trigger_id: "r-1" }, ctx)).isError).toBe(true);
    expect((await callTool("trigger", { ...base, timing: { type: "flexible", earlyMinutes: -1, lateMinutes: 0 } }, ctx)).isError).toBe(true);
    expect((await callTool("trigger", { ...base, result_mode: "unknown" }, ctx)).isError).toBe(true);
    for (const field of [{ timing: { type: "exact" } }, { result_mode: "silent" }]) {
      expect((await callTool("trigger", { action: "create", when: "webhook", name: "Hook", instructions: "Read.", ...field }, ctx)).isError).toBe(true);
    }
    expect(calls).toEqual([]);
  });

  it("updates with the fields to change at the top level, and refuses what an action cannot take, before anything is sent", async () => {
    const { calls, context: ctx } = context();
    await callTool("trigger", { action: "update", trigger_id: "t-1", name: "Inbox", run_on: null, webhook_payload_filter: { action: "opened" } }, ctx);
    expect(calls[0]!.body).toEqual({ fromBotId: "scout", fromThreadId: "thread-1", action: "update", triggerId: "t-1", changes: { name: "Inbox", payloadFilter: { action: "opened" } } });
    const refused = context();
    const text = async (args: Record<string, unknown>) => (await callTool("trigger", args, refused.context)).text;
    expect((await callTool("trigger_info", {}, context().context)).text).toContain("initial_state_json");
    expect(await text({ action: "update", trigger_id: "t-1", initial_state_json: "{}" })).toContain("requires a new scheduled task");
    expect(await text({ action: "update", trigger_id: "t-1" })).toMatch(/^The update action needs at least one supported field to change\. trigger takes action, trigger_id, when, name, instructions, schedule, .*\.$/);
    expect(await text({ action: "update", trigger_id: "t-1", when: "schedule", name: "A" })).toBe("when applies only to action=create.");
    expect(await text({ action: "pause", trigger_id: "t-1", name: "A" })).toBe("The pause action changes no fields; send them with action=update.");
    expect(await text({ action: "delete", trigger_id: "t-1" })).toBe("trigger does not delete: call delete_trigger with the trigger_id.");
    expect(await text({ action: "pause" })).toBe("trigger action=pause needs the trigger_id from trigger_info.");
    expect(await text({ action: "create", trigger_id: "t-1", when: "webhook", name: "A", instructions: "B" })).toBe("trigger_id is for a trigger that exists; leave it out to create one.");
    expect(await text({ trigger_id: "t-1" })).toContain("trigger needs action: create, or update, pause or resume");
    expect(await text({ action: "create", when: "schedule", instructions: "B" })).toContain("needs name and instructions. trigger takes action, trigger_id, when, name, instructions,");
    expect(await text({ action: "create", when: "schedule", name: "A", instructions: "B", cron: "0 9 * * *" })).toMatch(/^A schedule trigger needs schedule\. Supported schedules: .*L for the last day/);
    const deletes = async (args: Record<string, unknown>) => (await callTool("delete_trigger", args, refused.context)).text;
    expect(await deletes({})).toBe("delete_trigger needs the trigger_id from trigger_info.");
    expect(await deletes({ trigger_id: "t-1", schedule: { type: "daily", time: "09:00" } })).toBe("delete_trigger takes only trigger_id and for_bot_id.");
    expect((await callTool("trigger_info", { action: "delete" }, refused.context)).text).toBe("trigger_info action is list.");
    expect(refused.calls).toEqual([]);
  });

  it("lists triggers and refuses unsupported actions without a request", async () => {
    const listed = context({ api: { now: "2026-10-29T09:00:00Z", timeZone: "UTC", triggers: [] } });
    expect((await callTool("trigger_info", { action: "list", for_bot_id: "helper" }, listed.context)).text).toContain("This bot has no triggers.");
    expect(listed.calls[0]!.path).toBe("/api/internal/triggers?fromBotId=scout&fromThreadId=thread-1&forBotId=helper");
    const events = context({ api: { apps: [], notConnected: [] } });
    expect((await callTool("trigger_info", { action: "events", app: "Gmail" }, events.context)).isError).toBe(true);
    expect(events.calls).toEqual([]);
  });

  it("answers a trigger id that is not this bot's, and keeps a real failure a failure", async () => {
    const missing = context({ api: { now: "2026-10-29T09:00:00Z", timeZone: "UTC",
      error: "No trigger with that id belongs to this bot. Call trigger_info without trigger_id to see its ids.", missing: true } });
    const answer = await callTool("trigger_info", { action: "list", trigger_id: "old-1" }, missing.context);
    expect(answer.isError).toBeUndefined();
    expect(answer.text).toContain("No trigger with that id belongs to this bot");
    const refused = context({ api: { now: "2026-10-29T09:00:00Z", timeZone: "UTC",
      error: "that bot's automations are set up by bots in its own department or by its Chief, or it is unavailable." } });
    expect((await callTool("trigger_info", { action: "list", for_bot_id: "helper" }, refused.context)).isError).toBe(true);
  });
});

describe("delete_trigger", () => {
  it("deletes one trigger, its own or another bot's in the section, and nothing else", async () => {
    const { calls, context: ctx } = context();
    const result = await callTool("delete_trigger", { trigger_id: " t-1 ", for_bot_id: "helper" }, ctx);
    expect(result.text).toContain("Applied delete to trigger t-1 (trigger id t-1). It applied at once");
    expect(calls).toEqual([{ path: "/api/internal/trigger-requests", body: { fromBotId: "scout", fromThreadId: "thread-1", action: "delete", triggerId: "t-1", forBotId: "helper" } }]);
  });
});

describe("same_conversation in the trigger tool", () => {
  it("keeps webhook continuity but refuses scheduled continuity and limit resets", async () => {
    const { calls, context: ctx } = context();
    await callTool("trigger", { action: "create", when: "webhook", name: "Acme", instructions: "Draft.", same_conversation: true }, ctx);
    expect(calls[0]!.body).toMatchObject({ action: "create", kind: "webhook", webhook: { sameConversation: true } });
    await callTool("trigger", { action: "update", trigger_id: "t-1", same_conversation: false }, ctx);
    expect(calls[1]!.body).toMatchObject({ action: "update", triggerId: "t-1", changes: { sameConversation: false } });
    await callTool("trigger", { action: "create", when: "schedule", name: "A", instructions: "B", schedule: { type: "daily", time: "09:00" }, same_conversation: true }, ctx);
    expect(calls).toHaveLength(2);
    const refused = context();
    const text = async (args: Record<string, unknown>) => (await callTool("trigger", args, refused.context)).text;
    expect(await text({ action: "create", when: "limit_reset", name: "A", instructions: "B", same_conversation: true }))
      .toBe("same_conversation applies only to when=webhook.");
    expect(await text({ action: "create", when: "webhook", name: "A", instructions: "B", same_conversation: "yes" }))
      .toBe("same_conversation must be true or false.");
    expect(refused.calls).toEqual([]);
  });
});
