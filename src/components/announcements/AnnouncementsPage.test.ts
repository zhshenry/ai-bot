// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { announcementHistory, type HistoryFacts } from "@/lib/announcement-history";
import { setLocale } from "@/lib/i18n";
import type { AnnouncementCard } from "../../../shared/announcements";
import type { ReleaseEntry } from "../../../shared/release-notes";
import type { UpdaterState } from "@/lib/updater";
import type { Announcements } from "./use-announcements";

const f = vi.hoisted(() => ({ found: null as unknown as Announcements, dispatch: vi.fn(), state: { config: {} as Record<string, unknown> } }));
vi.mock("./use-announcements", () => ({ useAnnouncements: () => f.found }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: f.state, dispatch: f.dispatch }), api: vi.fn() }));
vi.mock("@/components/Avatar", () => ({ MausAvatar: () => null }));
const { AnnouncementsPage } = await import("./AnnouncementsPage");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const NOW = Date.parse("2026-11-18T10:00:00Z");
const browser: HistoryFacts = { branded: false };
const desktop: HistoryFacts = { ...browser };
const card: AnnouncementCard = { id: "phone-app-2026-11", kind: "product", title: { en: "AI Bot on your phone", "zh": "AI Bot no seu celular" }, body: "Chat with your bots anywhere.",
  primary: { label: "Open", action: { open: "my_cloud" } }, starts: "2026-11-20T00:00:00Z", ends: "2027-01-01T00:00:00Z" } as AnnouncementCard;
const markRead = vi.fn();
const found = (facts: HistoryFacts, extra: Partial<Announcements> = {}): Announcements => ({
  items: announcementHistory({ facts, cards: [card], feedUpdatedAt: null, now: NOW }), unread: false, markRead,
  branded: false, ...extra,
});

let host: HTMLDivElement, root: Root | null = null;
async function open() {
  root = createRoot(host);
  await act(async () => { root!.render(createElement(AnnouncementsPage)); });
  await act(async () => { await Promise.resolve(); });
}
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-announcement-item]")];
const click = async (element: Element | null | undefined) => { expect(element).toBeTruthy(); await act(async () => { (element as HTMLElement).click(); await Promise.resolve(); }); };

beforeEach(() => {
  setLocale("en"); vi.clearAllMocks(); f.state = { config: {} };
  host = document.createElement("div"); document.body.append(host);
  vi.stubGlobal("open", vi.fn());
});
afterEach(async () => { await act(async () => root?.unmount()); root = null; host.remove(); vi.unstubAllGlobals(); delete (window as { ogb?: unknown }).ogb; });

