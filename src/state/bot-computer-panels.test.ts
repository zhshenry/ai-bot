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
