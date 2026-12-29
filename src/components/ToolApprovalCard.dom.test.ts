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

it("shows one read summary, keeps the audit details and reports execution failures separately", () => {
  setLocale("zh");
  const reads = ["list_commits", "list_commits", "list_releases", "list_releases"].map((name, i) =>
    ({ id: String(i), service: "github" as const, tool: "mcp__github__" + name, reason: "Reason " + i, reused: i > 0 }));
  flushSync(() => root.render(createElement(ApprovalReviewRow, { records: reads })));
  expect(host.textContent).toBe("已自动批准 GitHub 只读查询 · 4 次");
  click(button("GitHub"));
  expect(host.textContent).toContain("审核 1 次 · 复用 3 次");
  expect(host.textContent).toContain("查询提交 × 2");
  expect(host.querySelectorAll("details")).toHaveLength(2);
  expect(host.textContent).toContain("Reason 3");
  const browser = { id: "browser", tool: "mcp__browser__agent_browser_open", service: "browser" as const, failed: true, reason: "Read page" };
  flushSync(() => root.render(createElement(ApprovalReviewRow, { records: [...reads, browser] })));
  expect(button("自动批准").textContent).toContain("1 次未成功");
  expect(host.textContent).toContain("打开网页");
  expect(host.textContent).not.toContain("GitHub 只读查询");
});

it("keeps collapsing approval details inert and ignores a stale close after reopening", async () => {
  const records = [{ id: "read", reason: "Read only" }];
  flushSync(() => root.render(createElement(ApprovalReviewRow, { records })));
  const trigger = button("Auto-approved");
  click(trigger);
  const panel = document.getElementById(trigger.getAttribute("aria-controls")!)!;
  const motion = Promise.withResolvers<Animation>();
  vi.spyOn(panel, "getAnimations").mockReturnValue([{ finished: motion.promise } as Animation]);
  click(trigger);
  expect(panel.inert).toBe(true);
  expect(panel.textContent).toContain("Read only");
  click(trigger);
  motion.resolve({} as Animation);
  await Promise.allSettled([motion.promise]);
  expect(panel.inert).toBe(false);
  expect(panel.textContent).toContain("Read only");
  click(trigger);
  await vi.waitFor(() => expect(panel.textContent).toBe(""));
});

