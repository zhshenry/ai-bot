import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";

import { ANNOUNCEMENTS_URL, type AnnouncementFeed } from "../../shared/announcements.ts";
import { RELEASES_URL, type ReleaseFeed } from "../../shared/release-notes.ts";
import { AnnouncementStore, announcementsCachePath, BUNDLED_ANNOUNCEMENTS } from "./feed.ts";
import { BUNDLED_RELEASES, ReleaseNotesStore, releasesCachePath } from "./release-notes.ts";

const scratch: string[] = [];
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); for (const dir of scratch.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const dataDir = () => { const dir = mkdtempSync(join(tmpdir(), "ai-bot-history-")); scratch.push(dir); return dir; };
const NOW = Date.parse("2026-12-02T00:00:00Z");

it("has no inherited releases, announcement cards or remote source", () => {
  expect(BUNDLED_RELEASES.releases).toContainEqual(expect.objectContaining({ version: "0.1.0" }));
  expect(BUNDLED_ANNOUNCEMENTS.cards).toEqual([]);
  expect(ANNOUNCEMENTS_URL).toBeNull();
  expect(RELEASES_URL).toBeNull();
});

it("ignores a newer upstream cache and never fetches, including forced refresh and a later start", async () => {
  const dir = dataDir();
  const oldCards = { version: 1, updatedAt: "2026-12-01T00:00:00Z", cards: [{ id: "upstream-news", kind: "product", title: "MausBot", body: "Upstream news.", ends: "2027-01-01T00:00:00Z", primary: { label: "Open", action: { open_url: "https://example.com" } } }] };
  const oldReleases = { version: 1, updatedAt: "2026-12-01T00:00:00Z", releases: [{ version: "0.1.180", date: "2026-11-24T00:00:00Z", sections: [{ title: "Upstream", items: ["Skill Burger."] }] }] };
  const cached = [announcementsCachePath(dir), releasesCachePath(dir)].map((path, index) => {
    mkdirSync(dirname(path), { recursive: true });
    const text = JSON.stringify({ fetchedAtMs: NOW, feed: index ? oldReleases : oldCards });
    writeFileSync(path, text);
    return { path, text };
  });
  const fetchMock = vi.fn();
  for (let start = 0; start < 2; start++) {
    const options = { dataDir: dir, env: {}, fetch: fetchMock, now: () => NOW };
    const cards = new AnnouncementStore(options), notes = new ReleaseNotesStore(options);
    expect(await cards.cardsForPage()).toEqual([]);
    await notes.ready();
    await Promise.all([cards.refresh({ force: true }), notes.refresh({ force: true })]);
    expect(cards.current()).toEqual(BUNDLED_ANNOUNCEMENTS);
    expect(notes.releases()).toEqual(BUNDLED_RELEASES.releases);
  }
  expect(fetchMock).not.toHaveBeenCalled();
  for (const { path, text } of cached) expect(readFileSync(path, "utf8")).toBe(text);
});

it("keeps the publishing format usable for AI Bot's own bundled cards and releases", async () => {
  const options = { dataDir: dataDir(), env: {}, now: () => NOW, fetch: vi.fn() };
  const bundled: AnnouncementFeed = { version: 1, updatedAt: "2026-12-01T00:00:00Z", cards: [{ id: "ai-bot-news", kind: "product", title: "AI Bot", body: "Local CLI setup.", ends: "2027-01-01T00:00:00Z", primary: { label: "Open AI", action: { open: "ai_engines" } } }] };
  const releases: ReleaseFeed = { version: 1, updatedAt: bundled.updatedAt, releases: [{ version: "0.1.0", date: bundled.updatedAt, sections: [{ title: "Highlights", items: ["**Local CLI setup.** Open Settings."] }] }] };
  const cards = new AnnouncementStore({ ...options, bundled });
  const notes = new ReleaseNotesStore({ ...options, bundled: releases });
  expect(await cards.cardsForPage()).toEqual(bundled.cards);
  await notes.ready();
  expect(notes.releases()).toEqual(releases.releases);
  expect(options.fetch).not.toHaveBeenCalled();
});

it("serves AI Bot's bundled history without a network request", async () => {
  vi.stubEnv("AI_BOT_DISABLE_ANNOUNCEMENTS", "0");
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const { announcementRoutes } = await import("../routes/announcements.ts");
  const json = vi.fn();
  await announcementRoutes({ path: "/api/announcements", method: "GET", res: {}, json } as never);
  expect(json).toHaveBeenCalledWith({}, 200, { cards: [], updatedAt: BUNDLED_ANNOUNCEMENTS.updatedAt, releases: BUNDLED_RELEASES.releases });
  expect(fetchMock).not.toHaveBeenCalled();
});
