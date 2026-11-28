import { useEffect, useRef, useState } from "react";
import { listenLiveFrames } from "@/lib/live-events";
import { fetchTrace } from "@/lib/usage-trace";
import type { TraceDetail } from "../../../shared/usage-trace";

/** Refetches at most this often while the run is live; the now-line ticks in between. */
const LIVE_REFRESH_MS = 1_000;

/** Loads one trace and keeps it current from the runtime events the app already receives. */
export function useTrace(id: string, at?: number, revision?: string): { detail: TraceDetail | null; error: string | null; now: number } {
  const [detail, setDetail] = useState<TraceDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const running = Boolean(detail?.root.running);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const load = useRef<() => void>(() => {});
  const previous = useRef("");

  useEffect(() => {
    let current = true;
    load.current = () => {
      void fetchTrace(id, at)
        .then((next) => { if (current) { setDetail(next); setError(null); setNow(Date.now()); } })
        .catch((cause) => { if (current) setError(cause instanceof Error ? cause.message : String(cause)); });
    };
    const key = `${id}:${at}`;
    if (previous.current !== key) setDetail(null);
    previous.current = key;
    load.current();
    return () => {
      current = false;
      if (pending.current) clearTimeout(pending.current);
      pending.current = null;
    };
  }, [id, at, revision]);

  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    const stop = listenLiveFrames({
      onFrame: (frame) => {
        if (frame.kind !== "runtime" || pending.current) return;
        pending.current = setTimeout(() => { pending.current = null; load.current(); }, LIVE_REFRESH_MS);
      },
      onMissedFrames: () => load.current(),
    });
    return () => { clearInterval(tick); stop(); };
  }, [running]);

  return { detail, error, now };
}

