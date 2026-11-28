import { useEffect, useState } from "react";
import type { CloudAccountState } from "../../../electron/cloud-account.mjs";
import { announcementHistory, announcementsUnread, firstListedVersion, markAnnouncementsRead, useAnnouncementRecord, type HistoryFacts, type HistoryItem, type PersonRecord,
  type RecordWriter } from "@/lib/announcement-history";
import { announcementConditions, announcementFeedUpdatedAt, announcementPlan, announcementPlatform, announcementSurface, cardsForPerson, providersRestricted,
  SPONSOR_CARDS_FOR_TEAM_MEMBERS, useAnnouncementCards, useReleaseNotes } from "@/lib/announcements";
import { appVersion, desktopAppVersion } from "@/lib/app-links";
import { brandStatus } from "@/lib/brand";
import { cloudPlanView } from "@/lib/cloud-plan";
import { activeLocale } from "@/lib/i18n";
import { usedBefore } from "@/lib/notices";
import { useStore } from "@/state/store";
import { useDesktopNotices } from "../desktop-notices";
import { localDesktopPage, useWelcomeViewer } from "../onboarding/WelcomeGate";

function useCloudAccount(bridge: NonNullable<Window["ogb"]>["cloudAccount"]): CloudAccountState | null {
  const [account, setAccount] = useState<CloudAccountState | null>(null);
  useEffect(() => {
    if (!bridge) return;
    let active = true;
    const unsubscribe = bridge.onState(next => { if (active) setAccount(next); });
    void bridge.state().then(next => { if (active) setAccount(next); }).catch(() => {});
    return () => { active = false; unsubscribe(); };
  }, [bridge]);
  return account;
}

export interface Announcements {
  items: HistoryItem[];
  /** The red dot: false until everything it depends on has loaded. */
  unread: boolean;
  markRead: () => void;
  /** A branded build: no release notes, nor a downloaded update's row. */
  branded: boolean;
}

/** Every announcement this person could have had here, and whether one is new to them. */
export function useAnnouncements(now: () => number = Date.now): Announcements {
  const { state, dispatch } = useStore();
  useAnnouncementRecord();
  const viewer = useWelcomeViewer();
  const remote = window.ogb?.remoteClient?.active === true;
  const local = localDesktopPage();
  const bridge = !remote && local ? window.ogb?.cloudAccount : undefined;
  const desktop = remote ? undefined : window.ogb?.desktopNotices;
  const desktopState = useDesktopNotices(desktop);
  const account = useCloudAccount(bridge);
  const branded = brandStatus().source === "file";
  const team = Boolean(state.config?.team);
  const canSave = viewer?.canSave !== false;
  const cloudHome = Boolean(state.config?.cloudHome || viewer?.cloudHome);
  const sponsors = SPONSOR_CARDS_FOR_TEAM_MEMBERS || !team || viewer?.canSave === true;
  const facts: HistoryFacts = { branded };
  const surface = announcementSurface(local, cloudHome);
  const cards = cardsForPerson(useAnnouncementCards(!branded), {
    facts: { nowMs: now(), version: appVersion(), platform: announcementPlatform(globalThis.navigator?.userAgent), surface,
      plan: announcementPlan(surface, bridge ? cloudPlanView(account) : null, team), people: usedBefore(state.bots) ? "existing" : "new", locale: activeLocale(),
      conditions: announcementConditions(state) },
    branded, admin: canSave, sponsors: !providersRestricted(state.config?.managedPolicy) && sponsors,
  });
  const releases = useReleaseNotes(!branded);
  const items = announcementHistory({ facts, cards, feedUpdatedAt: announcementFeedUpdatedAt(), now: now(), releases });
  const record = state.config?.onboarding;
  const person: PersonRecord = { record, desktopSeen: desktopState?.seen ?? [], firstVersion: firstListedVersion(desktopAppVersion()) };
  const ready = viewer !== null && (!desktop || desktopState !== null) && state.config !== null;
  const writer: RecordWriter = { team, desktop, saved: config => dispatch({ type: "configStatus", config }) };
  return {
    items, unread: ready && announcementsUnread(items, person), branded,
    markRead: () => markAnnouncementsRead(now(), record, writer),
  };
}
