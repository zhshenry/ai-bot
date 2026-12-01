import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { initialState, type Bot } from "@/state/store";
import { BotListItem, botRowProps } from "./Sidebar";

vi.mock("./DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({}) }));
vi.mock("@/lib/live-call-media", async (original) => {
  const actual = await original<typeof import("@/lib/live-call-media")>();
  return { ...actual, useLiveMedia: actual.liveMedia };
});

const bot: Bot = {
  id: "atlas", threadId: "current", name: "Atlas", title: "", description: "",
  notifications: true, color: "green", unread: false, modelSelection: { instanceId: "pi-agent", model: "test" },
  messages: [{ id: "reply", role: "bot", kind: "text", text: "The latest reply", at: 1 }],
  tasks: [{ threadId: "current", title: "Current", createdAt: 1 }, { threadId: "older", title: "Earlier", createdAt: 0 }],
};
const render = (candidate: Bot, query = "", revealThread: typeof initialState.revealThread = null) => {
  const state = { ...initialState, activeView: "chat" as const, selectedId: candidate.id, revealThread };
  return renderToStaticMarkup(createElement(BotListItem, botRowProps(state, vi.fn(), candidate, { query, density: "comfortable", onMenu: vi.fn() })));
};
function expectOneSelectedRow(markup: string) {
  expect(markup.match(/<div[^>]*data-sidebar-bot-row="atlas"[^>]*>/)?.[0]).toContain('aria-current="page"');
  expect(markup).not.toContain("data-sidebar-thread-row=");
  expect(markup).toContain('data-bot-threads-fold="atlas" aria-expanded="false"');
}

describe("the sidebar row keeps the Bot's main conversation selected", () => {
  it.each(["Current", "Earlier", "Atlas", ""])("shows the Bot row while searching for %j", (query) => {
    const markup = render(bot, query);
    expectOneSelectedRow(markup);
    expect(markup).toContain("The latest reply");
  });

  it("does not expand old conversations in the sidebar when the history is revealed", () => {
    expectOneSelectedRow(render(bot, "", { threadId: "older", nonce: 1 }));
  });

  it.each([
    [{ busy: true }, "Thinking"],
    [{ activity: "waiting-on-you" }, "Waiting for you…"],
    [{ waitingForTeammates: true }, "Waiting on a teammate…"],
  ] as const)("keeps the active conversation status visible (%j)", (status, label) => {
    const markup = render({ ...bot, ...status }, "", { threadId: "current", nonce: 1 });
    expectOneSelectedRow(markup);
    expect(markup).toContain(label);
  });
});
