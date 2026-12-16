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
  const render = async (messages: Message[]) => act(async () => root.render(createElement(ApplicationSessions, { bot: { messages, threadId: "chat" } as Bot })));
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
