import { t } from "@/lib/i18n";
import { ExperimentalFeaturesRow } from "../../AppSettingsRows";
import { NewBrowserSettings, useConfigSave } from "../../BrowserSettingsRows";
import { MoreText, SettingRow, SettingsGroup, SettingsRows, Switch } from "../../SettingsPrimitives";
import { canConfigureIntelligentUi } from "../settings-index";
import { useSettingsShell } from "../settings-shell";

function IntelligentUiSettings() {
  const { ctx } = useSettingsShell();
  const { saving, error, save } = useConfigSave();
  if (!canConfigureIntelligentUi(ctx)) return null;
  return (
    <SettingsGroup label={t("settings.experimental.chatSection")} block="intelligent-ui">
      <SettingsRows>
        <SettingRow title={t("settings.experimental.intelligentUi")} tag={t("settings.early.tag")}
          subtitle={<MoreText short={t("settings.experimental.intelligentUiShort")} long={t("settings.experimental.intelligentUiDetail")} />}
          message={error ? <span role="alert" className="text-danger">{error}</span> : undefined}>
          <Switch
            checked={ctx.intelligentUi === true}
            aria-label={t("settings.experimental.intelligentUi")}
            disabled={saving}
            onClick={() => void save({ features: { intelligentUi: !ctx.intelligentUi } })}
            className="disabled:cursor-wait disabled:opacity-50"
          />
        </SettingRow>
      </SettingsRows>
    </SettingsGroup>
  );
}

export function BetaPage() {
  const { ctx } = useSettingsShell();
  return <>
    <IntelligentUiSettings />
    {!(ctx.team && !ctx.admin) && <SettingsGroup label={t("settings.desktops.browserSection")} block="new-browser">
      <SettingsRows><NewBrowserSettings /></SettingsRows>
    </SettingsGroup>}
    <div data-settings-block="early"><ExperimentalFeaturesRow /></div>
  </>;
}
