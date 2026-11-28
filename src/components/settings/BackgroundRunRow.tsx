import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { SettingRow, Switch } from "../SettingsPrimitives";

export function BackgroundRunRow() {
  const bridge = window.ogb?.alwaysOnHome;
  const [state, setState] = useState<AlwaysOnHomeState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    void bridge?.state().then(value => { if (active) setState(value); }, () => { if (active) setError(true); });
    return () => { active = false; };
  }, [bridge]);
  const save = async () => {
    if (!bridge || !state || busy) return;
    setBusy(true);
    setError(false);
    try { setState(await bridge.set(!state.on)); }
    catch { setError(true); }
    finally { setBusy(false); }
  };
  return <SettingRow title={t("settings.general.background")} subtitle={t("settings.general.backgroundLine")}
    message={error ? <span role="alert" className="text-danger">{t("alwaysOn.failed")}</span> : null}>
    <Switch aria-label={t("settings.general.background")} checked={state?.on ?? false} disabled={!state || busy} onClick={() => void save()} />
  </SettingRow>;
}
