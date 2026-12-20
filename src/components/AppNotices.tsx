

import { useEffect, useState } from "react";

import { api, useStore } from "@/state/store";
import { appVersion } from "@/lib/app-links";
import { announcementConditions, announcementPlan, announcementPlatform, announcementSurface, markLaunchAnnouncement, pickAnnouncement, providersRestricted, rememberCardSeen, rememberSponsorDay, SPONSOR_CARDS_FOR_TEAM_MEMBERS, useAnnouncementCards, type SeenRecord } from "@/lib/announcements";
import { brandStatus } from "@/lib/brand";

import { jobRoutine, useCloudIntent } from "@/lib/cloud-intent";
import { CLOUD_INTENT_GIVEN, cloudSetupStage } from "@/lib/cloud-setup";
import { cornerPopupWaits, firstChatQuiet, firstReplyPending } from "@/lib/corner-popup";
import { ANNOUNCEMENT_NOTICE, CLOUD_INTRO, CLOUD_NOTICE, CLOUD_TRIAL_NOTICE, GROK_MOVE_NOTICE, launchNotice, markLaunchNotice, nextNotice, PHONE_UPDATE_NOTICE, PRODUCT_HUNT_NOTICE, STAR_NOTICE, TEAMS_NOTICE, TWO_PLACES_NOTICE, UPDATES_CONSENT_NOTICE, usedBefore, WHATS_NEW_NOTICE } from "@/lib/notices";

import { useTwoPlaces } from "@/lib/two-places";

import { cloudSignInDue, welcomeFinishedThisLaunch, type WelcomeViewer } from "@/lib/onboarding";
import { launchDialogShown, markLaunchDialog } from "@/lib/launch-dialogs";
import { useUpdaterState } from "@/lib/updater";


import { activeLocale } from "@/lib/i18n";
import { AnnouncementCard, announcementPlaceAction } from "./AnnouncementCard";
import { UpgradeHighlights } from "./announcements/UpgradeHighlights";
import { engineReady } from "./EngineLibrary";

import { useMoveQuiet } from "./CloudSendStrip";

import { useDesktopNotices, useOtherDialogOpen } from "./notice-dialogs";
import { localDesktopPage } from "./onboarding/WelcomeGate";
import { UpdatesConsentDialog, updatesConsentBridge, useUpdatesConsent } from "./UpdatesConsent";
import { useMausBotWelcomeDue } from "./MausBotWelcome";

import { TwoPlacesCard } from "./TwoPlacesCard";

