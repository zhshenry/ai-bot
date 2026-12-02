import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { latestWebPanels, setWebPanels, WEB_PANELS_KEY } from "./web-panel-preferences";

const values = new Map<string, string>();
const savedPages = Array.from({ length: 6 }, (_, index) => ({ id: `url-${index}`, name: `Site ${index}`, url: `https://site-${index}.example/` }));
const chatPage = { id: "chat-page", name: "Sales", page: { botId: "b1", threadId: "t1", messageId: "m1" } };

beforeEach(() => {
  values.clear();
  vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value) });
  setWebPanels([]);
});
afterEach(() => vi.unstubAllGlobals());

describe("retired common webpages", () => {
  it("keeps saved URLs on disk without returning them as active pages", () => {
    const raw = JSON.stringify(savedPages);
    values.set(WEB_PANELS_KEY, raw);
    expect(latestWebPanels()).toEqual([]);
    expect(values.get(WEB_PANELS_KEY)).toBe(raw);
  });

  it("keeps all saved URLs when chat pages are pinned and unpinned", () => {
    values.set(WEB_PANELS_KEY, JSON.stringify([...savedPages, chatPage]));
    expect(latestWebPanels()).toEqual([chatPage]);
    const next = { ...chatPage, id: "next-page", page: { ...chatPage.page, messageId: "m2" } };
    setWebPanels([...latestWebPanels(), next]);
    expect(latestWebPanels()).toEqual([chatPage, next]);
    expect(JSON.parse(values.get(WEB_PANELS_KEY)!)).toEqual(expect.arrayContaining([...savedPages, chatPage, next]));
    setWebPanels([]);
    expect(latestWebPanels()).toEqual([]);
    expect(JSON.parse(values.get(WEB_PANELS_KEY)!)).toEqual(savedPages);
  });

  it("does not accept a new URL through the page setter", () => {
    setWebPanels(savedPages);
    expect(latestWebPanels()).toEqual([]);
    expect(JSON.parse(values.get(WEB_PANELS_KEY)!)).toEqual([]);
  });

  it("preserves a saved URL when a new chat page has the same generated ID", () => {
    const oldUrl = { ...savedPages[0]!, id: "panel-1" };
    values.set(WEB_PANELS_KEY, JSON.stringify([oldUrl]));
    setWebPanels([{ ...chatPage, id: "panel-1" }]);
    expect(latestWebPanels()).toEqual([{ ...chatPage, id: "panel-3" }]);
    setWebPanels(latestWebPanels());
    expect(JSON.parse(values.get(WEB_PANELS_KEY)!)).toContainEqual(oldUrl);
    setWebPanels([]);
    expect(JSON.parse(values.get(WEB_PANELS_KEY)!)).toEqual([oldUrl]);
  });

  it("keeps an existing chat page ID when resolving a new page's collision", () => {
    const oldUrl = { ...savedPages[0]!, id: "panel-1" };
    const existing = { ...chatPage, id: "panel-3", page: { ...chatPage.page, messageId: "m2" } };
    values.set(WEB_PANELS_KEY, JSON.stringify([oldUrl, existing]));
    setWebPanels([{ ...chatPage, id: "panel-1" }, existing]);
    expect(latestWebPanels()).toEqual([{ ...chatPage, id: "panel-4" }, existing]);
    expect(JSON.parse(values.get(WEB_PANELS_KEY)!)).toContainEqual(oldUrl);
  });
});
