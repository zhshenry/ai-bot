import { use, useState } from "react";
import { BotComputerLayoutContext } from "@/lib/bot-computer-layout";
import { Monitor } from "lucide-react";

import { computerPanelTabs, writeComputerPanelView, type ComputerPanelView } from "@/lib/computer-panel-view";
import { focusComputerPanelEntry, rememberComputerPanelOpen } from "@/lib/computer-panel-focus";
import { t } from "@/lib/i18n";
import type { Place } from "@/lib/place";
import { placeHasIssue, worksOnSimpleLabel } from "@/lib/place-view";
import type { Bot } from "@/state/store";
import { PANEL_TABS as COMPUTER_TABS } from "../computer-panel-tabs";
import { useDesktopCapabilities } from "../DesktopCapabilities";
import { LocalComputerAutoWarning } from "../LocalComputerAutoWarning";
import { usePlaceViews } from "../PlaceChip";
import { CloudPreference } from "../bot-settings/AccessSection";
import type { BotPatch, useBotSettingsDerived } from "../bot-settings/useBotSettingsDerived";
import { buttonCls, Card, NavRow, RadioRow, rowCls, RowText } from "./rows";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";

type Derived = ReturnType<typeof useBotSettingsDerived>;
type PlaceChoice = "auto" | Place | "off";

interface PlaceOption {
  value: PlaceChoice;
  label: string;
  hint?: string;
  disabled?: boolean;
}

const OFF_LABEL = () => t("place.off");

export function useOpenComputer(bot: Pick<Bot, "id">) {
  const dispatch = useStoreDispatch();
  const open = useStoreSelector((s) => s.computerOpen);
  const layout = use(BotComputerLayoutContext);
  return (view?: ComputerPanelView) => {
    if (!open || view) writeComputerPanelView(bot.id, view ?? "computer");
    rememberComputerPanelOpen({ botId: bot.id, opener: document.activeElement instanceof HTMLElement ? document.activeElement : null, tabs: true, view });
    dispatch({ type: "toggleComputer", open: true });
    if (open && (layout?.computerVisible ?? true)) focusComputerPanelEntry(document.querySelector("[data-computer-panel]"));
  };
}

function usePlaceChoices(bot: Bot) {
  const state = useStoreSelector((s) => ({ config: s.config }), sameFields);
  const { capabilities } = useDesktopCapabilities();
  const platform = capabilities.host?.platform ?? "other";
  const placeViews = usePlaceViews(bot);
  const current: PlaceChoice = bot.computer ?? "auto";
  const myChrome = state.config?.browserEngine?.myChrome === true
    && (state.config?.browserProfiles ?? []).some((profile) => profile.id === bot.browserProfile && profile.browser === "chrome");
  const placeLabel = (place: Place) => (place === "browser" && myChrome ? t("settings.profiles.myChrome") : worksOnSimpleLabel(place, platform));
  const choice = (place: Place): PlaceOption => {
    const { view, reachable } = placeViews[place];
    return { value: place, label: placeLabel(place), disabled: !reachable, hint: !reachable || placeHasIssue(view) ? view.line : undefined };
  };
  const options: PlaceOption[] = [
    { value: "auto", label: t("computer.simple.dest.letItChoose") },
    ...(placeViews.local.policy ? [choice("local")] : []),
    ...(placeViews.browser.policy || current === "browser" ? [choice("browser")] : []),
    ...(placeViews.cloud.policy ? [choice("cloud")] : []),
    // Offered as in the Screen panel and the composer, so a bot can be kept on the private desktop from here too.
    ...(placeViews.vm.policy || current === "vm" ? [choice("vm")] : []),
    ...(current === "off" ? [{ value: current, label: OFF_LABEL(), disabled: true }] : []),
  ];
  const liveSurface = bot.tasks?.find((task) => task.threadId === bot.threadId)?.surface;
  const usingNow = liveSurface && liveSurface !== current ? placeLabel(liveSurface) : null;
  return { options, current, usingNow };
}

export function WherePage({ bot, derived }: { bot: Bot; derived: Derived }) {
  const dispatch = useStoreDispatch();
  const { options, current, usingNow } = usePlaceChoices(bot);
  const [localAutoWarning, setLocalAutoWarning] = useState<{ botId: string; patch: BotPatch } | null>(null);
  const { patch, approvalMode } = derived;
  const choosePlace = (value: PlaceChoice) => {
    if (value === current || value === "off") return;
    if (value === "local" && approvalMode === "auto") {
      setLocalAutoWarning({ botId: bot.id, patch: { computer: "local", acknowledgeLocalAuto: true } });
      return;
    }
    patch(value === "browser" ? { computer: "browser", browser: true } : { computer: value === "auto" ? null : value });
  };

  return (
    <>
      <Card>
        <div role="radiogroup" aria-label={t("computer.simple.whereWorks", { name: bot.name })} className="flex flex-col divide-y divide-ink/[0.05]">
          {options.map((option) => (
            <RadioRow
              key={option.value}
              data-panel-choice={option.value}
              title={option.label}
              hint={option.hint}
              checked={current === option.value}
              disabled={option.disabled}
              onClick={() => choosePlace(option.value)}
            />
          ))}
        </div>
      </Card>
      <CloudPreference bot={bot} patch={patch} />
      {usingNow && <p data-panel-using-now className="mx-1 text-[13px] text-ink-secondary">{t("computer.simple.usingNow", { place: usingNow })}</p>}
      <LocalComputerAutoWarning
        open={localAutoWarning !== null}
        onCancel={() => setLocalAutoWarning(null)}
        onConfirm={() => {
          const target = localAutoWarning;
          setLocalAutoWarning(null);
          if (!target) return;
          dispatch({ type: "updateBot", botId: target.botId, patch: target.patch });
        }}
      />
    </>
  );
}

export function ComputerTab({ bot }: { bot: Bot }) {
  const openComputer = useOpenComputer(bot);
  const { capabilities } = useDesktopCapabilities();

  return (
    <div data-panel-tabpanel="computer">
      <Card>
        <div data-computer-summary className={rowCls}>
          <Monitor size={17} aria-hidden="true" className="shrink-0 text-ink-secondary" />
          <RowText title={t("botPanel.tab.computer")} hint={worksOnSimpleLabel(bot.computer, capabilities.host.platform)} />
          <button type="button" data-panel-action="open-computer" aria-label={`${t("computer.open")}: ${t("botPanel.tab.computer")}`} onClick={() => openComputer()} className={buttonCls}>
            {t("computer.open")}
          </button>
        </div>
        {computerPanelTabs().filter(view => view !== "computer").map(view => {
          const { Icon, label } = COMPUTER_TABS[view];
          return <NavRow key={view} data-panel-row={view} icon={Icon} title={t(label)} onClick={() => openComputer(view)} />;
        })}
      </Card>
    </div>
  );
}
