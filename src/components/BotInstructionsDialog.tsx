import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BookOpen, X, type LucideIcon } from "lucide-react";

import { BotAvatar } from "./Avatar";
import { normalizeState } from "@/lib/mascot";
import type { Bot } from "@/state/store";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { imeComposing } from "@/lib/send-key";

export function BotInstructionsDialog({ bot, onClose, inline = false, title, icon: Icon = BookOpen, description, headerContent, className, children, hideFooter, onEscape, breadcrumb, footer }: { icon?: LucideIcon; onEscape?: () => void; hideFooter?: boolean; bot: Bot; onClose: () => void; inline?: boolean; title?: string; description?: ReactNode; headerContent?: ReactNode; className?: string; children?: ReactNode; breadcrumb?: ReactNode; footer?: ReactNode }) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const escapeRef = useRef(onEscape);
  escapeRef.current = onEscape;
  const close = useCallback(() => onCloseRef.current(), []);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const field = dialogRef.current?.querySelector<HTMLElement>("textarea");
    (field ?? dialogRef.current)?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || imeComposing(event)) return;
      const nativeSelect = event.target instanceof Element ? event.target.closest("select") : null;
      if (event.key === "Escape" && (nativeSelect?.matches(":open") || dialogRef.current?.querySelector('[aria-haspopup][aria-expanded="true"], [role="tooltip"]:popover-open'))) return;
      const owner = event.target instanceof Element ? event.target.closest('[role="dialog"], [role="alertdialog"], [role="menu"]') : null;
      if (owner && owner !== dialogRef.current && !dialogRef.current?.contains(owner)) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        (escapeRef.current ?? close)();
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), textarea:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      ) ?? [])].filter((element) => !element.closest("[hidden], [inert]"));
      if (focusable.length === 0) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      previousFocus?.focus();
    };
  }, [close]);

  const content = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px] sm:p-6"
      onMouseDown={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? undefined : "bot-instructions-title"}
        aria-label={title}
        tabIndex={-1}
        className={cn("animate-pop-in flex max-h-[min(760px,calc(100dvh-2rem))] w-full max-w-[760px] flex-col overflow-hidden rounded-2xl border border-hairline/50 bg-panel shadow-2xl shadow-black/50 outline-none", className)}
      >
        <header className="border-b border-hairline/40 px-6 pb-4 pt-5 sm:px-8">
          <div className="flex items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2 text-accent-text">
              <Icon size={18} aria-hidden="true" />
              {breadcrumb}
              <span className={cn("truncate text-[17px] font-semibold tracking-[-0.01em]", breadcrumb && "text-ink")}>{title ?? t("botIdentity.dialog.title")}</span>
            </div>
            <button
              type="button"
              onClick={close}
              aria-label={title ? t("common.close") : t("botIdentity.dialog.close")}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-raised hover:text-ink"
            >
              <X size={19} />
            </button>
          </div>
          <div className="mt-4 flex min-w-0 items-center gap-3">
            <BotAvatar
              bot={bot}
              state={normalizeState(bot.mascotExpression) ?? "idle"}
              size={38}
              motion="none"
              motionKey={0}
              animated={false}
            />
            <h2 id="bot-instructions-title" className="min-w-0 truncate text-[20px] font-semibold tracking-[-0.01em] text-ink">
              {bot.name}
            </h2>
          </div>
          {headerContent && <div className="mt-4">{headerContent}</div>}
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 sm:px-8 sm:py-6">
          {children ?? (bot.soul?.trim() ? (
            <div className="whitespace-pre-wrap break-words rounded-xl border border-hairline/50 bg-inset px-4 py-4 text-[14px] leading-6 text-ink">
              {bot.soul}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-hairline bg-inset px-5 py-12 text-center">
              <BookOpen size={22} className="mx-auto text-ink-tertiary" />
              <p className="mt-3 text-[13px] font-medium text-ink">{t("botIdentity.dialog.empty")}</p>
              <p className="mt-1 text-[12px] text-ink-secondary">{t("botIdentity.dialog.emptyHelp")}</p>
            </div>
          ))}
        </div>

        {footer ?? (!hideFooter && <footer className="flex items-center justify-between gap-4 border-t border-hairline/40 px-6 py-4 sm:px-8">
          <span className="min-w-0 text-[13px] leading-5 text-ink-secondary">{description ?? (!title && t("botIdentity.dialog.contextHelp"))}</span>
          <button type="button" onClick={close} className="shrink-0 rounded-lg bg-control px-3.5 py-2 text-[13px] font-medium text-ink hover:bg-raised-hover">
            {t("common.done")}
          </button>
        </footer>)}
      </div>
    </div>
  );
  return inline ? content : createPortal(content, document.body);
}
