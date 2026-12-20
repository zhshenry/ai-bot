import { useState } from "react";
import { t } from "@/lib/i18n";
import { SettingRow, SettingsGroup, SettingsRows, Switch } from "../SettingsPrimitives";
import { Select } from "../Select";
import type { IslandSettings as Preferences } from "../../../shared/desktop-island.mjs";
import { useIslandState } from "./island-state";

export function IslandSettings() {
  const { state, error } = useIslandState();
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false);
  const api = window.ogb?.island, settings = state?.settings;
  if (!api) return null;
  const patch = async (values: Partial<Preferences>) => {
    setBusy(true); setFailed(false);
    try { await api.patch(values); } catch { setFailed(true); } finally { setBusy(false); }
  };
  return <SettingsGroup label={t("island.title")} block="island">
    {settings && state && <SettingsRows>
      <SettingRow title={t("island.show")}><Switch aria-label={t("island.show")} checked={settings.enabled} disabled={busy || !!state.error} onClick={() => void patch({ enabled: !settings.enabled })} /></SettingRow>
      <SettingRow title={t("island.display")}>{state.displays.length > 1 ? <Select aria-label={t("island.display")} value={state.displays.some(d => d.id === settings.displayId) ? String(settings.displayId) : ""} disabled={busy} onChange={event => void patch({ displayId: event.target.value ? Number(event.target.value) : null })}>
        <option value="">{t("island.primaryDisplay")}</option>{state.displays.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}</Select> : <span className="text-[14px]">{state.displays[0]?.label}</span>}</SettingRow>
      {([["hoverPreview", "island.hover"], ["hideFullscreen", "island.hideFullscreen"], ["reducedMotion", "island.reduceMotion"], ["clearFilesOnExit", "island.clearOnExit"]] as const).map(([key, label]) =>
        <SettingRow key={key} title={t(label)}><Switch aria-label={t(label)} checked={settings[key]} disabled={busy || !!state.error || key === "hideFullscreen" && !state.fullscreenDetection} onClick={() => void patch({ [key]: !settings[key] })} /></SettingRow>)}
    </SettingsRows>}
    {(failed || error || state?.error) && <p role="alert">{t("island.failed")}</p>}
  </SettingsGroup>;
}
