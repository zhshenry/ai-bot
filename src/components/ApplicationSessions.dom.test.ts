// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { setLocale, t } from "@/lib/i18n";
import type { Bot, Message } from "@/state/store";
import type { CodingSessionView } from "../../shared/coding-sessions";
import { ApplicationSessions, ApplicationTaskCard } from "./ApplicationSessions";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", () => ({ api }));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  api.mockReset();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

function record(id: string, session: string): Message {
  return { kind: "activity", at: 123, role: "bot", id,
    tool: { name: "run_cli", input: JSON.stringify({ application: "codex", threadId: session, task: "Check " + id }), ok: true, output: "Result " + id } };
}

test("a single WeClaw card shows the created title and unsent dispatch with both details", async () => {
  setLocale("zh");
  const creation = { ...record("create", ""), turnId: "t", tool: { name: "WECLAW_SESSION_CREATE", ok: true,
    input: JSON.stringify({ title: "核对需求" }), output: JSON.stringify({ agentId: "a", status: "created", sessionId: "ses_a",
      registration: "gateway-acknowledged", sessionBinding: "mapping-verified" }) } };
  const message = { ...record("send", ""), turnId: "t", tool: { name: "WECLAW_SESSION_SEND", ok: false,
    input: JSON.stringify({ sessionId: "ses_a", text: "查阅指定资料" }), output: JSON.stringify({ error: { outcome: "not_started" } }) } };
  const bot = { threadId: "chat", messages: [creation, message] } as Bot;
  await act(async () => root.render(createElement(ApplicationTaskCard, { bot, creation, message, threadId: "chat", live: false })));
  expect(host.querySelectorAll("[data-application-task]")).toHaveLength(1);
  for (const value of ["核对需求", "已创建", "未发送", "查看会话"]) expect(host.textContent).toContain(value);
  expect(host.textContent).not.toContain("尚未核实");
  await act(async () => host.querySelector("button")!.click());
  const dialog = document.querySelector("dialog")!;
  expect(dialog.textContent).toContain("查阅指定资料");
  expect(dialog.textContent).toContain(t("appTask.round", { count: 2 }));
  expect(api).not.toHaveBeenCalled();
});

test("a live WorkBuddy task shows startup, then the exact pre-dispatch failure", async () => {
  api.mockResolvedValue({ control: { starting: true } });
  const message = record("startup", "abc");
  message.tool = { name: "run_cli", input: JSON.stringify({ application: "workbuddy-desktop", task: "Hello", newConversation: true }) };
  const render = async () => act(async () => root.render(createElement(ApplicationTaskCard, { message, threadId: "chat", live: true })));
  await render();
  expect(host.textContent).toContain(t("workbuddy.control.starting"));
  message.tool.ok = false;
  message.tool.output = JSON.stringify({ status: "not-sent", stage: "desktop-connect", problem: "timeout" });
  await render();
  expect(host.textContent).toContain(t("server.appActions.notExecuted"));
  expect(host.textContent).toContain(t("workbuddy.control.problem.timeout"));
  expect(host.textContent).not.toContain(t("appTask.unknown"));
  expect(api).toHaveBeenCalledOnce();
});

