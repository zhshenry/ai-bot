import { useEffect, useRef, useState } from "react";
import type { FeedbackBridge, FeedbackLoginState } from "../../../shared/feedback.mjs";

const activePhases = new Set(["checking", "requesting", "waiting", "scanned", "verifying"]);
export function useWelinkLogin(bridge: FeedbackBridge | undefined, path: string | undefined, enabled: boolean) {
  const [state, setState] = useState<FeedbackLoginState>({ phase: "unknown", message: "" });
  const revision = useRef(0), current = useRef(state), mounted = useRef(false);
  const update = (value: FeedbackLoginState) => { current.current = value; setState(value); };
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    if (!bridge || !enabled || !path) { update({ phase: "unknown", message: "" }); return; }
    let active = true;
    const unsubscribe = bridge.onLoginState(value => { revision.current++; if (active) update(value); });
    const generation = ++revision.current;
    update({ phase: "checking", message: "" });
    void bridge.checkLogin().then(value => { if (active && generation === revision.current) update(value); }, () => {
      if (active && generation === revision.current) update({ phase: "error", message: "" });
    });
    return () => {
      active = false; revision.current++; unsubscribe();
      if (activePhases.has(current.current.phase)) void bridge.cancelLogin().catch(() => {});
    };
  }, [bridge, path, enabled]);
  const action = async (invoke: () => Promise<FeedbackLoginState>) => {
    const generation = revision.current, next = await invoke();
    if (mounted.current && generation === revision.current) update(next);
  };
  return { state, action, active: activePhases.has(state.phase) };
}
