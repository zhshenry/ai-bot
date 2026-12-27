import assert from "node:assert/strict";
import fs, { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { selectHighlights, createDesktopPrefs, createDesktopText, DESKTOP_NOTICES, DESKTOP_PORTS, jsonFile, registerDesktopPrefs } from "./desktop-prefs.mjs";
import { ONBOARDING_CLOUD_HINT, onboardingHints, WELCOME_VERSION } from "./onboarding-record.mjs";

const require = createRequire(import.meta.url);
const environments = require("./environments.cjs");
const localOrigin = require("./local-origin.cjs");

const POPUP = "whats-new-2026-11", GROK = "grok-move-2026-11", TEAMS = "teams-2026-11b";
test("retired promotional ids are ignored when reading or marking desktop notices", () => {
  let writes = 0;
  const prefs = createDesktopPrefs({ read: () => ({ seen: [POPUP, "boat-credit-2026-11", "modelgo-offer-2026-11"] }), write: () => { writes++; } });
  assert.deepEqual(prefs.seen(), [POPUP]);
  prefs.markSeen("boat-credit-2026-11");
  prefs.markSeen("modelgo-offer-2026-11");
  assert.equal(writes, 0);
});

const NOON = new Date(2026, 9, 16, 12).getTime();
const LOCAL = "http://127.0.0.1:18799", CLOUD = "https://aibot-u-1.fly.dev", VPS = "https://bots.example.test";

test("a page on an older release keeps working with the longer list: its own ids record as before, and it never reads the new one", () => {
  let saved = { seen: [POPUP, GROK, "gone-notice"] };
  const prefs = createDesktopPrefs({ read: () => saved, write: value => { saved = structuredClone(value); } });
  assert.deepEqual(prefs.seen(), [POPUP, GROK]);
  prefs.markSeen(TEAMS);
  assert.deepEqual(saved.seen, [POPUP, GROK, TEAMS], "the new id is kept beside the ones an older page records");
  assert.ok(prefs.seen().includes(TEAMS) && prefs.seen().includes(POPUP), "the lookups an older page makes");
});

test("What's new, Teams and the Grok Bot move are the notices a page can record; seen notices survive a restart; a broken record never stops the app", () => {
  assert.deepEqual([...DESKTOP_NOTICES], [POPUP, GROK, TEAMS]);
  let saved = null;
  const writes = [];
  const prefs = createDesktopPrefs({ read: () => saved, write: value => { writes.push(value); saved = structuredClone(value); } });
  assert.deepEqual(prefs.seen(), []);
  for (const id of ["other-notice", "__proto__", "", 42]) prefs.markSeen(id);
  assert.equal(writes.length, 0, "nothing a page names outside the list is written");
  prefs.markSeen(POPUP); prefs.markSeen(POPUP);
  assert.deepEqual(prefs.seen(), [POPUP]); assert.equal(writes.length, 1);
  prefs.markSeen(TEAMS);
  assert.deepEqual(prefs.seen(), [POPUP, TEAMS]); assert.equal(writes.length, 2);
  const restarted = createDesktopPrefs({ read: () => saved, write: value => { saved = value; } });
  assert.deepEqual(restarted.seen(), [POPUP, TEAMS]);

  const broken = createDesktopPrefs({ read: () => { throw new Error("unreadable"); }, write: () => { throw new Error("read-only disk"); } });
  assert.deepEqual(broken.seen(), []);
  broken.markSeen(POPUP);
  assert.deepEqual(broken.seen(), [POPUP], "kept for this launch when the file cannot be written");
  for (const record of ["nonsense", [POPUP], { seen: "all", shown: [], analytics: "off" }, { seen: [POPUP, "<b>"], shown: { [POPUP]: "today" } }]) {
    const prefs = createDesktopPrefs({ read: () => record, write: () => {} });
    assert.ok(prefs.seen().every(id => id === POPUP), JSON.stringify(record));
  }
});

test("an announcement card's mark and the last sponsor day are kept beside the fixed notices, the newest few only", () => {
  let saved = { seen: [POPUP] };
  const prefs = createDesktopPrefs({ read: () => saved, write: value => { saved = structuredClone(value); } });
  prefs.markSeen("announcement:phone-app"); prefs.markSeen("announcement:phone-app");
  prefs.markSeen("announcement-sponsor:2026-11-01"); prefs.markSeen("announcement-sponsor:2026-12-01");
  assert.deepEqual(prefs.seen(), [POPUP, "announcement:phone-app", "announcement-sponsor:2026-12-01"], "one sponsor day: the latest");
  for (const id of ["announcement:", "announcement:Bad Id", "announcement:x", `announcement:${"x".repeat(41)}`, "announcement-sponsor:soon", "announcement:../../x"]) prefs.markSeen(id);
  assert.deepEqual(prefs.seen(), [POPUP, "announcement:phone-app", "announcement-sponsor:2026-12-01"], "nothing outside the two shapes is kept");
  for (let index = 0; index < 45; index++) prefs.markSeen(`announcement:card-${index}`);
  const marks = prefs.seen().filter(id => id.startsWith("announcement:"));
  assert.equal(marks.length, 40); assert.equal(marks.at(-1), "announcement:card-44"); assert.ok(prefs.seen().includes(POPUP));
  const restarted = createDesktopPrefs({ read: () => saved, write: () => {} });
  assert.deepEqual(restarted.seen(), prefs.seen(), "survives a restart");
});

test("the Teams What's new is one the desktop keeps, and of when Announcements was last opened only the newest", () => {
  let saved = { seen: [POPUP] };
  const prefs = createDesktopPrefs({ read: () => saved, write: value => { saved = structuredClone(value); } });
  prefs.markSeen("teams-2026-11b");
  prefs.markSeen("announcements-read-1763380800000"); prefs.markSeen("announcements-read-1763467200000"); prefs.markSeen("announcements-read-1763300000000");
  assert.deepEqual(prefs.seen(), [POPUP, "teams-2026-11b", "announcements-read-1763467200000"]);
  for (const id of ["announcements-read-", "announcements-read-x", `announcements-read-${"9".repeat(17)}`, "announcements-read-1:2"]) prefs.markSeen(id);
  assert.deepEqual(prefs.seen(), [POPUP, "teams-2026-11b", "announcements-read-1763467200000"], "nothing else of that shape");
  prefs.markSeen("announcement:phone-app");
  assert.deepEqual(createDesktopPrefs({ read: () => saved, write: () => {} }).seen(), [POPUP, "teams-2026-11b", "announcement:phone-app", "announcements-read-1763467200000"], "survives a restart");
});

test("a write that fails leaves the last whole record on disk, language preference included", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "desktop-prefs-"));
  try {
    const file = path.join(dir, "desktop-prefs.json");
    createDesktopPrefs(jsonFile(file)).setLanguage("zh");
    assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { seen: [], language: "zh" });
    // As a full disk or a file-size limit does: the file is opened and emptied, then the write fails.
    const full = { ...fs, writeFileSync: target => { fs.writeFileSync(target, ""); throw Object.assign(new Error("file too large"), { code: "EFBIG" }); } };
    const launch = createDesktopPrefs({ ...jsonFile(file, full) });
    launch.markSeen(POPUP);
    assert.deepEqual(launch.seen(), [POPUP], "kept for this launch");
    assert.throws(() => jsonFile(file, full).write({ seen: [] }), /file too large/);
    assert.deepEqual(readdirSync(dir), ["desktop-prefs.json"], "no temporary file is left behind");
    const next = createDesktopPrefs(jsonFile(file));
    assert.equal(next.language(), "zh", "the language survives");
    assert.deepEqual(next.seen(), []);
    assert.deepEqual(createDesktopPrefs(jsonFile(path.join(dir, "missing.json"))).seen(), [], "no file yet");
    const notepad = path.join(dir, "config.json");
    fs.writeFileSync(notepad, `\uFEFF${JSON.stringify({ onboarding: { hintsSeen: [ONBOARDING_CLOUD_HINT] } })}`);
    assert.deepEqual(onboardingHints(jsonFile(notepad).read()), [ONBOARDING_CLOUD_HINT], "a byte-order mark, as Notepad saves on Windows");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const WELCOMED = { onboarding: { completedAt: "2026-10-01T09:00:00.000Z", version: WELCOME_VERSION, hintsSeen: [] } };
