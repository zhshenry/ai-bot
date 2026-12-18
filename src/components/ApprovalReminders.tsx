import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, X } from "lucide-react";
import type { InboxRow } from "../../shared/inbox";
import { t } from "@/lib/i18n";
import { showNotification, type NotificationTarget } from "@/lib/notify";
import { toolLabel } from "@/lib/tool-label";
import { useShowThreads } from "@/lib/thread-preferences";
import { approvalRows, openReminder } from "@/state/approval-reminders";
import { useInboxPanel, useInboxView } from "@/state/inbox";
import { useStoreRef } from "@/state/store-ref";
import { useStoreSelector } from "@/state/store-select";
import { visibleNotificationThread } from "@/state/thread-navigation";
import { InboxSender } from "./InboxLine";

function description(row: InboxRow) {
  const card = row.card!;
  const tool = card.tool === "tool" && card.title.startsWith("mcp__") ? card.title : card.tool;
  if (tool === "mcp__github__get_tag") {
    try {
      const tag = JSON.parse(card.subtitle)?.tag;
      if (typeof tag === "string" && tag) return t("approval.reminder.tag", { tag });
    } catch { return toolLabel(tool); }
  }
  return toolLabel(tool);
}

function targetFor(rows: InboxRow[]): NotificationTarget {
  const first = rows[0], origin = first.origin!;
  return { botId: origin.botId, threadId: origin.threadId,
    ...(rows.length > 1 ? { approvalInbox: true } : { approvalMessageId: origin.messageId ?? first.id }) };
}

function titleFor(rows: InboxRow[]) {
  return rows.length > 1 ? t("approval.reminder.many", { count: rows.length }) : t("approval.reminder.title", { who: rows[0].from.name });
}

function ApprovalToast({ rows, open, close }: { rows: InboxRow[]; open(): void; close(): void }) {
  const [hover, setHover] = useState(false), [focus, setFocus] = useState(false);
  const left = useRef(8_000);
  useEffect(() => {
    if (hover || focus) return;
    const started = Date.now(), timer = setTimeout(close, left.current);
    return () => { clearTimeout(timer); left.current -= Date.now() - started; };
  }, [hover, focus, close]);
  const senders = [...new Map(rows.map(row => [row.from.botId, row.from])).values()];
  return createPortal(
    <section data-approval-reminder role="status" aria-live="polite"
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      onFocus={() => setFocus(true)} onBlur={() => setFocus(false)}
      onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }}
      className="fixed right-4 top-14 z-[70] w-[352px] max-w-[calc(100vw-32px)] overflow-hidden rounded-[20px] border border-hairline/50 bg-panel text-ink shadow-xl shadow-black/10 [-webkit-app-region:no-drag]">
      <button type="button" onClick={open} className="flex w-full items-start gap-3 px-4 py-4 pr-9 text-left hover:bg-raised/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus">
        <span aria-hidden="true" className="relative mt-0.5 shrink-0">
          <InboxSender from={senders[0]} size={40} />
          {senders[1] && <span className="absolute -bottom-2 -right-1.5 rounded-full bg-panel ring-2 ring-panel"><InboxSender from={senders[1]} size={26} /></span>}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold">{titleFor(rows)}</span>
          <span className="mt-1 block truncate text-[14px] text-ink-secondary">{rows.length > 1 ? senders.map(from => from.name).join(" · ") : description(rows[0])}</span>
          <span className="mt-3 flex items-center gap-1 text-[13px] font-semibold text-accent">{t(rows.length > 1 ? "inbox.card.open" : "approval.reminder.open")}<ArrowRight size={15} /></span>
        </span>
      </button>
      <button type="button" aria-label={t("common.close")} onClick={close} className="absolute right-2 top-2 grid size-7 place-items-center rounded-full text-ink-secondary hover:bg-raised"><X size={16} /></button>
    </section>, document.body);
}

const foreground = () => !document.hidden && document.hasFocus();

export function ApprovalReminders() {
  const view = useInboxView(), panel = useInboxPanel(), store = useStoreRef(), threads = useShowThreads();
  const bots = useStoreSelector(state => state.bots);
  const current = useStoreSelector(state => state.appSettingsOpen || state.pluginsOpen ? null : visibleNotificationThread(state));
  const fork = useStoreSelector(state => state.appSettingsOpen || state.pluginsOpen ? null : state.forkPanel?.threadId);
  const [active, setActive] = useState(foreground);
  const [shown, setShown] = useState<string[]>([]);
  const deadlines = useRef(new Map<string, number | "visible" | "sent" | "old">());
  const loaded = useRef(false), burst = useRef(0);
  const [tick, wake] = useState(0);
  const desktop = useRef<{ ids: string[]; close(): void } | null>(null);
  const pending = useMemo(() => {
    const rows = approvalRows(view);
    if (!rows.length) return rows;
    const enabled = new Set(bots.filter(bot => bot.notifications !== false).map(bot => bot.id));
    return rows.filter(row => row.from.botId && enabled.has(row.from.botId));
  }, [view, bots]);
  useEffect(() => {
    const update = () => setActive(foreground());
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  useEffect(() => {
    if (!view) return;
    const due = deadlines.current, now = Date.now();
    const away = new Set<string>();
    const live = new Set(pending.map(row => row.id));
    for (const id of due.keys()) if (!live.has(id)) due.delete(id);
    const ready: InboxRow[] = [];
    let next = Infinity;
    for (const row of pending) {
      const thread = row.origin!.threadId;
      const visible = active && (thread === current || thread === fork || (panel.open && panel.reading === row.id));
      if (!visible) away.add(row.id);
      const before = due.get(row.id);
      if (before === "sent") continue;
      if (visible) { due.set(row.id, "visible"); continue; }
      if (before === "old" || (before === undefined && !loaded.current)) { due.set(row.id, "old"); continue; }
      if (before === undefined && burst.current <= now) burst.current = now + 400;
      const at = before === "visible" ? now + 10_000 : before ?? burst.current;
      due.set(row.id, at);
      if (at <= now) ready.push(row);
      else next = Math.min(next, at);
    }
    loaded.current = true;
    if (desktop.current && !desktop.current.ids.some(id => away.has(id))) {
      desktop.current.close();
      desktop.current = null;
    }
    setShown(ids => ids.every(id => away.has(id)) ? ids : ids.filter(id => away.has(id)));
    if (ready.length) {
      const ids = ready.map(row => row.id);
      for (const id of ids) due.set(id, "sent");
      if (active) setShown(previous => [...previous, ...ids]);
      else {
        const target = targetFor(ready), botName = ready[0].from.name;
        const close = showNotification({ ...target, botName, kind: "approval", title: titleFor(ready), body: t("approval.reminder.private") },
          () => openReminder(target, store.state(), store.dispatch, threads), undefined, null, target);
        if (close) desktop.current = { ids, close };
        else setShown(previous => [...previous, ...ids]);
      }
    }
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => wake(n => n + 1), next - now);
    return () => clearTimeout(timer);
  }, [pending, view, panel, current, fork, active, store, threads, tick]);
  const rows = pending.filter(row => shown.includes(row.id));
  if (!active || !rows.length) return null;
  const close = () => setShown([]);
  return <ApprovalToast key={shown.join(":")} rows={rows} close={close}
    open={() => { close(); openReminder(targetFor(rows), store.state(), store.dispatch, threads); }} />;
}
