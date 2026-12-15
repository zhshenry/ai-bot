import { expect, it } from "vitest";
import { initialState, reducer } from "./store";

it("selects Bot details without closing an open computer", () => {
  const next = reducer({ ...initialState, computerOpen: true }, { type: "toggleSettings", open: true });
  expect(next).toMatchObject({ settingsOpen: true, computerOpen: true, activeRightPanel: "bot" });
});

it("selects the computer without closing Bot details", () => {
  const next = reducer({ ...initialState, settingsOpen: true }, { type: "toggleComputer", open: true });
  expect(next).toMatchObject({ settingsOpen: true, computerOpen: true, activeRightPanel: "computer" });
});

it("closes either column independently", () => {
  const both = { ...initialState, settingsOpen: true, computerOpen: true };
  expect(reducer(both, { type: "toggleSettings", open: false })).toMatchObject({ settingsOpen: false, computerOpen: true });
  expect(reducer(both, { type: "toggleComputer", open: false })).toMatchObject({ settingsOpen: true, computerOpen: false });
});

it.each([
  { settingsOpen: true, computerOpen: false, inspectorOpen: false, activityOpen: false, activeRightPanel: "bot" as const },
  { settingsOpen: false, computerOpen: true, inspectorOpen: false, activityOpen: false, activeRightPanel: "computer" as const },
  { settingsOpen: true, computerOpen: true, inspectorOpen: false, activityOpen: false, activeRightPanel: "bot" as const },
  { settingsOpen: false, computerOpen: false, inspectorOpen: true, activityOpen: false, activeRightPanel: "bot" as const },
  { settingsOpen: false, computerOpen: false, inspectorOpen: false, activityOpen: true, activeRightPanel: "bot" as const },
])("keeps the underlying right panel when global Settings opens: %j", panels => {
  const state = { ...initialState, ...panels, botSettingsSection: "soul" as const, botSettingsExpandAccordion: true };
  const opened = reducer(state, { type: "toggleAppSettings", open: true, section: "shortcuts" });
  expect(opened).toMatchObject({ ...panels, appSettingsOpen: true, appSettingsSection: "shortcuts", botSettingsSection: "soul", botSettingsExpandAccordion: true });
  const closed = reducer(opened, { type: "toggleAppSettings", open: false });
  expect(closed).toMatchObject({ ...panels, appSettingsOpen: false, botSettingsSection: "soul", botSettingsExpandAccordion: true });
});

it("does not open a right panel or change the selected Bot while toggling global Settings", () => {
  const state = { ...initialState, selectedId: "unchanged" };
  const opened = reducer(state, { type: "toggleAppSettings" });
  const closed = reducer(opened, { type: "toggleAppSettings" });
  expect(opened).toMatchObject({ settingsOpen: false, computerOpen: false, inspectorOpen: false, activityOpen: false, selectedId: "unchanged", appSettingsOpen: true });
  expect(closed).toMatchObject({ settingsOpen: false, computerOpen: false, inspectorOpen: false, activityOpen: false, selectedId: "unchanged", appSettingsOpen: false });
  expect(opened.bots).toBe(state.bots);
});
