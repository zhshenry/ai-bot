import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";

export function useDisclosureMotion() {
  const [phase, setPhase] = useState<"closed" | "open" | "closing">("closed");
  const open = phase === "open";
  const panel = useRef<HTMLDivElement>(null);
  const motion = "duration-200 ease-[cubic-bezier(0.32,0,0.2,1)] motion-reduce:transition-none [[data-reduced-motion=true]_&]:transition-none";
  useLayoutEffect(() => {
    if (phase !== "closing") return;
    const transitions = panel.current!.getAnimations();
    if (!transitions.length) { setPhase("closed"); return; }
    let cancelled = false;
    void Promise.allSettled(transitions.map(item => item.finished)).then(() => {
      if (!cancelled) setPhase("closed");
    });
    return () => { cancelled = true; };
  }, [phase]);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape" && open) { event.stopPropagation(); setPhase("closing"); trigger.current?.focus(); }
  };
  return {
    open, mounted: phase !== "closed", onKeyDown,
    triggerProps: {
      ref: trigger, "aria-expanded": open, "aria-controls": id,
      onClick: () => setPhase(open ? "closing" : "open"),
    },
    arrowClass: `shrink-0 transition-transform ${motion}`,
    panelProps: {
      id, ref: panel, inert: !open,
      className: `grid overflow-clip transition-[grid-template-rows,opacity] ${motion} ${open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"}`,
    },
  };
}
