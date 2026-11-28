// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { requestPanelPage, usePanelPage, usePageOpener, type PanelPage } from "./page-open";

const opened = vi.hoisted(() => vi.fn(async (_url: string) => {}));
vi.mock("./app-links", () => ({ openExternalLink: opened }));

const PAGE = "https://example.com/dashboard";

describe("the panel's page requests", () => {
  const roots: Array<{ unmount(): void }> = [];
  afterEach(() => { for (const root of roots.splice(0)) root.unmount(); vi.useRealTimers(); });
  function panel(botId: string) {
    const got: PanelPage[] = [];
    const container = document.createElement("div"), root = createRoot(container);
    roots.push(root);
    function Panel() { usePanelPage(botId, (page) => got.push(page)); return null; }
    flushSync(() => root.render(createElement(Panel)));
    return got;
  }

  it("go once to the bot's panel, open now or opening next, and never to another bot's", () => {
    const pepper = panel("pepper"), salt = panel("salt");
    requestPanelPage("pepper", PAGE);
    expect(pepper.map((page) => page.url)).toEqual([PAGE]);
    expect(salt).toEqual([]);
    requestPanelPage("basil", PAGE);
    expect(panel("basil").map((page) => page.url)).toEqual([PAGE]);
    expect(panel("basil")).toEqual([]);
  });

  it("are dropped once stale, so a panel opened much later opens nothing by itself", () => {
    requestPanelPage("thyme", PAGE, Date.now() - 60_000);
    expect(panel("thyme")).toEqual([]);
  });
});

it.each(["https://example.com/", "https://legacy.netlify.app/", "https://abcdefghijklmnopqrstuvwxyz.mausbot.page/"])("opens %s as an ordinary external link", (url) => {
  let open!: (url: string) => void;
  function Opener() { open = usePageOpener(); return null; }
  const host = document.createElement("div"), root = createRoot(host);
  try {
    flushSync(() => root.render(createElement(Opener)));
    open(url);
    expect(opened).toHaveBeenLastCalledWith(url);
  } finally { root.unmount(); }
});