describe("Announcements", () => {
  it("lists only AI Bot content, with its date, words and working button", async () => {
    f.found = found(desktop);
    await open();
    expect(document.querySelector("h1")?.textContent).toBe("Announcements");
    expect(rows().map(row => row.dataset.announcementItem)).toEqual([card.id]);
    expect(rows()[0]!.querySelector("time")?.getAttribute("datetime")).toBe("2026-11-20T00:00:00.000Z");
    expect(rows()[0]!.textContent).toContain("AI Bot on your phone");
    await click(rows()[0]!.querySelector("button"));
    expect(f.dispatch).toHaveBeenCalledWith({ type: "toggleAppSettings", open: true, section: "cloudAccount" });
  });

  it("shows the existing empty state when AI Bot has no published announcements", async () => {
    f.found = found(desktop, { items: [] });
    await open();
    expect(rows()).toHaveLength(0);
    expect(document.querySelector("[data-announcements]")?.getAttribute("data-announcements")).toBe("0");
    expect(document.querySelector('section[aria-label="Nothing has been announced here yet."]')).not.toBeNull();
    expect(document.body.textContent).not.toMatch(/MausBot|ModelGo|Product Hunt|Grok Bot|\$50/);
  });

  it("opening it clears the red dot; with no dot there is nothing to write", async () => {
    f.found = found(browser);
    await open();
    expect(markRead).not.toHaveBeenCalled();
    await act(async () => root?.unmount()); root = null;
    f.found = found(browser, { unread: true });
    await open();
    expect(markRead).toHaveBeenCalledTimes(1);
  });

  it("shows a card's words in the person's language", async () => {
    setLocale("zh");
    f.found = found(browser);
    await open();
    expect(rows()[0]!.textContent).toContain("AI Bot no seu celular");
    expect(document.querySelector("h1")?.textContent).toBe("公告");
  });

  describe("what each release brought", () => {
    const release = (version: string, date: string, items: string[] = ["**Faster start.** The app opens sooner.", "**Calmer sidebar,** with quieter rows.", "Third."]): ReleaseEntry =>
      ({ version, date, sections: [{ title: "Speed", items: items.slice(0, 2) }, { title: "Fixes", items: items.slice(2) }].filter(section => section.items.length) });
    const releases = [release("0.1.2", "2026-11-21T05:17:00Z"), release("0.1.0", "2026-11-19T23:52:37Z")];
    const install = vi.fn(async () => {});
    const desktopApp = (state: Partial<UpdaterState> | null) => {
      (window as { ogb?: unknown }).ogb = { app: { version: "0.1.0" }, updater: { onState: (listener: (next: UpdaterState) => void) => { if (state) listener(state as UpdaterState); return () => {}; }, install } };
    };
    const withReleases = (facts = browser, list = releases) => found(facts, { items: announcementHistory({ facts, cards: [card], feedUpdatedAt: null, now: NOW, releases: list }) });
    const row = (version: string) => document.querySelector<HTMLElement>(`[data-release="${version}"]`)!;

    it("one row per release in the same newest-first list: its date, What's new in its version, its first two leads; See all changes opens the rest", async () => {
      desktopApp({ status: "idle" });
      f.found = withReleases();
      await open();
      expect(rows().map(each => each.dataset.announcementItem)).toEqual(["release-0.1.2", card.id, "release-0.1.0"]);
      const latest = row("0.1.2");
      expect(latest.querySelector("time")?.textContent).toBe("Nov 21, 2026");
      expect(latest.textContent).toContain("What's new in 0.1.2");
      expect(latest.textContent).toContain("Faster start. Calmer sidebar.");
      expect(latest.querySelector("[data-release-notes]")).toBeNull();
      expect(latest.querySelector("[data-release-restart]"), "nothing downloaded").toBeNull();
      const toggle = [...latest.querySelectorAll("button")].find(button => button.textContent === "See all changes")!;
      expect(toggle.getAttribute("aria-expanded")).toBe("false");
      await click(toggle);
      const notes = latest.querySelector("[data-release-notes]")!;
      expect(toggle.getAttribute("aria-expanded")).toBe("true");
      expect(toggle.textContent).toBe("Hide changes");
      expect([...notes.querySelectorAll("h3")].map(heading => heading.textContent)).toEqual(["Speed", "Fixes"]);
      expect(notes.querySelector("li strong")?.textContent).toBe("Faster start.");
      expect(notes.querySelectorAll("li")).toHaveLength(3);
      expect(row("0.1.0").querySelector("[data-release-current]")?.textContent, "the version running here").toBe("You're on this version");
      expect(latest.querySelector("[data-release-current]")).toBeNull();
    });

    it("draws bold and code only: markup in a line stays words", async () => {
      desktopApp(null);
      f.found = withReleases(browser, [release("0.1.2", "2026-11-21T05:17:00Z", ["**Bold** `<img src=x onerror=alert(1)>` text"])]);
      await open();
      await click([...row("0.1.2").querySelectorAll("button")].find(button => button.textContent === "See all changes"));
      const line = row("0.1.2").querySelector("[data-release-notes] li")!;
      expect(line.querySelector("img")).toBeNull();
      expect(line.querySelector("code")?.textContent).toBe("<img src=x onerror=alert(1)>");
      expect(line.textContent).toBe("Bold <img src=x onerror=alert(1)> text");
    });

    it.each(["downloading", "downloaded"] as const)("release notes stay read-only when an update is %s", async status => {
      desktopApp({ status, version: "0.1.2", percent: 40 });
      f.found = withReleases();
      await open();
      expect(document.querySelector("[data-release-restart]")).toBeNull();
      const buttons = [...row("0.1.2").querySelectorAll("button")];
      expect(buttons.map(button => button.textContent)).toEqual(["See all changes"]);
      await click(buttons[0]);
      expect(row("0.1.2").querySelector("[data-release-notes]")).not.toBeNull();
      expect(install).not.toHaveBeenCalled();
    });

    it("a downloaded update the list does not have yet gets a row on top from its own notes", async () => {
      desktopApp({ status: "downloaded", version: "v0.1.3", releaseNotes: "<h3>Chat</h3><ul><li><strong>Replies stream sooner.</strong> Yes.</li></ul>" });
      f.found = withReleases();
      await open();
      expect(rows()[0]!.dataset.announcementItem).toBe("release-0.1.3");
      expect(rows()[0]!.textContent).toContain("What's new in 0.1.3");
      expect(rows()[0]!.textContent).toContain("Replies stream sooner.");
      expect(rows()[0]!.querySelector("[data-release-restart]")).toBeNull();
      await click(rows()[0]!.querySelector("button"));
      expect(rows()[0]!.querySelector("[data-release-notes]")?.textContent).toContain("Replies stream sooner.");
      expect(install).not.toHaveBeenCalled();
    });

    it("a branded build shows no releases, not even a downloaded update", async () => {
      desktopApp({ status: "downloaded", version: "0.1.3" });
      f.found = { ...withReleases({ ...browser, branded: true }), branded: true };
      await open();
      expect(document.querySelector("[data-release]")).toBeNull();
    });
  });
});
