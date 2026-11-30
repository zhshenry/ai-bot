
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, Loader2, Menu } from "lucide-react";
import { CLOUD_LINK_SETTINGS, openBot, StoreProvider, useStore } from "@/state/store";
import { nextShortcutBot, shortcutBots, shownBotIds } from "@/lib/sidebar-shortcut-order";
import { useShowThreads } from "@/lib/thread-preferences";
import { useWelcomeViewer, WelcomeGate } from "@/components/onboarding/WelcomeGate";
import { MausBotWelcome } from "@/components/MausBotWelcome";
import { NewBotNameHost } from "@/components/NewBotName";
import { MemberApps } from "@/components/MemberApps";
import { CloudTimeZoneSync } from "@/components/CloudTimeZone";
import { cloudSignInDue, spotlightsQuiet, type WelcomeViewer } from "@/lib/onboarding";
import { FirstConversationTour } from "@/components/onboarding/FirstConversationTour";
import { LiveCallHost } from "@/components/LiveCallHost";
import { ThreadRefsProvider } from "@/components/ThreadRefs";
import { parseComputerHelp } from "@/lib/computer-control";
import { viewerClosedRelease } from "@/components/computer-takeover";
import { Sidebar } from "@/components/Sidebar";
import { setSidebarDensity, type SidebarDensity } from "@/lib/sidebar-preferences";
import { ChatView } from "@/components/ChatView";
import { HandoffExchangeHost } from "@/components/HandoffExchange";
import { GroupView } from "@/components/GroupView";
import { ForkPanel } from "@/components/ForkPanel";
import { PHONE_LAYOUT, SIDEBAR_AND_NARROW_PANEL_FIT, SIDEBAR_AND_PANEL_FIT, SIDEBAR_INLINE, TWO_SIDE_PANELS_FIT, useMediaQuery } from "@/lib/use-media-query";
import { anySidePanel, panelsMovingSidebar, sidebarFoldsForPanel, type OpenSidePanels } from "@/lib/sidebar-fold";
import { preloadConnectedApps } from "@/lib/connected-apps";
import { ActivityPanel, AnnouncementsPage, BotSettingsDialog, ComputerPanel, FilesView, InboxPanel, LocalVmWorkspace, PluginsPanel, preloadScreens, RemoteAgentSettingsPanel, SkillBurgersPage, RemoteDesktopPanel, RoomPanel, SettingsModal, TeamFilesPage, TeamMapPage, TriggersPage } from "@/components/lazy-screens";

