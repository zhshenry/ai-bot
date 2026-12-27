// What this desktop keeps whatever page its window shows, whichever port its own page is served on: the notices someone
// closed, the app's language, its answer to the product-updates email question, whether
// the person hid the window's rail of places.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import nativeText from "./native-text.cjs";
import { onboardingHints } from "./onboarding-record.mjs";
import { createUpdatesConsent, parseUpdatesConsent, registerUpdatesConsent } from "./updates-consent.mjs";
import { accountFullName } from "./system-name.mjs";
import { isNewerVersion } from "./updater-coordinator.mjs";

export { DESKTOP_PORTS } from "./desktop-ports.mjs";
/** The only notices a page may record, so no page can write anything else into the file. */
export const DESKTOP_NOTICES = Object.freeze(["whats-new-2026-11", "grok-move-2026-11", "teams-2026-11b"]);
const WHATS_NEW = DESKTOP_NOTICES[0];
const approvedHighlights = [{
  id: "memory-routines-v1", first: "0.2.4-rc.10", version: "0.2.4", through: "0.2.5",
  items: ["memory", "routines", "vault", "calendar"],
  carry: ["memory", "routines", "vault"],
}, {
  id: "apps-github-v1", first: "0.2.4-rc.11", version: "0.2.4",
  items: ["management"],
}, {
  id: "connectors-background-v1", first: "0.3.0-rc.2", version: "0.3.0", platform: "win32",
  items: ["connectorUpdate", "backgroundTask"],
}, {
  id: "architecture-intelligent-ui-v1", first: "0.4.0-rc.2", version: "0.4.0", platform: "win32",
  items: ["appArchitecture", "intelligentUi"],
}];
const releaseVersion = /^\d+\.\d+\.\d+(?:-rc\.[1-9]\d*)?$/;

function highlightsForPlatform(platform) {
  return approvedHighlights.filter(group => !group.platform || group.platform === platform);
}

function replayFor(batches, to) {
  if (!releaseVersion.test(to)) return;
  const catalog = version => {
    const eligible = batches.filter(group => group.version === version && !isNewerVersion(group.first, to));
    const items = [...new Set(eligible.sort(newestFirst).flatMap(group => group.items))];
    if (items.length) return { version, items };
  };
  const installed = to.split("-")[0];
  const current = catalog(installed);
  if (installed === "0.4.0" && current) return { ...current, archive: catalog("0.3.0") };
  if (installed !== "0.3.0") return current;
  const archive = catalog("0.2.4");
  return current ? { ...current, archive } : archive;
}

function newestFirst(a, b) {
  return isNewerVersion(a.first, b.first) ? -1 : isNewerVersion(b.first, a.first) ? 1 : 0;
}

export function selectHighlights(batches, history, from, to) {
  if (!releaseVersion.test(from) || !releaseVersion.test(to) || isNewerVersion(from, to)) return;
  const version = to.split("-")[0];
  const ids = [], items = [], previous = [];
  const claimed = new Set();
  let previousVersion;
  const eligible = batches.filter(group => !isNewerVersion(group.first, to)
    && (group.version === version || group.through === version));
  eligible.sort(newestFirst);
  const splitRC = eligible.filter(group => group.version === version).length > 1;
  const currentVersion = splitRC ? eligible[0].first : version;
  for (const group of eligible) {
    const label = splitRC ? group.first : group.version;
    const older = label !== currentVersion;
    if (older && previousVersion && previousVersion !== label) continue;
    if (older) previousVersion = label;
    const due = history[group.id] === false || (history[group.id] === undefined && isNewerVersion(group.first, from));
    for (const key of group.items) {
      const feature = key === "management" ? "connections" : key;
      if (claimed.has(feature)) continue;
      claimed.add(feature);
      if (!due || (group.version !== version && !group.carry?.includes(key))) continue;
      items.push(key);
      if (older) previous.push(key);
    }
    if (due) ids.push(group.id);
  }
  if (items.length) return { id: ids.join("+"), version: currentVersion, items, previous, ...(previous.length ? { previousVersion } : {}) };
}

