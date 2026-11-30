import { CALL_MODES, effectiveCallMode, setCallMode, useCallMode } from "@/lib/call-mode";
import { callCapabilityHelp } from "@/lib/call-capability";
import { listensHere, missingListenKey, speechBridge } from "@/lib/speech";
import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";
import { useDesktopCapabilities } from "../DesktopCapabilities";
import { SettingRow } from "../SettingsPrimitives";
import { Select } from "../Select";

export function DeviceCallModeRow() {
  const config = useStoreSelector(state => state.config);
  const { capabilities, ready } = useDesktopCapabilities();
  const stored = useCallMode();
  const turnsHere = !ready || listensHere(capabilities, config);
  const value = effectiveCallMode(stored, { turnsHere, canLive: true });
  const help = turnsHere ? null : callCapabilityHelp(capabilities, Boolean(speechBridge(config)?.speechStart), missingListenKey(capabilities, config));
  return <SettingRow title={t("call.mode.default")} subtitle={help ? `${t("settings.general.deviceScope")} · ${help.reason}` : t("settings.general.deviceScope")}>
    <Select size="sm" variant="ghost" value={value} aria-label={t("call.mode.default")} onChange={event => setCallMode(event.target.value === "turns" ? "turns" : "live")}>
      {CALL_MODES.map(mode => <option key={mode.id} value={mode.id} disabled={mode.id === "turns" && !turnsHere}>{t(mode.label)}</option>)}
    </Select>
  </SettingRow>;
}
