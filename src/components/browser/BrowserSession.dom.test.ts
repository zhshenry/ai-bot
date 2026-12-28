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

function Panel({ threadId }: { threadId: string }) {
  const session = useBrowserSession({ id: "bot", threadId, browserProfile: "work" } as Bot, config, true);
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

it("requires an active browser before account confirmation and binds it to the challenge", async () => {
  await vi.waitFor(() => expect(button("verified")?.disabled).toBe(true));
  flushSync(() => host.querySelector<HTMLButtonElement>("#ready")!.click());
  expect(button("verified").disabled).toBe(false);
  button("verified").click();
  await vi.waitFor(() => expect(button("verified")).toBeUndefined());
  expect(JSON.parse(request.mock.calls.at(-1)![1].body)).toEqual({ bot: "bot", token: "nonce" });
});

it("only offers personal profiles, cancels without a write and detaches when leaving the thread", async () => {
  flushSync(() => button("connect").click());
  expect(host.querySelectorAll("option")).toHaveLength(1);
  flushSync(() => button("cancel").click());
  expect(request.mock.calls.some(([, options]) => options)).toBe(false);
  flushSync(() => button("connect").click());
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
