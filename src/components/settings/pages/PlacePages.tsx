

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { AccountMemoryDialog } from "../../TeamMemoryDialog";
import { t } from "@/lib/i18n";
import { skillsLibraryEnabled } from "@/lib/feature-flags";
import { useStoreSelector } from "@/state/store-select";
import { AdminOnly } from "../../AdminOnly";
import { PausedBotsButton } from "../../AwakeBotsPicker";
import { BrowserProxyRow, BuiltInBrowserRow, ServerSitesRow } from "../../BrowserSettingsRows";
import { CustomDomainSettings } from "../../CustomDomainSettings";
import { DecisionModelSettings } from "../../DecisionModelSettings";
import { PiModelSettings } from "../../PiModelSettings";
import { ImageGenerationSettings } from "../../ImageGenerationSettings";
import { SpeechServiceSettings } from "../../ai-services/SpeechServiceSettings";
import { RealtimeServiceSettings } from "../../ai-services/RealtimeServiceSettings";
import { LocalComputerSection } from "../../LocalComputerSection";
import { McpCallTimeoutSettings } from "../../McpCallTimeoutSettings";
import { EveryBotRules } from "../../EveryBotRules";
import { RoomTurnTimeoutSettings } from "../../RoomTurnTimeoutSettings";
import { SavedStepsRow } from "../../SavedStepsRow";
import { Card, SettingRow, SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import type { KeySectionId } from "../../keys/key-catalog";
import { DesktopKinds } from "../DesktopKinds";
import { DeviceCallModeRow } from "../DeviceCallModeRow";
import { SkillsSection } from "../../SkillsSection";
import { ThreadConcurrencySettings } from "../../ThreadConcurrencySettings";
import { PlaceStatusGroup } from "../PlaceStatusRows";
import { KeysPage } from "../../keys/KeysPage";
import { BrowserProfilesRow } from "../../AppSettingsRows";
import { ServerUpdateRow } from "../../ServerUpdateRow";
import { versionLine } from "../settings-context";
import { useSettingsShell } from "../settings-shell";
import { AdvancedPagePart, AdvancedSection } from "../AdvancedSection";

const GROUPED_NOTE = "aibot-settings-grouped-note";
const GROUPED_DAYS = 30;
const AI_CAPABILITIES: readonly KeySectionId[] = ["servers"];

/** Shown for 30 days to a device that used Settings before it was grouped; never on a new install. */
function useGroupedNote(): [boolean, () => void] {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(GROUPED_NOTE);
      if (raw === "dismissed") return;
      const first = raw ? Number(raw) : null;
      if (first === null) {
        const before = ["aibot-skin", "aibot-advanced-mode", "aibot-send-key"].some((key) => localStorage.getItem(key) !== null);
        if (!before) { localStorage.setItem(GROUPED_NOTE, "dismissed"); return; }
        localStorage.setItem(GROUPED_NOTE, String(Date.now()));
        setShown(true);
        return;
      }
      setShown(Date.now() - first < GROUPED_DAYS * 86_400_000);
    } catch { /* storage may be blocked */ }
  }, []);
  return [shown, () => { setShown(false); try { localStorage.setItem(GROUPED_NOTE, "dismissed"); } catch { /* storage may be blocked */ } }];
}

export function OverviewPage() {
  const { ctx, place } = useSettingsShell();
  
  const [note, dismiss] = useGroupedNote();
  
  return <>
    {note && (
      <SettingsRows>
        <div className="flex min-h-11 items-center gap-6 py-2 pl-4 pr-2" data-settings-grouped-note="">
          <p className="min-w-0 flex-1 text-[14px] leading-5 text-ink">{t(ctx.desktop ? "settings.overview.grouped" : "settings.overview.groupedBrowser", { place: place.name })}</p>
          <button type="button" aria-label={t("settings.dismiss")} onClick={dismiss} className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-secondary hover:bg-menu-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-focus"><X size={14} aria-hidden="true" /></button>
        </div>
      </SettingsRows>
    )}
    {place.kind === "server" && !ctx.client && !window.ogb?.updater && <SettingsGroup label={t("settings.updates.title")} block="version"><SettingsRows><ServerUpdateRow title={versionLine()} /></SettingsRows></SettingsGroup>}
    <PlaceStatusGroup />
    {/* Address: a self-hosted server's own web address, Advanced only. A Cloud's address is MausBot's to manage, so it
        has none here (no administrator or proxy steps for a person who has no server to set up). */}
    {place.kind === "server" && !ctx.client && <AdvancedSection anchor="address"><CustomDomainSettings /></AdvancedSection>}
  </>;
}

