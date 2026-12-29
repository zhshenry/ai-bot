import { rowsInView } from "@/lib/transcript-follow";
import type { Message } from "./store";

let serial = 0;
const waiting = new WeakMap<object, (scroller: HTMLElement, list: HTMLElement) => void>();

export function timeHistoryPage(automatic: boolean) {
  const sample = { page: ++serial, source: automatic ? "auto" : "scroll" };
  const started = performance.now();
  console.debug("[AI Bot history]", { ...sample, phase: "request" });
  return (rows?: Message[]) => {
    const parsed = performance.now();
    console.debug("[AI Bot history]", {
      ...sample, phase: rows ? "response" : "failed", requestMs: Math.round(parsed - started), count: rows?.length ?? 0,
    });
    const first = rows?.[0];
    if (!first || typeof requestAnimationFrame === "undefined") return;
    let drawn: { scroller: HTMLElement; list: HTMLElement; commitMs: number } | undefined;
    waiting.set(first, (scroller, list) => {
      drawn ??= { scroller, list, commitMs: Math.round(performance.now() - parsed) };
    });
    requestAnimationFrame(() => {
      waiting.delete(first);
      if (!drawn?.list.isConnected) return;
      const { scroller, list, commitMs } = drawn;
      const text = new Set(rows.filter(row => row.kind === "text").map(row => row.id));
      console.debug("[AI Bot history]", {
        ...sample, phase: "frame", commitMs, totalMs: Math.round(performance.now() - started),
        textMounted: Array.from(list.querySelectorAll<HTMLElement>("[data-mid]")).some(row => text.has(row.dataset.mid!)),
        textInView: rowsInView(scroller, list).some(row => text.has(row.rowId)),
      });
    });
  };
}

export function historyCommitted(first: object | undefined, scroller: HTMLElement | null, list: HTMLElement | null) {
  if (first && scroller && list) waiting.get(first)?.(scroller, list);
}
