

import { useState } from "react";
import { t, tFromServer } from "@/lib/i18n";
import { AboutAppInfo } from "../../AboutAppInfo";
import { FeedbackDialog } from "../../feedback/FeedbackDialog";
import { AwayEmailsSetting } from "../../AwayEmailsSetting";
import { ChatWidthRow, FontRow } from "../../AppearanceSelectRows";
import { ColorUserBubblesRow, FollowUpRow, LanguageRow, SendKeyRow, ToolCallsRow, UpdatesRow } from "../../AppSettingsRows";
import { DiagnosticsRow } from "../../DiagnosticsRow";
import { NotificationRows } from "../../NotificationSettingsRows";
import { OpenAtLoginRow } from "../../OpenAtLoginRow";
import { SettingRow, SettingsGroup, SettingsLinkRow, SettingsRows, Switch } from "../../SettingsPrimitives";
import { SkinPicker } from "../../SkinPicker";
import { OnosanMaterialRow } from "../../OnosanMaterialRow";
import { useSkinChoice, SKINS } from "@/lib/skins";
import { AccountPage } from "./AccountPages";
import { PeoplePage, InstallationsPage } from "./DataPages";
import { FeatureRow } from "./FeaturesPage";
import { BackgroundRunRow } from "../BackgroundRunRow";
import { DeviceCallModeRow } from "../DeviceCallModeRow";
import { pageById } from "../settings-index";
import { useSettingsShell } from "../settings-shell";
import { InertRow } from "../inert";
import { AdvancedSection } from "../AdvancedSection";

export function AppPage() {
  const { ctx } = useSettingsShell();
  return <>
    <AccountPage />
    <PersonalizationPage />
    {!pageById("ai").when(ctx) && <SettingsGroup label={t("settings.general.voice")} block="call"><SettingsRows><DeviceCallModeRow /></SettingsRows></SettingsGroup>}
    <GeneralSettings />
    {(ctx.organization || ctx.installations || ctx.team || (!ctx.desktop && !ctx.cloud)) && <AdvancedSection anchor="administration" also={["members", "bot-access", "installations", "organization"]}>
      <PeoplePage />
      {ctx.installations && <div data-settings-block="installations"><InstallationsPage /></div>}
    </AdvancedSection>}
  </>;
}

export function AboutPage() {
  const { ctx } = useSettingsShell();
  const [feedback, setFeedback] = useState(false);
  const desk = ctx.desktop && !ctx.client;
  return <>
    <AboutAppInfo />
    <SettingsGroup block="updates"><SettingsRows>{desk ? <UpdatesRow /> : <SettingRow title={t("settings.updates.title")} subtitle={t("settings.updates.desktopOnly")}>{null}</SettingRow>}</SettingsRows></SettingsGroup>
    <SettingsGroup label={t("sidebar.menu.helpShort")} block="help">
      <SettingsRows>
        <SettingsLinkRow title={t("sidebar.menu.feedback")} subtitle={t("feedback.entry")} onClick={() => setFeedback(true)} />
        {desk && true && (window.ogb?.exportDiagnostics ? <DiagnosticsRow simple /> : <InertRow title={t("settings.app.diagnostics")}
          control={<button type="button" className="ui-button" tabIndex={-1}>{t("settings.diagnostics.export")}</button>} />)}
      </SettingsRows>
    </SettingsGroup>
    {feedback && <FeedbackDialog onClose={() => setFeedback(false)} />}
  </>;
}

export function PersonalizationPage() {
  const { ctx } = useSettingsShell();
  return <SettingsGroup label={t("settings.app.languageNotifications")} block="preferences">
    <SettingsRows selectWidth={208}>
      <LanguageRow simple />
      <NotificationRows simple />
      {ctx.team && !ctx.client && <AwayEmailsSetting row />}
    </SettingsRows>
  </SettingsGroup>;
}

function GeneralSettings() {
  const { ctx } = useSettingsShell();
  return <>
    <SettingsGroup label={t("settings.simple.group.typing")} block="typing">
      <SettingsRows selectWidth={208}>
        <SendKeyRow simple />
        <FollowUpRow simple />
      </SettingsRows>
    </SettingsGroup>
    {ctx.desktop && !ctx.client && (
      <SettingsGroup label={t("settings.general.startup")} block="startup">
        <SettingsRows>{window.ogb?.alwaysOnHome ? <BackgroundRunRow /> : window.ogb?.openAtLogin ? <OpenAtLoginRow simple /> : <InertRow title={t("settings.openAtLogin.title")} control={<Switch checked={false} tabIndex={-1} aria-label={t("settings.openAtLogin.title")} />} />}</SettingsRows>
      </SettingsGroup>
    )}
  </>;
}

function ThemePickerRow({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const choice = useSkinChoice();
  const skin = SKINS.find((skin) => skin.id === choice);
  const current = skin ? tFromServer(`skins.name.${skin.id}`, skin.name) : undefined;
  return (
    <SettingRow title={t("settings.theme.title")} subtitle={current}>
      <button type="button" className="ui-button" aria-expanded={open} data-settings-themes="" onClick={onToggle}>{t(open ? "settings.appearance.hideThemes" : "settings.simple.themes.browse")}</button>
    </SettingRow>
  );
}

export function AppearancePage() {
  const { ctx, anchor } = useSettingsShell();
  const [themes, setThemes] = useState(anchor === "themes");
  return <>
    <SettingsGroup label={t("settings.appearance.look")} block="look">
      <SettingsRows>
        <ThemePickerRow open={themes} onToggle={() => setThemes((open) => !open)} />
        {themes && <div data-settings-block="themes" className="p-4"><SkinPicker /></div>}
        <OnosanMaterialRow />
        <ColorUserBubblesRow simple />
      </SettingsRows>
    </SettingsGroup>
    <SettingsGroup label={t("settings.appearance.chat")} block="chat">
      <SettingsRows>
        {!ctx.client && <ToolCallsRow />}
        {(<ChatWidthRow />)}
        {(<FontRow />)}
      </SettingsRows>
    </SettingsGroup>
    <SettingsGroup label={t("settings.general.display")} block="features"><SettingsRows><FeatureRow name="teamBoard" /></SettingsRows></SettingsGroup>
  </>;
}
