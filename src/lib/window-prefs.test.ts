import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { applyWindowPref, reportWindowPrefs, windowPrefValues } from "./window-prefs";

const values = new Map<string, string>();
beforeEach(() => {
  values.clear();
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("window preferences", () => {
  it("ignores retired common webpage requests and does not report saved URLs", async () => {
    const raw = JSON.stringify([{ id: "old", name: "Baidu", url: "https://www.baidu.com/" }]);
    values.set("aibot-web-panels", raw);
    applyWindowPref(JSON.parse('{"kind":"window-pref","id":"appearance.pinnedPages","value":[]}'));
    expect(values.get("aibot-web-panels")).toBe(raw);
    expect(await windowPrefValues()).not.toHaveProperty("appearance.pinnedPages");
  });
  it("ignores retired frame requests even if an older bridge is present", async () => {
    const set = vi.fn();
    vi.stubGlobal("window", { ogb: { windowFrame: { state: async () => ({ on: true }), set } } });
    applyWindowPref(JSON.parse('{"kind":"window-pref","id":"appearance.windowFrame","value":false}'));
    expect(set).not.toHaveBeenCalled();
    expect(await windowPrefValues()).not.toHaveProperty("appearance.windowFrame");
  });
  it("applies a frame with the preference's setter and ignores a value the schema refuses", async () => {
    applyWindowPref({ kind: "window-pref", id: "general.sendKey", value: "mod-enter" });
    expect(values.get("aibot-send-key")).toBe("mod-enter");
    applyWindowPref({ kind: "window-pref", id: "general.sendKey", value: "space" });
    expect(values.get("aibot-send-key")).toBe("mod-enter");
    applyWindowPref({ kind: "window-pref", id: "general.notificationSounds", value: false });
    applyWindowPref({ kind: "window-pref", id: "appearance.userBubbles", value: true });
    expect(await windowPrefValues()).toMatchObject({ "general.sendKey": "mod-enter", "general.notificationSounds": false, "appearance.userBubbles": true });
  });

  it("reports the window's values once after a burst of setters", async () => {
    vi.useFakeTimers();
    const fetched = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", fetched);
    applyWindowPref({ kind: "window-pref", id: "general.sendKey", value: "shift-enter" });
    reportWindowPrefs();
    reportWindowPrefs();
    await vi.advanceTimersByTimeAsync(250);
    expect(fetched).toHaveBeenCalledTimes(1);
    const [url, init] = fetched.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/window-prefs");
    expect(JSON.parse(String(init.body)).values).toMatchObject({ "general.sendKey": "shift-enter" });
  });

  it("leaves out a preference whose desktop bridge this window lacks, so the server refuses it here", async () => {
    const values = await windowPrefValues();
    expect(values).not.toHaveProperty("remote.relay");
    expect(values).not.toHaveProperty("general.openAtLogin");
  });

  it("cannot restore retired routes through a stale desktop bridge", async () => {
    const setRoute = vi.fn();
    vi.stubGlobal("window", { ogb: { companion: { setRoute } } });
    const prefs = await windowPrefValues();
    expect(Object.keys(prefs).some(key => key.startsWith("remote."))).toBe(false);
    applyWindowPref({ kind: "window-pref", id: "remote.wifi", value: true } as never);
    expect(setRoute).not.toHaveBeenCalled();
  });

});