export function AppNotices({ quiet = false, viewer = null, now = Date.now }: { quiet?: boolean; viewer?: WelcomeViewer | null; now?: () => number }) {
  const { state, dispatch } = useStore();
  const remote = window.ogb?.remoteClient?.active === true;
  const local = localDesktopPage();
  const desktop = remote ? undefined : window.ogb?.desktopNotices;
  const desktopState = useDesktopNotices(desktop);
  const [organization, setOrganization] = useState<boolean | null>(window.ogb?.organization ? null : false);
  const [closed, setClosed] = useState(false);
  const [announcementShown, setAnnouncementShown] = useState<string | null>(null);
  const consentHere = (local || viewer?.cloudHome === true) && brandStatus().source !== "file";
  const consent = useUpdatesConsent(consentHere ? updatesConsentBridge() : undefined);
  const [consentDone, setConsentDone] = useState(false);
  const updater = useUpdaterState();
  const intent = useCloudIntent();
  const moving = useMoveQuiet(now);
  const mausBot = useMausBotWelcomeDue(viewer);
  // Bots in two places: this computer's page only, where main knows what lives here.
  const two = useTwoPlaces();
  const twoFact = !local || two.suggest === null ? false : two.suggest === undefined ? null : true;
  useEffect(() => {
    const org = window.ogb?.organization;
    if (!org) return;
    let active = true;
    const read = (next: { status: string; organization?: unknown }) => { if (active) setOrganization(next.status !== "signed-out" && Boolean(next.organization)); };
    const unsubscribe = org.onState(read);
    void org.state().then(read, () => { if (active) setOrganization(false); });
    return () => { active = false; unsubscribe(); };
  }, []);
  const record = state.config?.onboarding;
  const highlights = local && !remote && !state.config?.team && !state.config?.cloudHome && brandStatus().source !== "file"
    ? desktopState?.highlights : undefined;
  const [foreground, setForeground] = useState(false);
  const [showingHighlights, setShowingHighlights] = useState(false);
  useEffect(() => {
    if (!highlights || closed || showingHighlights) return;
    const check = () => setForeground(document.visibilityState === "visible" && document.hasFocus());
    check();
    window.addEventListener("focus", check);
    window.addEventListener("blur", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.removeEventListener("focus", check);
      window.removeEventListener("blur", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [highlights, closed, showingHighlights]);
  const consentDue = consent.state?.available === true && consent.state.due && !consentDone;
  const awaitingHighlights = Boolean(highlights?.items.length && !closed && !showingHighlights);
  const consentBlocked = useOtherDialogOpen(consentDue || awaitingHighlights, awaitingHighlights) || Boolean(state.liveCall && state.liveCall.status !== "ended");
  const consentFact = !consentHere || consentDone ? false : consent.state === undefined ? null : consentDue ? (consentBlocked ? null : true) : false;
  // A sponsor's card is for whoever chooses a team's providers: its Owner and Admins, never its members.
  const sponsorsHere = SPONSOR_CARDS_FOR_TEAM_MEMBERS || !state.config?.team || viewer?.canSave === true;
  const setupRecord = record && (intent.pending || intent.sent) ? { ...record, hintsSeen: [...record.hintsSeen, CLOUD_INTENT_GIVEN] } : record;
  const setupHere = cloudSignInDue(viewer, state, engineReady)
    || ["waiting", "shown"].includes(cloudSetupStage({ viewer, connected: state.connected, enginesKnown: state.instances.length > 0,
      engineReady: state.instances.some(engineReady), onboarding: setupRecord, planned: Boolean(jobRoutine(state.routines, intent.sent)) }));
  const waits = cornerPopupWaits(state, updater, { quiet, idle: true, viewer, duringFirstChat: true }) || Boolean(state.cloudAdd) || state.cloudHowTo || setupHere;
  // Promotions never land on a new install's first chat: they wait for its first reply, and the full-screen What's new popup
  // also for a launch after the one whose welcome just finished. Account and billing notices keep their own rules.
  // Unknown (null) until the bots have loaded, so nothing lower in the queue flashes up before them.
  const firstChat = firstReplyPending(state);
  const consentWaits = welcomeFinishedThisLaunch() || firstChat;
  const mausBotFirst = mausBot.due;
  const consentNow = consentWaits === true || consentFact === false ? false : consentWaits === null || mausBotFirst ? null : consentFact;
  const branded = brandStatus().source === "file", team = Boolean(state.config?.team);
  const remoteCards = useAnnouncementCards(!branded);
  const surface = announcementSurface(local, Boolean(state.config?.cloudHome || viewer?.cloudHome));
  const seenRecord: SeenRecord = { record, desktop: desktopState?.seen ?? [], team };
  const picked = remoteCards.length === 0 ? null : pickAnnouncement(remoteCards, {
    facts: { nowMs: now(), version: appVersion(), platform: announcementPlatform(globalThis.navigator?.userAgent), surface, plan: announcementPlan(surface, null, team),
      people: usedBefore(state.bots) ? "existing" : "new", locale: activeLocale(), conditions: announcementConditions(state) },
    seen: seenRecord, branded, admin: viewer?.canSave !== false,
    sponsors: !providersRestricted(state.config?.managedPolicy) && sponsorsHere,
  });
  const announcement = picked && picked !== "wait" ? picked : null;
  const announcementNow = !picked || moving || welcomeFinishedThisLaunch() || launchDialogShown() === "mausbot" ? false
    : picked === "wait" || !viewer || organization === null || moving === null || firstChat === null || mausBotFirst || (state.liveCall && state.liveCall.status !== "ended") || (desktop && !desktopState) ? null : true;
  const remembering = { desktop, liveIds: new Set(remoteCards.map(card => card.id)), save: (hintsSeen: string[]) => void api("/api/config", { method: "PUT", body: JSON.stringify({ onboarding: { hintsSeen } }) })
    .then(config => dispatch({ type: "configStatus", config })).catch(() => {}) };
  const launch = launchNotice();
  const highlightDue = local && desktop && !desktopState ? null
    : !awaitingHighlights || welcomeFinishedThisLaunch() || launchDialogShown() === "mausbot" ? false
    : !state.hydrated || state.activeView !== "chat" || !foreground || consentBlocked || mausBotFirst ? null : true;
  // After a closed popup only the product-updates question and ModelGo's card may follow in this launch (nextNotice's
  // FOLLOWERS); nothing else does.
  const notice = showingHighlights && !closed ? WHATS_NEW_NOTICE : waits || firstChatQuiet(state) ? null : nextNotice({
    [TEAMS_NOTICE]: false, [GROK_MOVE_NOTICE]: false, [WHATS_NEW_NOTICE]: highlightDue, [CLOUD_INTRO]: false,
    [CLOUD_TRIAL_NOTICE]: false, [CLOUD_NOTICE]: false, [PRODUCT_HUNT_NOTICE]: false, [STAR_NOTICE]: false,
    [PHONE_UPDATE_NOTICE]: false,
    [UPDATES_CONSENT_NOTICE]: consentNow,
    [TWO_PLACES_NOTICE]: twoFact,
    [ANNOUNCEMENT_NOTICE]: announcementNow,
  }, () => false, launch, closed);

  const shownKey = notice === ANNOUNCEMENT_NOTICE ? `${notice}:${announcement?.id}` : notice;
  useEffect(() => {
    if (!shownKey || !notice) return;
    markLaunchNotice(notice);
    // The popups and the question own this launch: MausBot's first-launch card waits for a later one.
    if (shownKey === TEAMS_NOTICE || shownKey === WHATS_NEW_NOTICE || shownKey === UPDATES_CONSENT_NOTICE) markLaunchDialog("notices");
    if (notice === WHATS_NEW_NOTICE && highlights) {
      setShowingHighlights(true);
      void desktop?.seen(highlights.id).catch(() => {});
    }
    if (notice === ANNOUNCEMENT_NOTICE && announcement && announcementShown !== announcement.id) {
      setAnnouncementShown(announcement.id);
      markLaunchAnnouncement(announcement.id);
      if (announcement.kind === "sponsor") rememberSponsorDay(seenRecord, now(), remembering);
    }
  }, [shownKey]);

  
  const close = () => { setClosed(true); };
  if (!notice) return null;

  if (notice === WHATS_NEW_NOTICE && highlights) {
    return <UpgradeHighlights {...highlights} onClose={close} onUpdates={() => { close(); dispatch({ type: "showAnnouncements" }); }} />;
  }
  if (notice === UPDATES_CONSENT_NOTICE && consent.state) {
    const done = () => { setConsentDone(true); close(); };
    return <UpdatesConsentDialog signedIn={consent.state.signedIn}
      onYes={async email => { await consent.choose("opted_in", email); done(); }}
      onNo={() => { done(); void consent.choose("declined").catch(() => {}); }} />;
  }
  if (notice === TWO_PLACES_NOTICE && two.suggest) {
    const { key } = two.suggest;
    return <TwoPlacesCard key={key} suggest={two.suggest}
      onBring={() => {  return two.accept(key).then(close); }}
      onDismiss={() => {  two.dismiss(key); close(); }} />;
  }
  if (notice === ANNOUNCEMENT_NOTICE && announcement) {
    const done = () => {
 close(); rememberCardSeen(seenRecord, announcement.id, remembering);
    };
    return <AnnouncementCard key={announcement.id} card={announcement} onDone={done} open={place => dispatch(announcementPlaceAction(place))} />;
  }
  return null;
}