export function AiPage() {
  return <>
    <AdminOnly>
      <div data-settings-block="providers" className="flex min-w-0 scroll-mt-4 flex-col gap-[var(--settings-section-gap,24px)]">
        <PiModelSettings />
      </div>
      <SettingsGroup label={t("aiServices.imagesGroup")} block="image-services">
        <AdvancedSection anchor="images" label={t("settings.ai.images")} description={t("imageGen.introShort")}><ImageGenerationSettings showHeading={false} showDescription={false} /></AdvancedSection>
      </SettingsGroup>
      <SettingsGroup label={t("aiServices.voiceCalls")} block="voice-calls">
        <SettingsRows><DeviceCallModeRow /></SettingsRows>
        <AdvancedSection anchor="speech-service" label={t("aiServices.speech")} description={t("aiServices.speechLine")}><SpeechServiceSettings showHeading={false} showDescription={false} /></AdvancedSection>
        <AdvancedSection anchor="realtime-service" label={t("aiServices.realtime")} description={t("aiServices.realtimeLine")}><RealtimeServiceSettings showHeading={false} showDescription={false} /></AdvancedSection>
      </SettingsGroup>
      <SettingsGroup label={t("aiServices.decisionsGroup")} block="decision-services">
        <AdvancedSection anchor="routing" label={t("aiServices.decisionsConfig")} description={t("aiServices.decisionsLine")}><DecisionModelSettings showDescription={false} /></AdvancedSection>
      </SettingsGroup>
      <div data-settings-block="ai-capabilities" className="scroll-mt-4"><KeysPage bare only={AI_CAPABILITIES} /></div>
    </AdminOnly>
  </>;
}

export function BotsPage() {
  const { ctx } = useSettingsShell();
  const config = useStoreSelector((state) => state.config);
  const paused = (config?.pausedBots?.length ?? 0) > 0 && config?.awakeLimit !== undefined;
  const [sharedMemoryOpen, setSharedMemoryOpen] = useState(false);
  return <>
    {paused && <AdvancedPagePart anchor="awake"><SettingsGroup block="awake"><SettingsRows><SettingRow title={t("settings.bots.awakeTitle")} subtitle={t("settings.bots.awakeLine")}><PausedBotsButton /></SettingRow></SettingsRows></SettingsGroup></AdvancedPagePart>}
    {config?.everyBotRules !== undefined && <AdvancedPagePart anchor="rules"><SettingsGroup label={t("settings.bots.sharedRules")} block="rules"><Card><EveryBotRules /></Card></SettingsGroup></AdvancedPagePart>}
    <AdminOnly><SettingsGroup label={t("teamMemory.title")} block="account-memory"><SettingsRows><SettingRow title={t("teamMemory.title")} subtitle={t("teamMemory.shortDescription")}><button type="button" className="ui-button ui-button-sm" onClick={() => setSharedMemoryOpen(true)}>{t("teamMemory.manage")}</button></SettingRow></SettingsRows></SettingsGroup></AdminOnly>
    {sharedMemoryOpen && <AccountMemoryDialog onClose={() => setSharedMemoryOpen(false)} />}
    {!(ctx.team && !ctx.admin) && <SettingsGroup label={t("settings.simple.more.limits")} block="limits">
      <SettingsRows selectWidth={160}>
        <div data-settings-block="group-turns" className="contents"><RoomTurnTimeoutSettings /></div>
        <div data-settings-block="tool-time" className="contents"><McpCallTimeoutSettings /></div>
        <ThreadConcurrencySettings />
      </SettingsRows>
    </SettingsGroup>}
    {skillsLibraryEnabled(config) && <AdvancedPagePart anchor="skills"><div data-settings-block="skills"><SkillsSection /></div></AdvancedPagePart>}
  </>;
}

export function DesktopsPage() {
  const { ctx, anchor, place, go } = useSettingsShell();
  return <>
    <div data-settings-block="runtime-status"><PlaceStatusGroup /></div>
    <AdvancedPagePart anchor="browser"><SettingsGroup label={t("settings.desktops.browserSection")} block="browser">
      <SettingsRows><BuiltInBrowserRow /></SettingsRows>
      <div data-settings-block="browser-advanced" className="contents"><SettingsRows><ServerSitesRow /><div data-settings-block="browser-proxy" className="contents"><BrowserProxyRow /></div></SettingsRows></div>
    </SettingsGroup></AdvancedPagePart>
    {place.kind === "server" && !ctx.here && <AdvancedSection anchor="address"><CustomDomainSettings /></AdvancedSection>}
    <AdvancedPagePart anchor="desktops"><AdminOnly><DesktopKinds /></AdminOnly></AdvancedPagePart>
    <AdvancedPagePart anchor="browser"><BrowserProfilesRow /></AdvancedPagePart>
    <AdminOnly><LocalComputerSection maintenance initialOpen={anchor === "desktop-details"} onSetupPrivate={() => go("desktops", "private-desktop")} /></AdminOnly>
    {ctx.savedSteps && <AdvancedSection anchor="automation"><SettingsGroup label={t("settings.desktops.automation")} block="automation"><SettingsRows><SavedStepsRow /></SettingsRows></SettingsGroup></AdvancedSection>}
  </>;
}