import { closeRoomPanel, useRoomPanelShown } from "@/lib/room-panel";
import { closeFilePreview, useFilePreview } from "@/lib/file-preview";
import { WorkspaceBackupRecovery } from "@/components/WorkspaceBackupRecovery";
import { UpdateBanner } from "@/components/UpdateBanner";
import { AppNotices } from "@/components/AppNotices";
import { CliLoginCard } from "@/components/CliLoginCard";
import { AppGrantNotice } from "@/components/AppGrantPrompt";
import { CloudAsleepStrip } from "@/components/CloudAsleepStrip";
import { LiveConnectionStrip } from "@/components/LiveConnectionStrip";
import { CloudSendStrip } from "@/components/CloudSendStrip";
import { HomeLine } from "@/components/HomeLine";
import { useTeamChats } from "@/state/team-chats";
import { needsYouVersion, useTeamPeopleLoader } from "@/state/team-people";
import { newChatBot } from "@/state/new-chat";
import { useTeamPresence } from "@/state/team-presence";
import { closeInbox, inboxVersion, useInboxLoader, useInboxPanel, useInboxReady } from "@/state/inbox";
import { PlacesRail } from "@/components/PlacesRail";
import { NewLocalFromMenu } from "@/components/PlaceAddSheet";
import { DesktopCapabilitiesProvider, useCaptionChrome, useDesktopCapabilities, WindowDragStrip, windowFramed } from "@/components/DesktopCapabilities";
import { WindowCaptionButtons } from "@/components/WindowCaptionButtons";
import { WindowFrameBar } from "@/components/WindowFrameBar";
import { cn } from "@/lib/cn";
import { NoEngines } from "@/components/NoEngines";
import { CloudEngineSignIn } from "@/components/CloudEngineSignIn";
import { CloudIntent } from "@/components/CloudIntent";
import { cloudIntentDue, cloudIntentShown, useCloudIntent } from "@/lib/cloud-intent";
import { CloudSetup } from "@/components/CloudSetup";
import { CloudWelcome } from "@/components/cloud-welcome/CloudWelcome";
import { TeamWelcome } from "@/components/TeamWelcome";
import { ConversationShareDialogs } from "@/components/conversation-share/ConversationShareDialogs";
import { invitedToTeam, teamWelcomeDue, useTeamWelcomeRecord } from "@/lib/team-welcome";
import { WelcomeKeeper } from "@/components/cloud-welcome/WelcomeKeeper";
import { EmptyChatShell } from "@/components/onboarding/EmptyChatShell";
import { cloudFirstRun, cloudWelcomeVisible, useCloudWelcome } from "@/lib/cloud-welcome";
import { engineReady } from "@/components/EngineLibrary";
import { CommandPalette } from "@/components/CommandPalette";
import { t } from "@/lib/i18n";
import { botCycleStep, shouldOpenKeyboardShortcuts } from "@/lib/keyboard-shortcuts";
import { useThreadCycleKeys } from "@/components/thread-cycle";
import { effectiveLanguage, useLanguageChoice, usePageLanguage } from "@/lib/language-preference";
import { botUnreadCount, showBrowserUnread } from "@/lib/bot-unread";
import { phonePairingSettingsAction, takePhonePairingRequest } from "@/lib/phone-pairing"; import { useConnectLink } from "@/lib/use-connect-link";
import { isSettingsPage } from "@/components/settings/settings-index";
import { useBotListDrawer } from "@/hooks/use-bot-list-drawer";
import { usePhoneBack } from "@/hooks/use-phone-back";
import { useRememberedSidePanel } from "@/hooks/use-remembered-side-panel";
import { closeSidePanels } from "@/lib/page-open";
import { releaseComputerPanelFocus } from "@/lib/computer-panel-focus";
import { BotComputerLayoutContext, useBotComputerLayout } from "@/lib/bot-computer-layout";
import { closeAppPreview, useAppPreview } from "@/lib/app-preview";
import { AppPreviewPanel } from "@/components/published-apps/AppPreviewPanel";
import { phoneBackStep, phoneBackSteps } from "@/lib/phone-back";
import { useDesktopNotificationOpens, useExternalChatLinks } from "@/hooks/use-external-chat-links"; import { useNewBotFromOtherPlace } from "@/lib/places-together";
import { useReadShownChatOnFocus } from "@/hooks/use-read-shown-chat";
import { usePresence } from "@/hooks/use-presence"; import { useFeature } from "@/lib/use-feature";
import { ChatNotice } from "@/components/ChatErrorBanner";
import { loadingLine } from "@/lib/app-loading";
import { useAiSwitchKeeper } from "@/lib/ai-switch";
import { useChiefStepOpen } from "@/lib/default-bot";
import { useSessionEnded } from "@/lib/session-ended";
import { PairPage } from "./pair/PairPage";
import { WebPanelPage } from "@/components/WebPanelPage";
import { FilePreviewPanel } from "@/components/FilePreviewPanel";

import { serverFetch } from "@/lib/relay-server";
import { replaceUrl } from "@/lib/replace-url";

