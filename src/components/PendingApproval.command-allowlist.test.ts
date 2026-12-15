// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, Message } from "@/state/store";

const fixture = vi.hoisted(() => ({ admin: true as boolean | null, dispatch: vi.fn() }));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ dispatch: fixture.dispatch }),
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));

import { pendingApprovals, PendingApprovalActions, PendingApprovalPanel } from "./PendingApproval";

const commandAllowlist = { command: "git status --short", cwd: "/work/project", providerInstanceId: "claude" };
const bot = { id: "bot-1", name: "Scout" } as Bot;
function message(extra: Partial<NonNullable<Message["card"]>> = {}): Message {
  return {
    id: "approval-1", at: 1, role: "bot", kind: "options",
    card: { title: "Approval needed", subtitle: commandAllowlist.command, options: ["Allow", "Deny"],
      tool: "Bash", requestId: "request-1", allowSession: true, commandAllowlist, ...extra },
  };
}
let root: Root, host: HTMLDivElement;
function show(node: ReactNode) {
  flushSync(() => root.render(null));
  flushSync(() => root.render(node));
  return { html: host.innerHTML, buttons: [...host.querySelectorAll<HTMLButtonElement>("button")] };
}
const click = (button: HTMLButtonElement) => flushSync(() => button.click());
function view(extra: Partial<NonNullable<Message["card"]>> = {}) {
  const pending = pendingApprovals([message(extra)])[0]!;
  return show(createElement(PendingApprovalActions, { pending, bot, threadId: "thread-1", onCancelTurn: vi.fn() }));
}

