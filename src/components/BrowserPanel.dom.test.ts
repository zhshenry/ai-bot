// @vitest-environment happy-dom
// The Maximize button overlays the window and Escape restores the panel, whose press cannot also close
// a dialog beneath.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

const profiles = vi.hoisted(() => ({ api: vi.fn(), flush: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, api: profiles.api, useStore: () => ({ state: original.initialState, dispatch: profiles.dispatch, flushBotPatches: profiles.flush }) };
});
vi.mock("@/lib/page-visible", () => ({ usePageVisible: () => true }));
vi.mock("@/lib/browser-pip", () => ({
  supportsBrowserPictureInPicture: () => false,
  useBrowserPictureInPicture: () => "",
}));
const surface = vi.hoisted(() => ({ props: null as null | {
  onMessage?: (message: Record<string, unknown>) => void;
  onConnectedChange?: (connected: boolean) => void;
  onGone?: () => void;
  onControl?: (value: { controller: string; owned: boolean }) => void;
  onClient?: (client: { send: ReturnType<typeof vi.fn> }) => void;
} }));
vi.mock("./browser/StreamSurface", () => ({ StreamSurface: (props: { label: string; onMessage?: (message: Record<string, unknown>) => void; onConnectedChange?: (connected: boolean) => void }) => { surface.props = props; return createElement("div", { "data-stub-surface": props.label }); } }));
vi.mock("@/lib/shared-session", () => ({ readSharedSessionState: async () => ({ kind: "loopback" }) }));
vi.mock("./browser/MoreMenu", () => ({ MoreMenu: () => null }));
vi.mock("./browser/PasskeyNotice", () => ({ PasskeyNotice: () => null }));

const { LiveBrowser } = await import("./BrowserPanel");

const bot: Bot = {
  id: "scout", threadId: "thread-scout", name: "Scout", title: "Researcher", description: "", soul: "",
  notifications: true, color: "green", unread: false, messages: [],
  modelSelection: { instanceId: "claude", model: "claude-opus-5-5" },
};

