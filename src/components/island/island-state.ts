import { useEffect, useState } from "react";
import type { IslandState } from "../../../shared/desktop-island.mjs";

export function useIslandState() {
  const [state, setState] = useState<IslandState>();
  const [error, setError] = useState(false);
  useEffect(() => {
    const bridge = window.ogb?.island;
    if (!bridge) return;
    let alive = true, updated = false;
    const stop = bridge.onChanged(value => { if (alive) { updated = true; setState(value); } });
    void bridge.state().then(value => { if (alive && !updated) setState(value); }, () => { if (alive) setError(true); });
    return () => { alive = false; stop(); };
  }, []);
  return { state, error };
}
