import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { StoreProvider, currentTaskBot, visibleMessages, type Bot } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { myDefaultBot, useViewerEmail } from "@/lib/default-bot";
import { t } from "@/lib/i18n";
import { effectiveLanguage, usePageLanguage, useLanguageChoice } from "@/lib/language-preference";
import { DesktopCapabilitiesProvider } from "../DesktopCapabilities";
import { ThreadRefsProvider } from "../ThreadRefs";
import { ChatView } from "../ChatView";
import { BotAvatar } from "../Avatar";
import { HandoffExchangeHost } from "../HandoffExchange";
import { AppGrantNotice } from "../AppGrantPrompt";
import { ConversationShareDialogs } from "../conversation-share/ConversationShareDialogs";
import { SettingsModal, BotSettingsDialog, PluginsPanel, ComputerPanel, ActivityPanel } from "../lazy-screens";
import { FilePreviewPanel } from "../FilePreviewPanel";
import { LiveCallHost } from "../LiveCallHost";
import { IconButton, IslandIcon, IslandMenu } from "./IslandControls";
import { useIslandState } from "./island-state";
import "./island.css";

function IslandConversation({ bot, onProfile }: { bot: Bot; onProfile(): void }) {
  const storageKey = "island-history:" + bot.id + ":" + bot.threadId;
  const [through, setThrough] = useState<{ id: string; at: number } | null>(() => {
    try {
      const mark = JSON.parse(localStorage.getItem(storageKey) || "null");
      return typeof mark?.id === "string" && Number.isFinite(mark.at) ? mark : null;
    } catch { return null; }
  });
  const last = visibleMessages(currentTaskBot(bot)).findLast(message => !message.helperIntro);
  const remember = (mark: typeof through) => {
    setThrough(mark);
    try { if (mark) localStorage.setItem(storageKey, JSON.stringify(mark)); else localStorage.removeItem(storageKey); } catch {}
  };
  return <>
    <div className="island-assistant-actions"><IslandMenu label={t("island.chatOptions")}>{close => <>
      <button type="button" role="menuitem" onClick={() => { close(); onProfile(); }}>{t("island.botProfile")}</button>
      <button type="button" role="menuitem" disabled={!last || last.id === through?.id} onClick={() => { close(); if (last) remember({ id: last.id, at: last.at }); }}>{t("island.collapseHistory")}</button>
    </>}</IslandMenu></div>
    {through && <div className="island-history-line">{t("island.historyCollapsed")} · <button type="button" aria-label={t("island.revealHistory")} onClick={() => remember(null)}>{t("island.showHistory")}</button></div>}
    <HandoffExchangeHost bot={bot}><ChatView bot={bot} islandHistoryThrough={through} /></HandoffExchangeHost>
  </>;
}

