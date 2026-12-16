import { describe, expect, it, vi } from "vitest";

import { computerPanelTabs, readComputerPanelView, resolveComputerPanelView, writeComputerPanelView } from "./computer-panel-view";

describe("computer panel view persistence", () => {
  it("restores the browser for the same bot after the expanded workspace closes", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    };

    writeComputerPanelView("sprout", "browser", storage);

    expect(readComputerPanelView("sprout", storage)).toBe("browser");
    expect(readComputerPanelView("another-bot", storage)).toBe("computer");
  });

  it("falls back safely for stale values or blocked storage", () => {
    expect(readComputerPanelView("sprout", { getItem: () => "unknown" })).toBe("computer");
    expect(readComputerPanelView("sprout", { getItem: () => { throw new Error("blocked"); } })).toBe("computer");

    const setItem = vi.fn(() => { throw new Error("blocked"); });
    expect(() => writeComputerPanelView("sprout", "browser", { setItem })).not.toThrow();
  });

  it("returns an old routines bookmark to Screen without changing another bot's view", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    storage.setItem("aibot-computer-panel-view:scout", "routines");
    expect(readComputerPanelView("scout", storage)).toBe("computer");
    expect(readComputerPanelView("other", storage)).toBe("computer");
  });

  it("round-trips the Data tab", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    writeComputerPanelView("scout", "data", storage);
    expect(readComputerPanelView("scout", storage)).toBe("data");
  });
});

describe("computer panel view availability", () => {
  it("returns a retired phone bookmark to Screen", () => {
    expect(readComputerPanelView("scout", { getItem: () => "android" })).toBe("computer");
    expect(resolveComputerPanelView("android")).toBe("computer");
  });

  it("returns a stored Files view to Screen", () => {
    expect(resolveComputerPanelView("files")).toBe("computer");
    expect(readComputerPanelView("scout", { getItem: () => "files" })).toBe("computer");
  });

  it("offers only Screen, Browser and Data", () => {
    expect(computerPanelTabs()).toEqual(["computer", "browser", "data"]);
  });

  it("keeps a view whose trigger is on the row", () => {
    for (const view of ["computer", "browser", "data"] as const) {
      expect(resolveComputerPanelView(view)).toBe(view);
    }
  });
});
