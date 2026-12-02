import { useSyncExternalStore } from "react";
import type { OnboardingStatus } from "@/lib/onboarding";
import { dismissNotice, noticeSeen } from "@/lib/notices";
import type { ConfigStatus } from "@/state/config-status";
import { api } from "@/state/store";
import { ANNOUNCEMENTS_READ_HINT, announcementsReadAt as readMarkOf } from "../../shared/cloud-hints";
import { compareVersions, type AnnouncementCard } from "../../shared/announcements";
import type { ReleaseEntry } from "../../shared/release-notes";

export interface HistoryFacts {
  /** A branded build has its own releases. */
  branded: boolean;
}

/** No announcement has been read when there is no saved record. */
export const READ_BASELINE = 0;

export type HistoryItem =
  | { source: "feed"; id: string; at: number; card: AnnouncementCard }
  /** What a release brought (announcements/releases.json); `pending` for a downloaded update the file does not list yet. */
  | { source: "release"; id: string; at: number; release: ReleaseEntry; pending?: true };

const releaseItem = (release: ReleaseEntry, at = Date.parse(release.date)): Extract<HistoryItem, { source: "release" }> =>
  ({ source: "release", id: `release-${release.version}`, at, release });

/** Newest first; a feed card is dated by its `starts`, else by when its file last changed, else now; a release by its
 * date. A branded build lists no releases. */
export function announcementHistory({ facts, cards, feedUpdatedAt, now, releases = [] }: {
  facts: HistoryFacts; cards: readonly AnnouncementCard[]; feedUpdatedAt: number | null; now: number; releases?: readonly ReleaseEntry[];
}): HistoryItem[] {
  const feed: HistoryItem[] = cards.map(card => ({ source: "feed", id: card.id, at: card.starts ? Date.parse(card.starts) : feedUpdatedAt ?? now, card }));
  const notes: HistoryItem[] = facts.branded ? [] : releases.map(release => releaseItem(release));
  return [...feed, ...notes].map((item, order) => ({ item, order })).sort((a, b) => b.item.at - a.item.at || a.order - b.order).map(({ item }) => item);
}

/** An update downloaded and waiting for a restart: its row, from its own notes (`notes`, as an entry) when the list
 * does not have it yet, goes on top. Nothing in a branded build. */
export function withDownloadedUpdate(items: readonly HistoryItem[], update: { version: string; notes: ReleaseEntry } | null, branded: boolean,
  now: number): readonly HistoryItem[] {
  if (!update || branded || items.some(item => item.source === "release" && item.release.version === update.version)) return items;
  const top = Math.max(now, ...items.map(item => item.at));
  return [{ ...releaseItem(update.notes, top), pending: true }, ...items];
}

// ---- When the person last opened Announcements: this browser, this desktop's record for every page of its window, and
// the place's record (on a Team Cloud, the person's own). The newest of them counts.

const READ_KEY = "aibot.announcements.read-at";
const FIRST_VERSION_KEY = "aibot.announcements.first-version";
const stored = (key: string): string | null => { try { return localStorage.getItem(key); } catch { return null; } };
const store = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch {} };

let version = 0;
const listeners = new Set<() => void>();
const changed = () => { version++; for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
/** Re-renders when this page records something here (localStorage does not tell it). */
export function useAnnouncementRecord(): number {
  return useSyncExternalStore(subscribe, () => version, () => version);
}

export const readMark = (at: number) => `announcements-read-${Math.floor(at)}`;

export interface PersonRecord {
  record: OnboardingStatus | undefined;
  /** This desktop's record (DesktopNoticesState.seen); empty in a browser. */
  desktopSeen: readonly string[];
  /** The app version this browser first listed announcements on (firstListedVersion): only releases after it are new. */
  firstVersion?: string | null;
}

/** The app version this browser first listed announcements on, kept from the first time; `current` when nothing can be
 * kept. So a new install, or a new browser on a Cloud, is not told about every release before it. */
export function firstListedVersion(current: string): string {
  const kept = stored(FIRST_VERSION_KEY);
  if (kept && compareVersions(kept, kept) === 0) return kept;
  if (compareVersions(current, current) === 0) store(FIRST_VERSION_KEY, current);
  return current;
}

export function announcementsReadAt({ record, desktopSeen }: PersonRecord): number {
  const local = Number(stored(READ_KEY));
  const marks = [Number.isSafeInteger(local) && local > 0 ? local : null, readMarkOf(record?.hintsSeen ?? []), readMarkOf(desktopSeen)].filter((at): at is number => at !== null);
  return marks.length ? Math.max(...marks) : READ_BASELINE;
}

export function itemSeen(item: HistoryItem, { record, desktopSeen }: PersonRecord): boolean {
  if (item.source === "release") return false;
  const key = `announcement:${item.id}`;
  return noticeSeen(record, key) || desktopSeen.includes(key);
}

/** A release counts for the dot only when it is after the version this browser first listed announcements on; a
 * downloaded update's own row never does (it is dated now). */
function releaseCounts(item: HistoryItem, person: PersonRecord): boolean {
  if (item.source !== "release") return true;
  if (item.pending || !person.firstVersion) return false;
  return (compareVersions(item.release.version, person.firstVersion) ?? 0) > 0;
}

/** The dot: something here is newer than the person's last look and they have not seen it. */
export function announcementsUnread(items: readonly HistoryItem[], person: PersonRecord): boolean {
  const readAt = announcementsReadAt(person);
  return items.some(item => item.at > readAt && !itemSeen(item, person) && releaseCounts(item, person));
}

export interface RecordWriter {
  /** A Team Cloud's page: the person's own record (PUT /api/me/welcome), as members cannot change the team's. */
  team: boolean;
  desktop?: { seen(id: string): Promise<void> };
  /** The place's new record, once saved. */
  saved: (config: ConfigStatus) => void;
}

function savePersonal(hint: string, hintsSeen: string[] | null, writer: RecordWriter): void {
  void writer.desktop?.seen(hint).catch(() => {});
  const saving = writer.team
    ? api("/api/me/welcome", { method: "PUT", body: JSON.stringify({ hints: [hint] }) }).then(() => api<ConfigStatus>("/api/config"))
    : hintsSeen ? api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ onboarding: { hintsSeen } }) }) : null;
  void saving?.then(writer.saved).catch(() => {});
}

/** The person opened Announcements now: the dot goes, here and on their other pages. */
export function markAnnouncementsRead(now: number, record: OnboardingStatus | undefined, writer: RecordWriter): void {
  const mark = readMark(now), hints = record?.hintsSeen ?? [];
  store(READ_KEY, String(Math.floor(now)));
  const next = [...hints.filter(hint => !ANNOUNCEMENTS_READ_HINT.test(hint)), mark];
  savePersonal(mark, next.length > 100 ? null : next, writer);
  changed();
}

/** The person closed (or used) a built-in popup that is theirs alone, as the Teams one is on a Team Cloud. */
export function rememberNoticeSeen(id: string, record: OnboardingStatus | undefined, writer: RecordWriter): void {
  const patch = dismissNotice(record, id);
  savePersonal(id, writer.team ? [] : patch?.onboarding.hintsSeen ?? null, writer);
  changed();
}

