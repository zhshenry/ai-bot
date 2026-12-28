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
import { codexOverviewSnapshot } from "../../shared/codex-overview";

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

function mountChat(application: string, messages: Message[], context: Pick<import("vitest").TestContext, "onTestFinished">) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  context.onTestFinished(() => { flushSync(() => root.unmount()); host.remove(); });
  const bot: Bot = { id: "bot", name: "Pepper", threadId: "chat-" + application, title: "", description: "", color: "green",
    notifications: true, unread: false, busy: false, messages, activeLeafId: messages.at(-1)!.id, modelSelection: { instanceId: "test", model: "m" } };
  const dispatch = vi.fn();
  function draw(intelligentUi: boolean) {
    const state = { ...initialState, selectedId: bot.id, bots: [bot], connected: true,
      config: { features: { intelligentUi, showToolCalls: false } } as AppState["config"] };
    const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
    flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) })));
  }
  return { bot, host, dispatch, draw };
}

async function toggleReply(host: HTMLElement, draw: (enabled: boolean) => void) {
  draw(false);
  draw(true);
  const preview = () => host.querySelector<HTMLButtonElement>(".intelligent-reply button.local-action");
  await vi.waitFor(() => expect(preview()?.textContent).toBe("Preview 0"));
  preview()!.click();
  await vi.waitFor(() => expect(preview()?.textContent).toBe("Preview 1"));
  draw(false);
  expect(preview()).toBeNull();
}

test("keeps a read-only Codex snapshot outside hidden steps, task receipts and interactive replies", async context => {
  const session = { state: "running", title: "Compile", project: "C:/private/build", evidence: "original-runtime" };
  const tool = { name: "coding_threads", input: JSON.stringify({ action: "overview", application: "all" }), ok: true,
    output: JSON.stringify({ coverage: { complete: false }, sources: [
      { application: "codex-desktop", observedAt: "2026-12-28T12:30:00Z", complete: false,
        sessions: [{ ...session, children: [{ ...session, title: "Test", state: "waitingForApproval" }] }],
        unattachedChildren: [{ ...session, title: "Unlinked", evidence: "saved-history" }] },
      { application: "codex", observedAt: "2026-12-28T12:31:00Z", complete: true, sessions: [] },
    ] }) };
  const messages: Message[] = [
    { id: "start", role: "user", kind: "text", at: 1, text: "Check Codex" },
    { id: "read", parentId: "start", role: "bot", kind: "activity", at: 2, turnId: "one", tool: { name: "read", ok: true } },
    { id: "snapshot", parentId: "read", role: "bot", kind: "activity", at: 3, turnId: "one",
      tool: { ...tool, output: "{", clipped: true, codexOverview: codexOverviewSnapshot(tool) } },
    { id: "summary", parentId: "snapshot", role: "bot", kind: "text", at: 4, turnId: "one", text: "Plain summary", blocks: [
      { kind: "markdown", text: "Interactive summary" }, { kind: "interactive", blockId: "preview", title: "Preview", program },
    ] },
  ];
  const { host, draw } = mountChat("codex", messages, context);
  await toggleReply(host, enabled => {
    draw(enabled);
    expect(host.querySelectorAll("[data-codex-overview]")).toHaveLength(1);
    const card = host.querySelector("[data-codex-overview]")!;
    expect(card.querySelectorAll("time")).toHaveLength(2);
    expect(card.querySelector("details")?.textContent).toContain("Test");
    expect(card.textContent).toContain(t("codexOverview.partial"));
    expect(card.textContent).toContain(t("codexOverview.unknown"));
    expect(card.textContent).toContain("Compile");
    expect(card.textContent).toContain("Unlinked");
    expect(card.textContent).not.toContain("private");
    expect(card.querySelector("button, a, input")).toBeNull();
    expect(host.querySelector("[data-application-task]")).toBeNull();
    expect(host.textContent).toContain(enabled ? "Interactive summary" : "Plain summary");
  });
});

