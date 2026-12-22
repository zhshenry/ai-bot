// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, type Message } from "@/state/store";
import { RoutineChangeCard } from "./RoutineChangeCard";

const fixture = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  dispatch: vi.fn(),
  api: vi.fn(async (..._args: unknown[]) => ({}) as unknown),
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
  api: (...args: unknown[]) => fixture.api(...args),
}));
vi.mock("@/lib/thread-preferences", () => ({ useShowThreads: () => false }));

const { ApprovalCard } = await import("./ApprovalCard");
const { pendingApprovals } = await import("./PendingApproval");
const { t } = await import("@/lib/i18n");

const now = Date.now();
const bot = { id: "bot-1", name: "Scout", hidden: false };
const routine = {
  id: "routine-1", name: "Morning brief", prompt: "Summarize the inbox and post the three priorities.", target: "bot", botId: "bot-1", runOn: "maus",
  enabled: true, schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, durationMinutes: 30, nextRunAt: now + 3_600_000,
  createdAt: now, updatedAt: now,
};
const webhook = {
  id: "hook-1", endpointId: "wh_abc", name: "Interested replies", prompt: "Draft a follow-up for the lead.", botId: "bot-1", runOn: "maus",
  enabled: true, createdAt: now, updatedAt: now, deliveryCount: 0,
};
const base = { version: 1 as const, requestId: "request-1", botId: "bot-1", threadId: "thread-1", createdAt: now };
function card(extra: Partial<NonNullable<Message["card"]>>): Message {
  return {
    id: "card-1", role: "bot", kind: "options", at: now,
    card: { title: "Trigger", subtitle: "", options: [], answered: "allow", dismissed: true, autoApplied: true, requestId: "request-1", ...extra },
  };
}
const scheduleCard = card({ tool: "schedule_routine", routineRequest: { ...base, resultId: "routine-1", operation: { action: "create", routine: {
  name: "Morning brief", instructions: routine.prompt, schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, runOn: "maus", durationMinutes: 30,
} }, undo: { name: "Morning brief" } } });
const webhookCard = card({ tool: "create_trigger", webhookRequest: { ...base, resultId: "hook-1", operation: { action: "create", webhook: { name: "Interested replies", instructions: webhook.prompt, runOn: "maus" } }, undo: { name: "Interested replies" } } });

const render = (message: Message) => renderToStaticMarkup(createElement(ApprovalCard, { bot: { name: "Scout" }, message, threadId: "thread-1" }));
let root: Root | null = null;
/** Mounts the card for real and clicks the button with this label, so the click runs through React as a person's would. */
function click(message: Message, label: string) {
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  flushSync(() => root!.render(createElement(ApprovalCard, { bot: { name: "Scout" }, message, threadId: "thread-1" })));
  const button = [...container.querySelectorAll("button")].find((candidate) => candidate.textContent?.trim() === label);
  if (!button) throw new Error(`no ${label} button in ${container.innerHTML}`);
  flushSync(() => button.click());
}
afterEach(() => { root?.unmount(); root = null; document.body.innerHTML = ""; });

beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.api.mockReset();
  fixture.api.mockResolvedValue({});
  fixture.state = { bots: [bot], routines: [routine], webhooks: [webhook], routineRuns: [], routinesLoadState: "ready" };
});

