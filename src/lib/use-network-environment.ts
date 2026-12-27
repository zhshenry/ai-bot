import { useEffect, useState } from "react";
import type { NetworkEnvironmentKind } from "../../electron/network-environment.mjs";

export type NetworkStatus = NetworkEnvironmentKind | "checking";

export function useNetworkEnvironment(enabled: boolean): NetworkStatus | null {
  const [status, setStatus] = useState<NetworkStatus>("checking");
  useEffect(() => {
    if (!enabled) {
      setStatus("checking");
      return;
    }
    const bridge = window.ogb?.networkEnvironment;
    if (!bridge) { setStatus("unknown"); return; }
    let alive = true, latest = 0;
    const read = (force = false) => {
      const id = ++latest;
      if (force) setStatus("checking");
      void bridge.state(force).then((value) => {
        if (alive && id === latest) setStatus(value.kind);
      }, () => { if (alive && id === latest) setStatus("unknown"); });
    };
    setStatus("checking");
    read();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") read(); }, 5_000);
    const recheck = () => read(true);
    window.addEventListener("focus", recheck);
    window.addEventListener("online", recheck);
    window.addEventListener("offline", recheck);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", recheck);
      window.removeEventListener("online", recheck);
      window.removeEventListener("offline", recheck);
    };
  }, [enabled]);
  return enabled ? status : null;
}
