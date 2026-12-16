import { useEffect, useMemo, useState } from "react";
import { peerWork, type PeerWorkRow } from "../../shared/peer-work";
import type { InboxView } from "../../shared/inbox";
import { personWait } from "../../shared/person-wait";
import { isRoutineReview } from "../../shared/routine-request";
import { api } from "@/state/api";
import type { Bot, Message } from "@/state/store";
import { listenLiveFrames } from "./live-events";

type Owner = Pick<Bot, "id" | "threadId" | "mainThreadId" | "tasks">;

export function workAsks(bot: Owner, view: InboxView | null) {
  if (!view || view.threadId || bot.mainThreadId !== bot.threadId) return [];
  const tasks = new Set(bot.tasks?.filter(task => peerWork(bot.id, task) && !task.closedBy).map(task => task.threadId));
  const seen = new Set<string>();
  return view.rows.filter(row => {
    const origin = row.origin;
    if (row.tab !== "needs-you" || row.kind !== "ask" || !origin || origin.groupId || origin.botId !== bot.id ||
      row.from.botId !== bot.id || origin.threadId === bot.threadId || !tasks.has(origin.threadId) || row.card?.stopped) return false;
    if (row.card?.routineRequest && !isRoutineReview(row.card.routineRequest)) return false;
    const kind = row.secret ? "secret" : row.signIn ? "signin" : row.connector ? "connector" : "options";
    const key = origin.threadId + ":" + (row.card?.requestId ?? origin.messageId ?? row.id);
    if (seen.has(key) || !personWait({ ...row, kind, from: undefined })) return false;
    seen.add(key);
    return true;
  }).sort((a, b) => a.at - b.at);
}

export function mergeWorkRows(messages: Message[], rows: PeerWorkRow[], threads: Set<string>): Message[] {
  if (!rows.length) return messages;
  const seen = new Set(messages.map(m => m.botExchange?.id).filter(Boolean));
  const added: Message[] = [];
  for (const row of rows) {
    if (!threads.has(row.workThreadId)) continue;
    if (row.botExchange) {
      if (seen.has(row.botExchange.id)) continue;
      seen.add(row.botExchange.id);
    } else if (!row.card?.answered) continue;
    added.push({ ...row, id: "work-" + row.id, role: "bot", kind: row.card ? "options" : "text" });
  }
  if (!added.length) return messages;
  const result: Message[] = [];
  let next = 0;
  for (const message of messages) {
    while (next < added.length && added[next].at < message.at) result.push(added[next++]);
    result.push(message);
  }
  return result.concat(added.slice(next));
}

export function useWorkTimeline(bot: Bot, messages: Message[], enabled: boolean) {
  const ids = enabled && bot.mainThreadId === bot.threadId
    ? bot.tasks?.filter(task => peerWork(bot.id, task) && task.threadId !== bot.threadId).map(task => task.threadId).join(",") : "";
  const threads = useMemo(() => new Set(ids ? ids.split(",") : []), [ids]);
  const since = bot.hasMore ? messages[0]?.at ?? 0 : 0;
  const url = threads.size ? `/api/bots/${bot.id}/work-exchanges?since=${since}` : "";
  const [page, setPage] = useState<{ url: string; rows: PeerWorkRow[] }>();
  useEffect(() => {
    if (!url) return;
    let abort: AbortController;
    const read = () => {
      abort?.abort();
      const current = abort = new AbortController();
      void api<{ rows: PeerWorkRow[] }>(url, { background: true, signal: current.signal }).then(data => {
        if (!current.signal.aborted && Array.isArray(data?.rows)) setPage({ url, rows: data.rows });
      }).catch(() => { if (!current.signal.aborted) setPage(undefined); });
    };
    read();
    const stop = listenLiveFrames({
      onMissedFrames: read,
      onFrame(frame) {
        if (frame.kind === "thread" && threads.has(frame.threadId)) read();
        if ((frame.kind === "message" || frame.kind === "message.patch") && threads.has(frame.threadId)
          && (frame.message.botExchange || frame.message.card?.answered)) read();
      },
    });
    window.addEventListener("focus", read);
    return () => { stop(); abort.abort(); window.removeEventListener("focus", read); };
  }, [url, threads]);
  return useMemo(() => page?.url === url ? mergeWorkRows(messages, page.rows, threads) : messages, [page, url, messages, threads]);
}
