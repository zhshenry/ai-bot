// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BotEditorStore, initialState, type Bot, type Message, type useStore } from "@/state/store";
import { setLocale } from "@/lib/i18n";
import { communicationQueries, communicationHistory, communicationRequest, communicationRecord } from "@/testing/communication-cards";
import { optionsCardRow } from "./OptionsCardRow";
import { WeLinkReceivedCards } from "./WeLinkCommunication";

const fixture = vi.hoisted(() => ({ api: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/state/api", async original => ({ ...await original<typeof import("@/state/api")>(), api: (...args: unknown[]) => fixture.api(...args) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
let root: Root, host: HTMLDivElement;
const bot = { id: "bot", threadId: "thread", name: "Office Bot", color: "red", messages: [], tasks: [] } as unknown as Bot;
const click = (element: HTMLElement) => flushSync(() => element.click());
const button = (label: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find(one => one.textContent === label)!;
function renderDraft(message: Message) {
  const value = { state: { ...initialState, bots: [bot] }, dispatch: fixture.dispatch } as unknown as ReturnType<typeof useStore>;
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: optionsCardRow({ message, transcript: [message], botId: bot.id, botName: bot.name, threadId: "thread", bots: [bot] }) })));
}
beforeEach(() => {
  setLocale("en"); fixture.api.mockReset(); fixture.dispatch.mockReset();
  fixture.api.mockResolvedValue({ account: "zhang.wei", mailbox: null, send: false });
  host = document.body.appendChild(document.createElement("div")); root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("sends exactly one existing approval decision and never calls a send endpoint", () => {
  renderDraft(communicationRequest("message"));
  click(button("Send")); click(button("Send"));
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  expect(fixture.dispatch.mock.calls[0][0]).toMatchObject({ type: "decideRequest", threadId: "thread", requestId: "request-message", behavior: "allow" });
  expect(fixture.api.mock.calls.every(call => call[0] === "/api/native-office/welink/mail-availability")).toBe(true);
});
it("cancels only this send through the original denial handler", () => {
  renderDraft(communicationRequest("message")); click(button("Don’t send"));
  expect(fixture.dispatch.mock.calls[0][0]).toMatchObject({ type: "decideRequest", behavior: "deny" });
});
it("blocks unverified mail while leaving cancellation and all recipients available", async () => {
  renderDraft(communicationRequest("mail"));
  await vi.waitFor(() => expect(host.textContent).toContain("does not currently support sending email"));
  expect(button("Send email").disabled).toBe(true); expect(button("Don’t send").disabled).toBe(false);
  for (const address of ["li.ming@example.com", "review@example.com", "archive@example.com"]) expect(host.querySelector("dl")?.textContent).toContain(address);
  click(button("Send email")); expect(fixture.dispatch).not.toHaveBeenCalled();
});
it("allows mail confirmation only after the host reports verified capability", async () => {
  fixture.api.mockResolvedValue({ account: "zhang.wei", mailbox: "zhang.wei@example.com", send: true });
  renderDraft(communicationRequest("mail"));
  await vi.waitFor(() => expect(button("Send email").disabled).toBe(false));
  expect(host.querySelector("dl")?.textContent).toContain("zhang.wei@example.com");
  click(button("Send email")); expect(fixture.dispatch.mock.calls[0][0]).toMatchObject({ type: "decideRequest", behavior: "allow" });
});
it("keeps mail disabled when capability lookup fails", async () => {
  fixture.api.mockRejectedValue(new Error("unavailable")); renderDraft(communicationRequest("mail"));
  await vi.waitFor(() => expect(fixture.api).toHaveBeenCalled()); expect(button("Send email").disabled).toBe(true);
});
it("does not enable mail without a verified mailbox even if a response says send", async () => {
  fixture.api.mockResolvedValue({ mailbox: null, send: true }); renderDraft(communicationRequest("mail"));
  await vi.waitFor(() => expect(fixture.api).toHaveBeenCalled()); expect(button("Send email").disabled).toBe(true);
});
it("reports an approval failure in the card and unlocks the existing action", () => {
  renderDraft(communicationRequest("message")); click(button("Send"));
  flushSync(() => fixture.dispatch.mock.calls[0][0].onError("Connection changed"));
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Connection changed");
  expect(button("Send").disabled).toBe(false);
});
it("does not describe an allowed request as a delivered message", () => {
  const row = communicationRequest("message"); row.card!.answered = "allow"; renderDraft(row);
  expect(host.textContent).toContain("does not confirm submission or delivery");
  expect(button("Send")).toBeUndefined(); expect(fixture.api).not.toHaveBeenCalled();
});
it("loads clipped records from the message-scoped cache and renders external content literally", async () => {
  const row = communicationRecord("mail"), data = JSON.parse(row.tool!.output!);
  data.text = '<img src="https://untrusted.invalid/track" onerror="alert(1)">';
  fixture.api.mockResolvedValue({ output: JSON.stringify(data) }); row.tool!.clipped = true; row.tool!.output = "clipped";
  flushSync(() => root.render(createElement(WeLinkReceivedCards, { message: row, threadId: "source-thread" })));
  await vi.waitFor(() => expect(host.querySelector("[data-communication-card]")).not.toBeNull());
  expect(fixture.api).toHaveBeenCalledWith("/api/threads/source-thread/messages/received-mail/tool", expect.anything());
  expect(host.querySelector("img")).toBeNull(); expect(host.textContent).toContain(data.text);
  expect(host.textContent).toContain("attachment downloads");
  expect(host.querySelector("a[download]")).toBeNull();
});
it("expands loaded text and returns focus on Escape without fetching another mail", () => {
  const row = communicationRecord("message");
  vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(220);
  flushSync(() => root.render(createElement(WeLinkReceivedCards, { message: row, threadId: "thread" })));
  const expand = button("View full text"); click(expand);
  expect(expand.getAttribute("aria-expanded")).toBe("true");
  flushSync(() => host.querySelector("section")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(expand.getAttribute("aria-expanded")).toBe("false"); expect(document.activeElement).toBe(expand);
  expect(fixture.api).not.toHaveBeenCalled();
});

function renderRecords(message: Message) {
  flushSync(() => root.render(createElement(WeLinkReceivedCards, { message, threadId: "thread" })));
}
it("projects one chronological thread, folds to the latest message and opens only loaded history", () => {
  renderRecords(communicationHistory());
  const thread = host.querySelector('[data-communication-card="thread"]')!;
  expect(thread.querySelectorAll("[data-history-message]")).toHaveLength(4);
  expect(thread.querySelector("[data-history-message]")?.textContent).toContain("Me");
  expect(thread.textContent).not.toContain("首页还有");
  const fold = thread.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
  click(fold);
  expect(fold.getAttribute("aria-expanded")).toBe("false");
  expect(thread.textContent).toContain("要我更新会议邀请吗");
  expect(thread.textContent).not.toContain("那边能投屏吗");
  click(fold);
  const history = thread.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!;
  history.focus(); click(history);
  expect(document.querySelectorAll('[role="dialog"] [data-history-message]')).toHaveLength(12);
  flushSync(() => document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(document.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(history);
  expect(fixture.api).not.toHaveBeenCalled();
});
it("preserves unknown senders, separates conversations, and labels partial group text", () => {
  const message = communicationHistory();
  message.tool!.output = JSON.stringify({ kind: "welink-messages", items: [
    { conversation: "group:room", sender: "alice", preview: "hello", readRequired: true },
    { conversation: "user:bob", sender: "bob", text: "private" },
    { conversation: "group:room", sender: "carol", text: "team" },
  ] });
  renderRecords(message);
  const thread = host.querySelector('[data-communication-card="thread"]')!;
  click(thread.querySelector<HTMLButtonElement>("button[aria-expanded]")!);
  expect(thread.textContent).toContain("alice");
  expect(thread.textContent).toContain("carol");
  expect(thread.textContent).toContain("Excerpt");
  expect(thread.textContent).not.toContain("private");
  expect(thread.querySelector('[data-mine="true"]')).toBeNull();
  expect(thread.querySelector('[aria-haspopup="dialog"]')).toBeNull();
  expect(host.querySelectorAll('[data-communication-card="thread"]')[1]?.textContent).toContain("private");
});
it("shows short messages without an empty expansion control", () => {
  renderRecords(communicationRecord("message"));
  expect(button("View full text")).toBeUndefined();
});

it("shows the latest two summaries, expands other conversations and loads only the requested source in parts", async () => {
  const queries = communicationQueries();
  flushSync(() => root.render(createElement(WeLinkReceivedCards, { message: queries[0], queries, threadId: "thread" })));
  const threads = () => host.querySelectorAll('[data-communication-card="thread"]');
  expect(threads()).toHaveLength(2);
  expect(threads()[0].textContent).toContain("数据使能组");
  expect(threads()[1].textContent).toContain("林晓");
  expect(host.querySelector("details")?.open).toBe(false);
  expect(host.textContent).toContain("6 checked");
  expect(host.textContent).toContain("5 with messages");
  expect(host.textContent).toContain("More pages available");
  expect(host.querySelector("[data-history-message]")).toBeNull();
  click(button("Show 3 more conversations"));
  expect(threads()).toHaveLength(5);
  click(threads()[0].querySelector<HTMLButtonElement>("button[aria-expanded]")!);
  expect(threads()[0].querySelector("blockquote")?.textContent).toBe("今天截止");
  expect(fixture.api).not.toHaveBeenCalled();
  fixture.api.mockResolvedValueOnce({ text: "Part", offset: 0, nextOffset: 4, textLength: 6, capturedAt: 1 })
    .mockResolvedValueOnce({ text: " 2", offset: 4, nextOffset: null, textLength: 6, capturedAt: 1 });
  click(button("Read message"));
  await vi.waitFor(() => expect(button("Read next part")).toBeDefined());
  click(button("Read next part"));
  await vi.waitFor(() => expect(threads()[0].textContent).toContain("Part 2"));
  expect(fixture.api.mock.calls.map(call => call[0])).toEqual([0, 4].map(offset => "/api/threads/thread/messages/team/welink-body?key=team-key&offset=" + offset));
  click(button("Collapse body"));
  expect(threads()[0].textContent).not.toContain("Part 2");
  click(button("Read message"));
  expect(threads()[0].textContent).toContain("Part 2");
  expect(fixture.api).toHaveBeenCalledTimes(2);
  const fold = host.querySelector<HTMLButtonElement>('button[aria-label="Collapse conversations"]')!;
  click(fold); expect(threads()).toHaveLength(0);
  click(fold); expect(threads()).toHaveLength(5);
});
it("groups mail by conversation, keeps previews visible after expiry and never guesses missing keys", async () => {
  renderRecords(communicationQueries(true)[0]);
  expect(host.querySelectorAll('[data-communication-card="mail-received"]')).toHaveLength(2);
  expect(host.textContent).toContain("Only a preview");
  expect(fixture.api).not.toHaveBeenCalled();
  fixture.api.mockRejectedValue(new Error("expired"));
  click(button("Read message"));
  await vi.waitFor(() => expect(host.textContent).toContain("Body unavailable or expired"));
  expect(fixture.api).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("会议邀请已更新");
  expect(button("Read message")).toBeUndefined();
});

it.each(["welink-reading-limit", "welink-messages"])("reports reading-budget even for %s without a body", kind => {
  const row = communicationRecord("message");
  row.tool!.output = JSON.stringify({ kind, items: [], coverage: { complete: false, reason: "reading-budget" } });
  renderRecords(row);
  expect(host.textContent).toContain("Read limit reached");
  expect(host.querySelector("details")?.open).toBe(false);
  expect(host.querySelector("[data-communication-card]")).toBeNull();
});