let host: HTMLDivElement;
let root: Root;
let dialogCloses: ReturnType<typeof vi.fn<() => void>>;
// What a dialog beneath the panel hears: un-prevented Escape closes it.
const onWindowKey = (event: KeyboardEvent) => {
  if (event.key === "Escape" && !event.defaultPrevented) dialogCloses();
};
const click = (element: Element | null) => {
  if (!element) throw new Error("nothing to click");
  flushSync(() => element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })));
};
const pressEscape = () => {
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  window.dispatchEvent(event);
  return event;
};
// Passive effects and the renders they schedule.
const settle = async () => {
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

const panel = () => host.querySelector<HTMLElement>("[data-browser-transport]")!;
const maximizeButton = () => host.querySelector<HTMLButtonElement>('[aria-label="Maximize"], [aria-label="Restore size"]');
const skyward = () => panel().className.split(" ").includes("inset-0");

beforeEach(() => {
  profiles.api.mockReset();
  profiles.flush.mockReset();
  profiles.dispatch.mockReset();
  dialogCloses = vi.fn();
  window.addEventListener("keydown", onWindowKey);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  flushSync(() => root.render(createElement(LiveBrowser, { bot })));
});
afterEach(() => {
  window.removeEventListener("keydown", onWindowKey);
  flushSync(() => root.unmount());
  host.remove();
});

describe("browser startup and recovery", () => {
  const conflict = async () => {
    flushSync(() => {
      surface.props?.onMessage?.({ type: "notice", message: "ambiguous", errorKey: "serverError.browser.profileConflict" });
      surface.props?.onGone?.();
    });
    await settle();
  };
  const recoveryButton = (title: string) => [...panel().querySelectorAll("button")].find(b => b.textContent === title) ?? null;

  it("offers a fresh profile without retrying or switching logins when two saved profiles conflict", async () => {
    await conflict();
    expect(panel().textContent).toContain("Two browser profiles");
    expect(panel().textContent).toMatch(/signed out.*scheduled tasks/);
    expect(panel().textContent).not.toMatch(/Connecting|disconnected|Reconnect/);
    expect(panel().querySelector('input[placeholder="Connecting…"]')).toBeNull();
    expect(panel().querySelector("[data-stub-surface]")).toBeNull();
    click(recoveryButton("Manage profiles"));
    await settle();
    expect(panel().querySelector("dialog[open] details[open] form")).toBeTruthy();
    expect(profiles.api).not.toHaveBeenCalled();
    flushSync(() => root.render(createElement(LiveBrowser, { bot: { ...bot, browserProfile: "work" } })));
    await settle();
    expect(panel().textContent).not.toContain("Two browser profiles");
    expect(panel().querySelector("[data-stub-surface]")).toBeTruthy();
  });

  it("creates and selects a new built-in profile only on an explicit click", async () => {
    await conflict();
    expect(profiles.api).not.toHaveBeenCalled();
    profiles.api.mockResolvedValueOnce({}).mockResolvedValueOnce({ bot });
    click(recoveryButton("Create and use new profile"));
    await settle();
    expect(profiles.api.mock.calls.map(([url]) => url)).toEqual(["/api/config", "/api/bots/scout"]);
    const update = JSON.parse(profiles.api.mock.calls[0]![1].body);
    expect(update.expectedBrowserProfiles).toEqual([]);
    expect(update.browserProfiles).toEqual([{ id: expect.stringMatching(/^profile-[a-f0-9]{32}$/), name: expect.stringContaining("Scout") }]);
    expect(JSON.parse(profiles.api.mock.calls[1]![1].body)).toEqual({ browserProfile: update.browserProfiles[0].id });
    expect(profiles.flush).toHaveBeenCalledWith("scout");
    expect(panel().querySelector("[data-stub-surface]")).toBeTruthy();
  });

  it("keeps the saved profile available for manual selection after a failed switch without creating another", async () => {
    await conflict();
    profiles.api.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("busy"));
    click(recoveryButton("Create and use new profile"));
    await settle();
    expect(recoveryButton("Create and use new profile")).toBeNull();
    expect(panel().textContent).toContain("was created");
    click(recoveryButton("Manage profiles"));
    await settle();
    expect(panel().querySelector("dialog[open] select")).toBeTruthy();
    expect(profiles.api).toHaveBeenCalledTimes(2);
    expect(panel().querySelector("[data-stub-surface]")).toBeNull();
  });

  it("does not create a profile in the middle of a turn or offer switching for an incompatible browser", async () => {
    flushSync(() => root.render(createElement(LiveBrowser, { bot: { ...bot, busy: true } })));
    await conflict();
    expect(recoveryButton("Create and use new profile")).toBeNull();
    expect(panel().textContent).toContain("Stop this bot's turn");
    flushSync(() => root.render(createElement(LiveBrowser, { bot: { ...bot, browserProfile: "work" } })));
    await settle();
    flushSync(() => {
      surface.props?.onMessage?.({ type: "notice", message: "older", errorKey: "serverError.browser.profileNewer" });
      surface.props?.onGone?.();
    });
    expect(panel().textContent).toContain("A newer browser");
    expect(panel().textContent).not.toMatch(/Create and use|Connecting|Browser disconnected|Reconnect/);
    expect(profiles.api).not.toHaveBeenCalled();
  });

  it("shows one disconnected state with a working reconnect for stream loss", async () => {
    flushSync(() => surface.props?.onGone?.());
    expect(panel().textContent).toContain("Browser disconnected");
    expect(panel().textContent).not.toContain("Connecting");
    expect(panel().querySelector('input[placeholder="Connecting…"]')).toBeNull();
    click([...panel().querySelectorAll("button")].find(b => b.textContent === "Reconnect") ?? null);
    await settle();
    expect(panel().textContent).not.toContain("Browser disconnected");
  });
});

