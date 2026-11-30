// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { IslandState } from "../../../shared/desktop-island.mjs";

const fixture = vi.hoisted(() => ({ state: undefined as IslandState | undefined, painted: vi.fn(async () => {}) }));
vi.mock("./island-state", () => ({ useIslandState: () => ({ state: fixture.state, error: false }) }));
vi.mock("@/lib/relay-server", () => ({ serverFetch: async () => ({ ok: true, json: async () => ({}) }) }));
vi.mock("@/lib/language-preference", () => ({ effectiveLanguage: () => "en", useLanguageChoice: () => "en", usePageLanguage: () => {} }));
vi.mock("./IslandShelf", () => ({ IslandShelf: () => null }));
vi.mock("./IslandControls", () => ({ IconButton: () => null, IslandMenu: () => null, IslandIcon: () => null, IslandMascot: () => null }));
const { DesktopIsland } = await import("./DesktopIsland");
let root: Root, host: HTMLDivElement, nextId: number;
const frames = new Map<number, FrameRequestCallback>();
const draw = () => flushSync(() => root.render(createElement(DesktopIsland)));
const frame = () => { const batch = [...frames.values()]; frames.clear(); batch.forEach(callback => callback(performance.now())); };

beforeEach(() => {
  fixture.painted.mockClear(); nextId = 0; frames.clear();
  fixture.state = { settings: { enabled: true, dock: "top", pinned: false, displayId: null, hoverPreview: false, reducedMotion: false, hideFullscreen: false, clearFilesOnExit: false },
    expanded: false, layoutVersion: 1, files: [], notes: [], draft: { text: "", noteId: null }, page: "shelf", chatPinned: true, chatRequest: 0, fullscreenDetection: true, displays: [] };
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frames.set(++nextId, callback); return nextId; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("window", Object.assign(window, { ogb: { island: { painted: fixture.painted } } }));
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("waits for two animation frames before acknowledging the rendered layout", () => {
  draw(); expect(fixture.painted).not.toHaveBeenCalled();
  expect(host.querySelector<HTMLElement>("[data-island]")!.style.transition).toBe("none");
  frame(); expect(fixture.painted).not.toHaveBeenCalled();
  frame(); expect(fixture.painted).toHaveBeenCalledExactlyOnceWith(1);
  expect(host.querySelector<HTMLElement>("[data-island]")!.style.transition).toBe("");
});

it("snaps a new docking geometry and cancels the previous layout acknowledgement", () => {
  draw(); frame();
  fixture.state = { ...fixture.state!, layoutVersion: 2, settings: { ...fixture.state!.settings, dock: "left" } }; draw();
  const island = host.querySelector<HTMLElement>("[data-island]")!;
  expect(island.dataset.dock).toBe("left"); expect(island.style.transition).toBe("none");
  frame(); frame(); expect(fixture.painted).toHaveBeenCalledExactlyOnceWith(2);
});

it("keeps normal expand animation and supports a desktop bridge without the acknowledgement method", () => {
  draw(); frame(); frame(); fixture.painted.mockClear();
  fixture.state = { ...fixture.state!, expanded: true }; draw();
  expect(host.querySelector<HTMLElement>("[data-island]")!.style.transition).toBe("");
  expect(fixture.painted).not.toHaveBeenCalled();
  delete window.ogb!.island!.painted;
  fixture.state = { ...fixture.state!, layoutVersion: 3 }; draw();
  expect(() => { frame(); frame(); }).not.toThrow();
});
