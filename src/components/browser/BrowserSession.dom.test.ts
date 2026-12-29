// @vitest-environment happy-dom
import { createElement, Fragment } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot, ConfigStatus } from "@/state/store";
import { personalBrowserViews } from "@/state/personal-browser";
import { useBrowserSession } from "./BrowserSession";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", () => ({ api: request }));
vi.mock("@/lib/native-view-obscured", () => ({ useNativeViewObscured: () => false }));
vi.mock("@/lib/i18n", () => ({ t: (key: string) => key }));

const config = { browserEngine: { engine: "chrome", myChrome: true }, browserProfiles: [
  { id: "work", name: "Work" }, { id: "mine", name: "Mine", browser: "chrome" },
] } as ConfigStatus;

function Panel({ threadId, settings = config, visible = true }: { threadId: string; settings?: ConfigStatus; visible?: boolean }) {
  const session = useBrowserSession({ id: "bot", threadId, browserProfile: "work" } as Bot, settings, visible);
  return createElement(Fragment, null, session.button, session.notice, createElement("button", { id: "ready", onClick: () => session.setReady(true) }));
}

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("ogb", {});
  request.mockReset().mockImplementation(async (url, options) => url.endsWith("personal") ? { view: "opaque" }
    : options ? { required: false } : { required: true, token: "nonce" });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  flushSync(() => root.render(createElement(Panel, { threadId: "thread" })));
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const button = (suffix: string) => Array.from(host.querySelectorAll("button")).find(item => item.textContent === "browser.session." + suffix)!;
const trigger = () => host.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!;
const options = () => host.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
const chooseChrome = () => {
  flushSync(() => trigger().click());
  expect(options()[0]!.getAttribute("aria-checked")).toBe("true");
  flushSync(() => options()[1]!.click());
};
const direct = { ...config, browserProfiles: config.browserProfiles!.slice(0, 1) };

it("shows the built-in browser without an account prompt or an extra request after switching", () => {
  for (const engine of ["agent-browser", "chrome"] as const) {
    flushSync(() => root.render(createElement(Panel, { threadId: "thread", settings: { ...config, browserEngine: { ...config.browserEngine!, engine } } })));
    flushSync(() => host.querySelector<HTMLButtonElement>("#ready")!.click());
    expect(trigger().textContent).toContain("settings.experimental.browser");
    expect(button("verified")).toBeUndefined();
    expect(host.querySelector('[role="status"]')).toBeNull();
    expect(request).not.toHaveBeenCalled();
  }
});

it("only offers personal profiles, cancels without a write and detaches when leaving the thread", async () => {
  chooseChrome();
  expect(host.querySelector("dialog")?.textContent).toContain("Mine");
  expect(host.querySelector("dialog")?.textContent).not.toContain("Work");
  flushSync(() => button("cancel").click());
  expect(request.mock.calls.some(([, options]) => options)).toBe(false);
  chooseChrome();
  button("allow").click();
  await vi.waitFor(() => expect(personalBrowserViews.get("thread")).toBe("opaque"));
  expect(button("verified")).toBeUndefined();
  flushSync(() => root.render(createElement(Panel, { threadId: "next" })));
  expect(personalBrowserViews.size).toBe(0);
  const posts = request.mock.calls.filter(([, options]) => options).map(([, options]) => JSON.parse(options.body));
  expect(posts).toEqual([
    { action: "connect", botId: "bot", threadId: "thread", profile: "mine" },
    { action: "disconnect", botId: "bot", threadId: "thread", view: "opaque" },
  ]);
});

it("confirms a first connection in place, then returns to built-in immediately without editing profiles", async () => {
  flushSync(() => root.render(createElement(Panel, { threadId: "thread", settings: direct })));
  expect(trigger().textContent).toContain("settings.experimental.browser");
  chooseChrome();
  expect(host.querySelector("select")).toBeNull();
  expect(request.mock.calls.some(([, options]) => options)).toBe(false);
  button("allow").click();
  await vi.waitFor(() => expect(personalBrowserViews.get("thread")).toBe("opaque"));
  expect(trigger().textContent).toContain("settings.profiles.myChrome");
  flushSync(() => trigger().click());
  expect(options()[1]!.getAttribute("aria-checked")).toBe("true");
  expect(options()[1]!.textContent).toContain("browser.session.authorized");
  flushSync(() => host.querySelector<HTMLButtonElement>("#ready")!.click());
  expect(options()[1]!.textContent).toContain("browser.session.connected");
  flushSync(() => options()[0]!.click());
  expect(personalBrowserViews.size).toBe(0);
  expect(trigger().textContent).toContain("settings.experimental.browser");
  expect(request.mock.calls.filter(([, init]) => init).map(([path, init]) => [path, JSON.parse(init.body)])).toEqual([
    ["/api/browser/personal", { action: "connect", botId: "bot", threadId: "thread", profile: null }],
    ["/api/browser/personal", { action: "disconnect", botId: "bot", threadId: "thread", view: "opaque" }],
  ]);
});

it("keeps the browser choice local and leaves the menu without granting access", () => {
  flushSync(() => trigger().click());
  const first = options()[0]!;
  expect(document.activeElement).toBe(first);
  first.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
  expect(document.activeElement).toBe(options()[1]);
  flushSync(() => options()[1]!.click());
  expect(document.activeElement).toBe(button("cancel"));
  flushSync(() => host.querySelector("dialog")!.dispatchEvent(new Event("cancel", { cancelable: true })));
  expect(document.activeElement).toBe(trigger());
  expect(request.mock.calls.some(([, options]) => options)).toBe(false);
  flushSync(() => root.render(createElement(Panel, { threadId: "thread", settings: { ...config, team: { id: "team", name: "Team" } } })));
  expect(trigger()).toBeNull();
});

it("keeps the selected mode on a failed connection and allows a choice of saved profiles", async () => {
  const settings = { ...config, browserProfiles: [...config.browserProfiles!, { id: "alt", name: "Alt", browser: "chrome" as const }] };
  flushSync(() => root.render(createElement(Panel, { threadId: "thread", settings })));
  chooseChrome();
  const select = host.querySelector("select")!;
  expect(Array.from(select.options, item => item.value)).toEqual(["mine", "alt"]);
  select.value = "alt";
  request.mockRejectedValueOnce(new Error("busy"));
  button("allow").click();
  await vi.waitFor(() => expect(host.querySelector('[role="alert"]')?.textContent).toBe("busy"));
  expect(JSON.parse(request.mock.calls.at(-1)![1].body).profile).toBe("alt");
  expect(personalBrowserViews.size).toBe(0);
  expect(trigger().textContent).toContain("settings.experimental.browser");
});

it("does not request Chrome when unavailable and revokes a late confirmation if the panel closes", async () => {
  flushSync(() => root.render(createElement(Panel, { threadId: "thread", settings: { ...direct, browserEngine: undefined } })));
  expect(trigger()).toBeNull();
  expect(request.mock.calls.some(([, options]) => options)).toBe(false);
  flushSync(() => root.render(createElement(Panel, { threadId: "thread", settings: direct })));
  chooseChrome();
  const response = Promise.withResolvers<{ view: string }>();
  request.mockReturnValueOnce(response.promise);
  flushSync(() => button("allow").click());
  flushSync(() => root.render(createElement(Panel, { threadId: "thread", settings: direct, visible: false })));
  response.resolve({ view: "late" });
  await vi.waitFor(() => expect(JSON.parse(request.mock.calls.at(-1)![1].body)).toEqual({
    action: "disconnect", botId: "bot", threadId: "thread", view: "late",
  }));
  expect(personalBrowserViews.size).toBe(0);
});
