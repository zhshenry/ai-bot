import { useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { DEFAULT_BOT_COLOR } from "../../../shared/default-bot";
import { MausAvatar } from "../Avatar";
import icons from "./island-icons.svg?no-inline";
import "./island-mascot.css";

type IconName = "folder" | "file" | "plus" | "copy" | "check" | "more" | "pin" | "pinned" | "settings" | "close" | "top" | "left" | "right" | "open" | "chat" | "messages" | "send";

export function IslandIcon({ name, size = 16 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 256 256" fill="currentColor" aria-hidden="true"><use href={icons + "#" + name} /></svg>;
}

export function IslandMascot({ moving = false }: { moving?: boolean }) {
  return <span className="island-mascot" aria-hidden="true"><MausAvatar color={DEFAULT_BOT_COLOR} animated={moving} trackPointer={false} /></span>;
}

export function IconButton({ label, className = "", onClick, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button type="button" className={"icon-button " + className} title={label} aria-label={label} onClick={onClick} {...props} />;
}

export function IslandMenu({ label, icon = "more", dock = false, active = true, children }: {
  label: string; icon?: IconName; dock?: boolean; active?: boolean; children: (close: () => void) => ReactNode;
}) {
  const id = useId(), trigger = useRef<HTMLButtonElement>(null), popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const menu = popup.current, anchor = trigger.current;
    if (!open || !menu || !anchor) return;
    const box = anchor.getBoundingClientRect();
    const left = dock ? box.left : box.right - menu.offsetWidth;
    menu.style.left = Math.max(8, Math.min(left, innerWidth - menu.offsetWidth - 8)) + "px";
    const top = box.bottom + menu.offsetHeight + 6 > innerHeight - 8 ? box.top - menu.offsetHeight - 6 : box.bottom + 6;
    menu.style.top = Math.max(8, Math.min(top, innerHeight - menu.offsetHeight - 8)) + "px";
    (menu.querySelector<HTMLButtonElement>('[aria-checked="true"]') ?? menu.querySelector<HTMLButtonElement>("button:enabled"))?.focus({ preventScroll: true });
    const dismiss = () => menu.hidePopover();
    window.addEventListener("resize", dismiss);
    return () => window.removeEventListener("resize", dismiss);
  }, [open, dock]);
  useEffect(() => { if (!active) popup.current?.hidePopover(); }, [active]);
  const close = () => { popup.current?.hidePopover(); trigger.current?.focus({ preventScroll: true }); };
  return <span className={dock ? "island-dock-select" : "island-shelf-options"}>
    <button type="button" ref={trigger} className={dock ? "select-trigger icon-button" : "icon-button island-shelf-menu-trigger"} title={label} aria-label={label} aria-haspopup="menu" aria-expanded={open} aria-controls={id} onClick={() => popup.current?.togglePopover()}
      onKeyDown={event => { if (event.key === "ArrowDown") { event.preventDefault(); popup.current?.showPopover(); } }}>
      <span><IslandIcon name={icon} size={dock ? 17 : 16} /></span>
    </button>
    <div ref={popup} id={id} role="menu" aria-label={label} popover="auto" className={dock ? "island-shelf-menu island-dock-menu" : "island-shelf-menu"}
      onToggle={event => setOpen(event.newState === "open")} onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
        if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
        const index = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      }}>{children(close)}</div>
  </span>;
}
