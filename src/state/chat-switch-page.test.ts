// @vitest-environment happy-dom
import { createElement, type Dispatch } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initialState, StoreProvider, useStore, type Action, type AppState, type Bot } from "./store";

const profile: Bot = {
  id: "B", name: "B", threadId: "B-old", title: "", description: "", color: "green", unread: false, notifications: true,
  messages: [], modelSelection: { instanceId: "fake", model: "test" },
  tasks: [{ threadId: "B-old", title: "Existing", createdAt: 1 }, { threadId: "B-other", title: "Other", createdAt: 2 }],
};
class OfflineEvents {
  onopen = null;
  onerror = null;
  onmessage = null;
  close() {}
}

const original = { bots: initialState.bots, selectedId: initialState.selectedId };
let root: Root;
let host: HTMLDivElement;
let dispatch: Dispatch<Action>;
let requests: ReturnType<typeof vi.fn<typeof fetch>>;
let latest: AppState;
function Probe() {
  const store = useStore();
  dispatch = store.dispatch;
  latest = store.state;
  return null;
}

beforeEach(() => {
  Object.assign(initialState, { bots: [profile], selectedId: "B" });
  requests = vi.fn<typeof fetch>(() => new Promise(() => {}));
  vi.stubGlobal("fetch", requests);
  vi.stubGlobal("EventSource", OfflineEvents);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root.render(createElement(StoreProvider, null, createElement(Probe))));
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  Object.assign(initialState, original);
  vi.unstubAllGlobals();
});

it("asks for the newest 80 messages when switching to a bot's chat", async () => {
  flushSync(() => dispatch({ type: "switchTask", botId: "B", threadId: "B-other" }));
  await vi.waitFor(() => expect(requests).toHaveBeenCalledWith("/api/bots/B/tasks/B-other?messages=80", expect.objectContaining({ method: "POST" })));
});

it("still asks for the whole chat when a jump needs it", async () => {
  flushSync(() => dispatch({ type: "switchTask", botId: "B", threadId: "B-other", whole: true }));
  await vi.waitFor(() => expect(requests).toHaveBeenCalledWith("/api/bots/B/tasks/B-other", expect.objectContaining({ method: "POST" })));
});

it("returns a refused historical navigation to the server's continuous chat without sending a message", async () => {
  requests.mockImplementation((path) => {
    if (String(path).includes("/tasks/B-other")) return Promise.resolve(new Response(JSON.stringify({ error: "历史记录只读，请返回 Bot 的持续聊天。", threadId: "B-main" }), { status: 409 }));
    if (String(path).includes("/tasks/B-main")) return Promise.resolve(new Response(JSON.stringify({ bot: { ...profile, threadId: "B-main", mainThreadId: "B-main" } })));
    return new Promise(() => {});
  });
  flushSync(() => dispatch({ type: "switchTask", botId: "B", threadId: "B-other" }));
  await vi.waitFor(() => expect(latest.bots[0].threadId).toBe("B-main"));
  expect(latest.error).toBeNull();
  expect(latest.notice?.kind).toBe("note");
  expect(latest.bots[0].switchingTo).toBeUndefined();
  expect(requests.mock.calls.some(([path]) => String(path).includes("/messages"))).toBe(false);
});

it("does not follow a late historical redirect after another navigation", async () => {
  let refuse!: (value: Response) => void;
  requests.mockImplementation((path) => String(path).includes("/tasks/B-other") ? new Promise((resolve) => { refuse = resolve; }) : new Promise(() => {}));
  flushSync(() => dispatch({ type: "switchTask", botId: "B", threadId: "B-other" }));
  await vi.waitFor(() => expect(refuse).toBeDefined());
  flushSync(() => dispatch({ type: "select", id: "elsewhere" }));
  refuse(new Response(JSON.stringify({ error: "历史记录只读，请返回 Bot 的持续聊天。", threadId: "B-main" }), { status: 409 }));
  await vi.waitFor(() => expect(latest.bots[0].switchingTo).toBeUndefined());
  expect(latest.selectedId).toBe("elsewhere");
  expect(latest.error).toBeNull();
  expect(requests.mock.calls.some(([path]) => String(path).includes("/tasks/B-main"))).toBe(false);
});

it("clears the redirected navigation and reports a real failure without another retry", async () => {
  requests.mockImplementation((path) => {
    if (String(path).includes("/tasks/B-other")) return Promise.resolve(new Response(JSON.stringify({ error: "read only", threadId: "B-main" }), { status: 409 }));
    if (String(path).includes("/tasks/B-main")) return Promise.resolve(new Response(JSON.stringify({ error: "fixture unavailable" }), { status: 503 }));
    return new Promise(() => {});
  });
  flushSync(() => dispatch({ type: "switchTask", botId: "B", threadId: "B-other" }));
  await vi.waitFor(() => expect(latest.error).toBe("fixture unavailable"));
  expect(latest.bots[0].switchingTo).toBeUndefined();
  expect(requests.mock.calls.filter(([path]) => String(path).includes("/tasks/B-main"))).toHaveLength(1);
  expect(latest.notice).toBeNull();
});
