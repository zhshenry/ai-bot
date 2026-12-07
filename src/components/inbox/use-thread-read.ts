import { useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { currentInbox, markAllInboxRead } from "@/state/inbox";
import { inboxUnreadThreads, markInboxThreadRead, type InboxThread } from "@/state/inbox-thread-read";
import { useStoreRef } from "@/state/store-ref";
import type { AttentionThread } from "../SidebarBotActivity";

export function inboxThreadTarget(entry: AttentionThread): InboxThread {
  return { kind: entry.kind, ownerId: entry.kind === "bot" ? entry.botId : entry.groupId,
    threadId: entry.task.threadId, title: entry.task.title, name: entry.kind === "bot" ? entry.botName : entry.groupName, updatedAt: entry.task.updatedAt };
}

export function useThreadRead() {
  const store = useStoreRef();
  const pending = useRef(new Set<string>());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [markingAll, setMarkingAll] = useState(false);
  const allPending = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const mark = async (target: InboxThread) => {
    if (pending.current.has(target.threadId)) return;
    pending.current.add(target.threadId); setBusy(new Set(pending.current));
    try { await markInboxThreadRead(target, store.dispatch); }
    finally { pending.current.delete(target.threadId); setBusy(new Set(pending.current)); }
  };
  const read = (entry: AttentionThread) => {
    setError(null);
    void mark(inboxThreadTarget(entry)).catch((failure: unknown) => setError(failure instanceof Error ? failure.message : t("inbox.history.unavailable")));
  };
  const markAll = async () => {
    if (allPending.current) return;
    allPending.current = true; setMarkingAll(true); setError(null);
    const targets = inboxUnreadThreads(store.state());
    const rows = currentInbox()?.rows.some((row) => row.unread) ? markAllInboxRead().then((ok) => {
      if (!ok) throw new Error(t("inbox.history.unavailable"));
    }) : Promise.resolve();
    const results = await Promise.allSettled([rows, ...targets.map(mark)]);
    const failed = results.find((result) => result.status === "rejected");
    if (failed?.status === "rejected") setError(failed.reason instanceof Error ? failed.reason.message : t("inbox.history.unavailable"));
    allPending.current = false; setMarkingAll(false);
  };
  return { read, markAll, busy, markingAll, error };
}