function desktopMain({ offered = true, page = event => event.page, config = () => WELCOMED, record = null, upgrade } = {}) {
  const handlers = new Map(), listeners = new Map(), calls = [], told = [], languages = [];
  let saved = record, now = NOON;
  const prefs = createDesktopPrefs({ read: () => saved, write: value => { saved = structuredClone(value); } });
  if (upgrade) prefs.prepareHighlights(upgrade.from, upgrade.to, upgrade.platform ?? "win32");
  registerDesktopPrefs({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler), on: (channel, listener) => listeners.set(channel, listener) },
    prefs, page,
    cloudOffered: async () => { calls.push("offered"); return offered; },
    localConfig: () => config(),
    languageChanged: (language, sender) => told.push([language, sender]),
    onLanguage: language => languages.push(language),
    now: () => now,
    systemName: async () => "Ada Lovelace",
  });
  const ask = (channel, page, ...args) => handlers.get(channel)({ page, sender: `${page}-page` }, ...args);
  const answer = channel => page => { const event = { page }; listeners.get(channel)(event); return event.returnValue; };
  return { prefs, ask, language: answer("desktop-language:read"), told, languages, calls, channels: [...handlers.keys()], saved: () => saved, later: ms => { now += ms; } };
}

test("development previews approved local cards without triggering or recording an upgrade", async () => {
  const record = { highlightHistory: { "connectors-background-v1": true } };
  const main = desktopMain({ record });
  const state = page => main.ask("desktop-notices:state", page);
  assert.equal((await state("local")).replay, undefined);
  main.prefs.previewHighlights("win32");
  const local = await state("local");
  assert.equal(local.highlights, undefined);
  assert.deepEqual(local.replay, { version: "0.4.0", items: ["appArchitecture", "intelligentUi"],
    archive: { version: "0.3.0", items: ["connectorUpdate", "backgroundTask"] } });
  for (const page of ["cloud", "server"]) assert.equal((await state(page)).replay, undefined);
  main.prefs.previewHighlights("darwin");
  assert.deepEqual((await state("local")).replay, { version: "0.2.4", items: ["management", "memory", "routines", "vault", "calendar"] });
  assert.equal(main.saved(), record);
});

