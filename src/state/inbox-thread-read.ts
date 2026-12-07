import type { ThreadReadVersion } from "../../shared/thread-read";
import { botShowsUnread } from "@/lib/bot-unread";
import { t } from "@/lib/i18n";
import { api, ApiError } from "./api";
import type { Action, AppState } from "./store";

export interface InboxThread {
  kind: "bot" | "group";
  ownerId: string;
  threadId: string;
  title: string;
  name: string;
  updatedAt?: number;
}

export type InboxThreadReadAction = { type: "inboxThreadRead"; target: InboxThread; version: ThreadReadVersion };

export function inboxUnreadThreads(state: Pick<AppState, "bots" | "groups">): InboxThread[] {
  return [...state.bots.filter((bot) => !bot.hidden).flatMap((bot) => (bot.tasks ?? [])
    .filter((task) => task.unread && !task.routineRunId && task.archivedAt === undefined)
    .map((task): InboxThread => ({ kind: "bot", ownerId: bot.id, threadId: task.threadId, title: task.title, name: bot.name, updatedAt: task.updatedAt }))),
  ...state.groups.flatMap((group) => (group.tasks ?? (group.unread ? [{ threadId: group.threadId, title: group.name, unread: true }] : []))
    .filter((task) => task.unread && (!("archivedAt" in task) || task.archivedAt === undefined))
    .map((task): InboxThread => ({ kind: "group", ownerId: group.id, threadId: task.threadId, title: task.title, name: group.name, updatedAt: "updatedAt" in task ? task.updatedAt : undefined })))];
}

export async function markInboxThreadRead(target: InboxThread, dispatch: (action: Action) => void, version?: ThreadReadVersion): Promise<void> {
  const readVersion = version ?? (await api<{ readVersion?: ThreadReadVersion }>(`/api/threads/${target.threadId}/messages?limit=0&readVersion=1`)).readVersion;
  if (!readVersion) throw new Error(t("inbox.history.unavailable"));
  if (!version && target.updatedAt !== undefined && target.updatedAt !== readVersion.updatedAt) throw new ApiError(t("inbox.history.changed"), 409);
  const owner = target.kind === "bot" ? "bots" : "groups";
  await api(`/api/${owner}/${target.ownerId}/read`, { method: "POST", body: JSON.stringify({ threadId: target.threadId, readVersion }) });
  dispatch({ type: "inboxThreadRead", target, version: readVersion });
}

export function reduceInboxThreadRead(state: AppState, { target, version }: InboxThreadReadAction): AppState {
  const read = <T extends { threadId: string; updatedAt?: number; unread?: boolean; heldUnread?: string; lastReadMessageId?: string }>(task: T): T =>
    task.threadId !== target.threadId || (task.updatedAt ?? 0) > version.updatedAt ? task
      : { ...task, unread: false, heldUnread: undefined, ...(version.messageId ? { lastReadMessageId: version.messageId } : {}) };
  if (target.kind === "bot") return { ...state, bots: state.bots.map((bot) => {
    if (bot.id !== target.ownerId) return bot;
    const tasks = bot.tasks?.map(read);
    return { ...bot, tasks, unread: botShowsUnread({ ...bot, tasks }) };
  }) };
  return { ...state, groups: state.groups.map((group) => {
    if (group.id !== target.ownerId) return group;
    if (group.tasks?.length) {
      const tasks = group.tasks.map(read), active = tasks.find((task) => task.threadId === group.threadId);
      return { ...group, tasks, unread: tasks.some((task) => task.unread), lastReadMessageId: active?.lastReadMessageId ?? group.lastReadMessageId };
    }
    return group.threadId === target.threadId ? read(group) : group;
  }) };
}
