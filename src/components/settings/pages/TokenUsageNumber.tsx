import { useId, useLayoutEffect, useRef, useState } from "react";
import { intlLocale, t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { formatTokenCount } from "@/lib/token-count";

export function TokenUsageNumber({ value, lowerBound = false, label, total = false, className }: {
  value: number;
  lowerBound?: boolean;
  label?: string;
  total?: boolean;
  className?: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const compact = formatTokenCount(value, intlLocale(), lowerBound);
  const exact = t("tokenUsage.exact", { count: new Intl.NumberFormat(intlLocale()).format(value) });
  const text = lowerBound ? t("tokenUsage.atLeast", { count: compact }) : compact;
  const full = lowerBound ? t("tokenUsage.atLeast", { count: exact }) : exact;

  useLayoutEffect(() => {
    const tip = popup.current, button = trigger.current;
    if (!open || !tip || !button) return;
    const box = button.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(box.right - tip.offsetWidth, innerWidth - tip.offsetWidth - 8)) + "px";
    const top = box.top >= tip.offsetHeight + 8 ? box.top - tip.offsetHeight - 6 : box.bottom + 6;
    tip.style.top = Math.max(8, Math.min(top, innerHeight - tip.offsetHeight - 8)) + "px";
    tip.style.visibility = "visible";
    const close = () => tip.hidePopover();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation(); close();
    };
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const show = () => popup.current?.showPopover();
  const hide = () => popup.current?.hidePopover();
  return <>
    <button type="button" ref={trigger} data-token-count="" data-token-total={total ? "" : undefined}
      className={cn("min-h-6", className)} aria-label={label ? `${label}: ${full}` : full} aria-describedby={open ? id : undefined}
      onPointerEnter={event => { if (event.pointerType === "mouse") show(); }}
      onPointerLeave={event => { if (event.pointerType === "mouse" && document.activeElement !== event.currentTarget) hide(); }}
      onFocus={show} onBlur={hide} onClick={show}>{text}</button>
    <span id={id} ref={popup} popover="auto" role="tooltip" data-look="tooltip"
      onToggle={event => setOpen(event.newState === "open")}
      className="popover-surface fixed inset-auto m-0 max-w-[calc(100vw-16px)] rounded-lg border border-hairline/50 px-3 py-2 text-[12px] leading-4 text-ink"
      style={{ visibility: "hidden" }}>{full}</span>
  </>;
}