function Shell({ viewer }: { viewer: WelcomeViewer | null }) {
  const { state, dispatch } = useStore();
  useTeamChats(state.config);
  const needsYou = needsYouVersion(state.bots, state.groups, state.notifications);
  useTeamPeopleLoader(state.config, needsYou);
  useInboxLoader(`${inboxVersion(state.bots) ?? ""}|${needsYou}`);
  const inboxReady = useInboxReady();
  const inboxPanel = useInboxPanel();
  const inboxShown = inboxPanel.open && inboxReady;
  // A Switch AI pick lands once its stopped turn's chat is idle, wherever the person is by then.
  useAiSwitchKeeper({ bots: state.bots, dispatch });
  const showThreads = useShowThreads();
  const { capabilities } = useDesktopCapabilities();
  const captionChrome = useCaptionChrome();
  const unreadCount =
    state.bots.filter((bot) => !bot.hidden).reduce((sum, bot) => sum + botUnreadCount(bot), 0) +
    state.groups.filter((group) => group.unread).length;
  const remoteClient = window.ogb?.remoteClient?.active === true;
  const twoSidePanelsFit = useMediaQuery(TWO_SIDE_PANELS_FIT, true);
  const sidebarAndPanelFit = useMediaQuery(SIDEBAR_AND_PANEL_FIT, true);
  const sidebarAndNarrowPanelFit = useMediaQuery(SIDEBAR_AND_NARROW_PANEL_FIT, true);
  const sidebarInline = useMediaQuery(SIDEBAR_INLINE, false);
  useEffect(() => {
    if (!sidebarInline && state.forkPanel) dispatch({ type: "closeForkPanel" });
  }, [sidebarInline, state.forkPanel, dispatch]);
  useRememberedSidePanel(state, dispatch, { enabled: sidebarInline, inspector: !remoteClient });
  useEffect(() => {
    if (!window.ogb?.environments) return;
    const open = (computerId?: string | null) => {
      if (computerId) {
        const target = new URL(window.location.href);
        target.searchParams.set("share-computer", computerId);
        replaceUrl(`${target.pathname}${target.search}${target.hash}`);
      }
      dispatch({ type: "toggleAppSettings", open: true, section: "desktopWorkspaces" });
    };
    const url = new URL(window.location.href);
    const requestedSettings = url.searchParams.get("desktop-settings");
    const cloud = ["cloud", "cloud-settings", "cloud-add", "cloud-add-howto"].includes(requestedSettings ?? "");
    if (requestedSettings === "workspaces" || (requestedSettings === "organization" && window.ogb.organization && !remoteClient) ||
      (cloud && window.ogb.cloudAccount && !remoteClient)) {
      url.searchParams.delete("desktop-settings");
      replaceUrl(`${url.pathname}${url.search}${url.hash}`);
      if (requestedSettings === "organization") dispatch({ type: "toggleAppSettings", open: true, section: "organization" });
      else if (requestedSettings === "cloud") dispatch(CLOUD_LINK_SETTINGS);
      else if (requestedSettings === "cloud-settings") dispatch({ type: "toggleAppSettings", open: true, section: "cloudAccount" });
      else if (requestedSettings === "cloud-add" || requestedSettings === "cloud-add-howto") dispatch({ type: "openCloudAdd", source: requestedSettings === "cloud-add" ? "app_menu" : "app_howto" });
      else open();
    }
    return window.ogb.environments.onOpenSettings?.(open);
  }, [dispatch]);
  useEffect(() => {
    const rest = takePhonePairingRequest(window.location.href);
    if (rest === null) return;
    replaceUrl(rest);
    dispatch(phonePairingSettingsAction());
  }, [dispatch]);
  useConnectLink(dispatch, Boolean(state.config?.team));
  useExternalChatLinks(state, dispatch); useDesktopNotificationOpens(state, dispatch); useNewBotFromOtherPlace(state.hydrated === true, useCallback(() => dispatch({ type: "newBot" }), [dispatch]));
  usePresence(state, dispatch); useTeamPresence(state);
  usePageLanguage(effectiveLanguage(useLanguageChoice(), state.config?.language), true);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [localVmWorkspaceBotId, setLocalVmWorkspaceBotId] = useState<string | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const previousViewRef = useRef(state.activeView);
  const calendarOriginRef = useRef<"chat" | "team-map" | "web-panel">("chat");
  const loading = loadingLine({ connected: state.connected, hydrated: state.hydrated === true, developer: import.meta.env.DEV });
  const group = state.groups.find((g) => g.id === state.selectedId);
  const chiefStep = useChiefStepOpen();
  const bot = group || chiefStep ? undefined : (state.bots.find((b) => b.id === state.selectedId) ?? state.bots[0]);
  const executionOpen = !remoteClient && !state.forkPanel && (state.inspectorOpen || state.activityOpen);
  const executionBot = state.executionTarget ? state.bots.find((candidate) => candidate.id === state.executionTarget?.botId) : bot;
  const chatBot = useMemo(() => bot && newChatBot(bot, state.newChat), [bot, state.newChat]);
  const { open: drawerOpen, show: openDrawer, hide: hideDrawer, noteAction: noteDrawerAction, back: drawerBack, backSteps: drawerBackSteps } = useBotListDrawer({ selectedId: state.selectedId, botThread: chatBot?.threadId, groupThread: group?.threadId,
    view: state.activeView, pluginsOpen: state.pluginsOpen, settingsOpen: state.settingsOpen });
  const closeDrawer = useCallback(() => { hideDrawer(); menuButtonRef.current?.focus(); }, [hideDrawer]);
  const skillBurger = useFeature("skillBurger");
  const roomPanelOpen = useRoomPanelShown({ group, state, simple: !remoteClient });
  const sidePanels: OpenSidePanels = {
    simple: true, remoteClient, bot: (Boolean(bot) && state.settingsOpen) || (executionOpen && Boolean(executionBot)), room: roomPanelOpen, inbox: inboxShown, inboxWide: inboxPanel.wide === true,
    computer: !remoteClient && Boolean(bot) && state.computerOpen,
    wide: (remoteClient && Boolean(bot) && state.computerOpen) || (executionOpen && !executionBot) || Boolean(state.forkPanel),
  };
  const panelOpen = anySidePanel(panelsMovingSidebar(sidePanels));
  // On a phone, back closes the open list or side panel, and from a chat picked in the list goes back to the list.
  const phoneLayout = useMediaQuery(PHONE_LAYOUT, false);
  const calendarFocus = state.activeView === "routines" && state.routinesFocus.view === "calendar";
  const panelRowRef = useRef<HTMLDivElement>(null);
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const botComputerLayout = useBotComputerLayout({ containerRef: panelRowRef, botOpen: sidePanels.bot, computerOpen: sidePanels.computer, activePanel: state.activeRightPanel, sidebarShown: !calendarFocus, phone: phoneLayout, sidebarExpanded });
  const bothColumnsWereVisible = useRef(false);
  useLayoutEffect(() => {
    const collapseToComputer = bothColumnsWereVisible.current && !botComputerLayout.bothFit && sidePanels.bot && sidePanels.computer;
    bothColumnsWereVisible.current = botComputerLayout.bothFit;
    if (collapseToComputer && state.activeRightPanel !== "computer") dispatch({ type: "setActiveRightPanel", panel: "computer" });
  }, [botComputerLayout.bothFit, sidePanels.bot, sidePanels.computer, state.activeRightPanel, dispatch]);
  const filePreview = useFilePreview();
  const appPreview = useAppPreview();
  const preview = state.activeView === "chat" && (appPreview !== null || filePreview !== null);
  const sideContentOpen = panelOpen || sidePanels.computer || preview;
  useLayoutEffect(() => { if (!sideContentOpen) setSidebarExpanded(false); }, [sideContentOpen]);
  const chooseSidebarDensity = useCallback((density: SidebarDensity) => {
    setSidebarDensity(density);
    setSidebarExpanded(density === "comfortable" && sideContentOpen);
  }, [sideContentOpen]);
  const previousInboxOpen = useRef(false);
  const previousInboxPeers = useRef<boolean[]>([]);
  useLayoutEffect(() => {
    const peers = [
      state.settingsOpen, state.computerOpen, state.inspectorOpen, state.activityOpen,
      Boolean(state.forkPanel), roomPanelOpen,
      appPreview !== null, filePreview !== null,
    ];
    const inboxOpening = inboxPanel.open && !previousInboxOpen.current;
    const peerOpening = peers.some((open, index) => open && !previousInboxPeers.current[index]);
    previousInboxOpen.current = inboxPanel.open;
    previousInboxPeers.current = peers;
    if (inboxOpening) {
      closeSidePanels(dispatch);
      dispatch({ type: "closeForkPanel" });
      closeRoomPanel();
      closeAppPreview();
      closeFilePreview();
    } else if (inboxPanel.open && peerOpening) {
      closeInbox();
    }
  }, [inboxPanel.open, state.settingsOpen, state.computerOpen, state.inspectorOpen, state.activityOpen,
    state.forkPanel, roomPanelOpen, appPreview, filePreview, dispatch]);
  const backPlace = { calendar: calendarFocus, drawerOpen, panelOpen, computerOpen: sidePanels.computer, preview, appsPage: state.pluginsOpen, drawerSteps: drawerBackSteps };
  usePhoneBack(phoneLayout, phoneBackSteps(backPlace), () => {
    const step = phoneBackStep(backPlace);
    if (step === "calendar") return dispatch({ type: "showRoutines", view: "list", botId: state.routinesFocus.botId });
    if (sidePanels.computer && sidePanels.bot && botComputerLayout.botVisible && !botComputerLayout.computerVisible) {
      dispatch({ type: "toggleSettings", open: false });
      dispatch({ type: "toggleActivity", open: false });
      dispatch({ type: "toggleInspector", open: false });
      return;
    }
    if (step === "computer") {
      if (bot) releaseComputerPanelFocus(document.querySelector("[data-computer-panel]"), bot.id);
      return dispatch({ type: "toggleComputer", open: false });
    }
    if (step === "apps-page") dispatch({ type: "togglePlugins", open: false });
    if (step !== "panels") return drawerBack();
    closeSidePanels(dispatch);
    dispatch({ type: "closeForkPanel" });
    closeRoomPanel();
    closeInbox();
    closeAppPreview();
    closeFilePreview();
  });
  const collapseSidebar = !remoteClient && (sidePanels.bot || sidePanels.computer) ? botComputerLayout.sidebarCollapsed : !sidebarExpanded && sidebarFoldsForPanel(sidePanels, { wide: sidebarAndPanelFit, narrow: sidebarAndNarrowPanelFit });
  const sidebarBesidePanel = anySidePanel(panelsMovingSidebar(sidePanels)) && !sidebarAndPanelFit;

  const noEngines =
    state.connected &&
    state.instances.length > 0 &&
    !state.instances.some((i) => i.snapshot.state === "available");
  const cloudSignIn = cloudSignInDue(viewer, state, engineReady);
  const cloudIntent = useCloudIntent();
  const cloudAsk = cloudIntentShown(cloudIntentDue({
    viewer, connected: state.connected, enginesKnown: state.instances.length > 0,
    onboarding: state.config?.onboarding, reopened: false,
  }), cloudIntent);
  const cloudJobWaiting = Boolean(viewer?.cloudHome && viewer.canSave && cloudIntent.pending);
  const welcome = useCloudWelcome();
  const welcomeOnScreen = cloudWelcomeVisible({ viewer, connected: state.connected, enginesKnown: state.instances.length > 0, onboarding: state.config?.onboarding }, welcome)
    && state.activeView === "chat" && !(!remoteClient && localVmWorkspaceBotId);
  const firstRun = cloudFirstRun({ welcome: welcomeOnScreen, intent: cloudAsk, signIn: cloudSignIn || cloudJobWaiting });
  const team = state.config?.team ?? null;
  const invited = invitedToTeam(viewer);
  const teamWelcomeRecord = useTeamWelcomeRecord(team && invited ? team.id : null);
  const teamWelcomeOn = teamWelcomeDue({ team, invited, record: teamWelcomeRecord }) && state.activeView === "chat";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || (state.appSettingsOpen && state.appSettingsSection === "shortcuts")) return;
      if (shouldOpenKeyboardShortcuts(e)) {
        e.preventDefault();
        dispatch({ type: "toggleAppSettings", open: true, section: "shortcuts" });
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const bots = shortcutBots(state.bots.filter((b) => !b.hidden), shownBotIds(document.querySelector("[data-sidebar-root]")));
      const step = e.shiftKey ? botCycleStep(e) : null;
      const newThreadKey = e.key.toLowerCase() === "t" && !e.shiftKey && !e.altKey;
      if ((e.key.toLowerCase() === "n" || newThreadKey) && !e.altKey) {
        e.preventDefault();
        if (e.shiftKey || newThreadKey) {
          const selected = state.bots.find((bot) => bot.id === state.selectedId && !bot.hidden);
          if (!e.repeat && selected && selected.yourAccess !== "view") dispatch({ type: "newTask", botId: selected.id });
        } else {
          dispatch({ type: "newBot" });
        }
      } else if (/^[1-9]$/.test(e.key)) {
        const target = bots[Number(e.key) - 1];
        if (target) {
          e.preventDefault();
          openBot(dispatch, target, showThreads);
        }
      } else if (step !== null) {
        const next = nextShortcutBot(bots, state.selectedId, step);
        if (next) {
          e.preventDefault();
          openBot(dispatch, next, showThreads);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [state.bots, state.selectedId, state.appSettingsOpen, state.appSettingsSection, showThreads, dispatch]);

  useThreadCycleKeys();
  useReadShownChatOnFocus();
  useEffect(() => {
    if (window.ogb?.setUnreadCount) window.ogb.setUnreadCount(unreadCount);
    else showBrowserUnread(unreadCount);
  }, [unreadCount]);

  useEffect(() => {
    if (!state.connected) return;
    void preloadConnectedApps(false, true).catch(() => {}); // a background read: a reconnect is nobody using a Cloud home
  }, [state.connected]);

  useEffect(() => {
    if (!state.connected || !state.hydrated) return;
    return preloadScreens();
  }, [state.connected, state.hydrated]);

  useEffect(() => {
    if (state.activeView === "routines" && previousViewRef.current !== "routines") {
      calendarOriginRef.current = previousViewRef.current === "team-map" || previousViewRef.current === "web-panel" ? previousViewRef.current : "chat";
    }
    previousViewRef.current = state.activeView;
  }, [state.activeView]);

  useEffect(() => {
    if (
      localVmWorkspaceBotId &&
      (state.activeView !== "chat" || state.selectedId !== localVmWorkspaceBotId)
    ) {
      setLocalVmWorkspaceBotId(null);
    }
  }, [localVmWorkspaceBotId, state.activeView, state.selectedId]);

  const openLocalVmWorkspace = (botId: string) => {
    dispatch({ type: "toggleComputer", open: false });
    setLocalVmWorkspaceBotId(botId);
  };

  const openComputerFromWorkspace = (botId: string) => {
    setLocalVmWorkspaceBotId(null);
    dispatch({ type: "select", id: botId });
    dispatch({ type: "toggleComputer", open: true });
  };

  const closeCalendar = useCallback(() => {
    if (calendarOriginRef.current === "team-map") {
      dispatch({ type: "showTeamMap" });
      return;
    }
    if (calendarOriginRef.current === "web-panel" && state.webPanelId) {
      dispatch({ type: "showWebPanel", id: state.webPanelId });
      return;
    }
    dispatch({ type: "select", id: state.selectedId });
  }, [dispatch, state.selectedId, state.webPanelId]);
  const openCalendarRoom = useCallback((id: string) => {
    dispatch({ type: "select", id });
  }, [dispatch]);

  const nativeViewOverlayOpen =
    drawerOpen ||
    paletteOpen ||
    state.settingsOpen ||
    state.computerOpen ||
    state.inspectorOpen ||
    state.activityOpen ||
    state.appSettingsOpen ||
    state.pluginsOpen;

  useEffect(() => {
    return window.ogb?.onOpenAppSettings?.(section => dispatch(section === "phone" ? phonePairingSettingsAction() : (section === "cloud-add" || section === "cloud-add-howto") && window.ogb?.cloudAccount && !remoteClient
      ? { type: "openCloudAdd", source: section === "cloud-add" ? "app_menu" : "app_howto" }
      : section === "cloud" && window.ogb?.cloudAccount && !remoteClient
        ? CLOUD_LINK_SETTINGS
        : section === "cloud-settings" && (window.ogb?.cloudAccount || window.ogb?.cloudPlan) && !remoteClient
          ? { type: "toggleAppSettings", open: true, section: "cloudAccount" }
          : { type: "toggleAppSettings", open: true, ...((section === "organization" && window.ogb?.organization && !remoteClient) || (section === "islandSettings" && window.ogb?.island) || isSettingsPage(section) ? { section } : {}) }));
  }, [dispatch]);

  useEffect(() => {
    return window.ogb?.desktopViewer?.onState((viewer) => {
      if (viewer.open || !viewer.contextId) return;
      const botId = viewer.contextId, release = viewerClosedRelease(botId);
      if (release) void serverFetch(`/api/bots/${botId}/computer/control`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(release),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((snap) => {
          if (snap) dispatch({ type: "computerControl", botId, held: snap.held === true, helpReason: snap.helpReason ?? null, help: parseComputerHelp(snap.help) });
        })
        .catch(() => {});
      void serverFetch(`/api/bots/${botId}/computer/viewer-close`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).catch(() => {});
    });
  }, [dispatch]);

  const framed = windowFramed(capabilities);
  // The sidebar is on screen, so its update button is too. In Simple that button is the one; the top bar leaves its own out.
  const sidebarShown = !calendarFocus && (sidebarInline || drawerOpen);
  const strips = <>
    <UpdateBanner sidebarIndicator={framed || sidebarShown} />
    <CloudAsleepStrip />
    <LiveConnectionStrip connected={state.connected} hydrated={state.hydrated === true} />
    <CloudSendStrip cloudHome={state.config?.cloudHome === true} />
    <HomeLine />
    <AppNotices quiet={paletteOpen || drawerOpen || Boolean(localVmWorkspaceBotId)} viewer={viewer} />
    <CliLoginCard />
  </>;
  return (
    <div data-look="app" className={cn("flex h-full flex-col", framed && "bg-frame")} onClickCapture={drawerOpen ? noteDrawerAction : undefined} onKeyDownCapture={drawerOpen ? noteDrawerAction : undefined}>
      <WindowFrameBar sidebarUpdate={sidebarShown} />
      {null}
      <ConversationShareDialogs />
      {!framed && strips}
      <div className="relative flex min-h-0 flex-1 overflow-x-clip">
      {!calendarFocus && <button
        type="button"
        ref={menuButtonRef}
        aria-label={t("app.openBotList")}
        aria-expanded={drawerOpen}
        onClick={openDrawer}
        className="absolute left-3 top-3 z-30 rounded-md p-1.5 text-ink-secondary hover:bg-raised hover:text-ink max-md:flex max-md:size-9 max-md:items-center max-md:justify-center max-md:rounded-full max-md:border max-md:border-hairline max-md:bg-card max-md:p-0 max-md:text-ink md:hidden"
      >
        <Menu size={18} className="max-md:hidden" />
        <ChevronLeft size={20} aria-hidden="true" className="hidden max-md:block" />
      </button>}
      {drawerOpen && !calendarFocus && (
        <div
          aria-hidden
          onMouseDown={(e) => e.target === e.currentTarget && hideDrawer()}
          className="absolute inset-0 z-30 bg-black/50 md:hidden"
        />
      )}
      {!calendarFocus && <PlacesRail />}
      <NewLocalFromMenu />
      {/* A framed window shows the app, its sidebar and the chat or page, in a rounded card under the top bar and beside
          the window's rail: its left corners are round, and it runs to the window's right and
          bottom edges. */}
      <div data-window-card={framed ? "" : undefined}
        data-look={framed ? "window" : undefined} className={framed ? "relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-tl-[12px] rounded-bl-[12px] bg-app" : "contents"}>
      {framed && strips}
      <div ref={panelRowRef} className={framed ? "relative flex min-h-0 min-w-0 flex-1 overflow-x-clip" : "relative flex min-h-0 min-w-0 flex-1"}>
      {!calendarFocus && <Sidebar
        collapseToIcons={collapseSidebar}
        onDensityChange={chooseSidebarDensity}
        besidePanel={sidebarBesidePanel}
        open={drawerOpen}
        onClose={closeDrawer}
      />}
      <BotComputerLayoutContext.Provider value={remoteClient ? null : botComputerLayout}>
      <div data-chat-panel-layout data-right-panels-full={!remoteClient && botComputerLayout.fullScreen ? "" : undefined} className="relative flex min-h-0 min-w-0 flex-1">
      <div data-main-surface={framed ? "" : undefined} inert={!remoteClient && botComputerLayout.fullScreen} aria-hidden={!remoteClient && botComputerLayout.fullScreen || undefined} className={framed ? "relative flex min-h-0 min-w-0 flex-1" : "contents"}>
      {state.activeView === "team-map" ? (
        <TeamMapPage />
      ) : state.activeView === "files" ? (
        <FilesView />
      ) : state.activeView === "web-panel" ? (
        <WebPanelPage />
      ) : state.activeView === "skill-burgers" && skillBurger ? (
        <SkillBurgersPage />
      ) : state.activeView === "announcements" ? (
        <AnnouncementsPage />
      ) : state.activeView === "team-files" && state.config?.team ? (
        <TeamFilesPage />
      ) : state.activeView === "routines" ? (
        <TriggersPage onBack={closeCalendar} onOpenRoom={openCalendarRoom} />
      ) : !remoteClient && localVmWorkspaceBotId ? (
        <LocalVmWorkspace
          primaryBotId={localVmWorkspaceBotId}
          overlayOpen={nativeViewOverlayOpen}
          onClose={() => setLocalVmWorkspaceBotId(null)}
          onOpenComputer={openComputerFromWorkspace}
        />
      ) : teamWelcomeOn && team ? (
        <TeamWelcome team={team} invitedBy={teamWelcomeRecord?.invitedBy ?? null} />
      ) : firstRun === "welcome" ? (
        <CloudWelcome />
      ) : firstRun === "intent" ? (
        <CloudIntent />
      ) : firstRun === "sign-in" ? (
        <CloudEngineSignIn />
      ) : chiefStep ? (
        <EmptyChatShell />
      ) : group ? (
        <GroupView key={group.id} group={group} />
      ) : bot ? (
        <HandoffExchangeHost bot={chatBot ?? bot}><ChatView bot={chatBot ?? bot} /></HandoffExchangeHost>
      ) : noEngines ? (
        <NoEngines />
      ) : (
        <main data-app-loading={loading.text} className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-app text-ink-secondary">
          <WindowDragStrip />
          <div className="w-full max-w-md"><ChatNotice notice={state.notice} /></div>
          {loading.busy && <Loader2 size={20} className="animate-spin" />}
          <div className="text-[14px]">{t(loading.text)}</div>
          {loading.command && (
            <div className="text-[12px]">
            {t("app.loading.startServer")} <code className="rounded bg-raised px-1.5 py-0.5">pnpm dev:server</code>
            </div>
          )}
        </main>
      )}
      </div>
      {/* Sibling panels need distinct keys: two keyed `bot.id` collide in React's keyed reconciliation. */}
      {state.settingsOpen && bot && (
        remoteClient
          ? <RemoteAgentSettingsPanel bot={bot} overlay={state.computerOpen && !twoSidePanelsFit} />
          : <BotSettingsDialog key={`settings:${bot.id}`} bot={bot} hidden={!botComputerLayout.botVisible} />
      )}
      {state.computerOpen && bot && (
        remoteClient ? (
          <RemoteDesktopPanel key={`computer:${bot.id}`} bot={bot} />
        ) : (
          <ComputerPanel
            key={`computer:${bot.id}`}
            bot={bot}
            hidden={!botComputerLayout.computerVisible}
            onOpenVmWorkspace={openLocalVmWorkspace}
          />
        )
      )}
      <AppPreviewPanel />
      <FilePreviewPanel threadId={group?.threadId ?? bot?.threadId} />
      {state.forkPanel && sidebarInline && <ForkPanel />}
      {!state.forkPanel && roomPanelOpen && group && (
        <RoomPanel key={`room:${group.id}`} group={group} />
      )}
      {executionOpen && (bot || state.executionTarget) && (executionBot ? <BotSettingsDialog
        key={`execution:${executionBot.id}`}
        bot={executionBot}
        execution
        hidden={!botComputerLayout.botVisible}
      /> : <ActivityPanel
        key="execution:history"
        target={state.executionTarget ?? undefined}
      />)}
      {inboxShown && <InboxPanel />}
      </div>
      </BotComputerLayoutContext.Provider>
      </div>
      </div>
      {state.appSettingsOpen && <SettingsModal />}
      {null}
      <CloudSetup viewer={viewer} welcomeShown={welcomeOnScreen} />
      <WelcomeKeeper viewer={viewer} />
      {state.pluginsOpen && (team && viewer?.canSave === false ? <MemberApps /> : <PluginsPanel />)}
      <AppGrantNotice />
      {/* After the modals: same z-50 tier, so DOM order keeps the palette on top. */}
      <CommandPalette onOpenChange={setPaletteOpen} />
      {/* Blink resolves -webkit-app-region in DOM order, so this no-drag twin after the headers cuts the drawer button back out. */}
      {!calendarFocus && <span
        aria-hidden
        data-drawer-button-no-drag
        style={captionChrome.noDragStyle}
        className="pointer-events-none absolute left-3 top-3 size-[30px] md:hidden"
      />}
      </div>
      {/* Last child on purpose: Blink resolves -webkit-app-region in DOM order, so no-drag buttons must follow every drag region. */}
      <WindowCaptionButtons
        visible={capabilities.windowChrome === "win-caption" && Boolean(window.ogb?.windowControls)}
      />
    </div>
  );
}

function AppLoadSignal() {
  return null;
}

function Application() {
  const viewer = useWelcomeViewer();
  return (
    <DesktopCapabilitiesProvider>
      <StoreProvider>
        <AppLoadSignal />
        <ThreadRefsProvider>
          <Shell viewer={viewer} />
        </ThreadRefsProvider>
        <WelcomeGate viewer={viewer} />
        <MausBotWelcome viewer={viewer} />
        <NewBotNameHost />
        <CloudTimeZoneSync viewer={viewer} />
        <LiveCallHost />
        <FirstConversationTour quiet={spotlightsQuiet(viewer)} />
      </StoreProvider>
    </DesktopCapabilitiesProvider>
  );
}

export default function App() {
  const ended = useSessionEnded();
  if (ended) return <PairPage initialCode={null} reason={t("pair.sessionEnded")} />;
  return <WorkspaceBackupRecovery><Application /></WorkspaceBackupRecovery>;
}