describe("the browser panel's Maximize", () => {
  it("only returns from a live supplement in the same chat, never from a recreated tab", async () => {
    const send = vi.fn(() => true);
    const original = { active: false, url: "https://x.com/demo/status/12345", tabId: "one" };
    const preview = { active: true, url: "https://platform.twitter.com/embed/Tweet.html?id=12345", tabId: "two" };
    const tabs = (...rows: typeof original[]) => flushSync(() => surface.props?.onMessage?.({ type: "tabs", tabs: rows }));
    const result = (id: string, threadId = bot.threadId) => flushSync(() => root.render(createElement(LiveBrowser, {
      bot: { ...bot, busy: true, threadId, messages: [{ id, at: 1, role: "bot", kind: "activity", tool: { name: "agent_browser_read", ok: true, browserReading: "supplement" } }] },
    })));
    flushSync(() => {
      surface.props?.onClient?.({ send });
      surface.props?.onConnectedChange?.(true);
      surface.props?.onControl?.({ controller: "you", owned: true });
    });
    const back = () => [...host.querySelectorAll("button")].find(b => b.textContent === "Back to original tab");
    tabs(original, preview);
    expect(back()).toBeUndefined();
    result("live");
    await settle();
    expect(back()).toBeTruthy();
    back()!.click();
    await settle();
    expect(send).toHaveBeenCalledWith({ type: "tabSelect", tabId: "one" });
    tabs(preview);
    tabs({ ...original, tabId: "different" }, preview);
    expect(back()).toBeUndefined();
    result("new");
    await settle();
    expect(back()).toBeTruthy();
    result("other", "other-chat");
    await settle();
    expect(back()).toBeUndefined();
  });

  it("shows the actual preview with no stale return after a navigation, disconnect or tab closure", () => {
    const url = "https://platform.twitter.com/embed/Tweet.html?id=12345";
    const original = { active: false, url: "https://x.com/demo/status/12345", tabId: "one" };
    const active = { active: true, url, tabId: "two" };
    flushSync(() => {
      surface.props?.onConnectedChange?.(true);
      surface.props?.onMessage?.({ type: "tabs", tabs: [original, active] });
    });
    expect(host.textContent).toContain("Preview page");
    expect(host.textContent).not.toContain("Back to original tab");
    flushSync(() => surface.props?.onMessage?.({ type: "nav", url: original.url }));
    expect(host.textContent).not.toContain("Preview page");
    flushSync(() => surface.props?.onMessage?.({ type: "tabs", tabs: [active] }));
    expect(host.textContent).toContain("Preview page");
    flushSync(() => surface.props?.onConnectedChange?.(false));
    expect(host.textContent).not.toContain("Preview page");
  });
  it("overlays the window from the control, then Escape restores the panel without closing a dialog beneath", async () => {
    click(maximizeButton());
    expect(skyward()).toBe(true);
    expect(maximizeButton()?.getAttribute("aria-label")).toBe("Restore size");

    const event = pressEscape();
    expect(event.defaultPrevented).toBe(true);
    await settle();
    expect(skyward()).toBe(false);
    expect(dialogCloses).not.toHaveBeenCalled();
  });

  it("does not look like Full screen: each has its own icon and says what it fills", () => {
    const fullscreen = host.querySelector<HTMLButtonElement>('[aria-label="Full screen"]')!;
    const icon = (button: HTMLButtonElement | null) => button?.querySelector("svg")?.getAttribute("class");
    expect(icon(maximizeButton())).toBe("lucide lucide-app-window");
    expect(icon(fullscreen)).toBe("lucide lucide-maximize");
    expect(maximizeButton()?.title).toBe("Maximize (fill the app window)");
    expect(fullscreen.title).toBe("Full screen (whole display)");
  });

  it("leaves Escape to the app while the panel is its usual size", () => {
    pressEscape();
    expect(skyward()).toBe(false);
    expect(dialogCloses).toHaveBeenCalledTimes(1);
  });

  it("restores the panel when clicking Restore size", async () => {
    click(maximizeButton());
    expect(skyward()).toBe(true);
    expect(maximizeButton()?.getAttribute("aria-label")).toBe("Restore size");

    click(maximizeButton());
    await settle();
    expect(skyward()).toBe(false);
    expect(maximizeButton()?.getAttribute("aria-label")).toBe("Maximize");
  });

  it("opts out of window dragging so toolbar clicks reach buttons instead of moving the window", () => {
    expect(panel().matches("[data-browser-transport]")).toBe(true);
  });
});

describe("the browser panel's Full screen", () => {
  it("toggles full screen and exits cleanly", async () => {
    const fullscreenButton = () => host.querySelector<HTMLButtonElement>('[aria-label="Full screen"], [aria-label="Exit full screen"]');
    expect(fullscreenButton()?.getAttribute("aria-label")).toBe("Full screen");

    const p = panel();
    p.requestFullscreen = vi.fn().mockImplementation(() => {
      Object.defineProperty(document, "fullscreenElement", { value: p, configurable: true, writable: true });
      document.dispatchEvent(new Event("fullscreenchange"));
      return Promise.resolve();
    });
    document.exitFullscreen = vi.fn().mockImplementation(() => {
      Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true, writable: true });
      document.dispatchEvent(new Event("fullscreenchange"));
      return Promise.resolve();
    });

    click(fullscreenButton());
    await settle();
    expect(fullscreenButton()?.getAttribute("aria-label")).toBe("Exit full screen");

    click(fullscreenButton());
    await settle();
    expect(fullscreenButton()?.getAttribute("aria-label")).toBe("Full screen");
  });
});

describe("input that does not reach the page", () => {
  it("says so in the panel's status line, with Reconnect, until input gets through again", async () => {
    flushSync(() => surface.props?.onConnectedChange?.(true));
    flushSync(() => surface.props?.onMessage?.({ type: "inputHalted", halted: true }));
    const status = () => host.querySelector('[role="alert"]');
    expect(status()?.textContent).toContain("Your clicks and typing are not reaching the page.");
    const reconnect = [...status()!.querySelectorAll("button")].find((button) => button.textContent === "Reconnect");
    expect(reconnect).toBeTruthy();
    flushSync(() => surface.props?.onMessage?.({ type: "inputHalted", halted: false }));
    expect(status()).toBeNull();
    flushSync(() => surface.props?.onMessage?.({ type: "inputHalted", halted: true }));
    click(reconnect === undefined ? null : [...status()!.querySelectorAll("button")].find((button) => button.textContent === "Reconnect")!);
    await settle();
    expect(status()).toBeNull();
  });
});
