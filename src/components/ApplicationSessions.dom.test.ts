// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { setLocale, t } from "@/lib/i18n";
import type { Bot, Message } from "@/state/store";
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

test.each(["invalidArgs", "writerBusy", "busy"] as const)("shows the Codex non-delivery reason %s on the card and in details", async reason => {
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
  expect(host.querySelectorAll("[data-panel-card-surface] button")).toHaveLength(3);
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
  const row = host.querySelector("button")!;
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
  expect(api).not.toHaveBeenCalled();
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
  expect(api).not.toHaveBeenCalled();
});

test("single requests cannot open a native app or copy a trace as a session ID", async () => {
  const message = record("trace", "");
  message.tool = { name: "mcp__weclaw__WECLAW_AGENT_TASK", ok: true, input: JSON.stringify({ task: "summary" }),
    output: JSON.stringify({ status: "accepted", completion: "unverified", agentId: "agent", traceId: "trace" }) };
  const bot = { id: "employee", threadId: "chat", messages: [message] } as Bot;
  await act(async () => root.render(createElement(ApplicationSessions, { bot, onLocate: vi.fn() })));
  const items = await menuFor(host.querySelector("button")!);
  expect(items.map(item => item.textContent)).toEqual([t("appTask.viewRequest"), t("execution.locate"), t("appTask.remove")]);
  await act(async () => items[0].click());
  expect(document.querySelector("dialog")!.textContent).toContain("summary");
});
