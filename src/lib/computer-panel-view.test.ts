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
  it("drops the Android tab once its device disconnects", () => {
    expect(resolveComputerPanelView("android", { androidConnected: true })).toBe("android");
    expect(resolveComputerPanelView("android", { androidConnected: false })).toBe("computer");
  });

  it("keeps Files available with or without an Android device", () => {
    expect(resolveComputerPanelView("files", { androidConnected: false })).toBe("files");
    expect(resolveComputerPanelView("files", { androidConnected: true })).toBe("files");
  });

  it("shows Simple the Android tab, after Computer, only while a device is connected", () => {
    expect(computerPanelTabs({ androidConnected: true })).toEqual(["computer", "android", "browser", "data", "files"]);
    expect(computerPanelTabs({ androidConnected: false })).toEqual(["computer", "browser", "data", "files"]);
    expect(resolveComputerPanelView("android", { androidConnected: true })).toBe("android");
    expect(resolveComputerPanelView("android", { androidConnected: false })).toBe("computer");
  });

  it("keeps a view whose trigger is on the row", () => {
    for (const view of ["computer", "browser", "data"] as const) {
      expect(resolveComputerPanelView(view, { androidConnected: true })).toBe(view);
      expect(resolveComputerPanelView(view, { androidConnected: false })).toBe(view);
    }
    expect(resolveComputerPanelView("files", { androidConnected: false })).toBe("files");
  });
});
