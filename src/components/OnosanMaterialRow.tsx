import { useSyncExternalStore } from "react";
import { t } from "@/lib/i18n";
import { ONOSAN_MATERIALS, applyOnosanMaterial, isOnosanSkin, readOnosanMaterial, subscribeOnosanMaterial } from "@/lib/onosan-appearance";
import { useSkinChoice } from "@/lib/skins";
import { SettingRow } from "./SettingsPrimitives";
import { Select } from "./Select";

export function OnosanMaterialRow() {
  const current = useSyncExternalStore(subscribeOnosanMaterial, readOnosanMaterial, readOnosanMaterial);
  const skin = useSkinChoice();
  const supported = isOnosanSkin(skin);
  const unavailable = supported ? undefined : t("settings.onosan.material.myThemesOnly");
  return (
    <SettingRow title={t("settings.onosan.material")} inert={unavailable} inertText={unavailable}>
      <Select size="sm" className="w-full max-w-[240px]" value={current} disabled={!supported} aria-label={t("settings.onosan.material")}
        onChange={(event) => {
          const value = ONOSAN_MATERIALS.find((id) => id === event.target.value);
          if (value) applyOnosanMaterial(value);
        }}>
        {ONOSAN_MATERIALS.map((id) => <option key={id} value={id}>{t(`settings.onosan.material.${id}`)}</option>)}
      </Select>
    </SettingRow>
  );
}
