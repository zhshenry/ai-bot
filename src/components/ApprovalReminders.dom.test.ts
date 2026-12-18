// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { InboxRow } from "../../shared/inbox";
import { approvalRow, questionRow } from "@/testing/inbox-fixture";
import { initialState, StoreContext, type Bot } from "@/state/store";
import { closeInbox, currentInboxPanel, setInboxView } from "@/state/inbox";
import { showIncomingNotification } from "@/state/approval-reminders";
import { ApprovalReminders } from "./ApprovalReminders";

const server = vi.hoisted(() => ({ rows: [] as InboxRow[] }));
vi.mock("@/state/api", () => ({ api: async () => ({ rows: server.rows, botId: null, threadId: null, anchor: null }) }));
vi.mock("./InboxLine", () => ({ InboxSender: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, focused: boolean;
const dispatch = vi.fn(), show = vi.fn(async () => true), closeApproval = vi.fn();
const bot = { id: "reporter", threadId: "rep-main", name: "Reporter", notifications: true, tasks: [], messages: [] } as unknown as Bot;
const row = { ...approvalRow, origin: { ...approvalRow.origin!, messageId: "original" } };
const second = { ...row, id: "second", card: { ...row.card!, requestId: "second-request" } };
const frame = { kind: "approval", botName: bot.name, botId: bot.id, threadId: bot.threadId, title: "Permission", body: "private command" } as const;
const toast = () => document.querySelector<HTMLElement>("[data-approval-reminder]");
const tick = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const list = (...rows: InboxRow[]) => act(() => {
  server.rows = rows;
  setInboxView({ rows, threadId: null, botId: null, anchor: null });
});
const mount = (visible = false, notifications = true) => act(async () => {
  const state = { ...initialState, bots: [{ ...bot, notifications }], selectedId: bot.id, activeView: visible ? "chat" : "files", hydrated: true };
  root.render(createElement(StoreContext.Provider, { value: { state, dispatch } as never }, createElement(ApprovalReminders)));
});
const focus = (next: boolean) => act(() => { focused = next; window.dispatchEvent(new Event(next ? "focus" : "blur")); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  focused = true;
  vi.spyOn(document, "hasFocus").mockImplementation(() => focused);
  vi.stubGlobal("Notification", class { static permission = "granted"; });
  vi.stubGlobal("ogb", { desktopNotifications: { show, closeApproval } });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  list();
});
afterEach(() => {
  act(() => root.unmount());
  closeInbox();
  setInboxView(null);
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("uses one in-app notice for a live card, focuses its original message and never decides it", async () => {
  await mount();
  list(row, questionRow);
  await act(async () => { await showIncomingNotification(frame, vi.fn()); });
  await tick(500);
  expect(toast()?.textContent).toContain("Reporter");
  expect(toast()?.textContent).not.toContain("rm -rf");
  expect(show).not.toHaveBeenCalled();
  act(() => toast()!.querySelector("button")!.click());
  expect(dispatch).toHaveBeenCalledWith({ type: "focusMessage", threadId: bot.threadId, messageId: "original" });
  expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "decideRequest" }));
  list({ ...row, unread: false });
  await tick(12_000);
  expect(toast()).toBeNull();
});

it("waits ten seconds after leaving, cancels on return and clears a settled reminder", async () => {
  await mount(true);
  list(row);
  await tick(15_000);
  expect(toast()).toBeNull();
  await mount();
  await tick(9_999);
  expect(toast()).toBeNull();
  await mount(true);
  await tick(11_000);
  expect(toast()).toBeNull();
  await mount();
  await tick(10_000);
  expect(toast()).not.toBeNull();
  list({ ...row, tab: "done" });
  expect(toast()).toBeNull();
});

it("combines requests, opens the inbox and leaves both unanswered", async () => {
  await mount();
  list(row);
  await tick(150);
  list(row, second);
  await tick(500);
  expect(toast()?.textContent).toContain("2 requests");
  await act(async () => toast()!.querySelector("button")!.click());
  expect(currentInboxPanel()).toMatchObject({ open: true, reading: null });
  expect(dispatch).not.toHaveBeenCalled();
});

it("pauses the eight second lifetime on hover and never repeats an expired notice", async () => {
  await mount();
  list(row);
  await tick(400);
  await tick(3_000);
  act(() => { toast()!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); });
  await tick(20_000);
  expect(toast()).not.toBeNull();
  act(() => { toast()!.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })); });
  await tick(4_999);
  expect(toast()).not.toBeNull();
  await tick(1);
  expect(toast()).toBeNull();
  await mount(true);
  await mount();
  await tick(15_000);
  expect(toast()).toBeNull();
});

it("keeps historical, muted, withdrawn and non-approval items quiet", async () => {
  list(row);
  await mount();
  await tick(15_000);
  expect(toast()).toBeNull();
  await mount(false, false);
  list(second);
  await tick(500);
  expect(toast()).toBeNull();
  list();
  await mount();
  list(row);
  list(questionRow, { ...row, card: { ...row.card!, stopped: true } });
  await tick(15_000);
  expect(toast()).toBeNull();
  expect(show).not.toHaveBeenCalled();
});

it("uses only a private desktop banner while away, including after blur, and withdraws it on settlement", async () => {
  await mount(true);
  list(row);
  focus(false);
  await tick(9_999);
  expect(show).not.toHaveBeenCalled();
  await tick(1);
  expect(show).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ approvalMessageId: "original", threadId: bot.threadId, tag: "ai-bot:approval" }));
  expect(JSON.stringify(show.mock.calls)).not.toContain("rm -rf");
  expect(toast()).toBeNull();
  list();
  expect(closeApproval).toHaveBeenCalledOnce();
});

it("dismisses a toast without answering or replaying it on a refresh", async () => {
  await mount();
  list(row);
  await tick(400);
  act(() => toast()!.querySelector<HTMLButtonElement>('[aria-label="Close"]')!.click());
  list({ ...row });
  await tick(12_000);
  expect(toast()).toBeNull();
  expect(dispatch).not.toHaveBeenCalled();
});
