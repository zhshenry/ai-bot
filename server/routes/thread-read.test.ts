import { rmSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { DATA_DIR } from "../config.ts";
import { closeMessageDb } from "../message-db.ts";
import { Store, type BotRecord, type GroupRecord } from "../store.ts";
import { flushLaterSaves } from "../save-batch.ts";
import { threadReadVersion } from "../thread-read-version.ts";
import { createBotSettingsRoutes, type BotSettingsRouteDeps } from "./bot-settings.ts";
import { createChannelRoutes, type ChannelRouteDeps } from "./channels.ts";
import type { RouteContext, RouteHandler } from "./table.ts";

afterEach(() => { closeMessageDb(); rmSync(DATA_DIR, { recursive: true, force: true }); });

const invoke = async (route: RouteHandler, path: string, body: unknown) => {
  const json = vi.fn();
  await route({ req: { headers: {} }, res: {}, url: new URL(path, "http://localhost"), path, method: "POST", auth: { kind: "loopback", scopes: ["admin"] }, json,
    readBody: async () => body } as unknown as RouteContext);
  return { status: json.mock.calls[0]?.[1], body: json.mock.calls[0]?.[2] };
};

function fixture() {
  const store = new Store(() => ({ instanceId: "pi-agent", model: "fixture-model" }));
  const bot = store.createBot({}, { seedMessages: false }), main = bot.threadId;
  const old = store.createTask(bot.id, "Old", false)!;
  const message = store.appendMessage(old.threadId, { role: "bot", kind: "text", text: "Original result", at: 10 });
  store.patchTask(bot.id, old.threadId, { unread: true });
  const broadcast = vi.fn(), threadRead = vi.fn();
  const common = { store, broadcast, threadRead, notificationListed: () => () => true,
    readCursor: (id: string) => ({ lastReadMessageId: store.activePath(id).at(-1)?.id }) };
  const route = createBotSettingsRoutes({ ...common, wireBot: (value: BotRecord) => value,
    requestedTaskBot: (id: string, threadId: unknown) => {
      const task = store.projectBotForTask(id, threadId as string);
      if (!task) throw Object.assign(new Error("no such task"), { status: 404 });
      return task;
    } } as unknown as BotSettingsRouteDeps);
  return { store, bot, main, old, message, route, common };
}

it("marks an old task read durably without switching to it or answering its approval", async () => {
  const { store, bot, main, old, route, common } = fixture();
  const approval = store.appendMessage(old.threadId, { role: "bot", kind: "options", card: { title: "Approval", subtitle: "Original request", options: ["Allow", "Deny"], requestId: "approve", tool: "Bash" } });
  const version = threadReadVersion(store, old.threadId);
  const result = await invoke(route, `/api/bots/${bot.id}/read`, { threadId: old.threadId, readVersion: version });
  expect(result.status).toBe(200);
  expect(store.bot(bot.id)!.threadId).toBe(main);
  expect(store.taskByThread(bot.id, old.threadId)).toMatchObject({ unread: false, lastReadMessageId: approval.id });
  expect(store.messagesFor(old.threadId).find((one) => one.id === approval.id)!.card?.answered).toBeUndefined();
  expect(common.threadRead).toHaveBeenCalledWith(expect.anything(), old.threadId);
  flushLaterSaves();
  expect(new Store(() => bot.modelSelection).taskByThread(bot.id, old.threadId)?.unread).toBe(false);
});

it("rejects a stale snapshot even when the new message has the same timestamp", async () => {
  const { store, bot, old, route, common } = fixture(), version = threadReadVersion(store, old.threadId);
  store.appendMessage(old.threadId, { role: "bot", kind: "text", text: "New result", at: version.updatedAt });
  const result = await invoke(route, `/api/bots/${bot.id}/read`, { threadId: old.threadId, readVersion: version });
  expect(result).toMatchObject({ status: 409, body: { errorKey: "inbox.history.changed" } });
  expect(store.taskByThread(bot.id, old.threadId)?.unread).toBe(true);
  expect(common.threadRead).not.toHaveBeenCalled();
});

it("keeps legacy read callers compatible and refuses a thread belonging to another bot", async () => {
  const { store, bot, old, route } = fixture();
  expect((await invoke(route, `/api/bots/${bot.id}/read`, { threadId: old.threadId })).status).toBe(200);
  const other = store.createBot();
  await expect(invoke(route, `/api/bots/${other.id}/read`, { threadId: old.threadId })).rejects.toMatchObject({ status: 404 });
});

it("retains unread if a streamed reply changes without a new message id or timestamp", async () => {
  const { store, bot, old, message, route } = fixture(), version = threadReadVersion(store, old.threadId);
  store.patchMessage(old.threadId, message.id, { text: "The rest of the streamed reply", turnTerminal: true });
  expect((await invoke(route, `/api/bots/${bot.id}/read`, { threadId: old.threadId, readVersion: version })).status).toBe(409);
  expect(store.taskByThread(bot.id, old.threadId)?.unread).toBe(true);
});

it("protects group read acknowledgements with the same snapshot boundary", async () => {
  const { store, bot, common } = fixture(), group = store.createGroup("Room", [bot.id]);
  store.appendMessage(group.threadId, { role: "bot", kind: "text", text: "Group result" });
  store.patchGroup(group.id, { unread: true });
  const version = threadReadVersion(store, group.threadId);
  const route = createChannelRoutes({ ...common, routines: () => null, publicGroupState: (value: GroupRecord) => value } as unknown as ChannelRouteDeps);
  store.appendMessage(group.threadId, { role: "bot", kind: "text", text: "New group result" });
  expect((await invoke(route, `/api/groups/${group.id}/read`, { threadId: group.threadId, readVersion: version })).status).toBe(409);
  expect(store.group(group.id)!.unread).toBe(true);
  const newest = threadReadVersion(store, group.threadId);
  expect((await invoke(route, `/api/groups/${group.id}/read`, { threadId: group.threadId, readVersion: newest })).status).toBe(200);
  expect(store.group(group.id)!.unread).toBe(false);
});