it("keeps automatic review reasons behind a keyboard disclosure", () => {
  const records = [{ id: "auto", tool: "mcp__codeai__session_list", reason: "Read only" }];
  flushSync(() => root.render(createElement(ApprovalReviewRow, { records })));
  const trigger = button("Auto-approved");
  expect(trigger.parentElement!.classList.contains("ps-[13px]")).toBe(true);
  expect(trigger.querySelector("svg")?.getAttribute("width")).toBe("18");
  expect(host.textContent).toBe("Auto-approved 1");
  click(trigger);
  expect(host.textContent).toContain("Read only");
  flushSync(() => host.querySelector("li")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(host.textContent).not.toContain("Read only");
});

it("keeps a reviewed human decision on the original card with its reason and unmodified arguments", () => {
  const approval = toolApproval("human", { approvalScope: undefined, tool: "mcp__codeai__session_read", held: "Needs consent" });
  render([approval]);
  const trigger = button("Allowed");
  expect(host.textContent).not.toContain("Needs consent");
  click(trigger);
  expect(host.textContent).toContain("Needs consent");
  expect(host.textContent).toContain("codex-watch");
  flushSync(() => host.querySelector("pre")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(host.textContent).not.toContain("codex-watch");
});

it("labels native tasks and keeps the verified project outside the original parameters", () => {
  setLocale("zh");
  const subtitle = JSON.stringify({ application: "codex-desktop", threadId: "old-session", task: "你好" });
  const card = toolApproval("resume", { approvalScope: undefined, tool: "run_cli", boundProject: "C:/chosen", subtitle, held: "请核对目标" });
  render([{ ...card, card: { ...card.card!, answered: undefined } }]);
  expect(host.textContent).toContain("C:/chosen");
  expect(host.textContent?.match(/请核对目标/g)).toHaveLength(1);
  click(button("详情"));
  expect(host.querySelector("[role=region]")).not.toBeNull();
  render([card]);
  expect(host.querySelector("[role=region]")).toBeNull();
  expect(host.querySelector("[data-request-id=resume]")).toBeTruthy();
  expect(host.textContent).not.toContain("C:/chosen");
  click(button("Codex Desktop · 发送消息"));
  expect(host.textContent).toContain("请核对目标");
  expect(host.textContent).toContain("C:/chosen");
  expect(host.querySelector("pre")!.textContent).toContain(subtitle);
  expect(host.querySelector("pre")!.textContent).not.toContain("chosen");
  render([toolApproval("new", { approvalScope: undefined, tool: "run_cli", heldCode: "approval.held.sandbox",
    subtitle: JSON.stringify({ application: "codex-desktop", newConversation: true, projectPath: "C:/new", background: true, task: "分析" }) })]);
  expect(host.textContent).toContain("Codex Desktop · 新建后台任务");
  click(button("新建后台任务"));
  expect(host.textContent).toContain("后台任务需要你本人确认。");
  expect(host.textContent).toContain("C:/new");
  expect(host.textContent).not.toContain("放宽");
});

it("shows the requested contact fields and purpose before a single-use decision", () => {
  showPending(toolApproval("vault-contact-test", { title: "Approval needed", tool: "request_contact_info",
    approvalScope: undefined, answered: undefined, subtitle: "Fields: All email addresses\nPurpose: Meeting registration" }));
  expect(host.textContent).toContain("Read contact info");
  expect(host.textContent).toContain("For this request only");
  expect(host.textContent).toContain("All email addresses");
  expect(host.textContent).toContain("Meeting registration");
  expect(host.textContent).not.toContain("Always allow");
  click(button("Allow once"));
  expect(dispatch.mock.calls[0][0]).toMatchObject({ type: "decideRequest", requestId: "vault-contact-test", behavior: "allow", always: undefined });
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

it("shows submission only inside Allow once and restores the same button on failure", () => {
  setLocale("zh");
  showPending(toolApproval("once", { tool: "mcp__trae-cn-desktop__APP_CHECKIN_STATUS", approvalScope: undefined, answered: undefined, allowKey: "trae-cn-desktop" }));
  const allow = button("允许一次");
  click(allow);
  expect(allow.textContent).toBe("正在提交…");
  expect(allow.getAttribute("aria-label")).toBe("正在提交…");
  expect(allow.querySelector("[role=status]")).not.toBeNull();
  expect(host.textContent?.match(/正在提交/g)).toHaveLength(1);
  expect(host.querySelector("fieldset")?.disabled).toBe(true);
  flushSync(() => dispatch.mock.calls[0]![0].onError("提交失败"));
  expect(button("允许一次")).toBe(allow);
  expect(allow.hasAttribute("aria-label")).toBe(false);
  expect(host.querySelector("[role=status]")).toBeNull();
  expect(host.querySelector("[role=alert]")?.textContent).toBe("提交失败");
  click(allow);
  expect(dispatch).toHaveBeenCalledTimes(2);
  expect(allow.textContent).toBe("正在提交…");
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

it.each([["qoder-cn-desktop", "Qoder CN"], ["trae-cn-desktop", "TRAE CN"], ["workbuddy", "WorkBuddy"]] as const)("explains %s status once, keeping the tool identifier behind details", (server, app) => {
  setLocale("zh");
  const title = "mcp__" + server + "__APP_CHECKIN_STATUS";
  showPending(toolApproval("status", { tool: "tool", title, checkinStatusApp: server === "workbuddy" ? "workbuddy-desktop" : server, subtitle: "{ }", approvalScope: undefined, answered: undefined }));
  expect(host.textContent).toContain("查看 " + app + " 的签到状态");
  expect(host.textContent).toContain("只读查询，不会执行签到");
  expect(host.textContent).not.toMatch(/APP_CHECKIN_STATUS|checkin status|\{\s*\}/);
  expect(host.querySelector("pre")).toBeNull();
  click(button("详情"));
  expect(host.querySelector("pre")?.textContent).toContain(title);
  expect(host.textContent).not.toMatch(/\{\s*\}/);
  expect(dispatch).not.toHaveBeenCalled();
  click(button("允许一次"));
  expect(dispatch.mock.calls[0][0]).toMatchObject({ requestId: "status", behavior: "allow", always: undefined });
});

it("does not hide real inputs or label a claim, unfamiliar server or unverified request read-only", () => {
  const tool = "mcp__qoder-cn-desktop__APP_CHECKIN_STATUS";
  for (const [name, subtitle] of [[tool, "{}"], [tool, '{"unexpected":{}}'], [tool.replace("STATUS", "CLAIM"), '{"expectedPeriod":"day"}'], [tool.replace("qoder-cn-desktop", "custom"), "{}"]]) {
    render([toolApproval("unknown", { tool: name, subtitle, checkinStatusApp: subtitle === "{}" ? undefined : "qoder-cn-desktop", answered: undefined })]);
    expect(host.textContent).not.toMatch(/read.only/i);
    if (subtitle !== "{}") expect(host.textContent).toContain(subtitle);
    else expect(host.querySelector("pre")).toBeNull();
  }
  render([toolApproval("missing", { tool, checkinStatusApp: "qoder-cn-desktop", subtitle: "{}", answered: undefined, held: "The target tool definition is unavailable. Your confirmation is required." })]);
  expect(host.textContent).not.toMatch(/read.only/i);
});