function MainBotChat() {
  const state = useStoreSelector(state => ({ bots: state.bots, config: state.config, appSettingsOpen: state.appSettingsOpen, settingsOpen: state.settingsOpen, pluginsOpen: state.pluginsOpen, computerOpen: state.computerOpen, activityOpen: state.activityOpen, inspectorOpen: state.inspectorOpen, executionTarget: state.executionTarget, connected: state.connected, hydrated: state.hydrated }), sameFields);
  const dispatch = useStoreDispatch(), viewer = useViewerEmail(), { state: island } = useIslandState();
  const bot = myDefaultBot(state.bots, viewer), [error, setError] = useState(false);
  const [tab, setTab] = useState<"chat" | "messages">("chat");
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", update); update();
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  const opened = useRef<number | undefined>(undefined);
  const api = window.ogb!.island!;
  usePageLanguage(effectiveLanguage(useLanguageChoice(), state.config?.language));
  useLayoutEffect(() => { document.documentElement.classList.add("island-document"); return () => document.documentElement.classList.remove("island-document"); }, []);
  useLayoutEffect(() => {
    if (!island || opened.current === island.chatRequest) return;
    opened.current = island.chatRequest;
    setTab(island.page === "messages" ? "messages" : "chat");
  }, [island]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector(':modal, :popover-open, [role="dialog"], [role="menu"]') || state.appSettingsOpen || state.settingsOpen || state.pluginsOpen || state.computerOpen || state.activityOpen || state.inspectorOpen) return;
      void api.chat("hide");
    };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, [api, state.appSettingsOpen, state.settingsOpen, state.pluginsOpen, state.computerOpen, state.activityOpen, state.inspectorOpen]);
  const action = (pending: Promise<unknown>) => { setError(false); void pending.catch(() => setError(true)); };
  return <main className="island-assistant-app" data-island-chat="" aria-label={t("island.mainChat")}>
    <header className="island-assistant-header">{bot && <BotAvatar bot={bot} size={30} state="idle" motion="none" motionKey={0} />}
      <h1>{bot ? t("island.botTitle", { name: bot.name }) : t("island.mainChat")}</h1>
      <div><IconButton label={t("island.openMain")} onClick={() => action(api.navigate("main", bot?.id, bot?.threadId))}><IslandIcon name="open" size={18} /></IconButton>
        <IconButton label={t("island.pinChat")} aria-pressed={island?.chatPinned ?? true} onClick={() => action(api.chat("pin"))}><IslandIcon name={island?.chatPinned ? "pinned" : "pin"} size={18} /></IconButton>
        <IconButton label={t("common.close")} onClick={() => action(api.chat("hide"))}><IslandIcon name="close" size={18} /></IconButton></div>
    </header>
    <div className="island-assistant-tabs content-tabs" role="tablist" aria-label={t("island.mainChat")}>
      {(["chat", "messages"] as const).map(value => <button key={value} type="button" role="tab" id={"assistant-tab-" + value} aria-controls={"assistant-" + value} aria-selected={tab === value} tabIndex={tab === value ? 0 : -1}
        onClick={() => setTab(value)} onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? "chat" : event.key === "End" ? "messages" : value === "chat" ? "messages" : "chat";
          setTab(next); document.getElementById("assistant-tab-" + next)?.focus();
        }}><IslandIcon name={value} />{t(value === "chat" ? "island.conversation" : "island.messages")}</button>)}
    </div>
    <section className="island-assistant-messages" role="tabpanel" id="assistant-messages" aria-labelledby="assistant-tab-messages" hidden={tab !== "messages"}>
      <div className="island-pending"><IslandIcon name="messages" size={26} /><h2>{t("island.messagesPending")}</h2><p>{t("island.messagesHint")}</p></div>
    </section>
    <section className="island-assistant-conversation" role="tabpanel" id="assistant-chat" aria-labelledby="assistant-tab-chat" hidden={tab !== "chat"}>
      {tab !== "chat" || !visible ? null : bot && !bot.hidden ? <IslandConversation key={bot.threadId} bot={bot} onProfile={() => dispatch({ type: "toggleSettings", botId: bot.id, open: true })} /> : <p className="island-chat-empty" role="status">{t(!state.connected || !state.hydrated || viewer === undefined ? "island.connectingChat" : "island.noMainBot")}</p>}
      {state.settingsOpen && bot && <BotSettingsDialog bot={bot} />}
      {state.computerOpen && bot && <ComputerPanel bot={bot} />}
      {(state.inspectorOpen || state.activityOpen) && <ActivityPanel target={state.executionTarget ?? undefined} />}
    </section>
    {error && <p role="alert" className="island-error">{t("island.failed")}</p>}
    <ConversationShareDialogs /><FilePreviewPanel threadId={bot?.threadId} />
    {state.appSettingsOpen && <SettingsModal />}{state.pluginsOpen && <PluginsPanel />}
    <AppGrantNotice /><LiveCallHost />
  </main>;
}
export function IslandChat() {
  return <DesktopCapabilitiesProvider><StoreProvider><ThreadRefsProvider><MainBotChat /></ThreadRefsProvider></StoreProvider></DesktopCapabilitiesProvider>;
}