/** A card from the project's announcements file someone closed (src/lib/announcements.ts), and the last day a sponsor's
 * card was shown: kept beside the fixed notices, the newest few only. */
const ANNOUNCEMENT_SEEN = /^announcement:[a-z0-9][a-z0-9-]{2,39}$/;
const ANNOUNCEMENT_SPONSOR_DAY = /^announcement-sponsor:\d{4}-\d{2}-\d{2}$/;
/** When the person last opened Announcements (shared/cloud-hints.ts ANNOUNCEMENTS_READ_HINT): the newest one only. */
const ANNOUNCEMENTS_READ = /^announcements-read-(\d{1,16})$/;
const MAX_ANNOUNCEMENTS_SEEN = 40;
const readAt = id => Number(ANNOUNCEMENTS_READ.exec(id)[1]);
const keptAnnouncements = list => {
  const marks = list.filter(id => typeof id === "string" && ANNOUNCEMENT_SEEN.test(id));
  const days = list.filter(id => typeof id === "string" && ANNOUNCEMENT_SPONSOR_DAY.test(id)).sort();
  const read = list.filter(id => typeof id === "string" && ANNOUNCEMENTS_READ.test(id)).sort((a, b) => readAt(a) - readAt(b));
  return [...new Set(marks)].slice(-MAX_ANNOUNCEMENTS_SEEN).concat(days.slice(-1), read.slice(-1));
};
/** A locale code such as "de" or "pt-br", or "" for following the system. */
const LANGUAGE = /^(?:[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2})?$/i;
const isLanguage = value => typeof value === "string" && value.length <= 24 && LANGUAGE.test(value);
const CHAT_ID = /^[\w-]{1,128}$/;
const INSTALL_ID = /^[A-Za-z0-9_-]{22,64}$/;

/** Security: a write that fails (a full disk, a kill mid-write) leaves the last whole record.
 * A file another tool saved with a byte-order mark (Notepad on Windows) still reads. */
export function jsonFile(file, files = fs) {
  return {
    read: () => JSON.parse(files.readFileSync(file, "utf8").replace(/^\uFEFF/, "")),
    write: value => {
      const temporary = `${file}.${process.pid}.tmp`;
      try {
        files.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
        files.renameSync(temporary, file);
      } catch (error) {
        try { files.rmSync(temporary, { force: true }); } catch {}
        throw error;
      }
    },
  };
}

const parseChat = value => value && typeof value === "object" && typeof value.botId === "string" && typeof value.threadId === "string"
  && CHAT_ID.test(value.botId) && CHAT_ID.test(value.threadId) ? { botId: value.botId, threadId: value.threadId } : null;

function parse(raw) {
  const record = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const seen = Array.isArray(record.seen) ? [...DESKTOP_NOTICES.filter(id => record.seen.includes(id)), ...keptAnnouncements(record.seen)] : [];
  const updatesConsent = parseUpdatesConsent(record.updatesConsent);
  const quickAsks = record.quickAsks && typeof record.quickAsks === "object" && !Array.isArray(record.quickAsks)
    ? Object.fromEntries(Object.entries(record.quickAsks).flatMap(([server, chat]) => { const parsed = parseChat(chat); return parsed ? [[server, parsed]] : []; }))
    : {};
  const highlightHistory = {};
  for (const { id } of approvedHighlights) {
    const shown = record.highlightHistory?.[id] ?? (record.highlights?.id === id ? record.highlights.seen : undefined);
    if (typeof shown === "boolean") highlightHistory[id] = shown;
  }
  return { seen,
    ...(Object.keys(highlightHistory).length ? { highlightHistory } : {}),
    ...(isLanguage(record.language) ? { language: record.language } : {}),
    ...(typeof record.installId === "string" && INSTALL_ID.test(record.installId) ? { installId: record.installId } : {}),
    ...(updatesConsent ? { updatesConsent } : {}),
    ...(typeof record.railHidden === "boolean" ? { railHidden: record.railHidden } : {}),
    ...(Object.keys(quickAsks).length ? { quickAsks } : {}) };
}

