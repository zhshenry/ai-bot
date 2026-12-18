// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initialState, StoreContext, type Bot, type Message } from "@/state/store";
import { setLocale } from "@/lib/i18n";
import { toolApproval } from "@/testing/tool-approvals";
import { ToolApprovalCard } from "./ToolApprovalCard";
import { ApprovalReviewRow } from "./ApprovalReviewRow";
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

it("keeps review reasons and original tool parameters behind a keyboard disclosure", () => {
  const approval = toolApproval("human", { approvalScope: undefined, tool: "mcp__codeai__session_read" });
  const records = [{ id: "auto", tool: "mcp__codeai__session_list", reason: "Read only" }, { id: "ask", approval, reason: "Needs consent" }];
  flushSync(() => root.render(createElement(ApprovalReviewRow, { records })));
  const trigger = button("Auto-approved");
  expect(trigger.parentElement!.classList.contains("ps-[13px]")).toBe(true);
  expect(trigger.querySelector("svg")?.getAttribute("width")).toBe("18");
  expect(host.textContent).toBe("Auto-approved 1 · You allowed 1");
  click(trigger);
  expect(host.textContent).toContain("Read only");
  expect(host.textContent).toContain("Needs consent");
  expect(host.textContent).toContain("codex-watch");
  flushSync(() => host.querySelector("pre")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(host.textContent).not.toContain("codex-watch");
});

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

it("opens the original record directly for a single settled tool and restores focus on Escape", () => {
  const tool = "mcp__github__search_repositories";
  const subtitle = '{"query":"user:demo","sort":"updated"}';
  render([toolApproval("search", { tool: "tool", title: tool, subtitle, approvalScope: undefined })]);
  const details = button("GitHub");
  expect(details.textContent).toContain("Connector");
  expect(details.textContent).toContain("Allowed");
  expect(host.textContent).not.toContain(bot.name);
  expect(host.textContent).not.toContain(subtitle);
  click(details);
  expect(host.querySelectorAll("button[aria-expanded]")).toHaveLength(1);
  const original = host.querySelector<HTMLElement>('[role="region"] pre')!;
  expect(host.textContent).toContain(bot.name);
  expect(original.textContent).toContain(tool);
  expect(original.textContent).toContain(subtitle);
  original.focus();
  flushSync(() => original.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(document.activeElement).toBe(details);
  expect(host.textContent).not.toContain(subtitle);
  expect(dispatch).not.toHaveBeenCalled();
});

it("does not present the first decision as the entire local group result", () => {
  render([toolApproval("first"), toolApproval("second", { answered: "deny" })]);
  expect(host.textContent).not.toContain("Allowed");
  expect(host.textContent).toContain("1 denied");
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

it("shows the connector and target before approval and reveals original arguments in one click", () => {
  setLocale("zh");
  const held = "The target tool definition is unavailable. Your confirmation is required.";
  const subtitle = '{"query":"repo:demo/freefall"}';
  showPending(toolApproval("github", { tool: "tool", title: "mcp__github__search_repositories", answered: undefined, approvalScope: undefined, subtitle, held }));
  expect(host.textContent).toContain("GitHub · 搜索仓库");
  expect(host.textContent).toContain("连接器");
  expect(host.textContent).toContain("demo/freefall");
  expect(host.textContent).toContain("范围未核实");
  expect(host.textContent).not.toMatch(/只读|target tool definition|\{"query"/);
  click(button("详情"));
  expect(host.querySelector("[role=region]")?.textContent).toContain(subtitle);
  expect(host.textContent).toContain(held);
  expect(host.querySelectorAll("button[aria-expanded]")).toHaveLength(1);
  expect(dispatch).not.toHaveBeenCalled();
});

it.each([
  ["codex_threads", '{"application":"codex","action":"list"}', "Codex · 查看会话", "连接器", "只读"],
  ["mcp__computer__read_file", '{"path":"C:/work/a.md"}', "本机文件 · 读取文件", "本机工具", "C:/work/a.md"],
  ["coding_threads", '{"application":"codeai-desktop","action":"unbind"}', "CodeAI · 解除会话绑定", "连接器", "unbind"],
  ["mcp__welink__WELINK_READ", '{"service":"im"}', "WeLink · 读取数据", "连接器", "im"],
  ["computer_list_files", '{"path":"C:/work"}', "本机文件 · 列出文件夹内容", "本机工具", "C:/work"],
  ["computer_screenshot", "{}", "电脑操作 · 查看屏幕", "本机工具", "屏幕访问"],
  ["mcp__browser__agent_browser_navigate", '{"url":"https://example.test"}', "浏览器 · 打开网页", "浏览器工具", "https://example.test"],
  ["mcp__gmail__send_email", '{"to":"demo@example.test","body":"review me"}', "Gmail · 发送邮件", "连接器", "review me"],
  ["mcp__custom__read_file", '{"path":"example"}', "custom · read file", "MCP", "example"],
])("shows the actual source for %s and a compact receipt", (tool, subtitle, title, source, target) => {
  setLocale("zh");
  render([toolApproval("a", { tool, subtitle, answered: undefined, approvalScope: undefined })]);
  expect(host.textContent).toContain(title);
  expect(host.textContent).toContain(source);
  expect(host.textContent).toContain(target);
  if (tool.includes("custom")) expect(host.textContent).not.toMatch(/只读|本机工具/);
  render([toolApproval("a", { tool, subtitle, approvalScope: undefined })]);
  expect(button(title).textContent).toContain(source);
  expect(button(title).textContent).toContain("已允许");
  expect(host.querySelector("pre")).toBeNull();
});

it("keeps unfamiliar arguments and connector writes visible without claiming read-only access", () => {
  const subtitle = '{"action":"bind","threadId":"abc"}';
  render([toolApproval("a", { tool: "codex_threads", subtitle, answered: undefined })]);
  expect(host.textContent).toContain(subtitle);
  expect(host.textContent).toContain("Codex · Bind conversation");
  expect(host.textContent).not.toMatch(/read.only/i);
  render([toolApproval("b", { tool: "mcp__github__search_repositories", subtitle: "invalid request", answered: undefined })]);
  expect(host.textContent).toContain("invalid request");
});