test("Windows 0.4.0 from RC2 shows architecture and Intelligent UI once, keeping 0.3.0 manual only", async () => {
  const launch = (from, to, record, platform = "win32") => desktopMain({ upgrade: { from, to, platform }, record });
  const state = (app, page = "local") => app.ask("desktop-notices:state", page);
  const current = { version: "0.4.0", items: ["appArchitecture", "intelligentUi"] };
  const due = { ...current, id: "architecture-intelligent-ui-v1", previous: [] };
  const replay = { ...current, archive: { version: "0.3.0", items: ["connectorUpdate", "backgroundTask"] } };
  const first = "0.4.0-rc.2";
  for (const to of [first, "0.4.0-rc.3", "0.4.0"]) {
    const install = await state(launch(null, to));
    assert.equal(install.highlights, undefined);
    assert.deepEqual(install.replay, replay);
    for (const from of ["0.2.4", "0.3.0-rc.6", "0.4.0-rc.1"]) {
      const app = launch(from, to);
      assert.deepEqual((await state(app)).highlights, due);
      for (const page of ["server", "cloud"]) {
        const remote = await state(app, page);
        assert.equal(remote.highlights, undefined);
        assert.equal(remote.replay, undefined);
      }
      const restarted = launch(to, to, app.saved());
      assert.deepEqual((await state(restarted)).highlights, due);
      await restarted.ask("desktop-notices:seen", "local", due.id);
      const seen = await state(launch(to, "0.4.0", restarted.saved()));
      assert.equal(seen.highlights, undefined);
      assert.deepEqual(seen.replay, replay);
    }
  }
  for (const app of [launch("0.2.4", "0.4.0-rc.1"), launch("0.2.4", first, undefined, "darwin"), launch("0.2.4", "0.4.1")]) {
    assert.equal((await state(app)).highlights, undefined);
    assert.equal((await state(app)).replay, undefined);
  }
  assert.equal((await state(launch("0.4.0", first))).highlights, undefined);
});

test("combines approved releases once, with the latest copy and only explicitly retained older items", () => {
  const batches = [
    { id: "a", first: "0.2.4-rc.10", version: "0.2.4", through: "0.2.5", items: ["memory", "calendar", "vault", "routines"], carry: ["memory", "vault", "routines"] },
    { id: "b", first: "0.2.5-rc.2", version: "0.2.5", items: ["codex", "vault"] },
  ];
  assert.deepEqual(selectHighlights(batches, {}, "0.2.3", "0.2.5"), {
    id: "b+a", version: "0.2.5", previousVersion: "0.2.4", previous: ["memory", "routines"], items: ["codex", "vault", "memory", "routines"],
  });
  assert.deepEqual(selectHighlights(batches, { a: true }, "0.2.3", "0.2.5").items, ["codex", "vault"]);
  assert.deepEqual(selectHighlights(batches, {}, "0.2.4", "0.2.5").items, ["codex", "vault"]);
  assert.equal(selectHighlights(batches, { a: true, b: true }, "0.2.3", "0.2.5"), undefined);
  assert.equal(selectHighlights([], {}, "0.2.3", "0.2.5"), undefined);
});