/** Main's own words in the language this desktop's record keeps, with that record as `prefs`. Electron knows the
 * system's language only once the app is ready. */
export function createDesktopText(app, prefs = createDesktopPrefs(jsonFile(path.join(app.getPath("userData"), "desktop-prefs.json")))) {
  return Object.assign(nativeText.createNativeText({ saved: prefs.language(), system: () => (app.isReady() ? app.getLocale() : "") }), { prefs });
}

export function relabelDesktop({ menu, trays, window, title, badge }) {
  menu();
  for (const tray of trays) tray?.relabel();
  if (window && !window.isDestroyed()) window.setTitle(title());
  badge();
}

/** A record that cannot be written is still kept for this launch. */
export function createDesktopPrefs({ read, write }) {
  let record = null;
  let pending, replay;
  const current = () => {
    if (record) return record;
    let raw = null;
    try { raw = read(); } catch {}
    return (record = parse(raw));
  };
  const save = next => { record = next; try { write(next); } catch {} };
  const remember = shown => {
    const highlightHistory = { ...current().highlightHistory };
    for (const id of pending.id.split("+")) highlightHistory[id] = shown;
    save({ ...current(), highlightHistory });
  };
  return {
    previewHighlights(platform = process.platform) {
      const available = highlightsForPlatform(platform);
      const latest = available.sort(newestFirst)[0];
      replay = latest && replayFor(available, latest.version);
    },
    prepareHighlights(from, to, platform = process.platform) {
      const available = highlightsForPlatform(platform);
      replay = replayFor(available, to);
      pending = selectHighlights(available, current().highlightHistory ?? {}, from, to);
      if (pending) remember(false);
    },
    pendingHighlights: () => pending,
    replayHighlights: () => replay,
    markHighlightsSeen() {
      if (!pending) return;
      remember(true);
      pending = undefined;
    },
    seen: () => [...current().seen],
    markSeen(id) {
      const saved = current();
      if (saved.seen.includes(id)) return;
      if (DESKTOP_NOTICES.includes(id)) save({ ...saved, seen: [...saved.seen, id] });
      else if (typeof id === "string" && (ANNOUNCEMENT_SEEN.test(id) || ANNOUNCEMENT_SPONSOR_DAY.test(id) || ANNOUNCEMENTS_READ.test(id))) {
        const fixed = saved.seen.filter(seen => DESKTOP_NOTICES.includes(seen));
        save({ ...saved, seen: [...fixed, ...keptAnnouncements([...saved.seen, id])] });
      }
    },
    /** null until a choice is saved. */
    /** null until a language is picked; "" is a pick too: follow the system. */
    language: () => current().language ?? null,
    setLanguage(language) {
      if (!isLanguage(language)) return false;
      if (current().language !== language) save({ ...current(), language });
      return true;
    },
    /** Random, made on first use: the only name the Admin's no-account consent endpoint counts this computer by. */
    installId() {
      const saved = current();
      if (saved.installId) return saved.installId;
      const installId = randomBytes(24).toString("base64url");
      save({ ...saved, installId });
      return installId;
    },
    updatesConsent: () => current().updatesConsent ?? null,
    setUpdatesConsent(value) {
      const updatesConsent = parseUpdatesConsent(value);
      if (!updatesConsent) return false;
      save({ ...current(), updatesConsent });
      return true;
    },
    quickAsksChat(server) {
      const quickAsks = current().quickAsks;
      return quickAsks && Object.hasOwn(quickAsks, server) ? { ...quickAsks[server] } : null;
    },
    setQuickAsksChat(server, chat) {
      const parsed = typeof server === "string" ? parseChat(chat) : null;
      if (parsed) save({ ...current(), quickAsks: { ...current().quickAsks, [server]: parsed } });
    },
    /** The window's rail of places is shown until the person hides it. */
    railHidden: () => current().railHidden === true,
    setRailHidden(hidden) {
      const railHidden = hidden === true;
      if ((current().railHidden === true) !== railHidden) save({ ...current(), railHidden });
    },
  };
}

