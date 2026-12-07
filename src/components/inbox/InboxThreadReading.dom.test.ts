// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "@/state/api";
import { initialState, StoreContext } from "@/state/store";
import { closeInbox } from "@/state/inbox";
import { InboxThreadReading } from "./InboxThreadReading";

vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("@/state/api", async (original) => ({ ...await original<typeof import("@/state/api")>(), api: vi.fn() }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const target = { kind: "bot" as const, ownerId: "helper", threadId: "old", title: "Problems to look at", name: "Helper", updatedAt: 2 };
const page = { messages: [{ id: "result", role: "bot", kind: "text", text: "The original answer", at: 2 },
  { id: "ask", role: "bot", kind: "options", at: 2, card: { title: "Original approval", subtitle: "Approve the original request", options: ["Allow", "Deny"], requestId: "request", tool: "Bash" } }],
  hasMore: true, readVersion: { messageId: "ask", updatedAt: 2, contentHash: "original" } };
const dispatch = vi.fn();
let root: Root;
const mount = () => act(async () => root.render(createElement(StoreContext.Provider, { value: { state: initialState, dispatch } as never }, createElement(InboxThreadReading, { target }))));
const click = (selector: string) => act(async () => document.querySelector<HTMLElement>(selector)!.click());

beforeEach(() => {
  dispatch.mockReset(); vi.mocked(api).mockReset();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  vi.mocked(api).mockImplementation(async (path) => path.includes("/messages?") ? structuredClone(page) : {});
});
afterEach(() => { act(() => root.unmount()); closeInbox(); document.body.innerHTML = ""; });

it("renders original words before acknowledging them, with no composer or approval actions", async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.endsWith("/read")) expect(document.querySelector('[data-inbox-history-message="result"]')?.textContent).toContain("The original answer");
    return path.includes("/messages?") ? page : {};
  });
  await mount();
  expect(document.querySelector('[data-inbox-thread-reading="old"]')?.textContent).toContain("Read-only history");
  expect(document.querySelector("textarea, [data-approval-action], [data-inbox-action=allow]")).toBeNull();
  expect(document.body.textContent).toContain("Original approval");
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "inboxThreadRead", target, version: page.readVersion });
  await click("[data-inbox-history-main]");
  expect(dispatch).toHaveBeenLastCalledWith({ type: "select", id: "helper" });
});

it("leaves unread after a failed load and can refresh without writing or switching", async () => {
  vi.mocked(api).mockRejectedValueOnce(new Error("History unavailable"));
  await mount();
  expect(document.querySelector("[role=alert]")?.textContent).toBe("History unavailable");
  expect(dispatch).not.toHaveBeenCalled();
  await click('[aria-label="Refresh history"]');
  expect(document.body.textContent).toContain("The original answer");
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "inboxThreadRead", target, version: page.readVersion });
});

it("keeps a rejected read visible locally and retries after refreshing the displayed snapshot", async () => {
  vi.mocked(api).mockImplementation(async (path) => {
    if (path.endsWith("/read")) throw new Error("Could not save the read state");
    return page;
  });
  await mount();
  expect(document.querySelector("[role=alert]")?.textContent).toContain("Could not save");
  expect(dispatch).not.toHaveBeenCalled();
  vi.mocked(api).mockImplementation(async (path) => path.includes("/messages?") ? structuredClone(page) : {});
  await click('[aria-label="Refresh history"]');
  expect(document.querySelector("[role=alert]")).toBeNull();
  expect(dispatch).toHaveBeenCalledTimes(1);
});

it("does not read content whose load finishes after the reader closes", async () => {
  let reply!: (value: unknown) => void;
  vi.mocked(api).mockImplementation(() => new Promise((resolve) => { reply = resolve; }));
  await mount();
  act(() => root.unmount());
  await act(async () => reply(page));
  expect(dispatch).not.toHaveBeenCalled();
  expect(api).toHaveBeenCalledTimes(1);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

it("loads older pages without acknowledging the conversation a second time", async () => {
  vi.mocked(api).mockImplementation(async (path) => path.includes("before=")
    ? { messages: [{ id: "earlier", role: "user", kind: "text", text: "Earlier question", at: 1 }], hasMore: false }
    : path.includes("/messages?") ? page : {});
  await mount();
  const older = [...document.querySelectorAll("button")].find((button) => button.textContent === "Load earlier messages")!;
  await act(async () => older.click());
  expect(document.body.textContent).toContain("Earlier question");
  expect(dispatch).toHaveBeenCalledTimes(1);
  expect(document.querySelector("[data-inbox-history-body]")?.textContent?.indexOf("Earlier question")).toBeLessThan(document.querySelector("[data-inbox-history-body]")!.textContent!.indexOf("The original answer"));
});
