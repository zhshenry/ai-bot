import type { InboxView } from "../../../shared/inbox";
import { t } from "@/lib/i18n";
import { type AppState } from "@/state/store";
import { sameJson } from "@/state/same-json";
import { useStoreSelector } from "@/state/store-select";
import { useThreadRead } from "./use-thread-read";
import { FinishedThreads, finishedThreads } from "./FinishedThreads";
import { AttentionThreadRows, crossBotAttentionThreads, type AttentionThread, type OpenThread } from "../SidebarBotActivity";
import { useInboxJump } from "./use-inbox-actions";

/** The conversations this list shows: the work in progress — at work, waiting on a teammate or on the person, or
 * finished but still unread. A conversation the person has read leaves for the finished list below, so the two lists
 * never show the same thread. */
export function inboxAttentionEntries(state: Pick<AppState, "bots" | "pendingQueued" | "groups">, view: InboxView | null): AttentionThread[] {
  const rows = view?.rows ?? [];
  const asked = new Set(rows.filter((row) => row.tab === "needs-you").map((row) => row.origin?.threadId));
  const read = readNewsThreads(view);
  const atWork = (task: { busy?: boolean; activity?: string; queued?: boolean }) => task.busy === true || task.activity === "working" || task.queued === true;
  // A conversation counts as read once the person opened it, or read the news line that stands for it.
  const inProgress = (task: AttentionThread["task"]) => atWork(task) || task.activity === "waiting-on-you" || task.waitingForTeammates === true
    || (task.unread === true && !read.has(task.threadId));
  return crossBotAttentionThreads(state.bots, state.pendingQueued, undefined, state.groups)
    .filter((entry) => !asked.has(entry.task.threadId) && inProgress(entry.task));
}

export function inboxOpenThread(state: Pick<AppState, "activeView" | "selectedId" | "bots" | "groups"> & Partial<Pick<AppState, "forkPanel" | "config">>): OpenThread | undefined {
  const panel = state.forkPanel;
  if (panel) return panel.kind === "bot" ? { kind: "bot", botId: panel.ownerId, threadId: panel.threadId } : { kind: "group", groupId: panel.ownerId, threadId: panel.threadId };
  if (state.activeView !== "chat") return undefined;
  const bot = state.bots.find((one) => one.id === state.selectedId);
  if (bot) return { kind: "bot", botId: bot.id, threadId: bot.threadId };
  const group = state.groups.find((one) => one.id === state.selectedId);
  return group ? { kind: "group", groupId: group.id, threadId: group.threadId } : undefined;
}

/** The conversations whose news lines have all been read: reading in the Inbox counts as reading them. Finished work
 * the person has read moves to the Done line, and still counts. */
export function readNewsThreads(view: InboxView | null): Set<string> {
  const read = new Set<string>();
  const unread = new Set<string>();
  for (const row of view?.rows ?? []) {
    const threadId = row.origin?.threadId;
    if (!threadId || !(row.tab === "info" || (row.tab === "done" && row.kind === "result"))) continue;
    (row.unread ? unread : read).add(threadId);
  }
  for (const threadId of unread) read.delete(threadId);
  return read;
}

/** How many of those conversations still wait to be read: only news with no unread line of its own in the list, so a
 * conversation the line count already covers is never counted twice. */
export function unreadConversations(entries: readonly AttentionThread[], view?: InboxView | null): number {
  const lined = new Set<string>();
  for (const row of view?.rows ?? []) if (row.tab === "info" && row.unread && row.origin?.threadId) lined.add(row.origin.threadId);
  return entries.filter((entry) => entry.task.unread === true && !lined.has(entry.task.threadId)).length;
}

export function InboxArchive({ view, current, exclude, now }: {
  view: InboxView | null; current?: OpenThread; exclude: ReadonlySet<string>; now: number;
}) {
  const jump = useInboxJump();
  const { read, busy, error } = useThreadRead();
  const { active, idle } = useStoreSelector(state => {
    const bots = state.bots.filter(bot => bot.mainThreadId).map(bot => ({
      ...bot, tasks: bot.tasks?.filter(task => task.threadId !== bot.mainThreadId && !exclude.has(task.threadId)),
    }));
    return {
      active: inboxAttentionEntries({ bots, groups: [], pendingQueued: state.pendingQueued }, view).filter(entry => entry.task.unread && !entry.task.busy && entry.task.activity !== "working" && !entry.task.queued),
      idle: finishedThreads(bots, [], state.pendingQueued, undefined, readNewsThreads(view)),
    };
  }, sameJson);
  if (!active.length && !idle.length) return null;
  return <details className="mx-4 border-t border-hairline/40 py-3 text-[13px] text-ink-secondary">
    <summary className="cursor-pointer">{t("inbox.history.older")}</summary>
    {error && <p role="alert">{error}</p>}
    <AttentionThreadRows inset entries={active} unreadDot current={current} onJump={jump} onRead={read} reading={busy} />
    <FinishedThreads rows={idle} now={now} current={current} onOpen={jump} />
  </details>;
}