/**
 * `cloudAccount()`: the MausBot Cloud sign-in client, for the product-updates question (updates-consent.mjs), which is
 * asked where Cloud offers are (`cloudOffered`); without it nothing is asked and null is returned.
 * `page(event)`: "local" for this computer's page, "cloud" for My Cloud's own page as main verifies it, "server" for
 * another saved server open in this desktop's window, null for anything else. `cloudOffered()`: this desktop sells
 * MausBot Cloud, asked once its Cloud sign-in is restored. `localConfig()`: This computer's own workspace's config.json.
 * `languageChanged(language, sender)`: tells this desktop's other pages the language picked on one of them;
 * `onLanguage(language)`: tells main, which draws its menus, tray and dialogs in it. `onShown(language, sender)`: the
 * language a page of the window shows, which main's words follow while nothing is picked. `prefs`: the record main reads too.
 */
export function registerDesktopPrefs({ prefs: given, ipcMain, read, write, page, cloudOffered, cloudAccount, localConfig = () => null, languageChanged = () => {}, onLanguage = () => {}, onShown = () => {}, now = Date.now, systemName = accountFullName }) {
  let prefs = given ?? null;
  const store = () => prefs ??= createDesktopPrefs({ read, write });
  const from = (channel, pages, handler) => (event, ...args) => {
    const asking = page(event);
    if (!pages.includes(asking)) throw new Error(`${channel} is only available in this app's window`);
    return handler(asking, ...args);
  };
  // This computer's workspace record counts on every page, before This computer's page has loaded.
  const state = async (asking) => {
    const cloud = await cloudOffered();
    let hints = [];
    try { hints = onboardingHints(localConfig()); } catch {}
    const seen = store().seen(), closed = hints.includes(WHATS_NEW);
    const replay = asking === "local" && store().replayHighlights();
    const highlights = asking === "local" && store().pendingHighlights();
    return { seen: closed && !seen.includes(WHATS_NEW) ? [...seen, WHATS_NEW] : seen, cloud, ...(highlights ? { highlights } : {}), ...(replay ? { replay } : {}) };
  };
  const ANY = ["local", "cloud", "server"];
  ipcMain.handle("desktop-notices:state", from("desktop-notices:state", ANY, state));
  ipcMain.handle("desktop-notices:seen", from("desktop-notices:seen", ANY, (asking, id) => {
    if (id !== store().pendingHighlights()?.id) return store().markSeen(id);
    if (asking === "local") store().markHighlightsSeen();
  }));
  // A first run's default name for the profile: this computer's own page only, never a server's.
  ipcMain.handle("desktop-profile:system-name", from("desktop-profile:system-name", ["local"], () => systemName()));
  ipcMain.on("desktop-language:read", event => {
    try { event.returnValue = page(event) ? store().language() : null; } catch { event.returnValue = null; }
  });
  const setLanguage = from("desktop-language:set", ANY, (_, language) => {
    const before = store().language();
    return store().setLanguage(language) && before !== language;
  });
  ipcMain.handle("desktop-language:set", (event, language) => {
    if (setLanguage(event, language)) {
      try { languageChanged(language, event.sender); } catch {}
      try { onLanguage(language); } catch {}
    }
    return store().language() === language;
  });
  ipcMain.on("desktop-language:shown", (event, language) => {
    try { if (page(event) && isLanguage(language) && language) onShown(language, event.sender); } catch {}
  });
  if (!cloudAccount) return null;
  const consent = createUpdatesConsent({ prefs: { installId: () => store().installId(), updatesConsent: () => store().updatesConsent(), setUpdatesConsent: value => store().setUpdatesConsent(value) },
    account: cloudAccount, available: cloudOffered, now });
  registerUpdatesConsent({ ipcMain, page, consent });
  void cloudOffered().then(offered => offered && consent.sync()).catch(() => {});
  return consent;
}
