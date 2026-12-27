// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import { BotEditorStore, initialState, type AppState, type Bot, type Message } from "@/state/store";
import { toolApproval } from "@/testing/tool-approvals";
import guest from "@/intelligent-ui/guest.txt?raw";
import { evaluate, type Task } from "@/intelligent-ui/runtime";
import { DESKTOP_APPS } from "../../shared/desktop-apps";
import type { PublicConnectorId } from "../../shared/connector-packages";
import { ChatView } from "./ChatView";

vi.mock("./DesktopCapabilities", async (original) => ({
  ...await original<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" }, localComputer: { available: false } }, ready: true }),
}));
vi.mock("./ModelPicker", () => ({ ModelPicker: () => null }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));

const sources = [
  "claude", "codex", "grok", "pi", "deepseek", "hermes", "trae-cn", "qoder-cn", "workbuddy-code",
  "claude-desktop", "codex-desktop", "cursor-desktop", "deepseek-desktop", "codeai-desktop",
  "officeace-desktop", "workbuddy-desktop", "trae-cn-desktop", "qoder-cn-desktop",
] satisfies PublicConnectorId[];
const program = { version: 1 as const, slots: 1, source: `({__h, Button, useState}) => () => {
  const [n, setN] = useState(0);
  return __h(Button, {onClick: () => setN(n + 1)}, "Preview " + n);
}` };

beforeEach(() => {
  setLocale("en");
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  vi.stubGlobal("Worker", class {
    onmessage?: (event: { data: { output: unknown } }) => void;
    async postMessage(task: Task) { this.onmessage?.({ data: { output: await evaluate(guest, task) } }); }
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

test.for(sources)("%s keeps its task and pending approval separate from interactive replies", async (application, context) => {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  context.onTestFinished(() => { flushSync(() => root.unmount()); host.remove(); });
  const threadId = "original-session", response = "Result from " + application;
  const output = DESKTOP_APPS.some(app => app.id === application) && application !== "codeai-desktop"
    ? JSON.stringify({ sessionId: threadId, status: "completed", response }) : response;
  const messages: Message[] = [
    { id: "start", role: "user", kind: "text", at: 1, text: "Check the project" },
    { id: "job", parentId: "start", role: "bot", kind: "activity", at: 2,
      tool: { name: "run_cli", input: JSON.stringify({ application, threadId, task: "Check the project" }), ok: true, output } },
    { id: "summary", parentId: "job", role: "bot", kind: "text", at: 3, text: "Plain summary", blocks: [
      { kind: "markdown", text: "Interactive summary" }, { kind: "interactive", blockId: "preview", title: "Preview", program },
    ] },
    { id: "user-1", parentId: "summary", role: "user", kind: "text", at: 4, text: "Read the original session" },
    toolApproval("read-" + application, { title: "Read session", tool: "coding_threads", approvalScope: undefined,
      answered: undefined, subtitle: JSON.stringify({ action: "read", application, threadId }) }, { parentId: "user-1", at: 5 }),
  ];
  const bot: Bot = { id: "bot", name: "Pepper", threadId: "chat-" + application, title: "", description: "", color: "green",
    notifications: true, unread: false, busy: false, messages, activeLeafId: messages.at(-1)!.id, modelSelection: { instanceId: "test", model: "m" } };
  const dispatch = vi.fn();
  function draw(intelligentUi: boolean) {
    const state = { ...initialState, selectedId: bot.id, bots: [bot], connected: true,
      config: { features: { intelligentUi, showToolCalls: false } } as AppState["config"] };
    const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
    flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) })));
    expect(host.querySelectorAll("[data-application-task]")).toHaveLength(1);
    const card = host.querySelector(`[data-application-task="${application}"]`);
    expect(card?.textContent).toContain(response);
    expect(card?.textContent).toContain(t("appTask.completed"));
    expect(host.querySelectorAll('[data-tool-approval="pending"]')).toHaveLength(1);
    expect(host.querySelector(`[data-request-id="read-${application}"] [data-tool-source="connector"]`)).not.toBeNull();
    expect(host.textContent).toContain(intelligentUi ? "Interactive summary" : "Plain summary");
    expect(host.textContent).not.toContain(intelligentUi ? "Plain summary" : "Interactive summary");
  }
  draw(false);
  draw(true);
  const preview = () => host.querySelector<HTMLButtonElement>(".intelligent-reply button.local-action");
  await vi.waitFor(() => expect(preview()?.textContent).toBe("Preview 0"));
  preview()!.click();
  await vi.waitFor(() => expect(preview()?.textContent).toBe("Preview 1"));
  draw(false);
  expect(preview()).toBeNull();
  expect(dispatch.mock.calls.some(([action]) => action.type === "decideRequest")).toBe(false);
  const allow = [...host.querySelectorAll<HTMLButtonElement>("[data-tool-approval-actions] button")].find(b => b.textContent === "Allow once");
  flushSync(() => allow!.click());
  expect(dispatch.mock.calls.filter(([action]) => action.type === "decideRequest")).toEqual([
    [expect.objectContaining({ requestId: "read-" + application, threadId: bot.threadId, behavior: "allow", always: undefined })],
  ]);
});