describe("the chat card a bot-made automation leaves", () => {
  it("replaces a failed grant with one recovery link and no pending approval", () => {
    const message = card({ tool: "update_trigger", answered: undefined, autoApplied: false, dismissed: false,
      held: "WorkBuddy storage", heldCode: "automations.change.checkinNotSaved", expired: true,
      routineRequest: { ...base, operation: { action: "update", routineId: routine.id, expectedUpdatedAt: routine.updatedAt,
        changes: { appAction: { kind: "bot-checkin", connectionId: "workbuddy-desktop", accountName: "Alice", accountRef: "a", connectionRevision: "b", hostRef: "c" } } } } });
    expect(pendingApprovals([{ ...message, card: { ...message.card!, expired: false, held: undefined, heldCode: undefined } }])).toHaveLength(1);
    expect(pendingApprovals([message])).toHaveLength(0);
    const html = render(message);
    expect(html).not.toContain("WorkBuddy storage");
    expect(html).not.toContain(t("automations.change.warn"));
    expect(html.match(/role="alert"/g)).toHaveLength(1);
    click(message, t("automations.change.checkinOpen"));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "togglePlugins", open: true, surface: "local-ai" });
  });
  it("shows the original and proposed times with their shared time zone only once", () => {
    const schedule = { type: "cron" as const, expression: "30 10 * * *", timeZone: "UTC" };
    fixture.state.routines = [{ ...routine, schedule }];
    const pending = card({ answered: undefined, subtitle: "Proposed instructions", routineRequest: { ...base, operation: {
      action: "update", routineId: routine.id, expectedUpdatedAt: routine.updatedAt, changes: { schedule: { ...schedule, expression: "0 9 * * 1-5" } },
    } } });
    const html = renderToStaticMarkup(createElement(RoutineChangeCard, { card: pending.card! }));
    expect(html).toContain("10:30");
    expect(html).toContain("9:00");
    expect(html.match(/UTC/g)).toHaveLength(1);
    expect(html).toContain("<details");
    expect(html).toContain("Proposed instructions");
  });
  it("keeps the progress notice visible without repeating the original request on a saved card", () => {
    const notice = "AI Bot saves progress for this task only.";
    const html = render({ ...scheduleCard, card: { ...scheduleCard.card!, subtitle: "Long instructions", routineRequest: { ...scheduleCard.card!.routineRequest!, storageNotice: notice } } });
    expect(html).toContain(notice);
    expect(html).not.toContain("<details");
    expect(html).not.toContain("Long instructions");
  });

  it("offers a separate revocation for a signed check-in without offering Undo of a human grant", () => {
    fixture.state.routines = [{ ...routine, appAction: { kind: "app-checkin", connectionId: "workbuddy-desktop", authorization: "a".repeat(64) } }];
    const granted: Message = { ...scheduleCard, card: { ...scheduleCard.card!, autoApplied: false, routineRequest: { ...scheduleCard.card!.routineRequest!, operation: { action: "create" as const, routine: { name: routine.name, instructions: routine.prompt, schedule: { type: "daily", time: "10:00", weekdays: [1] }, runOn: "maus", durationMinutes: 30, appAction: { kind: "app-checkin" as const, connectionId: "workbuddy-desktop" as const } } } } } };
    const html = render(granted); expect(html).toContain("data-revoke-app-authorization"); expect(html).not.toContain(">Undo</button>");
    click(granted, "Revoke automatic check-in");
    expect(fixture.api).toHaveBeenCalledWith("/api/routines/routine-1/app-authorization", { method: "DELETE" });
  });

  it("presents a saved update and a mixed group using live controls without unrelated app grants", () => {
    const edit = { ...scheduleCard.card!.routineRequest!, appliedAt: now, requestId: "update-1", operation: {
      action: "update" as const, routineId: routine.id, expectedUpdatedAt: 7, changes: { name: routine.name },
    } };
    const updated: Message = { ...scheduleCard, card: { ...scheduleCard.card!, routineRequest: edit } };
    const html = render(updated);
    expect(html).toContain("Updated · Morning brief");
    expect(html).toContain("Pause</button>");
    expect(html).not.toContain("data-revoke-app-authorization");
    const group: Message = { ...updated, card: { ...updated.card!, routineRequest: { ...edit, batch: [
      { request: edit, summary: "Original", detail: "Changed" },
      { request: { ...edit, requestId: "other", resultId: undefined }, summary: "Other", detail: "", error: "Connection changed" },
    ] } } };
    const saved = render(group);
    expect(saved).toContain("1 saved, 1 not saved");
    expect(saved).toContain("Connection changed");
    expect(saved.match(/data-trigger-card=/g)).toHaveLength(1);
  });

  const sentence = "Every weekday at 9 AM, Scout summarizes the inbox and posts the three priorities";

  it("says what was set up in one sentence, what happens next, and offers Pause, Edit and Undo — never a confirmation", () => {
    const html = render(scheduleCard);
    expect(html).toContain('data-trigger-card="routine-1"');
    expect(html).toContain("Set up: Morning brief");
    expect(html).toContain(sentence);
    expect(html).toMatch(/First run (today|tomorrow|[A-Z][a-z]+day) \d/);
    expect(html).not.toContain("Next: ");
    expect(html).not.toMatch(/hasn(&#x27;|')t run yet/);
    for (const label of ["Pause", "Edit", "Undo"]) expect(html).toContain(`${label}</button>`);
    expect(html).not.toMatch(/TRIGGER ON|Trigger on|Open in Triggers|Confirm/);
  });

  it("updates as runs come in: last ran, its one-line result and the next run, on one line", () => {
    fixture.state.routineRuns = [
      { id: "run-2", routineId: "routine-1", botId: "bot-1", status: "completed", scheduledFor: now - 60_000, startedAt: now - 60_000, createdAt: now - 60_000, threadId: "exec-2", output: "Three priorities: invoices, hiring, launch.\nMore detail." },
    ];
    const html = render(scheduleCard);
    expect(html).toMatch(/Last ran today [^<]* ✓ Three priorities: invoices, hiring, launch\. · next: /);
    expect(html).not.toContain("More detail.");
    expect(html).not.toContain("Next: ");
  });

  it("says Needs you with the plain reason when a run is waiting on the person", () => {
    fixture.state.routineRuns = [{ id: "run-3", routineId: "routine-1", botId: "bot-1", status: "waiting", attention: "Approve the reply to Ada?", scheduledFor: now, createdAt: now }];
    expect(render(scheduleCard)).toContain("Needs you: It&#x27;s waiting for your answer.");
  });

  it("pauses through its own API, applies the answer at once, and says Paused with Resume once paused", async () => {
    fixture.api.mockResolvedValue({ routine: { ...routine, enabled: false } });
    click(scheduleCard, "Pause");
    await vi.waitFor(() => expect(fixture.dispatch).toHaveBeenCalledWith({ type: "routinePatched", routine: { ...routine, enabled: false } }));
    expect(fixture.api).toHaveBeenCalledWith("/api/routines/routine-1", { method: "PATCH", body: JSON.stringify({ enabled: false }) });
    fixture.state.routines = [{ ...routine, enabled: false }];
    const html = render(scheduleCard);
    expect(html).toContain(">Paused<");
    expect(html).toContain("Resume</button>");
  });

  it("says why when turning it back on is refused", async () => {
    fixture.state.routines = [{ ...routine, enabled: false }];
    fixture.api.mockRejectedValue(new Error("Its time has passed. Edit it to pick a new time."));
    click(scheduleCard, "Resume");
    await vi.waitFor(() => expect(document.querySelector("[role=alert]")?.textContent).toBe("Its time has passed. Edit it to pick a new time."));
  });

  it("says Done, with no Pause or Resume, once a one-time automation has happened", () => {
    fixture.state.routines = [{ ...routine, enabled: false, nextRunAt: null, schedule: { type: "once", at: now - 60_000 } }];
    fixture.state.routineRuns = [{ id: "run-4", routineId: "routine-1", botId: "bot-1", status: "completed", scheduledFor: now - 60_000, startedAt: now - 60_000, createdAt: now - 60_000, output: "Sent." }];
    const html = render(scheduleCard);
    expect(html).toMatch(/>Done · Last ran today [^<]* ✓ Sent\.</);
    expect(html).not.toMatch(/(Pause|Resume)<\/button>/);
  });

  it("undoes through the conversation's undo route with the card's request id", () => {
    click(scheduleCard, "Undo");
    expect(fixture.api).toHaveBeenCalledWith("/api/threads/thread-1/undo", { method: "POST", body: JSON.stringify({ requestId: "request-1" }) });
  });

  it("opens the automation's panel on the Automations page from the sentence itself", () => {
    click(scheduleCard, "Set up: Morning brief");
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "showRoutines", view: "list", routineId: "routine-1" });
  });

  it("says when another app sends something, offers Copy address, and shows no address or secret on the card", () => {
    const html = render(webhookCard);
    expect(html).toContain("Set up: Interested replies");
    expect(html).toContain("When another app sends something, Scout drafts a follow-up for the lead");
    expect(html).toContain(">Hasn&#x27;t run yet<");
    expect(html).toContain("Copy address</button>");
    expect(html).not.toMatch(/whsec_|wh_abc|webhook/i);
  });

  it("pauses one another app sends to through its own API", async () => {
    fixture.api.mockResolvedValue({ webhook: { ...webhook, enabled: false } });
    click(webhookCard, "Pause");
    await vi.waitFor(() => expect(fixture.dispatch).toHaveBeenCalledWith({ type: "webhookPatched", webhook: { ...webhook, enabled: false } }));
    expect(fixture.api).toHaveBeenCalledWith("/api/webhooks/hook-1", { method: "PATCH", body: JSON.stringify({ enabled: false, verificationPending: false }) });
  });

  it("collapses to one muted line once undone, or when the automation is gone", () => {
    expect(render({ ...scheduleCard, card: { ...scheduleCard.card!, undone: true } })).toContain("Automation removed · undone");
    fixture.state.routines = [];
    const gone = render(scheduleCard);
    expect(gone).toContain("This automation no longer exists");
    expect(gone).not.toContain("Pause</button>");
  });

  it("opens Edit over the whole page, never inside the transcript the card sits in", async () => {
    fixture.state = { ...fixture.state, groups: [], sections: [] };
    click(scheduleCard, "Edit");
    await vi.waitFor(() => expect(document.querySelector("[role=dialog]")).not.toBeNull(), { timeout: 5_000 });
    expect(document.querySelector("[data-trigger-card] [role=dialog]")).toBeNull();
    expect(document.querySelector("[role=dialog]")!.closest("body > div:not(:has([data-trigger-card]))")).not.toBeNull();
  });

  it("never shows an automation whose bot was deleted", () => {
    fixture.state.bots = [];
    expect(render(scheduleCard)).toContain("This automation no longer exists");
    expect(render(webhookCard)).toContain("This automation no longer exists");
  });
});

describe("the chat card a wait with a follow-up leaves", () => {
  const waiting = card({ tool: "wait_until", requestId: "wait-1", waitRequest: { waitId: "wait-1", label: "the build", followUp: "Deploy it." } });
  const cancelShown = () => [...document.querySelectorAll("button")].some((button) => button.textContent?.trim() === "Cancel");

  it("cancels through the undo route, and says what to do next when that fails", async () => {
    fixture.api.mockRejectedValueOnce(new ApiError("disk full", 500));
    click(waiting, "Cancel");
    expect(fixture.api).toHaveBeenCalledWith("/api/threads/thread-1/undo", { method: "POST", body: JSON.stringify({ requestId: "wait-1" }) });
    await vi.waitFor(() => expect(document.querySelector("[role=alert]")?.textContent).toBe("Couldn't cancel the wait. Try again, or ask Scout to stop it."));
  });

  it("shows no error when the wait had already ended: its card says how it ended", async () => {
    fixture.api.mockRejectedValueOnce(new ApiError("This wait has already ended.", 409));
    click(waiting, "Cancel");
    await vi.waitFor(() => expect(cancelShown()).toBe(true));
    expect(document.querySelector("[role=alert]")).toBeNull();
  });
});