test("only an approved desktop upgrade queues highlights, surviving a hidden launch and ending with that release", async () => {
  const launch = (from, to, record) => desktopMain({ upgrade: { from, to }, record });
  const shown = async (main, page = "local") => (await main.ask("desktop-notices:state", page)).highlights;
  const rc = "0.2.4-rc.10", stable = "0.2.4", old = "0.2.4-rc.9";
  for (const [from, to] of [[null, rc], ["bad", rc], [rc, rc], [old, old], [stable, rc], [old, "0.2.6-rc.1"], ["0.2.5", "0.2.4"], [stable, "0.2.5"]]) {
    assert.equal(await shown(launch(from, to)), undefined, `${from} -> ${to}`);
  }
  const pending = launch(old, rc);
  const expected = { id: "memory-routines-v1", version: stable, items: ["memory", "routines", "vault", "calendar"], previous: [] };
  const carry = { ...expected, version: "0.2.5", previousVersion: stable, items: ["memory", "routines", "vault"] };
  carry.previous = carry.items;
  assert.deepEqual(await shown(launch("0.2.3", "0.2.5")), carry);
  const next = "0.2.4-rc.11";
  const fresh = { id: "apps-github-v1", version: next, items: ["management"], previous: [] };
  const previous = expected.items;
  const merged = { ...fresh, id: fresh.id + "+" + expected.id, items: [...fresh.items, ...previous], previous, previousVersion: rc };
  assert.deepEqual(await shown(launch(old, next)), merged);
  assert.deepEqual(await shown(launch(rc, next)), fresh);
  assert.deepEqual(await shown(launch(rc, stable)), fresh);
  assert.deepEqual(await shown(launch(rc, next, { highlightHistory: { [expected.id]: true } })), fresh);
  assert.deepEqual(await shown(launch(rc, next, pending.saved())), merged);
  for (const from of [null, next, stable, "0.2.4-rc.12"]) assert.equal(await shown(launch(from, next)), undefined);
  const latest = "0.2.4-rc.12";
  assert.deepEqual(await shown(launch(old, latest)), merged);
  assert.deepEqual(await shown(launch(rc, latest)), fresh);
  assert.deepEqual(await shown(launch(next, latest, launch(rc, next).saved())), fresh);
  for (const from of [null, next, latest, stable]) assert.equal(await shown(launch(from, latest)), undefined);
  const replay = { version: stable, items: ["management", "memory", "routines", "vault", "calendar"] };
  for (const to of [next, stable, "0.3.0-rc.1"]) {
    const installed = launch(null, to);
    assert.deepEqual((await installed.ask("desktop-notices:state", "local")).replay, replay);
    assert.equal(await shown(installed), undefined);
    for (const page of ["cloud", "server"]) assert.equal((await installed.ask("desktop-notices:state", page)).replay, undefined);
  }
  for (const to of [old, "bad", "0.3.1"]) assert.equal((await launch(old, to).ask("desktop-notices:state", "local")).replay, undefined);
  assert.deepEqual((await pending.ask("desktop-notices:state", "local")).replay?.items, expected.items);
  const upgraded = launch(old, "0.3.0-rc.1", pending.saved());
  assert.equal(await shown(upgraded), undefined);
  assert.deepEqual((await upgraded.ask("desktop-notices:state", "local")).replay, replay);
  const rc2 = "0.3.0-rc.2";
  const current = { version: "0.3.0", items: ["connectorUpdate", "backgroundTask"] };
  const due = { ...current, id: "connectors-background-v1", previous: [] };
  for (const to of [rc2, "0.3.0-rc.3", "0.3.0"]) {
    const install = launch(null, to);
    assert.equal(await shown(install), undefined);
    assert.deepEqual((await install.ask("desktop-notices:state", "local")).replay, { ...current, archive: replay });
    const windows = launch("0.3.0-rc.1", to);
    for (const page of ["server", "cloud"]) {
      assert.equal(await shown(windows, page), undefined);
      assert.equal((await windows.ask("desktop-notices:state", page)).replay, undefined);
    }
    assert.deepEqual(await shown(windows), due);
    assert.deepEqual(await shown(launch(old, to, pending.saved())), due);
    assert.deepEqual(await shown(launch(to, to, windows.saved())), due);
    await windows.ask("desktop-notices:seen", "local", due.id);
    assert.equal(await shown(launch(to, "0.3.0", windows.saved())), undefined);
    assert.deepEqual((await windows.ask("desktop-notices:state", "local")).replay, { ...current, archive: replay });
  }
  const other = desktopMain({ upgrade: { from: stable, to: rc2, platform: "darwin" } });
  assert.equal(await shown(other), undefined);
  assert.deepEqual((await other.ask("desktop-notices:state", "local")).replay, replay);
  assert.equal(await shown(launch("0.3.0", rc2)), undefined);
  assert.equal(await shown(launch(rc2, "0.3.0")), undefined);
  const combined = launch(old, next);
  await combined.ask("desktop-notices:seen", "local", expected.id);
  await combined.ask("desktop-notices:seen", "cloud", merged.id);
  assert.deepEqual(await shown(combined), merged);
  const resumed = launch(next, next, combined.saved());
  assert.deepEqual(await shown(resumed), merged);
  await resumed.ask("desktop-notices:seen", "local", merged.id);
  assert.deepEqual((await resumed.ask("desktop-notices:state", "local")).replay, replay);
  for (const to of [next, "0.2.4-rc.12", stable, "0.2.5"]) assert.equal(await shown(launch(next, to, resumed.saved())), undefined);
  assert.equal(await shown(launch(old, rc, { highlights: { id: expected.id, seen: true } })), undefined);
  assert.deepEqual(await shown(launch(rc, stable, { highlights: { id: expected.id, seen: false } })), merged);
  assert.deepEqual(await shown(pending), expected);
  assert.deepEqual(await shown(launch("0.2.2", stable)), merged);
  assert.equal(await shown(pending, "cloud"), undefined);
  assert.equal(await shown(pending, "server"), undefined);
  assert.deepEqual(await shown(launch(rc, "0.2.5-rc.1", pending.saved())), carry);
  assert.equal(await shown(launch(rc, "0.2.6-rc.1", pending.saved())), undefined);
  assert.equal(await shown(launch("0.2.5", stable, pending.saved())), undefined);
  await pending.ask("desktop-notices:seen", "local", "unknown");
  assert.deepEqual(await shown(pending), expected);
  await pending.ask("desktop-notices:seen", "server", expected.id);
  const retry = launch(rc, rc, pending.saved());
  assert.deepEqual(await shown(retry), expected);
  await retry.ask("desktop-notices:seen", "local", expected.id);
  assert.equal(await shown(retry), undefined);
  assert.equal(await shown(launch(rc, rc, retry.saved())), undefined);
  const newOnly = launch(rc, stable, retry.saved());
  assert.deepEqual(await shown(newOnly), fresh);
  await newOnly.ask("desktop-notices:seen", "local", fresh.id);
  assert.equal(await shown(launch(old, stable, newOnly.saved())), undefined);
  assert.equal(await shown(launch(old, "0.2.5", retry.saved())), undefined);
});

