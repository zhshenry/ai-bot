import { beforeEach, expect, it, vi } from "vitest";
import { api } from "./api";
import { initialState, reducer, type AppState, type Bot } from "./store";
import { inboxUnreadThreads, markInboxThreadRead, type InboxThread } from "./inbox-thread-read";

vi.mock("./api", async (original) => ({ ...await original<typeof import("./api")>(), api: vi.fn() }));

const target: InboxThread = { kind: "bot", ownerId: "helper", threadId: "old", title: "Old", name: "Helper", updatedAt: 2 };
const version = { messageId: "result", updatedAt: 2, contentHash: "original" };
const fixture = (): AppState => ({ ...initialState, selectedId: "helper", bots: [{ id: "helper", name: "Helper", threadId: "main", mainThreadId: "main", messages: [], unread: true,
  tasks: [{ threadId: "main", title: "Main", createdAt: 1 }, { threadId: "old", title: "Old", createdAt: 1, updatedAt: 2, unread: true, activity: "waiting-on-you", openAsks: 1, heldUnread: "result" }] } as unknown as Bot] });

beforeEach(() => vi.mocked(api).mockReset());

it("reads the selected snapshot through the original owner and thread, with no send or switch", async () => {
  const dispatch = vi.fn();
  vi.mocked(api).mockResolvedValue({ readVersion: version });
  await markInboxThreadRead(target, dispatch);
  expect(vi.mocked(api).mock.calls).toEqual([
    ["/api/threads/old/messages?limit=0&readVersion=1"],
    ["/api/bots/helper/read", { method: "POST", body: JSON.stringify({ threadId: "old", readVersion: version }) }],
  ]);
  expect(dispatch).toHaveBeenCalledExactlyOnceWith({ type: "inboxThreadRead", target, version });
});

it("keeps unread when a new update arrived after the person chose Mark as read", async () => {
  const dispatch = vi.fn();
  vi.mocked(api).mockResolvedValue({ readVersion: { ...version, updatedAt: 3 } });
  await expect(markInboxThreadRead(target, dispatch)).rejects.toMatchObject({ status: 409 });
  expect(api).toHaveBeenCalledTimes(1);
  expect(dispatch).not.toHaveBeenCalled();
});

it("acknowledges the version actually rendered, including a newer page, only after the write succeeds", async () => {
  const dispatch = vi.fn(), shown = { messageId: "new", updatedAt: 3, contentHash: "new" };
  vi.mocked(api).mockRejectedValueOnce(new Error("offline"));
  await expect(markInboxThreadRead(target, dispatch, shown)).rejects.toThrow("offline");
  expect(dispatch).not.toHaveBeenCalled();
  vi.mocked(api).mockResolvedValueOnce({});
  await markInboxThreadRead(target, dispatch, shown);
  expect(dispatch).toHaveBeenCalledWith({ type: "inboxThreadRead", target, version: shown });
});

it("updates both badges without changing selection, messages, waiting approvals or execution", () => {
  const state = fixture(), after = reducer(state, { type: "inboxThreadRead", target, version });
  expect(after.selectedId).toBe(state.selectedId);
  expect(after.bots[0]).toMatchObject({ threadId: "main", unread: false, tasks: [{ threadId: "main" }, { threadId: "old", unread: false, activity: "waiting-on-you", openAsks: 1, lastReadMessageId: "result" }] });
  expect(after.bots[0]!.messages).toBe(state.bots[0]!.messages);
  expect(after.bots[0]!.tasks![1]!.heldUnread).toBeUndefined();
  expect(inboxUnreadThreads(after)).toEqual([]);
});

it("keeps another unread task and never consumes a newer task through a late read receipt", () => {
  const state = fixture();
  state.bots[0]!.tasks!.push({ threadId: "other", title: "Other", createdAt: 1, updatedAt: 4, unread: true });
  expect(reducer(state, { type: "inboxThreadRead", target, version }).bots[0]!.unread).toBe(true);
  state.bots[0]!.tasks![1]!.updatedAt = 3;
  expect(reducer(state, { type: "inboxThreadRead", target, version }).bots[0]!.tasks![1]!.unread).toBe(true);
});

it("includes unread source conversations even when their inbox line has already been read, excluding retired scopes", () => {
  const state = fixture();
  state.bots[0]!.tasks!.push({ threadId: "archived", title: "Archived", createdAt: 1, unread: true, archivedAt: 2 },
    { threadId: "routine", title: "Routine", createdAt: 1, unread: true, routineRunId: "run" });
  expect(inboxUnreadThreads(state)).toEqual([target]);
});
