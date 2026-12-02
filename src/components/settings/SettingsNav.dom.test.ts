// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { initialState, StoreContext, type AppState } from "@/state/store";
import { setLocale, t } from "@/lib/i18n";

import { SettingsNav, type NavProps } from "./SettingsNav";
import { fullContext, visiblePages, type SettingsContext } from "./settings-index";

let host: HTMLDivElement, root: Root;
const open = vi.fn<NavProps["onOpen"]>();
const close = vi.fn<NavProps["onClose"]>();
const query = vi.fn<NavProps["onQuery"]>();
const simple = () => fullContext({ desktop: true, here: true, cloud: false, team: false, client: false, admin: true, plan: false, storage: false, installations: false });
const rows = () => [...host.querySelectorAll<HTMLButtonElement>("[data-settings-page]")];
const ids = () => rows().map(row => row.dataset.settingsPage);
const row = (id: string) => host.querySelector<HTMLButtonElement>(`[data-settings-page="${id}"]`)!;
async function draw(ctx: SettingsContext = simple(), more: Partial<NavProps> = {}) {
  const state = { ...initialState, bots: [{ id: "one" }] } as AppState;
  await act(async () => root.render(createElement(StoreContext.Provider, { value: { state, dispatch: vi.fn() } as never },
    createElement(SettingsNav, { ctx, place: { name: "This computer", kind: "computer", color: null, named: false }, pages: visiblePages(ctx), current: "appearance", query: "", hits: [], keyHits: [], narrow: false,
      onOpen: open, onClose: close, onQuery: query, onHit: vi.fn(), onKey: vi.fn(), ...more }))));
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "no test route" }, { status: 404 })));
  setLocale("en");
  open.mockReset();close.mockReset();query.mockReset();
  host = document.createElement("div");document.body.append(host);root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount());host.remove();vi.unstubAllGlobals(); });

it("shows the thirteen canonical pages once in the same order", async () => {
  await draw();
  expect(ids()).toEqual(["app", "appearance", "island", "shortcuts", "ai", "usage", "im", "bots", "desktops", "data", "vault", "beta", "about"]);
  expect(new Set(ids()).size).toBe(visiblePages(simple()).length);
});

it("uses the same accessible navigation rows for every page", async () => {
  await draw({ ...simple(), here: false });
  expect(host.querySelectorAll("[data-settings-identity]")).toHaveLength(0);
  expect(host.querySelector("nav")?.getAttribute("aria-label")).toBe(t("settings.title"));
  for (const item of rows()) { expect(item.title).toBeTruthy(); expect(item.textContent).toContain(item.title); }
});

it("opens the same page for every entry and marks only the active page", async () => {
  await draw();
  expect(rows().filter(row => row.getAttribute("aria-current") === "page").map(row => row.dataset.settingsPage)).toEqual(["appearance"]);
  for (const item of rows()) {
    await act(async () => item.click());
    expect(open).toHaveBeenLastCalledWith(item.dataset.settingsPage);
  }
  expect(open).toHaveBeenCalledTimes(rows().length);
  expect(close).not.toHaveBeenCalled();
});

it("moves keyboard focus in the displayed order", async () => {
  await draw();
  row("app").focus();
  const press = (key: string) => act(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
  press("ArrowDown");expect(document.activeElement).toBe(row("appearance"));
  press("ArrowDown");expect(document.activeElement).toBe(row("island"));
  press("End");expect(document.activeElement).toBe(row("about"));
  press("Home");expect(document.activeElement).toBe(row("app"));
  press("ArrowUp");expect(document.activeElement).toBe(row("app"));
});

it("keeps the order, active page and navigation actions on the narrow list", async () => {
  await draw(simple(), { narrow: true });
  expect(ids().slice(0, 3)).toEqual(["app", "appearance", "island"]);
  expect(row("appearance").getAttribute("aria-current")).toBe("page");
  await act(async () => row("appearance").click());
  expect(open).toHaveBeenCalledWith("appearance");
});

it.each([
  { },
  { desktop: false, here: false, cloud: true, team: true, admin: false },
  { desktop: false, here: false, cloud: false, admin: true, installations: true },
  { client: true, },
  { storage: true, plan: true },
])("preserves conditional pages and permissions for %j", async overrides => {
  const ctx = { ...simple(), ...overrides };
  await draw(ctx);
  expect([...ids()].sort()).toEqual(visiblePages(ctx).map(page => page.id).sort());
  expect(ids().slice(0, 2)).toEqual(["app", "appearance"]);
});

it("clears search without closing settings and has no interface mode switch", async () => {
  await draw();
  expect(host.querySelector("[data-settings-advanced-switch]")).toBeNull();
  await draw(simple(), { query: "appearance" });
  const input = host.querySelector<HTMLInputElement>("[data-settings-search]")!;
  await act(async () => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(query).toHaveBeenCalledWith("");
  expect(close).not.toHaveBeenCalled();
  expect(rows()).toHaveLength(0);
});

it("keeps page names stable when the workspace has a long name", async () => {
  const name = "A very long workstation name used by this workspace";
  await draw({ ...simple(), here: false }, { place: { name, kind: "computer", color: null, named: true } });
  expect(row("app").title).not.toContain(name);
  expect(row("appearance").getAttribute("aria-description")).toBeNull();
  expect(host.querySelector("nav")?.getAttribute("aria-label")).toBe(t("settings.title"));
});
