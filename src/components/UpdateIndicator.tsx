

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowDownToLine, Check, ExternalLink, Loader2, PackageOpen, RefreshCw, X } from "lucide-react";

import { updaterMessage, useUpdaterState, type UpdaterState } from "@/lib/updater";
import { UpdateWork } from "./UpdateWork";
import { updateSections } from "@/lib/release-highlights";
import { RELEASES_URL, desktopAppVersion, openExternalLink } from "@/lib/app-links";
import { productName } from "../lib/brand";
import { BOT_BUTTON, botButtonStyle } from "@/lib/bot-button";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export function updateIndicatorShown(state: UpdaterState | null): boolean {
  return Boolean(state && ["downloading", "preparing", "downloaded", "installing"].includes(state.status));
}

function downloadPercent(state: UpdaterState) {
  return state.status === "downloading" && state.percent != null && Number.isFinite(state.percent)
    ? Math.max(0, Math.min(100, Math.round(state.percent)))
    : null;
}

export function updateIndicatorLabel(state: UpdaterState): string {
  const app = productName();
  const version = state.version ?? "";
  if (state.status === "downloaded" || state.status === "installing") {
    return t("update.button.ready", { app, version }).replace("  ", " ").trim();
  }
  if (state.status === "preparing") return t("update.button.preparing");
  const percent = downloadPercent(state);
  return percent == null
    ? t("update.button.downloadingStart")
    : t("update.button.downloading", { percent });
}

/** `bar`: in the window frame's top bar, a download arrow in that bar's button look (the class given). In Advanced, a
 * framed window shows only that arrow, so the sidebar's round buttons draw nothing. In Simple the sidebar's button is
 * the one, a round blue button the height of the Connect apps pill, and the top bar leaves its arrow out while the
 * sidebar is on screen (WindowFrameBar's `sidebarUpdate`). */
export function UpdateIndicator({ className, bar }: { className?: string; bar?: string }) {
  const state = useUpdaterState();
  
  
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const settled = !state || state.status === "idle" || state.status === "checking" || state.status === "handed-off";
  useEffect(() => {
    if (settled) setOpen(false);
  }, [settled]);
  if (!state || !updateIndicatorShown(state)) {
    return open && !settled ? <UpdateCard state={state} onClose={() => setOpen(false)} returnFocusRef={buttonRef} /> : null;
  }
  const label = updateIndicatorLabel(state);
  const ready = state.status === "downloaded";
  if (bar !== undefined) return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-update-indicator={state.status}
        aria-label={label}
        aria-haspopup="dialog"
        title={label}
        onClick={() => setOpen(true)}
        className={cn(bar, "text-accent hover:text-accent", className)}
      >
        <ArrowDownToLine size={15} strokeWidth={2} aria-hidden className={cn(!ready && "animate-pulse motion-reduce:animate-none")} />
      </button>
      {open && <UpdateCard state={state} onClose={() => setOpen(false)} returnFocusRef={buttonRef} />}
    </>
  );
  const percent = downloadPercent(state);
  const sidebarLabel = state.status === "downloading" && state.version
    ? `${productName()} ${state.version} · ${label}`
    : label;
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        data-update-indicator={state.status}
        aria-label={sidebarLabel}
        aria-haspopup="dialog"
        title={sidebarLabel}
        onClick={() => setOpen(true)}
        style={botButtonStyle("blue")}
        className={cn(BOT_BUTTON, "relative flex size-9 shrink-0 items-center justify-center rounded-full shadow-sm transition-colors motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus", !ready && percent == null && "animate-pulse motion-reduce:animate-none")}
      >
        {ready ? <Check size={20} strokeWidth={2.4} aria-hidden /> : percent == null ? (
          <ArrowDown size={18} strokeWidth={2.25} aria-hidden />
        ) : (
          <>
            <svg aria-hidden viewBox="0 0 36 36" className="absolute inset-0 size-full -rotate-90" fill="none" stroke="currentColor" strokeWidth={2.1}>
              <circle cx={18} cy={18} r={14.6} opacity={0.3} />
              <circle cx={18} cy={18} r={14.6} pathLength={100} strokeDasharray={100} strokeDashoffset={100 - percent}
                strokeLinecap={percent ? "round" : "butt"}
                className="transition-[stroke-dashoffset] duration-[220ms] motion-reduce:transition-none [[data-reduced-motion=true]_&]:transition-none" />
            </svg>
            <span aria-hidden className={cn("font-semibold leading-none tracking-[-0.035em] tabular-nums", percent === 100 ? "text-[9px]" : "text-[11px]")}>
              {percent}<span className="text-[8.4px]">%</span>
            </span>
          </>
        )}
      </button>
      {open && <UpdateCard state={state} onClose={() => setOpen(false)} returnFocusRef={buttonRef} />}
    </>
  );
}

const button = "inline-flex h-7 min-w-0 items-center justify-center gap-2 rounded-full px-3.5 text-[13px] font-medium leading-4 transition-colors";
const primary = `${button} bg-accent text-white hover:brightness-110 disabled:cursor-default disabled:bg-control disabled:text-ink-secondary disabled:hover:brightness-100`;
const secondary = `${button} text-ink-secondary hover:bg-control hover:text-ink disabled:opacity-50`;

