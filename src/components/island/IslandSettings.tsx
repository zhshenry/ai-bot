import { useEffect, useState } from "react";
import { t } from "@/lib/i18n";
import { SettingRow, SettingsGroup, SettingsRows, Switch } from "../SettingsPrimitives";
import { Select } from "../Select";
import type { IslandSettings as Preferences } from "../../../shared/desktop-island.mjs";
import { useIslandState } from "./island-state";

export function IslandSettings() {
  const { state, error } = useIslandState();
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false), [offset, setOffset] = useState("");
  const api = window.ogb?.island, settings = state?.settings;
  const storedOffset = settings?.topOffset;
  useEffect(() => { if (storedOffset !== undefined) setOffset(String(storedOffset)); }, [storedOffset]);
  if (!api) return null;
  const patch = async (values: Partial<Preferences>) => {
    setBusy(true); setFailed(false);
    try { await api.patch(values); } catch { setFailed(true); } finally { setBusy(false); }
  };
  const saveOffset = () => {
    const value = Number(offset);
    if (!offset.trim() || !Number.isInteger(value) || value < 0 || value > 300) { setOffset(String(settings?.topOffset ?? 0)); return; }
    if (value !== settings?.topOffset) void patch({ topOffset: value });
  };
  return <SettingsGroup label={t("island.title")} block="island">
    {settings && state && <SettingsRows>
      <SettingRow title={t("island.show")}><Switch aria-label={t("island.show")} checked={settings.enabled} disabled={busy || !!state.error} onClick={() => void patch({ enabled: !settings.enabled })} /></SettingRow>
      <SettingRow title={t("island.display")}>{state.displays.length > 1 ? <Select aria-label={t("island.display")} value={state.displays.some(d => d.id === settings.displayId) ? String(settings.displayId) : ""} disabled={busy} onChange={event => void patch({ displayId: event.target.value ? Number(event.target.value) : null })}>
        <option value="">{t("island.primaryDisplay")}</option>{state.displays.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}</Select> : <span>{state.displays[0]?.label}</span>}</SettingRow>
      <SettingRow title={t("island.edgeGap")}><label className="flex items-center gap-2"><input className="ui-input w-20" type="number" min={0} max={300} step={1} aria-label={t("island.edgeGap")} value={offset} disabled={busy}
        onChange={event => setOffset(event.target.value)} onBlur={saveOffset} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} />px</label></SettingRow>
      {([["hoverPreview", "island.hover"], ["hideFullscreen", "island.hideFullscreen"], ["reducedMotion", "island.reduceMotion"], ["clearFilesOnExit", "island.clearOnExit"]] as const).map(([key, label]) =>
        <SettingRow key={key} title={t(label)}><Switch aria-label={t(label)} checked={settings[key]} disabled={busy || !!state.error || key === "hideFullscreen" && !state.fullscreenDetection} onClick={() => void patch({ [key]: !settings[key] })} /></SettingRow>)}
    </SettingsRows>}
    {(failed || error || state?.error) && <p role="alert">{t("island.failed")}</p>}
  </SettingsGroup>;
}