beforeEach(() => { fixture.admin = true; fixture.dispatch.mockReset(); host = document.body.appendChild(document.createElement("div")); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

describe("remembering exact command approvals", () => {
  it("shows the complete command being remembered even when the provider summary was truncated", () => {
    const fullCommand = `git diff ${"path/to/another-file ".repeat(30)}-- final-file.txt`;
    const summary = fullCommand.slice(0, 200) + "…";
    const pending = pendingApprovals([message({ subtitle: summary, commandAllowlist: { ...commandAllowlist, command: fullCommand } })])[0]!;
    const html = renderToStaticMarkup(createElement(PendingApprovalPanel, { pending, count: 1, index: 0 }));
    expect(html).toContain(fullCommand);
    expect(html).toContain("-- final-file.txt");
    expect(html).not.toContain(summary);
  });

  it("keeps the provider summary when there is no exact command to remember", () => {
    const summary = "Review the proposed file changes.";
    const pending = pendingApprovals([message({ subtitle: summary, commandAllowlist: undefined })])[0]!;
    expect(renderToStaticMarkup(createElement(PendingApprovalPanel, { pending, count: 1, index: 0 }))).toContain(summary);
  });

  it("forwards eligibility supplied by the server without deriving a grant from the tool label", () => {
    expect(pendingApprovals([message()])[0]?.commandAllowlist).toEqual(commandAllowlist);
    expect(pendingApprovals([message({ commandAllowlist: undefined })])[0]?.commandAllowlist).toBeUndefined();
    expect(view({ commandAllowlist: undefined }).html).not.toContain("Always allow this command");
  });

  it("answers and remembers in one action without a separate preference update", () => {
    const result = view();
    expect(result.html).toContain("Always allow this command");
    expect(result.html).toContain("/work/project");
    expect(result.html).not.toContain("Allow for this session");
    click(result.buttons.find((button) => button.getAttribute("aria-label") === "Always allow this command")!);
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      type: "decideRequest", threadId: "thread-1", requestId: "request-1", behavior: "allow", rememberCommand: true,
      alwaysAllow: undefined, always: undefined,
    }));
  });

  it("keeps Allow once and Deny from saving a grant", () => {
    for (const [label, behavior] of [["Allow once", "allow"], ["Deny", "deny"]]) {
      fixture.dispatch.mockClear();
      click(view().buttons.find((button) => button.textContent === label)!);
      expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        behavior, rememberCommand: undefined, alwaysAllow: undefined, always: undefined,
      }));
    }
  });

  it.each([false, null])("keeps bot-wide grants unavailable without owner/admin authority (%s)", (admin) => {
    fixture.admin = admin;
    const result = view();
    expect(result.html).not.toContain("Always allow this command");
    expect(result.html).toContain("Allow for this session");
    expect(result.html).toContain("Allow once");
  });

  it("preserves session approval for requests without an exact command", () => {
    click(view({ commandAllowlist: undefined }).buttons.find((button) => button.getAttribute("aria-label") === "Allow for this session")!);
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      behavior: "allow", always: true, rememberCommand: undefined,
    }));
  });

  it("says Always allow only when the grant is saved, and names the session when it lasts no longer than that", () => {
    const quiet = (extra: Parameters<typeof view>[0]) => view(extra).buttons.find((button) => !["Allow once", "Deny", "Cancel turn"].includes(button.textContent ?? ""))!;
    const saved = quiet({ commandAllowlist: undefined, allowKey: "provider-tool:claude:linear:list_issues:0123456789abcdef" });
    expect(saved.textContent).toBe("Always allow");
    const command = quiet({});
    expect(command.textContent).toBe("Always allow");
    expect(command.getAttribute("aria-label")).toBe("Always allow this command");
    const session = view({ commandAllowlist: undefined });
    const button = quiet({ commandAllowlist: undefined });
    expect(button.textContent).toBe("Allow for this session");
    expect(button.getAttribute("aria-label")).toBe("Allow for this session");
    expect(session.html).not.toContain("Always allow");
    expect(session.html).toContain("until the session ends");
    click(button);
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ behavior: "allow", always: true, alwaysAllow: undefined, rememberCommand: undefined }));
  });

  it("keeps peer grants separate from provider command rules", () => {
    const result = view({ allowKey: "peer:teammate" });
    expect(result.html).not.toContain("Always allow this command");
    click(result.buttons.find((button) => button.textContent === "Always allow")!);
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      alwaysAllow: { botId: bot.id, key: "peer:teammate" }, always: undefined, rememberCommand: undefined,
    }));
  });

  it("never offers a routine card from before Triggers v2 for a decision at all", () => {
    const routine = message({ routineRequest: { version: 1, requestId: "request-1", botId: bot.id, threadId: "thread-1", createdAt: 1,
      operation: { action: "run_now", routineId: "routine-1", expectedUpdatedAt: 1 } } });
    expect(pendingApprovals([routine])).toEqual([]);
  });

  it("keeps Cancel turn beside the decisions and leaves only records in the disclosure", () => {
    const pending = pendingApprovals([message()])[0]!;
    const slot = (part: "primary" | "more") =>
      createElement(PendingApprovalActions, { pending, bot, threadId: "thread-1", onCancelTurn: vi.fn(), part });
    const { html } = show(createElement(PendingApprovalPanel, {
      pending, count: 1, index: 0, botName: "Scout", actions: slot("primary"), more: slot("more"),
    }));
    expect(html).toContain(">Deny</button>");
    expect(html).toContain(">Allow once</button>");
    expect(html).toContain('aria-label="Always allow this command"');
    expect(html).toContain(">Always allow</button>");
    expect(host.querySelector("[data-tool-approval-actions]")?.textContent).toContain("Cancel turn");
    click(host.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')!);
    expect(host.querySelector('[role="region"]')?.textContent).not.toContain("Cancel turn");
    expect(host.querySelector('[role="region"] [data-tool-approval-record]')).not.toBeNull();
  });

  it("keeps the answers flat and finger-sized: a quiet extra, a neutral Deny and the one primary, a ring only for keyboard focus", () => {
    const { buttons } = show(createElement(PendingApprovalActions, { pending: pendingApprovals([message()])[0]!, bot, threadId: "thread-1", onCancelTurn: vi.fn(), part: "primary" }));
    const classes = buttons.map((node) => node.className);
    expect(classes).toHaveLength(3);
    for (const name of classes) {
      expect(name).not.toMatch(/(^|\s)(border|shadow|ring-\d)/);
      expect(name).toContain("focus-visible:ring-2");
      expect(name).toContain("min-h-9");
      expect(name).toContain("pointer-coarse:min-h-11");
      expect(name).toContain("text-[14px] font-medium");
    }
    const [always, deny, allow] = classes;
    expect(always).toContain("text-ink-secondary");
    expect(always).not.toMatch(/(^|\s)bg-/);
    expect(deny).toContain("bg-ink/[0.07]");
    expect(deny).not.toContain("danger");
    expect(allow).toContain("ui-button-primary");
  });

  it("shows the command whole before the decision controls", () => {
    const pending = pendingApprovals([message()])[0]!;
    show(createElement(PendingApprovalPanel, { pending, count: 1, index: 0, botName: "Scout", actions: createElement(PendingApprovalActions, { pending, bot, threadId: "thread-1", onCancelTurn: vi.fn(), part: "primary" }) }));
    expect(host.textContent).toContain("Scout");
    const command = host.querySelector("pre")!;
    expect(command.textContent).toBe(commandAllowlist.command);
    expect(command.compareDocumentPosition(host.querySelector("fieldset")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("never offers always allow on code or a real send", () => {
    for (const tool of ["COMPOSIO_PROXY_EXECUTE", "SLACK_SEND_MESSAGE"]) {
      const result = view({ tool, commandAllowlist: undefined, allowSession: undefined, allowKey: undefined,
        heldCode: "approval.held.outbound", outboundRequest: { tool, app: "Slack", calls: [{ app: "Slack", label: "Send" }] } });
      expect(result.html).toContain("Allow once");
      expect(result.html).not.toContain("Always allow");
    }
  });
});
