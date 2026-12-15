// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BotEditorStore, initialState, type Bot, type Message, type useStore } from "@/state/store";
import { setLocale } from "@/lib/i18n";
import { communicationRequest, communicationRecord } from "@/testing/communication-cards";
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
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("sends exactly one existing approval decision and never calls a send endpoint", () => {
  renderDraft(communicationRequest("message"));
  click(button("Send")); click(button("Send"));
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  expect(fixture.dispatch.mock.calls[0][0]).toMatchObject({ type: "decideRequest", threadId: "thread", requestId: "request-message", behavior: "allow" });
  expect(fixture.api.mock.calls.every(call => call[0] === "/api/native-office/welink/mail-availability")).toBe(true);
});
it("cancels only this send through the original denial handler", () => {
  renderDraft(communicationRequest("message")); click(button("Cancel"));
  expect(fixture.dispatch.mock.calls[0][0]).toMatchObject({ type: "decideRequest", behavior: "deny" });
});
it("blocks unverified mail while leaving cancellation and all recipients available", async () => {
  renderDraft(communicationRequest("mail"));
  await vi.waitFor(() => expect(host.textContent).toContain("does not currently support sending email"));
  expect(button("Send email").disabled).toBe(true); expect(button("Cancel").disabled).toBe(false);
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
  expect(host.querySelector<HTMLButtonElement>('button[title*="attachment downloads"]')?.disabled).toBe(true);
});
it("expands loaded text and returns focus on Escape without fetching another mail", () => {
  const row = communicationRecord("message");
  flushSync(() => root.render(createElement(WeLinkReceivedCards, { message: row, threadId: "thread" })));
  const expand = button("View full text"); click(expand);
  expect(expand.getAttribute("aria-expanded")).toBe("true");
  flushSync(() => host.querySelector("section")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(expand.getAttribute("aria-expanded")).toBe("false"); expect(document.activeElement).toBe(expand);
  expect(fixture.api).not.toHaveBeenCalled();
});
