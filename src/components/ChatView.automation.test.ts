// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AppState, Bot, InstanceInfo, Message } from "@/state/store";

vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" }, localComputer: { available: false } }, ready: true }),
}));
vi.mock("@/lib/cloud-guest", async (original) => ({
  ...await original<typeof import("@/lib/cloud-guest")>(),
  useCanWriteIn: () => true,
  useReactor: () => "user",
}));
vi.mock("./ModelPicker", () => ({ ModelPicker: () => null }));

const { ChatView } = await import("./ChatView");
const { BotEditorStore, initialState } = await import("@/state/store");
const { t } = await import("@/lib/i18n");

const at = (minute: number) => new Date(2026, 9, 21, 9, minute).getTime();
const line = (runId: string, extra: Partial<NonNullable<Message["automation"]>> = {}): NonNullable<Message["automation"]> => ({
  routineId: "inbox", runId, name: "Inbox brief", trigger: "schedule", executionThreadId: `${runId}-thread`, scheduledFor: at(0), ...extra,
});
const transcript = (tail: Message[]): Message[] => [
  { id: "m1", parentId: null, role: "user", kind: "text", text: "Draft the weekly update.", at: at(1) },
  { id: "m2", parentId: "m1", role: "bot", kind: "text", text: "Here is the draft.", at: at(2), turnId: "t1", turnTerminal: true },
  ...tail,
];
const pepper = (messages: Message[]): Bot => ({
  id: "pepper", threadId: "main", name: "Pepper", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages, activeLeafId: messages.at(-1)!.id, modelSelection: { instanceId: "test", model: "m" },
  tasks: [
    { threadId: "main", title: "Chat", createdAt: 1, busy: false, activity: "idle", modelSelection: { instanceId: "test", model: "m" }, approvalMode: "ask" },
    { threadId: "run-1-thread", title: "Inbox brief · Oct 21", createdAt: 2, busy: false, activity: "idle", routineRunId: "run-1", modelSelection: { instanceId: "test", model: "m" }, approvalMode: "ask" },
  ],
});

const dispatch = vi.fn();
let root: Root;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
async function draw(messages: Message[], routineRuns: AppState["routineRuns"] = []) {
  const bot = pepper(messages);
  const state: AppState = {
    ...initialState, connected: true, selectedId: "pepper", bots: [bot], routineRuns,
    instances: [{ instanceId: "test", driverKind: "codex", displayName: "Test", snapshot: { state: "available" } } as InstanceInfo],
  };
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) })));
  await settle();
}
const caption = (runId: string) => document.querySelector<HTMLElement>(`[data-automation-caption="${runId}"]`);
async function regenerateOffers(): Promise<string[]> {
  const found: string[] = [];
  for (const row of document.querySelectorAll("[data-mid]")) {
    const more = row.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
    if (!more) continue;
    flushSync(() => more.click());
    await settle();
    if ([...row.querySelectorAll("[role=menuitem]")].some((item) => item.textContent === t("chat.regenerate"))) found.push(row.getAttribute("data-mid")!);
    flushSync(() => more.click());
    await settle();
  }
  return found;
}

