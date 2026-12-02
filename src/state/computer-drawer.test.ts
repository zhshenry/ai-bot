import { expect, it } from "vitest";

import { initialState, reducer } from "./store";

it("keeps Bot details mounted while the computer opens and closes", () => {
  const details = {
    ...initialState,
    settingsOpen: true,
    botSettingsSection: "memory" as const,
    botSettingsExpandAccordion: true,
  };
  const opened = reducer(details, { type: "toggleComputer", open: true });
  expect(opened).toMatchObject({
    computerOpen: true,
    settingsOpen: true,
    botSettingsSection: "memory",
    botSettingsExpandAccordion: true,
  });
  const closed = reducer(opened, { type: "toggleComputer", open: false });
  expect(closed).toMatchObject({
    computerOpen: false,
    settingsOpen: true,
    botSettingsSection: "memory",
    botSettingsExpandAccordion: true,
  });
});

it("opens the computer alone when no Bot details were open", () => {
  const opened = reducer(initialState, { type: "toggleComputer", open: true });
  expect(opened).toMatchObject({ computerOpen: true, settingsOpen: false });
  expect(reducer(opened, { type: "toggleComputer", open: false }).settingsOpen).toBe(false);
});

it("keeps execution details available behind the computer drawer", () => {
  const opened = reducer({ ...initialState, activityOpen: true }, { type: "toggleComputer", open: true });
  expect(opened.activityOpen).toBe(true);
  expect(reducer(opened, { type: "toggleComputer", open: false }).activityOpen).toBe(true);
});
