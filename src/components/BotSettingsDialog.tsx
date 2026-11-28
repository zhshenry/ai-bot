

import { useCallback, useEffect, useRef } from "react";
import type { Bot } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useBotSettingsDerived } from "./bot-settings/useBotSettingsDerived";
import { BotPanel } from "./bot-panel/PanelShell";
import { BOT_PANEL_ID, sidePanelCls, useSidePanelLeave } from "./bot-panel/side-panel";

export function BotSettingsDialog({ bot, overlay = false, execution = false }: { bot: Bot; overlay?: boolean; execution?: boolean }) {
  const state = useStoreSelector(s => ({ botSettingsSection: s.botSettingsSection, botSettingsExpandAccordion: s.botSettingsExpandAccordion, botSettingsExpandRemembered: s.botSettingsExpandRemembered, executionTarget: s.executionTarget }), sameFields);
  const dispatch = useStoreDispatch();
  const derived = useBotSettingsDerived(bot);
  const dialogRef = useRef<HTMLElement | null>(null);
  useSidePanelLeave(dialogRef);
  const linkedSection = !execution && state.botSettingsExpandAccordion && !state.botSettingsExpandRemembered ? state.botSettingsSection : null;
  const close = useCallback(() => {
    if (execution) {
      dispatch({ type: "toggleActivity", open: false });
      dispatch({ type: "toggleInspector", open: false });
    } else dispatch({ type: "toggleSettings", open: false });
  }, [dispatch, execution]);
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (event: KeyboardEvent) => {
      if (dialogRef.current && event.target instanceof Node && !dialogRef.current.contains(event.target)) return;
      if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); close(); }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      queueMicrotask(() => {
        if (document.getElementById(BOT_PANEL_ID)) return;
        if (previousFocus?.isConnected && previousFocus !== document.body && previousFocus !== document.documentElement) previousFocus.focus();
        else document.querySelector<HTMLButtonElement>("[data-chathead-pill]")?.focus();
      });
    };
  }, [close]);
  return <aside ref={dialogRef} id={BOT_PANEL_ID} role="dialog" aria-labelledby="bot-settings-title" tabIndex={-1} className={sidePanelCls(overlay, true)}>
    <BotPanel bot={bot} derived={derived} linkedSection={linkedSection} execution={execution} executionTarget={execution ? state.executionTarget ?? undefined : undefined} onClose={close} />
  </aside>;
}