export function UpdateCard({
  state,
  onClose,
  returnFocusRef,
}: {
  state: UpdaterState;
  onClose: () => void;
  returnFocusRef?: React.RefObject<HTMLElement | null>;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const laterRef = useRef<HTMLButtonElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const status = state.status;
  useEffect(() => setPending(false), [status, state.tasks]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (primaryRef.current && !primaryRef.current.disabled ? primaryRef.current : laterRef.current)?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab") return;
      const controls = [...(dialogRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? [])];
      if (!controls.length) return;
      const first = controls[0]!;
      const last = controls[controls.length - 1]!;
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current?.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const target = returnFocusRef?.current?.isConnected ? returnFocusRef.current : opener;
      target?.focus();
    };
  }, [returnFocusRef]);

  const updater = window.ogb?.updater;
  const handoff = state.installMode === "handoff";
  const [expanded, setExpanded] = useState(false);
  const { summary, all } = updateSections(state.releaseNotes);
  const sections = expanded ? all : summary;
  const canExpand = all.flatMap(group => group.items).length > summary.flatMap(group => group.items).length;
  const downloading = status === "downloading" || status === "preparing";
  const percent = downloadPercent(state);
  const installing = status === "installing" || pending;
  const failed = status === "error";

  const action = () => {
    if (!updater) return;
    if (status === "downloaded") {
      setPending(true);
      void updater.install();
    } else if (failed && state.retryable !== false) {
      setPending(true);
      void updater.check();
    }
  };

  const primaryLabel = installing
    ? handoff ? t("settings.updates.opening") : t("settings.updates.restartingShort")
    : status === "preparing"
      ? t("settings.updates.preparingShort")
      : downloading
        ? percent == null ? t("update.card.downloadingStart") : t("update.card.downloading", { percent })
        : failed
          ? t("update.card.tryAgain")
          : handoff ? t("settings.updates.install") : state.prepared ? t("update.work.restart") : t("update.card.restart");
  const primaryIcon = installing || (downloading && percent == null) || status === "preparing"
    ? <Loader2 size={14} className="animate-spin" aria-hidden />
    : downloading
      ? <ArrowDown size={14} aria-hidden />
      : handoff ? <PackageOpen size={14} aria-hidden /> : <RefreshCw size={14} aria-hidden />;

  const note = status === "preparing" ? t("update.work.preparing") : failed
    ? updaterMessage(state)?.split("\n")[0]?.slice(0, 160) || t("update.card.failed")
    : downloading
      ? t("update.card.downloadingNote")
      : handoff
        ? t("update.card.handoffNote")
        : status === "downloaded" && state.installsByItself
          ? t("update.card.idleNote", { app: productName() })
          : t("update.card.restartNote", { app: productName() });

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="update-card-title"
        aria-describedby="update-card-note"
        data-update-card
        className="animate-pop-in relative flex h-[560px] max-h-[calc(100dvh-2rem)] w-full max-w-[420px] flex-col overflow-y-auto rounded-2xl border border-hairline/50 bg-panel p-6 shadow-2xl shadow-black/50"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={t("update.card.close")}
          className="absolute end-3 top-3 flex size-7 items-center justify-center rounded-full text-ink-secondary hover:bg-control hover:text-ink"
        >
          <X size={16} aria-hidden />
        </button>
        <div className="flex items-center gap-3 pe-8">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-neutral-900 ring-1 ring-black/10">
            <ArrowDown size={20} strokeWidth={2.25} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 id="update-card-title" className="text-[17px] font-semibold leading-6 text-ink">
              {state.prepared ? t("update.work.title") : t("update.card.title")}
            </h2>
            <p className="text-[13px] leading-5 text-ink-secondary">
              {[state.version ? `${productName()} ${state.version}` : productName(), t("update.card.current", { version: desktopAppVersion() })].join(" · ")}
            </p>
          </div>
        </div>

        {sections.length > 0 && (
          <>
            <h3 className="mt-5 text-[14px] font-semibold text-ink">{t("update.card.whatsNew")}</h3>
            <div id="update-sections" tabIndex={0} key={String(expanded)} className="mt-2 min-h-16 flex-1 space-y-4 overflow-y-auto overscroll-contain pe-2">
              {sections.map(({ title, items }) => (
                <section key={title}>
                  {title && <h4 className="mb-1.5 text-[13px] font-medium text-ink-secondary">{title}</h4>}
                  <ul className="space-y-2">
                    {items.map((line, index) => (
                      <li key={index} className="flex gap-2.5 text-[14px] leading-5 text-ink">
                        <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">{line}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </>
        )}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3 text-[13px] font-medium leading-5 text-accent">
          {canExpand && (
            <button type="button" aria-controls="update-sections" aria-expanded={expanded}
              className="hover:underline" onClick={() => setExpanded(!expanded)}>
              {t(expanded ? "update.card.collapse" : "update.card.expand")}
            </button>
          )}
          <button type="button" onClick={() => void openExternalLink(RELEASES_URL)}
            className="inline-flex items-center gap-1 hover:underline">
            {t("update.card.allNotes")}
            <ExternalLink size={13} aria-hidden />
          </button>
        </div>

        {percent != null && (
          <div
            className="mt-5 h-1.5 shrink-0 overflow-hidden rounded-full bg-control"
            role="progressbar"
            aria-label={t("update.card.progress")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${percent}%` }} />
          </div>
        )}

        {status === "downloaded" && state.tasks
          ? <UpdateWork key={state.version} state={state} />
          : <p id="update-card-note" className="mt-4 text-[13px] leading-5 text-ink-secondary">{note}</p>}

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            ref={laterRef}
            type="button"
            onClick={onClose}
            disabled={status === "installing"}
            className={secondary}
          >
            {t("update.card.later")}
          </button>
          <button
            ref={primaryRef}
            type="button"
            onClick={action}
            disabled={!updater || installing || downloading || Boolean(state.tasks?.length) || (failed && state.retryable === false)}
            className={primary}
          >
            {primaryIcon}
            <span className="truncate">{primaryLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
