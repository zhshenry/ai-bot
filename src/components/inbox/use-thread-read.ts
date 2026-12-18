import { useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { markInboxThreadRead, type InboxThread } from "@/state/inbox-thread-read";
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
  return { read, busy, error };
}
