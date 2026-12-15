import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, MessageSquareText } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { pickerPlacement, type PickerPlacement } from "@/lib/picker-placement";
import { REPLY_STYLES, type ReplyStyle } from "../../../shared/reply-style";
import { REPLY_STYLE_LABELS } from "../bot-settings/ReplyStyleField";
import { useMenuMotion } from "../MenuMotion";
import { MENU_SHEET } from "../menu-recipe";
import { MenuRow } from "./rows";

export function ReplyStyleMenu({ value, onChange }: { value: ReplyStyle; onChange: (style: ReplyStyle) => void }) {
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const motion = useMenuMotion(open);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<PickerPlacement>();

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = triggerRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const height = menuRef.current?.scrollHeight || 160;
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const size = { width: anchor.width, height };
      const automatic = pickerPlacement(anchor, size, viewport);
      const fits = viewport.height - anchor.bottom - 14 >= height;
      setPlacement(pickerPlacement(anchor, size, viewport, { edge: "left", vertical: fits ? "below" : automatic.vertical }));
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    };
    window.addEventListener("keydown", closeOnEscape, true);
    return () => window.removeEventListener("keydown", closeOnEscape, true);
  }, [open]);

  const choose = (style: ReplyStyle) => {
    if (style !== value) onChange(style);
    setOpen(false);
    triggerRef.current?.focus();
  };

  return (
    <div className="relative w-full" ref={wrapperRef}>
      <MenuRow
        ref={triggerRef}
        data-panel-row="reply-style"
        icon={MessageSquareText}
        label={t("botSettings.replyStyle.title")}
        value={t(REPLY_STYLE_LABELS[value][0])}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((current) => !current)}
      />
      {motion.shown && createPortal(
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={t("botSettings.replyStyle.title")}
          {...motion.exitProps}
          style={{ left: placement?.left, top: placement?.top, bottom: placement?.bottom, width: placement?.width, maxHeight: placement?.maxHeight, transformOrigin: placement?.origin, visibility: placement ? undefined : "hidden" }}
          className={cn("fixed z-[80] overflow-y-auto", MENU_SHEET, motion.className)}
        >
          {REPLY_STYLES.map((style) => {
            const selected = value === style;
            return (
              <button
                key={style}
                type="button"
                role="menuitemradio"
                data-reply-style={style}
                aria-checked={selected}
                onClick={() => choose(style)}
                className="flex items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-menu-hover"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[14px] text-ink">{t(REPLY_STYLE_LABELS[style][0])}</span>
                  <span className="mt-0.5 block truncate text-[12px] leading-4 text-ink-secondary" title={t(REPLY_STYLE_LABELS[style][1])}>{t(REPLY_STYLE_LABELS[style][1])}</span>
                </span>
                {selected && <Check size={14} className="mt-0.5 shrink-0" aria-hidden="true" />}
              </button>
            );
          })}
        </div>,
        document.body,
      )}
    </div>
  );
}