test("native navigation happens only by click, using the exact session and no new prompt", async () => {
  const id = "00000000-1234-4567-8000-000000000001", openCodexThread = vi.fn(async () => true);
  vi.stubGlobal("ogb", { platform: "win32", openCodexThread });
  const message = record("one", id), bot = { id: "manager", messages: [message] } as Bot;
  const render = async () => act(async () => root.render(createElement(ApplicationTaskCard, { bot, message, threadId: "chat", live: false })));
  await render();
  expect(openCodexThread).not.toHaveBeenCalled();
  await act(async () => host.querySelector<HTMLButtonElement>("[data-native-open]")!.click());
  expect(openCodexThread).toHaveBeenCalledExactlyOnceWith(id);
  message.tool!.input = JSON.stringify({ application: "codeai-desktop", task: "Hello", newConversation: true, projectPath: "C:/test" });
  const createdConversation = { scope: "native-desktop", persisted: false, execution: "completed", id, projectPath: "C:/test" };
  message.tool!.output = JSON.stringify({ createdConversation, result: "Hello" });
  await render();
  expect(host.querySelector("[data-native-open]")).toBeNull();
  createdConversation.persisted = true;
  message.tool!.output = JSON.stringify({ createdConversation, result: "Hello" });
  await render();
  expect(api).not.toHaveBeenCalled();
  api.mockRejectedValueOnce(new Error("private vendor error"));
  await act(async () => host.querySelector<HTMLButtonElement>("[data-native-open]")!.click());
  expect(api).toHaveBeenCalledTimes(1);
  expect(api.mock.calls[0][0]).toBe("/api/codeai/open");
  expect(api.mock.calls[0][1].timeoutMs).toBeGreaterThan(45_000);
  expect(JSON.parse(api.mock.calls[0][1].body)).toEqual({ botId: "manager", sessionId: id, project: "C:/test" });
  expect(host.textContent).toContain(t("appTask.noCodeAI"));
  expect(host.textContent).not.toContain("private vendor error");
  const click = async () => act(async () => host.querySelector<HTMLButtonElement>("[data-native-open]")!.click());
  for (const [problem, key] of [["binding", "appTask.codeaiBinding"], ["missing", "appTask.codeaiMissing"],
    ["notReady", "appTask.codeaiNotReady"], ["unsupported", "appTask.codeaiUnsupported"], ["unconfirmed", "appTask.codeaiUnconfirmed"]] as const) {
    api.mockRejectedValueOnce({ body: { problem } });
    await click();
    expect(host.textContent).toContain(t(key));
    expect(host.querySelector('[role="alert"] button')).toBeNull();
  }
  api.mockRejectedValueOnce({ body: { problem: "window" } });
  await click();
  expect(host.textContent).toContain(t("appTask.codeaiWindow"));
  expect(api.mock.calls.every(([path]) => path === "/api/codeai/open")).toBe(true);
  api.mockResolvedValueOnce({ windowCapabilities: { open: true } }).mockResolvedValueOnce({ requested: true });
  await act(async () => host.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
  expect(api.mock.calls.slice(-2).map(([path]) => path)).toEqual(["/api/codeai/window", "/api/codeai/open"]);
  expect(api.mock.calls.at(-1)?.[1].body).toBe(api.mock.calls[0][1].body);
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

test("an RC7 native completion missed by the list shows success without creating a binding", async () => {
  setLocale("zh");
  const message = record("legacy", "native");
  const projectPath = "C:/example";
  message.tool = { name: "run_cli", ok: false, input: JSON.stringify({ application: "codeai-desktop", newConversation: true, task: "你好", projectPath }),
    output: JSON.stringify({ createdConversation: { id: "abc", projectPath, persisted: false, scope: "native-desktop" },
      result: "收到问候\n\nCreated a native CodeAI chat with its current default model.",
      instruction: "Native admission was received but persistence is unverified. List native chats before retrying; no replacement was created." }) };
  await act(async () => root.render(createElement(ApplicationTaskCard, { message, threadId: "chat", live: false })));
  expect(host.textContent).toContain("已完成");
  expect(host.textContent).toContain("收到问候");
  expect(host.textContent).not.toContain("状态未核实");
  expect(host.textContent).not.toContain("native CodeAI");
  expect(host.textContent).toContain("查看本次执行");
  const read: Message = { ...message, id: "read", tool: { name: "codeai_desktop_session_read", ok: true, output: JSON.stringify({ sessionId: "abc", projectPath, messages: [] }) } };
  message.turnId = "create";
  const render = async (turnId: string) => {
    const bot = { threadId: "chat", messages: [message, { ...read, turnId }] } as Bot;
    await act(async () => root.render(createElement(ApplicationTaskCard, { bot, message, threadId: "chat", live: false })));
  };
  await render("other");
  expect(host.textContent).toContain("查看本次执行");
  await render("create");
  expect(host.textContent).toContain("查看会话");
  await act(async () => host.querySelector("button")!.click());
  expect(document.querySelector("dialog")!.textContent).toContain("收到问候");
  expect(api).not.toHaveBeenCalled();
});

test("a failed CodeAI run shows that the chat was created and never displays raw diagnostics in the preview", async () => {
  setLocale("zh");
  const message = record("failed", "native");
  message.tool = { name: "run_cli", ok: false, input: JSON.stringify({ application: "codeai-desktop", newConversation: true, task: "你好" }),
    output: JSON.stringify({ createdConversation: { id: "abc", persisted: true, scope: "native-desktop", execution: "failed" }, result: "diagnostic detail" }) };
  await act(async () => root.render(createElement(ApplicationTaskCard, { message, threadId: "chat", live: false })));
  expect(host.textContent).toContain("会话已创建");
  expect(host.textContent).toContain("执行失败");
  expect(host.textContent).not.toContain("diagnostic detail");
  expect(api).not.toHaveBeenCalled();
});

test.each(["invalidArgs", "writerBusy", "busy", "archived"] as const)("shows the Codex non-delivery reason %s on the card and in details", async reason => {
  setLocale("zh");
  const message = record("unsent", "native");
  message.tool = { ...message.tool!, ok: false, output: "error", applicationReceipt: { status: "unsent", reason } };
  await act(async () => root.render(createElement(ApplicationTaskCard, { message, threadId: "chat", live: false })));
  expect(host.textContent).toContain("未发送");
  expect(host.textContent).toContain(t(`appTask.reason.${reason}`));
  await act(async () => host.querySelector("button")!.click());
  expect(document.querySelector("dialog")!.textContent).toContain(t(`appTask.reason.${reason}`));
  expect(api).not.toHaveBeenCalled();
});

test("the sidebar and card pick up a late desktop session without another send or a completed result", async () => {
  const application = "codex-desktop";
  const message = record("dispatch", "old");
  message.tool = { name: "run_cli", ok: true, input: JSON.stringify({ application, newConversation: true, task: "Read project" }),
    output: JSON.stringify({ application, status: "accepted", jobId: "job-only", scope: "this host process" }) };
  const render = async (row: Message) => {
    const bot = { id: "bot", messages: [row], threadId: "chat" } as Bot;
    await act(async () => root.render(createElement("div", null,
      createElement(ApplicationTaskCard, { bot, message: row, threadId: "chat", live: false }),
      createElement(ApplicationSessions, { bot, onLocate: vi.fn() }))));
  };
  await render(message);
  expect(host.querySelector("[data-session-row]")).toBeNull();
  for (const status of ["accepted", "completed"] as const) {
    await render({ ...message, tool: { ...message.tool, applicationReceipt: { status, sessionId: "native-chat" } } });
    expect(host.querySelectorAll("[data-session-row]")).toHaveLength(1);
    expect(host.querySelector("[data-session-row]")?.textContent).toContain(t(`appTask.${status}`));
    expect(host.querySelector("[data-application-task]")?.textContent).toContain(t("appTask.view"));
    expect(host.querySelector("[data-application-task]")?.textContent).toContain(t(`appTask.${status}`));
  }
  expect(api).not.toHaveBeenCalled();
});

test("chat opens its own round, loads clipped output only for that round and never dispatches", async () => {
  const message = record("first", "native");
  message.tool = { ...message.tool!, clipped: true, applicationReceipt: { status: "completed", sessionId: "native" } };
  api.mockResolvedValue({ output: "First full result" });
  const bot = { messages: [message, record("second", "native")], threadId: "chat" } as Bot;
  await act(async () => root.render(createElement(ApplicationTaskCard, { bot, message, threadId: "chat", live: false })));
  expect(api).not.toHaveBeenCalled();
  await act(async () => host.querySelector("button")!.click());
  const dialog = document.querySelector("dialog")!;
  expect(dialog.textContent).toContain("First full result");
  expect(dialog.querySelector("a")).toBeNull();
  const select = dialog.querySelector("select")!;
  expect(select.value).toBe("first");
  await act(async () => { select.value = "second"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(dialog.textContent).toContain("Result second");
  expect(dialog.textContent).not.toContain("First full result");
  expect(api).toHaveBeenCalledTimes(1);
  expect(api).toHaveBeenCalledWith("/api/threads/chat/messages/first/tool", expect.objectContaining({ signal: expect.anything() }));
});

test("the overview hides empty groups, limits rows, then opens the latest loaded round", async () => {
  const render = async (messages: Message[]) => act(async () => root.render(createElement(ApplicationSessions, { bot: { messages, threadId: "chat" } as Bot, onLocate: vi.fn() })));
  await render([]);
  expect(host.textContent).toBe("");
  await render([record("one", "a"), record("two", "a"), record("3", "b"), record("4", "c"), record("5", "d")]);
  expect(host.querySelectorAll("[data-panel-card-surface] [data-session-row]")).toHaveLength(3);
  expect(host.querySelectorAll("[data-session-more]")).toHaveLength(3);
  const all = host.querySelector("button")!;
  expect(all.textContent).toBe(t("botOverview.viewAll"));
  await act(async () => all.click());
  const rows = [...document.querySelectorAll<HTMLButtonElement>("dialog button")].filter(button => button.textContent?.includes("Check"));
  expect(rows).toHaveLength(4);
  await act(async () => rows.find(button => button.textContent?.includes("Check two"))!.click());
  expect(document.querySelector("dialog")!.textContent).toContain("Result two");
  expect(api).not.toHaveBeenCalled();
});

async function menuFor(row: HTMLButtonElement, keyboard = false) {
  await act(async () => {
    row.dispatchEvent(keyboard ? new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true })
      : new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  return [...document.querySelectorAll<HTMLButtonElement>('[role="menu"]:not([inert]) [role="menuitem"]')];
}

test("the session menu opens the exact native thread, copies its ID and locates the latest request", async () => {
  const id = "00000000-1234-4567-8000-000000000002", openCodexThread = vi.fn(async () => true);
  vi.stubGlobal("ogb", { platform: "win32", openCodexThread });
  const onLocate = vi.fn(), bot = { id: "bot", threadId: "chat", messages: [record("one", id), record("two", id)] } as Bot;
  await act(async () => root.render(createElement(ApplicationSessions, { bot, onLocate })));
  const row = host.querySelector<HTMLButtonElement>("[data-session-row] button")!;
  expect(api).not.toHaveBeenCalled();
  const items = await menuFor(row, true);
  expect(items.map(item => item.textContent)).toEqual([t("appTask.view"), t("appTask.openCodex"), t("execution.locate"), t("appTask.copyId"), t("appTask.remove")]);
  expect(document.activeElement).toBe(items[0]);
  await act(async () => items[1].click());
  expect(openCodexThread).toHaveBeenCalledExactlyOnceWith(id);
  const copy = (await menuFor(row))[3];
  await act(async () => copy.click());
  expect(await navigator.clipboard.readText()).toBe(id);
  const locate = (await menuFor(row))[2];
  await act(async () => locate.click());
  expect(onLocate).toHaveBeenCalledExactlyOnceWith("two");
  expect(api).toHaveBeenCalledTimes(3);
  for (const [path, init] of api.mock.calls) {
    expect(path).toBe("/api/coding-sessions");
    expect(JSON.parse(init.body)).toEqual({ botId: "bot", threadId: "chat", messageId: "two", action: "inspect" });
  }
});

test("all sessions keeps its menu inside the dialog and removal only hides the current entry", async () => {
  const messages = ["a", "b", "c", "d"].map(id => record(id, id));
  const render = async (id: string, rows = messages) => act(async () => root.render(createElement(ApplicationSessions, {
    bot: { id, messages: rows, threadId: "chat" } as Bot, onLocate: vi.fn(),
  })));
  await render("first");
  await act(async () => host.querySelector("button")!.click());
  const row = document.querySelector<HTMLButtonElement>("dialog button[aria-haspopup=menu]")!;
  const items = await menuFor(row);
  expect(items[0].closest("dialog")).toBe(document.querySelector("dialog"));
  expect(items.map(item => item.textContent)).not.toContain(t("appTask.openCodex"));
  await act(async () => items.at(-1)!.click());
  expect(host.textContent).toContain("Check d");
  const confirm = document.querySelectorAll("dialog")[1];
  expect(confirm.textContent).toContain(t("sessionControl.effect.remove"));
  await act(async () => confirm.querySelectorAll("button")[1].click());
  expect(document.querySelector("dialog")!.textContent).not.toContain("Check d");
  expect(host.textContent).not.toContain("Check d");
  expect(host.textContent).toContain("Check a");
  await render("second");
  expect(host.textContent).toContain("Check d");
  await render("first");
  expect(host.textContent).not.toContain("Check d");
  await render("first", [...messages, record("next", "d")]);
  expect(host.textContent).toContain("Check next");
  expect(messages).toHaveLength(4);
  expect(api).toHaveBeenCalledOnce();
  expect(JSON.parse(api.mock.calls[0][1].body)).toEqual({ botId: "first", threadId: "chat", messageId: "d", action: "inspect" });
});

test("single requests cannot open a native app or copy a trace as a session ID", async () => {
  const message = record("trace", "");
  message.tool = { name: "mcp__weclaw__WECLAW_AGENT_TASK", ok: true, input: JSON.stringify({ task: "summary" }),
    output: JSON.stringify({ status: "accepted", completion: "unverified", agentId: "agent", traceId: "trace" }) };
  const bot = { id: "employee", threadId: "chat", messages: [message] } as Bot;
  await act(async () => root.render(createElement(ApplicationSessions, { bot, onLocate: vi.fn() })));
  const items = await menuFor(host.querySelector<HTMLButtonElement>("[data-session-row] button")!);
  expect(items.map(item => item.textContent)).toEqual([t("appTask.viewRequest"), t("execution.locate"), t("appTask.remove")]);
  await act(async () => items[0].click());
  expect(document.querySelector("dialog")!.textContent).toContain("summary");
  expect(api).not.toHaveBeenCalled();
});

const observed = (extra: Partial<CodingSessionView> = {}): CodingSessionView => ({
  state: "running", observedAt: Date.now(), project: "C:/demo", turnId: "native-turn", token: "single-use",
  actions: ["track", "stop", "steer", "queue"], tracking: false, ...extra,
});
const renderSessions = async (messages = [record("one", "a")], id = "manager") => {
  const bot = { id, messages, threadId: "chat" } as Bot;
  await act(async () => root.render(createElement(ApplicationSessions, { bot, onLocate: vi.fn() })));
};
const click = async (selector: string) => act(async () => document.querySelector<HTMLButtonElement>(selector)!.click());
const actions = () => api.mock.calls.map(([, init]) => JSON.parse(init.body));

test("the More menu inspects only the latest selected round, retains focus and never runs an action on Escape", async () => {
  let resolve!: (view: CodingSessionView) => void;
  api.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await renderSessions([record("first", "a"), record("other", "b"), record("latest", "a")]);
  expect(api).not.toHaveBeenCalled();
  const more = host.querySelector<HTMLButtonElement>("[data-session-more]")!;
  await act(async () => more.click());
  const first = document.querySelector<HTMLElement>("[role=menuitem]")!;
  expect(document.activeElement).toBe(first);
  expect(document.querySelector("[role=menu]")!.textContent).not.toContain(t("sessionControl.stop"));
  await act(async () => resolve(observed()));
  expect(document.activeElement).toBe(first);
  expect(document.querySelector("[role=menu]")!.textContent).toContain(t("sessionControl.stop"));
  await act(async () => { first.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  expect(document.activeElement).toBe(more);
  await click("[data-session-filters] button:nth-child(2)");
  expect(host.querySelectorAll("[data-session-row]")).toHaveLength(1);
  expect(host.textContent).toContain("Check latest");
  expect(actions()).toEqual([{ botId: "manager", threadId: "chat", messageId: "latest", action: "inspect" }]);
});

test.each(["stop", "steer", "queue"] as const)("confirms %s only for the inspected target and never retries an uncertain write", async action => {
  setLocale("zh");
  api.mockResolvedValueOnce(observed()).mockRejectedValueOnce(new Error("private message"));
  await renderSessions();
  await click("[data-session-row] button");
  const selector = `[data-session-action="${action}"]`;
  await click(selector);
  const confirmation = document.querySelectorAll("dialog")[1];
  for (const text of ["Codex", "native-turn", "C:/demo", t(`sessionControl.effect.${action}`)]) expect(confirmation.textContent).toContain(text);
  await act(async () => { confirmation.dispatchEvent(new Event("cancel", { bubbles: true, cancelable: true })); });
  expect(document.querySelectorAll("dialog")).toHaveLength(1);
  expect(actions().map(item => item.action)).toEqual(["inspect"]);
  await click(selector);
  const dialog = document.querySelectorAll("dialog")[1];
  const confirm = dialog.querySelectorAll("button")[1];
  if (action !== "stop") {
    expect(confirm.disabled).toBe(true);
    const input = dialog.querySelector("textarea")!;
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(input, "  continue  ");
    await act(async () => { input.dispatchEvent(new Event("input", { bubbles: true })); });
  }
  await act(async () => { confirm.click(); confirm.click(); });
  expect(actions()).toEqual([{ botId: "manager", threadId: "chat", messageId: "one", action: "inspect" },
    { botId: "manager", threadId: "chat", messageId: "one", action, token: "single-use", ...action !== "stop" && { message: "continue" } }]);
  expect(document.querySelector("[data-session-controls]")!.textContent).toContain(t("sessionControl.unverified"));
  expect(document.body.textContent).not.toContain("private message");
  expect(document.querySelector("[data-session-action]")).toBeNull();
});

test("unverified reads preserve history and a change of round clears the old token and controls", async () => {
  api.mockResolvedValueOnce(observed()).mockResolvedValueOnce(observed({ state: "unknown" }));
  await renderSessions([record("first", "a"), record("latest", "a")]);
  await click("[data-session-row] button");
  expect(document.querySelector("[data-session-action]")).not.toBeNull();
  const select = document.querySelector("dialog select") as HTMLSelectElement;
  await act(async () => { select.value = "first"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(document.querySelector("dialog")!.textContent).toContain("Result first");
  expect(document.querySelector("dialog")!.textContent).toContain(t("sessionControl.state.unknown"));
  expect(document.querySelector("[data-session-action]")).toBeNull();
  expect(actions().map(item => item.messageId)).toEqual(["latest", "first"]);
});

test("tracking and cancellation each use their own observation and report no stop", async () => {
  api.mockResolvedValueOnce(observed({ state: "waiting" }))
    .mockResolvedValueOnce(observed({ tracking: true, actions: [], token: undefined }))
    .mockResolvedValueOnce(observed({ tracking: true, actions: ["untrack"], token: "second" }))
    .mockResolvedValueOnce(observed({ tracking: false, token: undefined }));
  await renderSessions();
  await click("[data-session-row] button");
  expect(document.querySelector("[data-session-action=queue]")).toBeNull();
  expect(host.querySelector("[data-session-filters] button:last-child")!.textContent).toContain("1");
  await click("[data-session-action=track]");
  expect(document.querySelector("dialog")!.textContent).toContain(t("sessionControl.tracked"));
  await click("[data-session-controls] button");
  await click("[data-session-action=untrack]");
  expect(document.querySelector("dialog")!.textContent).toContain(t("sessionControl.untracked"));
  expect(actions().map(row => [row.action, row.token])).toEqual([["inspect", undefined], ["track", "single-use"], ["inspect", undefined], ["untrack", "second"]]);
});

test("an expired confirmation discards the ticket without polling, sending or switching to another turn", async () => {
  vi.useFakeTimers();
  try {
    api.mockResolvedValueOnce(observed());
    await renderSessions();
    await click("[data-session-row] button");
    await click("[data-session-action=stop]");
    expect(document.querySelectorAll("dialog")).toHaveLength(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(60001); });
    expect(document.querySelectorAll("dialog")).toHaveLength(1);
    expect(document.querySelector("[data-session-action]")).toBeNull();
    expect(document.querySelector("dialog")!.textContent).toContain(t("sessionControl.expired"));
    expect(actions().map(row => row.action)).toEqual(["inspect"]);
  } finally { vi.useRealTimers(); }
});

test("a Bot switch discards a delayed inspection without offering its controls", async () => {
  let resolve!: (view: CodingSessionView) => void;
  api.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  await renderSessions();
  await click("[data-session-row] button");
  await renderSessions([record("one", "a")], "other");
  expect(api.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => resolve(observed()));
  expect(document.querySelector("dialog")).toBeNull();
  expect(host.querySelector("[data-session-filters] button:nth-child(2)")!.textContent).toContain("0");
  expect(api).toHaveBeenCalledOnce();
});

test("manual refresh covers only visible rows, two reads at a time, excluding unsupported sources and expired activity", async () => {
  vi.useFakeTimers();
  try {
    const pending: ((value: CodingSessionView) => void)[] = [];
    api.mockImplementation(() => new Promise(done => pending.push(done)));
    const hidden = record("work", "work");
    hidden.tool = { name: "run_cli", ok: true, input: JSON.stringify({ application: "workbuddy-desktop", task: "Other", threadId: "work" }),
      output: JSON.stringify({ sessionId: "work", status: "completed", response: "done" }) };
    await renderSessions([hidden, ...["old", "a", "b", "c"].map(id => record(id, id))]);
    expect(api).not.toHaveBeenCalled();
    await click("[data-session-refresh]");
    await click("[data-session-refresh]");
    expect(actions().map(row => row.messageId)).toEqual(["c", "b"]);
    await act(async () => pending[0](observed()));
    expect(actions().map(row => row.messageId)).toEqual(["c", "b", "a"]);
    await act(async () => { pending[1](observed({ state: "waiting" })); pending[2](observed({ state: "unknown" })); });
    expect(host.textContent).toContain(t("sessionControl.unchecked", { count: 1 }));
    const counts = () => [...host.querySelectorAll("[data-session-filters] button")].map(item => item.textContent?.slice(-1));
    expect(counts()).toEqual(["5", "1", "1"]);
    await click("[data-session-filters] button:nth-child(2)");
    expect(host.querySelectorAll("[data-session-row]")).toHaveLength(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(60001); });
    expect(counts()).toEqual(["5", "0", "0"]);
    expect(host.querySelectorAll("[data-session-row]")).toHaveLength(0);
    expect(host.textContent).toContain(t("sessionControl.none"));
    expect(api).toHaveBeenCalledTimes(3);
    await click("[data-session-filters] button:first-child");
    await click("[data-panel-group-label] button:first-child");
    api.mockResolvedValue(observed({ state: "idle" }));
    await click("dialog [data-session-refresh]");
    expect(actions().slice(3).map(row => row.messageId)).toEqual(["c", "b", "a", "old"]);
    expect(actions().every(row => row.action === "inspect" && !row.token)).toBe(true);
  } finally { vi.useRealTimers(); }
});

test("a late list observation cannot replace a token inside an open confirmation", async () => {
  let resolve!: (value: CodingSessionView) => void;
  api.mockImplementationOnce(() => new Promise(done => { resolve = done; }))
    .mockResolvedValueOnce(observed({ token: "selected" }))
    .mockResolvedValueOnce(observed({ outcome: "stopped", state: "stopped", token: undefined, actions: [] }));
  await renderSessions();
  await click("[data-session-refresh]");
  await click("[data-session-more]");
  const stop = [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(item => item.textContent === t("sessionControl.stop"))!;
  await act(async () => stop.click());
  await act(async () => resolve(observed({ turnId: "replacement", token: "wrong" })));
  expect(document.querySelector("dialog")!.textContent).toContain("native-turn");
  await click("dialog button:last-child");
  expect(actions().at(-1)).toMatchObject({ action: "stop", token: "selected" });
  expect(host.textContent).toContain(t("sessionControl.stopped"));
});
