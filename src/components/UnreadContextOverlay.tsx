import { useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { isRowOffscreen, unreadContextMessage } from "@/lib/unread-context";
import type { Message } from "@/state/store";
import { UnreadContextCard } from "./UnreadContextCard";

function sourceRow(scroller: HTMLElement, id: string) {
  const wrapper = [...scroller.querySelectorAll<HTMLElement>("[data-mid]")].find(row => row.dataset.mid === id);
  return wrapper?.querySelector("[data-message-row]") ?? wrapper?.lastElementChild;
}

function visibleArea(scroller: HTMLElement) {
  const bounds = scroller.getBoundingClientRect();
  const style = getComputedStyle(scroller);
  const top = bounds.top + (parseFloat(style.scrollPaddingTop) || 0);
  const bottom = bounds.bottom - (parseFloat(style.scrollPaddingBottom) || 0);
  return { top, bottom, height: bottom - top };
}

export function UnreadContextOverlay({ messages, windowedMessages, unreadMessageId, scrollRef, visitKey, onJump }: {
  messages: readonly Message[];
  windowedMessages: readonly Message[];
  unreadMessageId?: string | null;
  scrollRef: RefObject<HTMLDivElement | null>;
  visitKey: string;
  onJump: (messageId: string) => void;
}) {
  const unreadContext = useMemo(() => unreadContextMessage(messages, unreadMessageId), [messages, unreadMessageId]);
  const unreadContextKey = unreadContext ? `${visitKey}:${unreadContext.id}` : null;
  const decided = useRef<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const messageId = unreadContext?.id;
  const inWindow = Boolean(messageId && windowedMessages.some(message => message.id === messageId));
  useEffect(() => {
    if (!messageId || !unreadContextKey || decided.current === unreadContextKey) return;
    if (!inWindow) {
      decided.current = unreadContextKey;
      setShown(unreadContextKey);
      return;
    }
    const frame = requestAnimationFrame(() => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      const row = sourceRow(scroller, messageId);
      decided.current = unreadContextKey;
      setShown(isRowOffscreen(row?.getBoundingClientRect() ?? null, visibleArea(scroller)) ? unreadContextKey : null);
    });
    return () => cancelAnimationFrame(frame);
  }, [messageId, unreadContextKey, inWindow, scrollRef]);

  useEffect(() => {
    if (!messageId || shown !== unreadContextKey) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShown(null);
    };
    window.addEventListener("keydown", onKey);
    const scroller = scrollRef.current;
    const row = inWindow && scroller && sourceRow(scroller, messageId);
    const check = () => {
      if (!row || !scroller) return;
      const bounds = row.getBoundingClientRect();
      const area = visibleArea(scroller);
      if (bounds.height > 0 && area.height > 0 && !isRowOffscreen(bounds, area)) setShown(null);
    };
    const observer = row && scroller ? new ResizeObserver(check) : null;
    if (row && scroller) {
      observer?.observe(scroller);
      scroller.addEventListener("scroll", check, { passive: true });
    }
    return () => {
      window.removeEventListener("keydown", onKey);
      scroller?.removeEventListener("scroll", check);
      observer?.disconnect();
    };
  }, [messageId, shown, unreadContextKey, inWindow, scrollRef]);

  if (!unreadContext || shown !== unreadContextKey) return null;
  return (
    <UnreadContextCard
      message={unreadContext}
      onJump={() => { onJump(unreadContext.id); setShown(null); }}
      onClose={() => setShown(null)}
    />
  );
}
