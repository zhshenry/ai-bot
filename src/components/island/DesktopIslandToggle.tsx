import { useState } from "react";
import { t } from "@/lib/i18n";
import { IslandMascot } from "./IslandControls";
import { useIslandState } from "./island-state";

export function DesktopIslandToggle() {
  const { state, error } = useIslandState();
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  if (!window.ogb?.island) return null;
  return <div className="relative flex items-center">
    <button type="button" data-island-toggle="" aria-label={t("island.toggle")} aria-pressed={state?.settings.enabled ?? false}
      disabled={busy || !state || !!state.error} title={t(state?.settings.enabled ? "island.hide" : "island.show")}
      onClick={async () => { if (!state) return; setBusy(true); setFailed(false); try { await window.ogb!.island!.patch({ enabled: !state.settings.enabled }); } catch { setFailed(true); } finally { setBusy(false); } }}>
      <IslandMascot />
    </button>
    {(failed || error || state?.error) && <span role="alert" className="absolute right-0 top-9 z-50 w-60 rounded-lg bg-menu p-3 text-[12px] text-danger shadow-lg">{t("island.storageError")}</span>}
  </div>;
}
