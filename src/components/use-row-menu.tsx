import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import type { LucideIcon } from "lucide-react";
import { createPortal } from "react-dom";
import { usePopoverDismiss } from "@/hooks/use-popover-dismiss";
import { Layer } from "./Layer";
import { useHeldMenuMotion } from "./MenuMotion";
import { MENU_ITEM, MENU_SHEET } from "./menu-recipe";
import { nextMenuIndex } from "./SidebarPopoverMenu";

export interface RowMenuItem {
  id: string;
  label: string;
  icon: LucideIcon;
  onSelect: (opener: HTMLElement | null) => void;
  disabled?: boolean;
  danger?: boolean;
}

export function useRowMenu(label: string, items: readonly RowMenuItem[]) {
  const [menu, setMenu] = useState<{ left: number; top: number; dialog: HTMLDialogElement | null } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const entry = useRef<HTMLElement | null>(null);
  const motion = useHeldMenuMotion(menu);
  const closeToEntry = () => { setMenu(null); entry.current?.focus(); };
  const show = (row: HTMLElement, left: number, top: number) => {
    if (items.length === 0) return;
    entry.current = row.matches("button") ? row : row.querySelector("button");
    setMenu({ left, top, dialog: row.closest("dialog") });
  };
  usePopoverDismiss(menu !== null, menuRef, closeToEntry);
  useLayoutEffect(() => {
    const node = menuRef.current;
    if (!menu || !node) return;
    const width = node.offsetWidth, height = node.offsetHeight;
    node.style.left = `${Math.max(8, Math.min(menu.left, window.innerWidth - width - 8))}px`;
    node.style.top = `${Math.max(8, Math.min(menu.top, window.innerHeight - height - 8))}px`;
    if (!node.contains(document.activeElement)) node.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [menu, items.length]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => { window.removeEventListener("resize", close); window.removeEventListener("scroll", close, true); };
  }, [menu]);

  const trigger = {
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      show(event.currentTarget, event.clientX, event.clientY);
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10")) return;
      if (!event.currentTarget.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      const box = event.currentTarget.getBoundingClientRect();
      show(event.currentTarget, box.left + 8, box.bottom);
    },
  };

  const content = motion.shown && motion.value ? (
      <div ref={menuRef} role="menu" aria-label={label} {...motion.exitProps}
        style={{ left: motion.value.left, top: motion.value.top }} className={`fixed z-50 w-[200px] max-w-[calc(100vw-16px)] ${MENU_SHEET} ${motion.className}`}
        onContextMenu={event => { event.preventDefault(); event.stopPropagation(); }}
        onKeyDown={event => {
          if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); event.stopPropagation(); closeToEntry(); return; }
          const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
          const next = nextMenuIndex(event.key, buttons.indexOf(document.activeElement as HTMLButtonElement), buttons.length);
          if (next !== null) { event.preventDefault(); buttons[next]?.focus(); }
        }}>
        {items.map(item => (
          <button key={item.id} type="button" role="menuitem" disabled={item.disabled} className={`${MENU_ITEM} ${item.danger ? "text-danger hover:bg-danger/10" : "text-ink hover:bg-menu-hover"} disabled:opacity-50`}
            onClick={() => { setMenu(null); item.onSelect(entry.current); }}>
            <item.icon size={16} className={item.danger ? undefined : "text-ink-secondary"} aria-hidden="true" />{item.label}
          </button>
        ))}
      </div>
  ) : null;

  const node = content && (motion.value?.dialog ? createPortal(content, motion.value.dialog) : <Layer>{content}</Layer>);
  const openAt = (button: HTMLButtonElement) => {
    const box = button.getBoundingClientRect();
    show(button, box.left, box.bottom);
  };
  return { trigger, node, openAt, open: !!menu };
}