beforeAll(() => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterAll(() => {
  root.unmount();
  vi.unstubAllGlobals();
});

describe("an automation's line in the chat", () => {
  const tool = (id: string, parentId: string, answered?: "allow" | "deny", runId = "run-1"): Message => ({
    id, parentId, role: "bot", kind: "options", at: at(4),
    automation: line(runId, { copyOf: id, needsYou: true }),
    card: { title: "Inspect", subtitle: "Check", options: ["Allow", "Deny"], requestId: id, tool: "mcp__github__list_commits", answered },
  });

  it("updates one run in place through successive decisions, progress and a folded report", async () => {
    const run: AppState["routineRuns"][number] = { id: "run-1", routineId: "inbox", routineName: "Inbox brief", botId: "pepper", target: "bot", runOn: "maus",
      status: "running", threadId: "run-1-thread", resultsThreadId: "main", manual: false, scheduledFor: at(0), createdAt: at(0) };
    const first = tool("one", "m2", "allow"), next = tool("two", "one");
    await draw(transcript([first, next]), [run]);
    const section = document.querySelector('[data-routine-interaction="run-1"]')!;
    const check = () => {
      expect(document.querySelectorAll('[data-automation-caption="run-1"]')).toHaveLength(1);
      expect(document.querySelector('[data-routine-interaction="run-1"]')).toBe(section);
      expect(section.querySelectorAll("[data-run-record]")).toHaveLength(1);
      expect(document.querySelector("[data-routine-progress]")).toBeNull();
    };
    check();
    expect(section.querySelectorAll("[data-tool-approval-actions]")).toHaveLength(1);
    const history = () => section.querySelector<HTMLButtonElement>("[data-run-approvals]")!;
    flushSync(() => history().click());
    expect(section.querySelector('[data-request-id="one"]')).toBeNull();
    expect(section.querySelector('[data-request-id="two"]')).not.toBeNull();
    dispatch.mockClear();
    const allow = [...section.querySelectorAll("button")].find(b => b.textContent?.trim() === t("approval.action.allowOnce"))!;
    flushSync(() => allow.click());
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "decideRequest", requestId: "two", behavior: "allow", threadId: "main" }));
    const resolved = [first, tool("two", "one", "allow")];
    await draw(transcript(resolved), [run]);
    check();
    expect(caption(run.id)?.textContent).toContain(t("routines.status.running"));
    expect(history().getAttribute("aria-expanded")).toBe("false");
    await draw(transcript([...resolved, tool("three", "two")]), [run]);
    check();
    expect(section.querySelector('[data-request-id="three"] [data-tool-approval-actions]')).not.toBeNull();
    flushSync(() => history().click());
    const report: Message = { id: "report", parentId: "three", role: "bot", kind: "text", text: "Three commits.", at: at(5), automation: line(run.id) };
    await draw(transcript([...resolved, tool("three", "two", "allow"), report]), [run]);
    check();
    expect(section.textContent).not.toContain("Three commits.");
    const group = document.querySelector('[data-routine-report="run-1"]')!;
    expect(group.querySelector('[data-look="bot-bubble"]')?.textContent).toContain("Three commits.");
    expect(group.textContent?.match(/Three commits\./g)).toHaveLength(1);
    expect(history().parentElement).toBe(section.querySelector("[data-run-record]")?.parentElement);
    expect(section.textContent).toContain(t("routines.goal.completed"));
    expect(history().getAttribute("aria-expanded")).toBe("false");
    flushSync(() => history().click());
    expect(section.querySelectorAll("[data-tool-approval=allowed]")).toHaveLength(3);
    flushSync(() => section.querySelector<HTMLButtonElement>('[data-request-id="two"] button')!.click());
    expect(section.querySelector('[data-tool-approval-record="two"]')).not.toBeNull();
  });

  it("keeps an approval timeout inside the receipt and preserves the original reason", async () => {
    const expired = tool("timeout", "m2");
    expired.card!.expired = true;
    await draw(transcript([expired, { id: "failure", parentId: "timeout", role: "bot", kind: "text", at: at(5),
      text: "Could not read commits.", automation: line("run-1", { failed: true }) }]), [{
      id: "run-1", routineId: "inbox", routineName: "Inbox brief", botId: "pepper", target: "bot", runOn: "maus",
      status: "failed", threadId: "run-1-thread", resultsThreadId: "main", manual: false, scheduledFor: at(0), createdAt: at(0),
      approvalTimeout: { waitedMs: 900000 },
    }]);
    const report = document.querySelector('[data-routine-report="run-1"]')!;
    const reason = report.querySelector("[data-approval-run] [data-run-notice]")!;
    expect(reason.textContent).toContain(t("chat.peerApproval.timeout"));
    expect(reason.textContent).toContain("Could not read commits.");
    expect(report.querySelector('[data-look="bot-bubble"]')).toBeNull();
    expect(report.querySelector("[data-run-approvals]")?.getAttribute("aria-expanded")).toBe("false");
  });

  it("keeps concurrent runs, pending requests and ordinary messages independent", async () => {
    await draw(transcript([tool("a", "m2", "deny"), tool("b", "a", "allow", "run-2"),
      { id: "note", parentId: "b", role: "user", kind: "text", text: "Still here", at: at(4) },
      tool("c", "note"), tool("d", "c"), tool("e", "d", undefined, "run-2")]));
    expect(document.querySelectorAll("[data-routine-interaction]")).toHaveLength(2);
    expect(document.querySelector('[data-mid="note"]')?.textContent).toContain("Still here");
    const group = document.querySelector('[data-routine-interaction="run-1"]')!;
    expect(group.querySelectorAll("[data-tool-approval-actions]")).toHaveLength(2);
    expect(group.querySelector("[data-tool-approval=denied]")).not.toBeNull();
    expect(group.querySelector('[data-request-id="b"]')).toBeNull();
    expect(group.querySelectorAll("[data-run-record]")).toHaveLength(1);
  });

  it("preserves a partial failure and keeps a different execution thread separate", async () => {
    const previous = tool("old", "m2", "allow");
    previous.automation = line("run-1", { executionThreadId: "other", copyOf: "old" });
    const result: Message = { id: "partial", parentId: "denied", role: "bot", kind: "text", at: at(6),
      text: "Tags unavailable.", automation: line("run-1", { failed: true, partial: true }) };
    await draw(transcript([previous, tool("denied", "old", "deny"), result]));
    const report = document.querySelector('[data-routine-report="run-1"]')!;
    expect(report.textContent).toContain(t("chat.automation.partial"));
    expect(report.querySelector("[data-approval-run] [data-run-notice]")?.textContent).toContain("Tags unavailable.");
    expect(report.querySelector("[data-run-approvals]")?.textContent).toContain(t("toolApproval.records", { count: 1 }));
    expect(report.querySelector("[data-run-approvals]")?.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[data-mid="old"] [data-run-record]')).toBeNull();
    expect(document.querySelector('[data-mid="old"] [data-tool-approval="allowed"]')).not.toBeNull();
    expect(await regenerateOffers()).toEqual([]);
  });

  it("keeps routine updates and pending approvals visible with retired mode preferences", async () => {
    localStorage.setItem("aibot-advanced-mode", "1");
    try {
      await draw(transcript([
        { id: "routine", parentId: "m2", role: "bot", kind: "text", text: "No new calls.", at: at(3), automation: line("run-1") },
        { id: "resolved-tool", parentId: "routine", role: "bot", kind: "options", at: at(4), automation: line("run-1", { copyOf: "tool-1" }), card: { title: "Tool call", subtitle: "Read fixture", options: ["Allow", "Deny"], requestId: "tool-1", tool: "Bash", answered: "allow" } },
        { id: "pending-tool", parentId: "resolved-tool", role: "bot", kind: "options", at: at(5), automation: line("run-1", { copyOf: "tool-2", needsYou: true }), card: { title: "Pending tool call", subtitle: "Read fixture", options: ["Allow", "Deny"], requestId: "tool-2", tool: "Bash" } },
        { id: "approval", parentId: "pending-tool", role: "bot", kind: "text", text: "Please confirm.", at: at(6), automation: line("run-2", { needsYou: true }) },
      ]));
      expect([...document.querySelectorAll("button")].find(button => button.textContent?.trim() === t("chat.automation.activity"))).toBeUndefined();
      expect(document.querySelector('[data-mid="routine"]')?.textContent).toContain("No new calls.");
      expect(document.querySelector('[data-mid="approval"]')?.textContent).toContain("Please confirm.");
      expect(document.querySelector('[data-mid="m2"]')?.textContent).toContain("Here is the draft.");
      expect(localStorage.getItem("aibot-advanced-chat-automation")).toBeNull();
      const tools = document.querySelector<HTMLButtonElement>('[role="switch"][aria-label="' + t("chat.automation.showTools") + '"]')!;
      expect(tools).toBeNull();
      expect(document.querySelector('[data-mid="resolved-tool"]')).not.toBeNull();
      expect(document.querySelector('[data-mid="pending-tool"]')).not.toBeNull();
    } finally {
      localStorage.removeItem("aibot-advanced-mode");
      localStorage.removeItem("aibot-advanced-chat-automation");
      localStorage.removeItem("aibot-advanced-chat-tools");
    }
  });

  it("shows live progress only at the reporting destination, without duplicating a report or a waiting card", async () => {
    const run: AppState["routineRuns"][number] = { id: "run-1", routineId: "inbox", routineName: "Inbox brief", botId: "pepper", target: "bot", runOn: "maus",
      status: "running", threadId: "run-1-thread", resultsThreadId: "main", sourceThreadId: "other", manual: false, scheduledFor: at(0), createdAt: at(0) };
    const progress = () => document.querySelectorAll("[data-routine-progress]");
    await draw(transcript([]), [run, { ...run, id: "quiet", resultMode: "silent" }, { ...run, id: "elsewhere", resultsThreadId: "other" },
      { ...run, id: "finished", status: "completed" }, { ...run, id: "foreign", botId: "another" }]);
    expect(progress()).toHaveLength(1);
    expect(progress()[0]?.textContent).toContain("Inbox brief");
    expect(progress()[0]?.textContent).toContain(t("routines.status.running"));
    await draw(transcript([{ id: "report", parentId: "m2", role: "bot", kind: "text", text: "Ready", at: at(3), automation: line("run-1") }]), [run]);
    expect(progress()).toHaveLength(0);
    expect(document.querySelector('[data-routine-report="run-1"]')?.textContent).toContain("Ready");
    await draw(transcript([{ id: "ask", parentId: "m2", role: "bot", kind: "options", at: at(3), automation: line("run-1", { copyOf: "request", needsYou: true }),
      card: { title: "Check?", subtitle: "Choose one", options: ["A", "B"], requestId: "request", requestType: "question" } }]), [{ ...run, status: "waiting" }]);
    expect(progress()).toHaveLength(0);
    expect(caption("run-1")).not.toBeNull();
  });

  it.each(["schedule", "manual", "startup"] as const)("keeps the %s receipt separate from an ordinary reply", async trigger => {
    await draw(transcript([{ id: "receipt", parentId: "m2", role: "bot", kind: "text", at: at(3),
      text: "No check-in was submitted.", automation: line("run-1", { trigger, name: "Daily 09:00" }) }]));
    const group = document.querySelector('[data-routine-report="run-1"]')!;
    const receipt = group.querySelector("[data-run-receipt]")!;
    expect(receipt.textContent).toContain(t("routines.goal.completed"));
    expect(receipt.textContent?.match(/09:00/g)).toHaveLength(1);
    expect(receipt.textContent).not.toContain("No check-in");
    expect(group.querySelector('[data-look="bot-bubble"]')?.textContent).toContain("No check-in was submitted.");
    expect(group.querySelector('[data-look="bot-bubble"]')?.className).toEqual(document.querySelector('[data-mid="m2"] [data-look="bot-bubble"]')?.className);
    expect(group.querySelectorAll("[data-run-record]")).toHaveLength(1);
  });

  it("groups only adjacent identical operations and keeps each attempt inspectable", async () => {
    await draw(transcript([{ id: "log", parentId: "m2", role: "bot", kind: "text", text: "All done.", at: at(3), automation: line("run-1") }]));
    const steps = ["one", "one", "two", "one"].map((input, i) => ({
      id: "s" + i, role: "bot", kind: "activity", at: at(i),
      tool: { name: "qoder_cn_app_checkin_status", input, output: i === 0 ? "unavailable" : "result-" + i, ok: i !== 0 },
    }));
    const fetch = vi.fn(async () => Response.json({ messages: steps, hasMore: true }));
    vi.stubGlobal("fetch", fetch);
    try {
      flushSync(() => document.querySelector<HTMLButtonElement>("[data-run-record]")!.click());
      await settle();
      const groups = document.querySelectorAll<HTMLElement>("[data-run-step]");
      expect(groups).toHaveLength(3);
      expect(groups[0]?.querySelector("summary")?.textContent).toContain("2");
      expect(groups[0]?.querySelector("[data-run-warning]")).not.toBeNull();
      expect(groups[0]?.querySelectorAll("[data-run-attempt]")).toHaveLength(0);
      const details = groups[0]!.querySelector("details")!;
      details.open = true;
      flushSync(() => { details.dispatchEvent(new Event("toggle")); });
      expect(groups[0]?.querySelectorAll("[data-run-attempt]")).toHaveLength(2);
      expect(groups[0]?.textContent).toContain("unavailable");
      expect(groups[0]?.textContent).toContain("result-1");
      expect(document.querySelector("[data-inbox-history-body]")).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(1);
      flushSync(() => document.querySelector<HTMLButtonElement>("[data-full-run]")!.click());
      expect(document.querySelector("[data-inbox-history-body]")?.textContent).toContain(t("chat.loadEarlier"));
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally { vi.stubGlobal("fetch", () => new Promise(() => {})); }
  });

  it("opens the execution record in the report card without switching chats or writing read state", async () => {
    await draw(transcript([{ id: "r1", parentId: "m2", role: "bot", kind: "text", text: "Acme replied about the order.", at: at(3), automation: line("run-1") }]));
    const label = caption("run-1");
    expect(label?.textContent).toContain("Inbox brief");
    expect(label?.querySelector("time")?.getAttribute("datetime")).toBe(new Date(at(0)).toISOString());
    expect(document.querySelector('[data-mid="r1"]')?.textContent).toContain("Acme replied about the order.");
    const open = document.querySelector<HTMLButtonElement>('[data-routine-report="run-1"] [data-run-record]');
    expect(open?.textContent).toBe(t("chat.automation.record"));
    dispatch.mockClear();
    const fetch = vi.fn(async () => Response.json({ messages: [
      { id: "start", role: "user", kind: "text", text: '[Scheduled routine "Inbox brief" — do this now:]\nTrigger id: inbox\nCheck email', at: at(1) },
      { id: "step", role: "bot", kind: "text", text: "Checked mail.", at: at(2) },
      { id: "internal", role: "bot", kind: "digest", text: "[digest] Checked mail.", at: at(3) },
    ] }));
    vi.stubGlobal("fetch", fetch);
    try {
      flushSync(() => open!.click());
      await settle();
      expect(document.querySelector('[data-routine-report="run-1"]')?.textContent).toContain("Checked mail.");
      expect(document.querySelector("[data-run-timeline]")).not.toBeNull();
      flushSync(() => document.querySelector<HTMLButtonElement>("[data-full-run]")!.click());
      const history = document.querySelector("[data-inbox-history-body]")?.textContent;
      expect(history).toContain("Check email");
      expect(history).not.toMatch(/Trigger id|do this now|\[digest\]/);
      expect(open!.getAttribute("aria-expanded")).toBe("true");
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledWith(expect.stringContaining("/api/threads/run-1-thread/messages"), expect.anything());
      expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "switchTask" }));
      flushSync(() => open!.click());
      expect(document.querySelector('[data-routine-report="run-1"]')?.textContent).not.toContain("Checked mail.");
    } finally { vi.stubGlobal("fetch", () => new Promise(() => {})); }
    expect(caption("m2")).toBeNull();
  });

  it("says when the run needs the person or could not finish, and offers no run it cannot open", async () => {
    await draw(transcript([
      { id: "r1", parentId: "m2", role: "bot", kind: "text", text: "Should I send it?", at: at(3), automation: line("run-1", { needsYou: true }) },
      { id: "r2", parentId: "r1", role: "bot", kind: "text", text: "This run didn't finish: signed out.", at: at(4), automation: line("run-gone", { failed: true }) },
    ]));
    expect(caption("run-1")?.textContent).toContain(t("chat.automation.needsYou"));
    expect(caption("run-gone")?.textContent).toContain(t("chat.automation.failed"));
    expect(caption("run-gone")?.querySelector("button")).toBeNull();
    expect(document.querySelector('[data-mid="r2"] [data-run-receipt] [data-run-notice]')?.textContent).toContain("signed out.");
    expect(document.querySelector('[data-mid="r1"] [data-look="bot-bubble"]')?.textContent).toContain("Should I send it?");
    await draw(transcript([{ id: "back", parentId: "m2", role: "bot", kind: "text", text: "Recovered.", at: at(3),
      automation: line("run-1", { recovered: true }) }]));
    expect(document.querySelector('[data-mid="back"] [data-run-notice]')?.textContent).toContain("Recovered.");
    expect(document.querySelector('[data-mid="back"] [data-look="bot-bubble"]')).toBeNull();
  });

  it("never offers Regenerate on a report, which would branch the person's chat away from it", async () => {
    await draw(transcript([]));
    expect(await regenerateOffers()).toEqual(["m2"]);
    await draw(transcript([{ id: "r1", parentId: "m2", role: "bot", kind: "text", text: "Acme replied.", at: at(3), automation: line("run-1") }]));
    expect(await regenerateOffers()).toEqual([]);
  });

  it("stops saying the run needs the person once the copy is answered, or once they wrote after the question", async () => {
    const question = { title: "Your bot has a question", subtitle: "Which account?", options: ["Work", "Home"], requestId: "ask-1", requestType: "question" as const };
    await draw(transcript([{ id: "c1", parentId: "m2", role: "bot", kind: "options", at: at(3), automation: line("run-1", { needsYou: true }), card: { ...question, answered: "answer" } }]));
    expect(caption("run-1")?.textContent).not.toContain(t("chat.automation.needsYou"));
    await draw(transcript([
      { id: "r1", parentId: "m2", role: "bot", kind: "text", text: "Should I send it?", at: at(3), automation: line("run-1", { needsYou: true }) },
      { id: "u1", parentId: "r1", role: "user", kind: "text", text: "Yes, send it.", at: at(4) },
    ]));
    expect(caption("run-1")?.textContent).not.toContain(t("chat.automation.needsYou"));
  });

  it("keeps saying a named sign-in needs the person, whatever they write, until the server settles it", async () => {
    const named = (needsYou: boolean): Message[] => transcript([
      { id: "r1", parentId: "m2", role: "bot", kind: "text", text: "I need you to sign in to example.com.", at: at(3), automation: line("run-1", { copyOf: "card-1", ...(needsYou ? { needsYou: true as const } : {}) }) },
      { id: "u1", parentId: "r1", role: "user", kind: "text", text: "Thanks.", at: at(4) },
    ]);
    await draw(named(true));
    expect(caption("run-1")?.textContent).toContain(t("chat.automation.needsYou"));
    await draw(named(false));
    expect(caption("run-1")?.textContent).not.toContain(t("chat.automation.needsYou"));
  });

  it("keeps the run record with the question actions and the answer distinct from completion", async () => {
    const question: Message = { id: "task-question", parentId: "m2", role: "bot", kind: "options", at: at(3),
      automation: line("run-1", { copyOf: "original", needsYou: true }),
      card: { title: "Account", subtitle: "Which account?", options: [], requestId: "ask-1", requestType: "question",
        questionRequest: { version: 1, questions: [{ question: "Which account?", options: [{ label: "Work" }, { label: "Home" }] }] } } };
    await draw(transcript([question]));
    const section = document.querySelector("[data-routine-interaction]")!;
    expect(section.querySelector(".answer-navigation [data-run-record]")).not.toBeNull();
    expect(section.textContent).toContain(t("chat.automation.answer"));
    expect(section.querySelectorAll("[data-run-record]")).toHaveLength(1);
    await draw(transcript([{ ...question, card: { ...question.card!, answered: "answer", answeredText: "Work" } }]));
    expect(caption("run-1")?.textContent).toContain(t("question.status.answered"));
    expect(caption("run-1")?.textContent).not.toContain(t("routines.goal.completed"));
    expect(section.textContent).toContain("Work");
    expect(section.textContent).not.toContain("Home");
    expect(section.querySelectorAll("[data-run-record]")).toHaveLength(1);
    await draw(transcript([{ ...question, card: { ...question.card!, answered: "deny" } }]));
    expect(caption("run-1")?.textContent).toContain(t("chat.automation.skipped"));
    expect(section.querySelector(".answer-navigation [data-run-record]")).toBeNull();
    await draw(transcript([{ ...question, automation: undefined }]));
    expect(document.querySelector("[data-routine-interaction], [data-run-record]")).toBeNull();
    expect(document.querySelector(".answer-navigation")?.textContent).toContain(t("question.done"));
  });

  it("distinguishes a tool decision from the task outcome", async () => {
    const message: Message = { id: "tool", role: "bot", kind: "options", parentId: "m2", at: at(3),
      automation: line("run-1", { copyOf: "tool", needsYou: true }),
      card: { title: "Inspect", subtitle: "Check", options: ["Allow", "Deny"], tool: "Bash", requestId: "tool" } };
    await draw(transcript([message]));
    expect(caption("run-1")?.textContent).toContain(t("chat.automation.authorize"));
    const run = document.querySelector("[data-approval-run]")!;
    expect(run.querySelector("[data-tool-approval-actions]")).not.toBeNull();
    expect(run.querySelectorAll("[data-run-record]")).toHaveLength(1);
    expect(run.querySelector("[data-run-record]")!.closest("[data-tool-approval-actions]")).toBeNull();
    await draw(transcript([{ ...message, card: { ...message.card!, expired: true } }]));
    expect(caption("run-1")?.textContent).toContain(t("chat.automation.expired"));
    expect(document.querySelector("[data-tool-approval-actions]")).toBeNull();
    for (const [answered, label] of [["allow", "approval.status.allowed"], ["deny", "approval.status.denied"]] as const) {
      await draw(transcript([{ ...message, card: { ...message.card!, answered } }]));
      expect(caption("run-1")?.textContent).toContain(t(label));
      expect(document.querySelectorAll("[data-run-record]")).toHaveLength(1);
    }
    await draw(transcript([{ ...message, kind: "text", card: undefined, text: "One failed", automation: line("run-1", { failed: true, partial: true }) }]));
    expect(caption("run-1")?.textContent).toContain(t("chat.automation.partial"));
  });

  it("labels a copy of a card the run waits on the same way", async () => {
    await draw(transcript([{
      id: "c1", parentId: "m2", role: "bot", kind: "options", at: at(3), automation: line("run-1", { needsYou: true }),
      card: { title: "Your bot has a question", subtitle: "Which account should I check?", options: ["Work", "Home"], requestId: "ask-1", requestType: "question" },
    }]));
    expect(caption("run-1")?.textContent).toContain("Inbox brief");
    expect(document.querySelector('[data-mid="c1"]')?.textContent).toContain("Which account should I check?");
  });
});
