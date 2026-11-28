

import { useState } from "react";
import { productName } from "@/lib/brand";
import { desktopAppVersion } from "@/lib/app-links";
import { t, tFromServer } from "@/lib/i18n";
import { useStoreDispatch } from "@/state/store-select";
import { AboutDialog } from "../../AboutDialog";
import { IslandSettings } from "../../island/IslandSettings";
import { FeedbackDialog } from "../../feedback/FeedbackDialog";
import { AwayEmailsSetting } from "../../AwayEmailsSetting";
import { ChatWidthRow, FontRow } from "../../AppearanceSelectRows";
import { ColorUserBubblesRow, FollowUpRow, LanguageRow, ReplayWelcomeTourRow, SendKeyRow, ToolCallsRow, UpdatesRow } from "../../AppSettingsRows";
import { DiagnosticsRow } from "../../DiagnosticsRow";
import { NotificationRows } from "../../NotificationSettingsRows";
import { OpenAtLoginRow } from "../../OpenAtLoginRow";
import { PinnedPanelsSettings } from "../../PinnedPanelsSettings";
import { SettingRow, SettingsGroup, SettingsLinkRow, SettingsRows, Switch } from "../../SettingsPrimitives";
import { SkinPicker } from "../../SkinPicker";
import { OnosanMaterialRow } from "../../OnosanMaterialRow";
import { WindowFrameRow } from "../../WindowFrameRow";
import { useSkinChoice, SKINS } from "@/lib/skins";
import { AccountPage } from "./AccountPages";
import { PeoplePage, InstallationsPage } from "./DataPages";
import { FeatureRow } from "./FeaturesPage";
import { BackgroundRunRow } from "../BackgroundRunRow";
import { DeviceCallModeRow } from "../DeviceCallModeRow";
import { versionLine } from "../settings-context";
import { useSettingsShell } from "../settings-shell";
import { InertRow } from "../inert";
import { AdvancedSection } from "../AdvancedSection";

export function AppPage() {
  const { ctx } = useSettingsShell();
  const dispatch = useStoreDispatch();
  const [about, setAbout] = useState(false);
  const [feedback, setFeedback] = useState(false);
  const desk = ctx.desktop && !ctx.client;
  const appVersionLine = versionLine(desktopAppVersion());
  return <>
    <AccountPage />
    <PersonalizationPage />
    <SettingsGroup label={t("settings.general.voice")} block="call"><SettingsRows><DeviceCallModeRow /></SettingsRows></SettingsGroup>
    <GeneralSettings />
    <SettingsGroup label={t("sidebar.menu.helpShort")} block="help">
      <SettingsRows>
        <SettingsLinkRow title={t("sidebar.menu.feedback")} subtitle={t("feedback.entry")} onClick={() => setFeedback(true)} />
        {(<SettingsLinkRow title={t("sidebar.menu.shortcuts")} onClick={() => { dispatch({ type: "toggleAppSettings", open: false }); dispatch({ type: "toggleShortcuts", open: true }); }} />)}
        {(!ctx.client) && <ReplayWelcomeTourRow />}
        {desk && true && (window.ogb?.exportDiagnostics ? <DiagnosticsRow simple /> : <InertRow title={t("settings.app.diagnostics")}
          control={<button type="button" className="ui-button" tabIndex={-1}>{t("settings.diagnostics.export")}</button>} />)}
        <div data-settings-block="about" className="contents">
          <SettingsLinkRow title={t("settings.app.about", { app: productName() })} onClick={() => setAbout(true)} />
        </div>
      </SettingsRows>
    </SettingsGroup>
    {(ctx.organization || ctx.installations || ctx.team || (!ctx.desktop && !ctx.cloud)) && <AdvancedSection anchor="administration" also={["members", "bot-access", "installations", "organization"]}>
      <PeoplePage />
      {ctx.installations && <div data-settings-block="installations"><InstallationsPage /></div>}
    </AdvancedSection>}
    <SettingsGroup label={t("settings.updates.title")} block="updates"><SettingsRows>{desk ? <UpdatesRow title={appVersionLine} /> : <SettingRow title={appVersionLine} subtitle={t("settings.updates.desktopOnly")}>{null}</SettingRow>}</SettingsRows></SettingsGroup>
    <AboutDialog open={about} onClose={() => setAbout(false)} />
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
    <SettingsGroup label={t("settings.general.display")} block="features"><SettingsRows><FeatureRow name="roomFeed" /><FeatureRow name="teamBoard" /></SettingsRows></SettingsGroup>
    <AdvancedSection anchor="appearance" label={t("settings.general.layout")}><SettingsGroup label={t("settings.appearance.layout")} block="appearance">
      <SettingsRows>
        <WindowFrameRow />
      </SettingsRows>
    </SettingsGroup></AdvancedSection>
    {ctx.desktop && !ctx.client && <IslandSettings />}
    {(<PinnedPanelsSettings />)}
  </>;
}
