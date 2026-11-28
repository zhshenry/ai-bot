import { useEffect } from "react";
import { useReportCallPresence } from "@/lib/call-presence";
import { handleLiveCallKey, onLiveStreamConnected, onServerCall } from "@/lib/live-call-media";
import { useStore } from "@/state/store";

export function LiveCallHost() {
  const { state } = useStore();
  useReportCallPresence();
  useEffect(() => onServerCall(state.liveCall), [state.liveCall]);
  useEffect(() => onLiveStreamConnected(state.connected), [state.connected]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (handleLiveCallKey(event)) event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return null;
}
