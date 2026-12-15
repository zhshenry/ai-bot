// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initialState, StoreContext, type Bot, type Message } from "@/state/store";
import { setLocale } from "@/lib/i18n";
import { toolApproval } from "@/testing/tool-approvals";
import { ToolApprovalCard } from "./ToolApprovalCard";
import { optionsCardRow } from "./OptionsCardRow";
import { pendingApprovals } from "./PendingApproval";

vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
let root: Root, host: HTMLDivElement;
const dispatch = vi.fn();
const bot = { id: "bot-1", name: "CODEX监管员", color: "red", threadId: "thread-1", messages: [], tasks: [] } as unknown as Bot;
beforeEach(() => { setLocale("en"); dispatch.mockReset(); host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });
const click = (node: HTMLElement) => flushSync(() => node.click());
const button = (text: string) => [...host.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.textContent?.includes(text))!;
const render = (messages: Message[]) => flushSync(() => root.render(createElement(ToolApprovalCard, { messages, bot })));

it("shows every deletion target before confirmation without opening execution details", () => {
  render([toolApproval("files", { tool: "mcp__computer__trash_files", answered: undefined, subtitle: JSON.stringify({ files: [{ path: "C:\\Reports\\a.txt" }, { path: "C:\\Reports\\b.txt" }] }) })]);
  expect(host.textContent).toContain("Affected files (2)");
  expect([...host.querySelectorAll("li")].map(item => item.textContent)).toEqual(["C:\\Reports\\a.txt", "C:\\Reports\\b.txt"]);
  expect(host.querySelector('button[aria-expanded="true"]')).toBeNull();
});
function showPending(message: Message) {
  const user: Message = { id: "user-1", role: "user", kind: "text", at: 1, text: "Check the project currently open in Codex" };
  const value = { state: { ...initialState, bots: [bot] }, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(StoreContext.Provider, { value }, optionsCardRow({ message, transcript: [user, message], botId: bot.id, botName: bot.name, threadId: bot.threadId, asker: bot }))));
}

it("retains the full computer scope and purpose, never invents read-only or always-allow, and submits the original request once", () => {
  showPending(toolApproval("grant", { answered: undefined, yourComputer: {}, allowKey: "malformed", allowSession: true }));
  expect(host.textContent).toContain("view the screen, click and type");
  expect(host.textContent).toContain("Check the project currently open in Codex");
  expect(host.textContent).not.toContain("Always allow");
  expect(host.textContent).not.toContain("read-only");
  const card = host.querySelector<HTMLElement>("[data-tool-approval]")!;
  flushSync(() => card.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  expect(dispatch).not.toHaveBeenCalled();
  const allow = button("Allow once");
  flushSync(() => { allow.click(); allow.click(); button("Deny").click(); });
  expect(dispatch).toHaveBeenCalledOnce();
  expect(dispatch.mock.calls[0]![0]).toMatchObject({ type: "decideRequest", threadId: "thread-1", requestId: "grant", behavior: "allow", always: undefined, alwaysAllow: undefined, inlineError: true });
  expect(host.querySelector("fieldset")?.disabled).toBe(true);
  expect(host.querySelector("[data-tool-approval]")?.getAttribute("data-tool-approval")).toBe("pending");
});

it("shows a failed submission on the original card and permits a subsequent independent denial", () => {
  showPending(toolApproval("grant", { answered: undefined, yourComputer: {} }));
  click(button("Allow once"));
  flushSync(() => dispatch.mock.calls[0]![0].onError("Could not save the decision"));
  expect(host.querySelector("[role=alert]")?.textContent).toBe("Could not save the decision");
  click(button("Deny"));
  expect(dispatch.mock.calls[1]![0]).toMatchObject({ requestId: "grant", behavior: "deny" });
});

it("keeps cancel turn beside the decisions without an empty details section", () => {
  showPending(toolApproval("grant", { answered: undefined, yourComputer: { files: true } }));
  const footer = host.querySelector("[data-tool-approval-actions]");
  expect(footer?.contains(button("Cancel turn"))).toBe(true);
  expect(footer?.contains(button("Deny"))).toBe(true);
  expect(footer?.contains(button("Allow once"))).toBe(true);
  expect(host.querySelector("button[aria-expanded]")).toBeNull();
  click(button("Cancel turn"));
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "interrupt", botId: "bot-1", threadId: "thread-1" });
});

it("keeps independent statuses and original parameters hidden until two deliberate disclosures", () => {
  render([toolApproval("grant", { yourComputer: {} }), toolApproval("first"), toolApproval("second"), toolApproval("state", { tool: "get_window_state", answered: "deny", subtitle: '{"window_id":35263968}' })]);
  expect(host.textContent).toContain("Allowed computer use for this request");
  expect(host.textContent).toContain("3");
  expect(host.textContent).toContain("1 denied");
  expect(host.textContent).not.toContain("window_id");
  const disclosure = button("Tool approval records"); click(disclosure);
  expect(host.querySelectorAll("[data-tool-approval-record]")).toHaveLength(3);
  const third = host.querySelector<HTMLElement>('[data-tool-approval-record="state"]')!;
  expect(third.textContent).toContain("Denied");
  expect(host.textContent).not.toContain("window_id");
  click(third.querySelector("button")!);
  expect(third.textContent).toContain("get_window_state");
  expect(third.textContent).toContain("35263968");
  expect(host.textContent).not.toContain("Undo");
  const region = host.querySelector<HTMLElement>("[role=region]")!;
  flushSync(() => region.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(host.querySelector("[role=region]")).toBeNull();
  expect(document.activeElement).toBe(disclosure);
  expect(dispatch).not.toHaveBeenCalled();
});

it.each([{ expired: true }, { stopped: true }, { answered: "deny" }, { answered: "unavailable" }])("keeps settled or cancelled requests without live decision controls: %j", (patch) => {
  const row = toolApproval("grant", { yourComputer: {}, answered: undefined, ...patch });
  render([row]);
  expect(pendingApprovals([row])).toHaveLength(0);
  expect(button("Allow once")).toBeUndefined();
  expect(host.querySelector("[data-tool-approval]")?.getAttribute("data-tool-approval")).not.toBe("pending");
});

it("displays a tool approval without implying that a computer grant or successful execution exists", () => {
  render([toolApproval("state", { tool: "get_window_state" })]);
  expect(host.textContent).toContain("Allowed");
  expect(host.textContent).not.toContain("Allowed computer use");
  expect(host.textContent).not.toContain("successful");
  expect(host.textContent).not.toContain("session");
});
