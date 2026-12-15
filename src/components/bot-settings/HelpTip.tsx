import { useId, useLayoutEffect, useRef, useState } from "react";
import { CircleHelp } from "lucide-react";

export function HelpTip({ text }: { text: string }) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    const tip = popup.current;
    const button = trigger.current;
    if (!open || !tip || !button) return;
    const box = button.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(box.left, innerWidth - tip.offsetWidth - 8)) + "px";
    const below = box.bottom + 6;
    const top = below + tip.offsetHeight <= innerHeight ? below : box.top - tip.offsetHeight - 6;
    tip.style.top = Math.max(8, Math.min(top, innerHeight - tip.offsetHeight - 8)) + "px";
    tip.style.visibility = "visible";
    const close = () => tip.hidePopover();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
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
    <button
      type="button"
      ref={trigger}
      className="inline-flex size-4 shrink-0 items-center justify-center rounded-full text-ink-tertiary hover:text-ink-secondary"
      aria-label={text}
      aria-describedby={open ? id : undefined}
      onPointerEnter={(event) => { if (event.pointerType === "mouse") show(); }}
      onPointerLeave={(event) => { if (event.pointerType === "mouse" && document.activeElement !== event.currentTarget) hide(); }}
      onFocus={show}
      onBlur={hide}
    >
      <CircleHelp size={14} aria-hidden="true" />
    </button>
    <span
      id={id}
      ref={popup}
      popover="auto"
      role="tooltip"
      onToggle={(event) => setOpen(event.newState === "open")}
      className="popover-surface fixed inset-auto m-0 max-w-80 rounded-lg border border-hairline/50 px-3 py-2 text-left text-[12px] leading-4 text-ink"
      style={{ visibility: "hidden" }}
    >{text}</span>
  </>;
}
