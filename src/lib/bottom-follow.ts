import { useLayoutEffect, type RefObject } from "react";

export const BOTTOM_FOLLOW_THRESHOLD = 4;

interface BottomFollowScroller {
  scrollHeight: number;
  clientHeight: number;
  scrollTop: number;
  scrollTo(options: ScrollToOptions): void;
}

export function createBottomFollower() {
  let frame: number | undefined;
  let last: number | undefined;
  function stop() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = last = undefined;
  }
  function follow(scroller: BottomFollowScroller, following: boolean, smooth = false): boolean {
    if (!following || !smooth) {
      stop();
      if (following) scroller.scrollTo({ top: scroller.scrollHeight });
      return following;
    }
    function step(now: number) {
      frame = undefined;
      const gap = scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
      if (gap <= 1) {
        if (gap > 0) scroller.scrollTop += gap;
        last = undefined;
        return;
      }
      const elapsed = last === undefined ? 16 : Math.min(40, now - last);
      last = now;
      scroller.scrollTop += Math.max(1, gap * (1 - Math.exp(-elapsed / 75)));
      frame = requestAnimationFrame(step);
    }
    if (frame === undefined) frame = requestAnimationFrame(step);
    return true;
  }
  return { follow, stop };
}

/** Calls `onResize` whenever the transcript's content changes size: a reply growing inside its last row included. */
export function useBottomFollowResize(
  scrollRef: RefObject<HTMLElement | null>,
  transcriptRef: RefObject<HTMLElement | null>,
  observeKey: string | null,
  onResize: () => void,
): void {
  useLayoutEffect(() => {
    const scroller = scrollRef.current;
    const transcript = transcriptRef.current;
    if (!scroller || !transcript || observeKey === null) return;

    const observer = new ResizeObserver(onResize);
    observer.observe(transcript);
    return () => observer.disconnect();
  }, [observeKey, onResize, scrollRef, transcriptRef]);
}
