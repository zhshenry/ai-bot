import { t } from "@/lib/i18n";
import { ExperimentalFeaturesRow } from "../../AppSettingsRows";
import { NewBrowserSettings } from "../../BrowserSettingsRows";
import { SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { useSettingsShell } from "../settings-shell";

export function BetaPage() {
  const { ctx } = useSettingsShell();
  return <>
    {!(ctx.team && !ctx.admin) && <SettingsGroup label={t("settings.desktops.browserSection")} block="new-browser">
      <SettingsRows><NewBrowserSettings /></SettingsRows>
    </SettingsGroup>}
    <div data-settings-block="early"><ExperimentalFeaturesRow /></div>
  </>;
}