test.for(sources)("%s keeps its task and pending approval separate from interactive replies", async (application, context) => {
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
  const { bot, host, dispatch, draw } = mountChat(application, messages, context);
  await toggleReply(host, intelligentUi => {
    draw(intelligentUi);
    expect(host.querySelectorAll("[data-application-task]")).toHaveLength(1);
    const card = host.querySelector(`[data-application-task="${application}"]`);
    expect(card?.textContent).toContain(response);
    expect(card?.textContent).toContain(t("appTask.completed"));
    expect(host.querySelectorAll('[data-tool-approval="pending"]')).toHaveLength(1);
    expect(host.querySelector(`[data-request-id="read-${application}"] [data-tool-source="connector"]`)).not.toBeNull();
    expect(host.textContent).toContain(intelligentUi ? "Interactive summary" : "Plain summary");
    expect(host.textContent).not.toContain(intelligentUi ? "Plain summary" : "Interactive summary");
  });
  expect(dispatch.mock.calls.some(([action]) => action.type === "decideRequest")).toBe(false);
  const allow = [...host.querySelectorAll<HTMLButtonElement>("[data-tool-approval-actions] button")].find(b => b.textContent === "Allow once");
  flushSync(() => allow!.click());
  expect(dispatch.mock.calls.filter(([action]) => action.type === "decideRequest")).toEqual([
    [expect.objectContaining({ requestId: "read-" + application, threadId: bot.threadId, behavior: "allow", always: undefined })],
  ]);
});

const officeFixtures = [
  ["weclaw", "mcp__weclaw__WECLAW_SESSION_SEND"], ["tmeet", "mcp__tmeet__TMEET_WRITE"],
  ["welink", "mcp__welink__WELINK_MAIL_SEND_MESSAGE"], ["email", "mcp__email__EMAIL_SEND_MESSAGE"],
  ["gmail", "mcp__gmail__send_email"], ["github", "mcp__github__create_issue"], ["feishu", "feishu_send"],
  ["amap-ride", "mcp__amap-ride__confirm_order"], ["didi", "mcp__didi__taxi_create_order"],
  ["mcd", "mcp__mcd__create_order"], ["luckin", "mcp__luckin__create_order"],
  ["amap", undefined], ["codehub", undefined], ["qq", undefined], ["weixin", undefined],
] as const;

test.for(officeFixtures)("%s preserves receipts and authority across Smart UI toggles", async ([id, tool], context) => {
  const messages: Message[] = [{ id: "start", role: "user", kind: "text", at: 1, text: "Check status" }];
  function event(name: string, args: object, output: object) {
    const n = messages.length;
    messages.push({ id: "check-" + n, role: "bot", parentId: messages.at(-1)!.id, kind: "activity", at: n + 1,
      turnId: "turn-" + n, tool: { name, input: JSON.stringify(args), output: JSON.stringify(output), ok: true } });
  }
  const sessionId = "ses_fixture1", traceId = "fixture-trace", agentId = "fixture-agent";
  if (id === "weclaw") {
    event(tool, { sessionId, text: "Check status" }, { sessionId, requestedSessionId: sessionId, agentId, traceId,
      status: "accepted", completion: "unverified", targetVerification: "server-session-receipt" });
    event("mcp__weclaw__WECLAW_TASK_STATUS", { sessionId, traceId }, {
      source: "live", correlation: "exact-trace", completion: "verified", status: "completed",
      session: { id: sessionId }, observed: { agentId, sessionId, traceId, status: "completed" },
    });
  }
  if (id === "amap") event("mcp__amap__maps_weather", { city: "Test" }, { weather: "Sunny" });
  const summary = "Summary for " + id;
  messages.push({ id: "summary", parentId: messages.at(-1)!.id, role: "bot", kind: "text", at: 5, text: summary, blocks: [
    { kind: "markdown", text: summary }, { kind: "interactive", blockId: "preview", title: "Preview", program },
  ] });
  if (tool) messages.push({ id: "user-1", parentId: "summary", role: "user", kind: "text", at: 6, text: "Review next action" },
    toolApproval("pending-" + id, { title: tool, tool, approvalScope: undefined, answered: undefined,
      subtitle: JSON.stringify({ target: "synthetic-" + id }) }, { parentId: "user-1", at: 7 }));
  const { host, dispatch, draw } = mountChat(id, messages, context);
  await toggleReply(host, intelligentUi => {
    draw(intelligentUi);
    expect(host.textContent).toContain(summary);
    expect(host.querySelectorAll("[data-application-task]")).toHaveLength(id === "weclaw" ? 1 : 0);
    if (id === "weclaw") expect(host.querySelector("[data-application-task]")?.textContent).toContain(t("appTask.completed"));
    expect(host.querySelectorAll('[data-tool-approval="pending"]')).toHaveLength(tool ? 1 : 0);
    if (tool) expect(host.querySelector('[data-request-id="pending-' + id + '"]')?.textContent).toContain("synthetic-" + id);
  });
  expect(dispatch.mock.calls.some(([action]) => action.type === "decideRequest")).toBe(false);
});
