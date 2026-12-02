// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { IslandState } from "../../../shared/desktop-island.mjs";
import { IslandShelf } from "./IslandShelf";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLDivElement;
const note = { id: "note", text: "Keep this note", createdAt: 1, updatedAt: 1 };
const state: IslandState = { settings: { enabled: true, dock: "top", pinned: false, displayId: null, hoverPreview: false, reducedMotion: false, hideFullscreen: false, clearFilesOnExit: false }, expanded: true, files: [], notes: [note], draft: { text: "", noteId: null }, page: "shelf", chatPinned: true, chatRequest: 0, fullscreenDetection: true, displays: [] };
const failures: unknown[] = [];
const run = async (action: () => Promise<unknown>) => {
  try { await action(); return true; } catch (error) { failures.push(error); return false; }
};

beforeEach(() => {
  setLocale("en"); failures.length = 0;
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn(async () => { throw new Error("Clipboard unavailable"); }) } });
});
afterEach(() => {
  act(() => root.unmount()); host.remove(); delete window.ogb; Reflect.deleteProperty(document, "execCommand");
  vi.unstubAllGlobals(); setLocale("en");
});

it("copies a note through the desktop fallback when the web clipboard is refused", async () => {
  const copyText = vi.fn(async () => true);
  window.ogb = { island: {}, copyText } as unknown as NonNullable<Window["ogb"]>;
  await act(async () => root.render(createElement(IslandShelf, { state, run, busy: false, now: 1 })));
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Copy note"]')!.click());
  expect(copyText).toHaveBeenCalledExactlyOnceWith(note.text);
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Copied");
  expect(failures).toEqual([]);
  expect(host.querySelector('[data-note-id="note"] p')?.textContent).toBe(note.text);
});

it("retains the note and reports failure without claiming it was copied", async () => {
  window.ogb = { island: {}, copyText: vi.fn(async () => false) } as unknown as NonNullable<Window["ogb"]>;
  Object.defineProperty(document, "execCommand", { value: vi.fn(() => false), configurable: true });
  await act(async () => root.render(createElement(IslandShelf, { state, run, busy: false, now: 1 })));
  await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Copy note"]')!.click());
  expect(failures).toHaveLength(1);
  expect(failures[0]).toBeInstanceOf(Error);
  expect(host.querySelector('[role="status"]')?.textContent).toBe("");
  expect(host.querySelector('[aria-label="Copy note"]')).not.toBeNull();
  expect(host.querySelector('[data-note-id="note"] p')?.textContent).toBe(note.text);
});