test("every page of this desktop's window reads and records the same notices; nothing else is answered", async () => {
  const main = desktopMain();
  assert.deepEqual(main.channels, ["desktop-notices:state", "desktop-notices:seen", "desktop-profile:system-name", "desktop-language:set"]);
  for (const page of ["local", "cloud", "server"]) assert.deepEqual(await main.ask("desktop-notices:state", page), { seen: [], cloud: true });
  await main.ask("desktop-notices:seen", "server", POPUP);
  assert.deepEqual(await main.ask("desktop-notices:state", "local"), { seen: [POPUP], cloud: true });
  for (const channel of main.channels) assert.throws(() => main.ask(channel, null, POPUP), /only available in this app's window/, channel);
  assert.deepEqual((await desktopMain({ offered: false }).ask("desktop-notices:state", "server")).cloud, false);
});

test("a first run's default name for the profile goes to this computer's own page only", async () => {
  const main = desktopMain();
  assert.equal(await main.ask("desktop-profile:system-name", "local"), "Ada Lovelace");
  for (const page of ["cloud", "server"]) assert.throws(() => main.ask("desktop-profile:system-name", page), /only available in this app's window/, page);
});

test("This computer's own record counts on every page before its page loads on this build: an earlier close; the welcome's Cloud beat does not", async () => {
  assert.equal(ONBOARDING_CLOUD_HINT, "onboarding-cloud-v1");
  const record = (onboarding) => () => ({ composio: { apiKey: "" }, onboarding });
  for (const [hint, seen] of [[POPUP, [POPUP]], [ONBOARDING_CLOUD_HINT, []]]) {
    const main = desktopMain({ config: record({ completedAt: "2026-10-01", version: 1, hintsSeen: ["tour-finished", hint] }) });
    for (const page of ["local", "cloud", "server"]) assert.deepEqual(await main.ask("desktop-notices:state", page), { seen, cloud: true }, `${hint} ${page}`);
    assert.equal(main.saved(), null, "read, never written into this desktop's record");
  }
  assert.deepEqual(onboardingHints({ onboarding: { completedAt: "x", version: 2, hintsSeen: ["a", 1, null, "b"] } }), ["a", "b"]);
});

test("every desktop has What's new still to show, whatever This computer's welcome record says or lacks", async () => {
  // An install from before the welcome kept a record, a welcome never finished, no config.json, or one main cannot read.
  const records = [() => ({ onboarding: { completedAt: "", version: 0, hintsSeen: [] } }), () => ({ composio: {} }), () => null, () => "nonsense",
    () => { throw new Error("ENOENT"); }, () => { throw new SyntaxError("Unexpected token"); }, () => ({ onboarding: { hintsSeen: POPUP } }), () => ({ onboarding: { hintsSeen: [{ id: POPUP }] } })];
  for (const config of records) {
    for (const page of ["local", "cloud", "server"]) {
      const main = desktopMain({ config }), name = `${String(config)} ${page}`;
      assert.deepEqual(await main.ask("desktop-notices:state", page), { seen: [], cloud: true }, name);
    }
  }
});

test("retired analytics choices cannot enable reporting and are ignored on preference writes", () => {
  let saved = { seen: [], analytics: true, language: "zh" };
  const prefs = createDesktopPrefs({ read: () => saved, write: value => { saved = value; } });
  assert.equal("analytics" in prefs, false);
  assert.equal("setAnalytics" in prefs, false);
  prefs.markSeen(POPUP);
  assert.equal("analytics" in saved, false);
  assert.equal(prefs.language(), "zh");
});

test("the app language picked on any page of the window is the one every page reads, and it outlives a restart", async () => {
  const main = desktopMain();
  for (const page of ["local", "cloud", "server", null]) assert.equal(main.language(page), null, `System until a pick: ${page}`);
  assert.equal(await main.ask("desktop-language:set", "local", "en"), true);
  for (const page of ["local", "cloud", "server"]) assert.equal(main.language(page), "en", page);
  assert.deepEqual(main.told, [["en", "local-page"]], "the other pages hear it");
  assert.equal(await main.ask("desktop-language:set", "server", "zh"), true, "a team's or a saved server's page picks for this computer too");
  assert.equal(await main.ask("desktop-language:set", "cloud", "zh"), true);
  assert.equal(main.language("local"), "zh");
  assert.deepEqual(main.told, [["en", "local-page"], ["zh", "server-page"]], "told once per change");
  assert.equal(await main.ask("desktop-language:set", "cloud", ""), true, "System is a pick too");
  assert.equal(main.language("server"), "");
  assert.equal(main.language(null), null, "a page outside this desktop's window is told nothing");
  for (const bad of ["../../etc", "<b>", "x".repeat(40), 42, null, undefined, { toString: () => "en" }]) {
    assert.equal(await main.ask("desktop-language:set", "local", bad), false, String(bad));
  }
  assert.throws(() => main.ask("desktop-language:set", null, "en"), /only available in this app's window/);
  assert.equal(main.language("local"), "");
  assert.equal(main.told.length, 3);

  const restarted = desktopMain({ record: main.saved() });
  assert.equal(restarted.language("cloud"), "");
  await restarted.ask("desktop-language:set", "local", "zh");
  assert.equal(desktopMain({ record: restarted.saved() }).language("server"), "zh");
  for (const record of [{ language: "<script>" }, { language: 7 }, { language: "x".repeat(40) }]) {
    assert.equal(createDesktopPrefs({ read: () => record, write: () => {} }).language(), null, JSON.stringify(record));
  }
  const broken = desktopMain({ page: () => { throw new Error("Object has been destroyed"); } });
  assert.equal(broken.language("local"), null);
});

test("main's own words read this desktop's record from its userData folder, and follow the system's language until a pick", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "aibot-desktop-text-"));
  try {
    const app = { getPath: name => (name === "userData" ? dir : "/elsewhere"), isReady: () => true, getLocale: () => "zh-CN" };
    const text = createDesktopText(app);
    assert.equal(text.prefs.language(), null);
    assert.equal(text.language(), "zh", "the system's language");
    text.prefs.setLanguage("en");
    assert.deepEqual(JSON.parse(readFileSync(path.join(dir, "desktop-prefs.json"), "utf8")).language, "en");
    assert.equal(createDesktopText(app).language(), "en", "a pick made before this launch");
    assert.equal(createDesktopText({ ...app, isReady: () => false }, createDesktopPrefs({ read: () => null, write: () => {} })).language(), "en", "no system language before the app is ready");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("main hears each new pick once, from any page of the window, to draw its menus, tray and dialogs in", async () => {
  const main = desktopMain();
  await main.ask("desktop-language:set", "local", "zh");
  await main.ask("desktop-language:set", "server", "zh");
  await main.ask("desktop-language:set", "cloud", "");
  for (const bad of ["../en", 42, "x".repeat(40)]) await main.ask("desktop-language:set", "local", bad);
  assert.deepEqual(main.languages, ["zh", ""]);
  assert.deepEqual(main.told.map(([language]) => language), main.languages);
});

test("a page of the window says which language it shows, and main hears it only from this desktop's window", () => {
  const shown = [];
  const listeners = new Map();
  registerDesktopPrefs({ ipcMain: { handle: () => {}, on: (channel, listener) => listeners.set(channel, listener) }, read: () => null, write: () => {},
    page: event => event.page, cloudOffered: async () => true, onShown: (language, sender) => shown.push([language, sender]) });
  const say = (page, language) => listeners.get("desktop-language:shown")({ page, sender: `${page}-page` }, language);
  say("server", "zh"); say("local", "en"); say(null, "zh");
  for (const bad of ["", "../../etc", "x".repeat(40), 42, null, { toString: () => "en" }]) say("local", bad);
  assert.deepEqual(shown, [["zh", "server-page"], ["en", "local-page"]]);
  const broken = new Map();
  registerDesktopPrefs({ ipcMain: { handle: () => {}, on: (channel, listener) => broken.set(channel, listener) }, read: () => null, write: () => {},
    page: () => { throw new Error("Object has been destroyed"); }, cloudOffered: async () => true, onShown: () => { throw new Error("never"); } });
  assert.doesNotThrow(() => broken.get("desktop-language:shown")({}, "en"));
});

const PRELOAD = readFileSync(new URL("./preload.cjs", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function preload(origin, { activation = false, language = null } = {}) {
  let bridge;
  const invoked = [], synced = [], sent = [], heard = new Map();
  vm.runInNewContext(PRELOAD, {
    process: { platform: "win32", argv: [`--aibot-local-origin=${LOCAL}`, "--aibot-company-desktop=1"] },
    location: { origin }, navigator: { userActivation: { isActive: activation } }, TextEncoder, localStorage: { getItem: () => null },
    require: () => ({ webUtils: {}, contextBridge: { exposeInMainWorld: (_name, value) => { bridge = value; } },
      ipcRenderer: { on(channel, handler) { heard.set(channel, handler); }, removeListener() {}, send(...args) { sent.push(args); },
        sendSync: channel => { synced.push(channel); return channel === "desktop-language:read" ? language : undefined; },
        invoke: (...args) => { invoked.push(args); return Promise.resolve(true); } } }),
  });
  return { bridge, invoked, synced, sent, tell: (channel, ...args) => heard.get(channel)({}, ...args) };
}

test("the preload exposes notices on every page and no analytics bridge", async () => {
  for (const origin of [LOCAL, CLOUD, VPS]) {
    const page = preload(origin);
    assert.equal(page.bridge.desktopAnalytics, undefined);
    assert.equal(typeof page.bridge.desktopNotices.state, "function");
    await page.bridge.desktopNotices.state();
    await page.bridge.desktopNotices.seen(POPUP);
    assert.deepEqual(page.invoked, [["desktop-notices:state"], ["desktop-notices:seen", POPUP]]);
    assert.deepEqual(page.synced.filter(channel => channel.startsWith("desktop-analytics")), []);
  }
  const safe = PRELOAD.match(/const REMOTE_SAFE = new Set\(\[([^\]]*)\]\)/)[1];
  assert.ok(safe.includes('"desktopNotices"'));
  assert.ok(!safe.includes('"desktopAnalytics"'));
});

test("the preload gives every page of the window the app language this computer keeps", async () => {
  for (const origin of [LOCAL, CLOUD, VPS]) {
    const page = preload(origin, { language: "zh" });
    assert.deepEqual(Object.keys(page.bridge.desktopLanguage), ["choice", "set", "onChange", "shown"], origin);
    const asked = () => page.synced.filter(channel => channel.startsWith("desktop-"));
    assert.deepEqual(asked(), [], "nothing is asked until the language is");
    assert.equal(page.bridge.desktopLanguage.choice(), "zh", origin);
    assert.equal(page.bridge.desktopLanguage.choice(), "zh");
    assert.deepEqual(asked(), ["desktop-language:read"], "asked once a page");
    await page.bridge.desktopLanguage.set("en");
    assert.equal(page.bridge.desktopLanguage.choice(), "en", "answered at once, before main replies");
    assert.deepEqual(page.invoked, [["desktop-language:set", "en"]]);
    const heard = [];
    const stop = page.bridge.desktopLanguage.onChange(language => heard.push(language));
    page.tell("desktop-language:changed", "ja");
    page.tell("desktop-language:changed", 42);
    assert.equal(page.bridge.desktopLanguage.choice(), "ja", "a pick made on another page");
    assert.deepEqual(heard, ["ja"]);
    stop();
    page.tell("desktop-language:changed", "fr");
    assert.deepEqual(heard, ["ja"]);
    assert.equal(page.bridge.desktopLanguage.choice(), "fr");
    page.bridge.desktopLanguage.shown("zh");
    assert.deepEqual(page.sent.filter(([channel]) => channel.startsWith("desktop-language")), [["desktop-language:shown", "zh"]], "the language it shows, for main's own words");
    assert.equal(page.bridge.desktopLanguage.choice(), "fr", "showing a language is not a pick");
  }
  assert.equal(preload(VPS, { language: 7 }).bridge.desktopLanguage.choice(), null);
  const safe = PRELOAD.match(/const REMOTE_SAFE = new Set\(\[([^\]]*)\]\)/)[1];
  assert.ok(safe.includes('"desktopLanguage"'));
});

test("production wiring: main answers this computer's page, My Cloud's own page and the active saved server's own page, and no other", async () => {
  const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  assert.match(main, /for \(const port of app\.isPackaged \? DESKTOP_PORTS : \[SERVER_PORT\]\)/, "packaged main tries the known ports; development uses its isolated server port");
  assert.deepEqual([...DESKTOP_PORTS], [8799, 18799, 28799]);
  const start = main.indexOf("  desktopPrefs = nativeText.prefs;"), end = main.indexOf("\n", main.indexOf("page:", start));
  assert.ok(start >= 0 && end > start, "main.mjs registers the desktop prefs");
  let options = null;
  const localFrame = { url: `${LOCAL}/` }, serverFrame = { url: `${VPS}/` };
  const contents = { mainFrame: serverFrame };
  const calls = [];
  localOrigin.setLocalOrigin(LOCAL);
  const sent = [], window = name => ({ isDestroyed: () => name === "closed", webContents: { send: (...message) => sent.push([name, ...message]) } });
  const windows = [window("team"), window("home"), window("closed")];
  let switched = async id => { calls.push(["switch", id]); }, loads = true;
  const context = vm.createContext({
    registerDesktopPrefs: value => { options = value; }, jsonFile: file => ({ read: () => file, write: () => {} }), ipcMain: {}, updatesConsent: null, cloudAccount: "the client",
    nativeText: { prefs: { kept: true }, set: code => { calls.push(["language", code]); return code === "zh"; }, follow: code => { calls.push(["shown", code]); return code === "zh"; } }, applyNativeLanguage: () => calls.push("relabel"), talk: { relabel: () => calls.push("talk relabel") },
    path: { join: (...parts) => parts.join("/") }, app: { getPath: () => "/user-data" }, desktopDataDir: () => "/home/.aibot",
    navigateMainWindow: async url => { calls.push(["navigate", url]); return loads; },
    senderIsLocal: localOrigin.isLocalSender, workspaceSenderAllowed: environments.workspaceSenderAllowed,
    mainWindow: { webContents: contents }, environmentsState: { environments: [{ id: "vps", name: "VPS", origin: VPS }], activeId: "vps" },
    appWindows: () => windows, BrowserWindow: { getAllWindows: () => windows }, chromeRail: { send: (...told) => sent.push(["rail", ...told]) },
    rendererOrigin: () => LOCAL, cloudAccountRestored: async () => calls.push("restored"), cloudOffersReady: async () => { calls.push("offers"); return true; },
    cloudPageAsking: event => event.verifiedCloud ? "cloud" : null,
    serverReady: true, LOCAL_ID: "local", switchEnvironment: id => switched(id),
    // main's own: a failed switch shows its dialog and resolves.
    workspaceMenuAction: async action => { try { await action(); } catch { calls.push("dialog"); } },
  });
  vm.runInContext(main.slice(start, end), context);
  assert.equal(options.prefs, context.nativeText.prefs, "the record main read before the tray and the startup screen");
  assert.match(main, /const nativeText = createDesktopText\(app\), nativeT = nativeText\.t;/);
  assert.equal(options.localConfig(), "/home/.aibot/config.json", "This computer's own workspace, whichever server the window shows");
  assert.equal(options.page({ sender: { mainFrame: localFrame }, senderFrame: localFrame }), "local");
  assert.equal(options.page({ sender: contents, senderFrame: serverFrame }), "server");
  assert.equal(options.page({ sender: contents, senderFrame: serverFrame, verifiedCloud: true }), "cloud", "My Cloud's page as main verifies it");
  assert.equal(options.page({ sender: contents, senderFrame: { url: `${VPS}/` } }), null, "a frame inside the server's page");
  assert.equal(options.page({ sender: {}, senderFrame: serverFrame }), null, "another window");
  const evil = { url: "https://evil.example.test/" };
  assert.equal(options.page({ sender: { mainFrame: evil }, senderFrame: evil }), null, "a page that is not the active server");
  assert.equal(await options.cloudOffered(), true);
  assert.deepEqual(calls, ["restored", "offers"]);
  options.languageChanged("en", windows[0].webContents);
  assert.deepEqual(sent, [["home", "desktop-language:changed", "en"], ["rail", "desktop-language:changed", "en"]], "every other open window hears the pick, and the window's rail");
  options.onLanguage("zh"); options.onLanguage("en");
  assert.deepEqual(calls.slice(2), [["language", "zh"], "relabel", ["language", "en"]], "main draws its native surfaces again only when the words change");
  options.onShown("zh", {}); options.onShown("zh", contents); options.onShown("en", contents);
  assert.deepEqual(calls.slice(5), [["shown", "zh"], "relabel", "talk relabel", ["shown", "en"]], "only the window's own page leads main's words, and only a change redraws them");
  const navigate = main.slice(main.indexOf("function navigateMainWindow(url, keepingRecovery = false) {"), main.indexOf("\n}\n", main.indexOf("function navigateMainWindow(url, keepingRecovery = false) {")) + 3);
  const load = vm.runInNewContext(`${navigate}; navigateMainWindow`, { homeWindow: { cancel: () => {} }, mainWindow: { isDestroyed: () => false, loadURL: async url => { if (url.endsWith("fail")) throw new Error("ERR_CONNECTION_REFUSED"); } } });
  assert.equal(await load(`${LOCAL}/ok`), true); assert.equal(await load(`${LOCAL}/fail`), false, "a failed load answers false, never throws");
  assert.equal(await vm.runInNewContext(`${navigate}; navigateMainWindow`, { homeWindow: { cancel: () => {} }, mainWindow: null })(`${LOCAL}/`), false, "no window");
});

test("the window's rail of places is shown until the person hides it, and the choice survives a restart", () => {
  let saved = null, writes = 0;
  const prefs = createDesktopPrefs({ read: () => saved, write: value => { saved = structuredClone(value); writes++; } });
  assert.equal(prefs.railHidden(), false);
  prefs.setRailHidden(false);
  assert.equal(writes, 0, "showing a rail that shows writes nothing");
  prefs.setRailHidden(true);
  assert.equal(createDesktopPrefs({ read: () => saved, write: () => {} }).railHidden(), true);
  prefs.setRailHidden("no");
  assert.equal(createDesktopPrefs({ read: () => saved, write: () => {} }).railHidden(), false, "only true hides it");
  assert.equal(createDesktopPrefs({ read: () => ({ railHidden: "yes" }), write: () => {} }).railHidden(), false);
});

test("retired talk shortcut fields are ignored and cleared by the next preference save", () => {
  let saved = { talkShortcut: true, talkKey: "ctrl-opt-space" };
  const prefs = createDesktopPrefs({ read: () => saved, write: value => { saved = structuredClone(value); } });
  assert.equal(prefs.talkShortcut, undefined);
  assert.equal(prefs.talkKey, undefined);
  prefs.setLanguage("zh");
  assert.equal(Object.hasOwn(saved, "talkShortcut"), false);
  assert.equal(Object.hasOwn(saved, "talkKey"), false);
  const restarted = createDesktopPrefs({ read: () => saved, write: () => {} });
  assert.equal(restarted.language(), "zh");
  assert.equal(restarted.talkShortcut, undefined);
});

test("each server keeps its own Quick asks chat; nothing malformed is read back", () => {
  let saved = null;
  const prefs = createDesktopPrefs({ read: () => saved, write: value => { saved = structuredClone(value); } });
  prefs.setQuickAsksChat("/Users/a/.aibot", { botId: "bot-1", threadId: "t-1" });
  assert.deepEqual(createDesktopPrefs({ read: () => saved, write: () => {} }).quickAsksChat("/Users/a/.aibot"), { botId: "bot-1", threadId: "t-1" });
  assert.equal(prefs.quickAsksChat("/Users/a/.aibot-aprs"), null);
  const broken = createDesktopPrefs({ read: () => ({ quickAsks: { a: { botId: "../x", threadId: "t" }, b: "t-1", c: { botId: "b", threadId: "t", extra: 1 } } }), write: () => {} });
  assert.equal(broken.quickAsksChat("a"), null);
  assert.equal(broken.quickAsksChat("b"), null);
  assert.deepEqual(broken.quickAsksChat("c"), { botId: "b", threadId: "t" });
});

test("registerDesktopPrefs works on the store main hands it", async () => {
  const prefs = createDesktopPrefs({ read: () => null, write: () => {} });
  const handlers = new Map();
  registerDesktopPrefs({ prefs, ipcMain: { handle: (c, h) => handlers.set(c, h), on: () => {} }, read: () => null, write: () => {},
    page: () => "local", cloudOffered: async () => false });
  await handlers.get("desktop-language:set")({}, "zh");
  assert.equal(prefs.language(), "zh");
  assert.equal(handlers.has("desktop-analytics:set"), false);
});

test("ignores the retired frame choice and exposes no frame preference channels", () => {
  let saved;
  const prefs = createDesktopPrefs({ read: () => ({ windowFrame: false, language: "zh", railHidden: true }), write: value => { saved = value; } });
  assert.equal("windowFrame" in prefs, false);
  assert.equal("setWindowFrame" in prefs, false);
  prefs.setLanguage("en");
  assert.equal(Object.hasOwn(saved, "windowFrame"), false);
  assert.equal(saved.language, "en");
  assert.equal(saved.railHidden, true);
  const handlers = new Map();
  registerDesktopPrefs({ prefs, ipcMain: { handle: (name, handler) => handlers.set(name, handler), on: () => {} }, page: () => "local", cloudOffered: async () => false });
  assert.equal(handlers.has("window-frame:state"), false);
  assert.equal(handlers.has("window-frame:set"), false);
});
