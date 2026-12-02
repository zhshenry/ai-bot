// @vitest-environment happy-dom
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
const fixture = vi.hoisted(() => ({ advanced: false, dispatch: vi.fn(), state: { bots: [] as unknown[] } }));
vi.mock("@/state/store-select", () => ({ useStoreDispatch: () => fixture.dispatch, useStoreSelector: (select: (state: unknown) => unknown) => select(fixture.state) }));
vi.mock("@/lib/use-feature", () => ({ useFeature: () => true }));

import { HeaderThreadTabs } from "./HeaderThreadTabs";
import { NewThreadHeaderButton } from "./NewThreadHeaderButton";

const bot = { id: "fixture", name: "Fixture", threadId: "main", mainThreadId: "main", messages: [], tasks: [
  { threadId: "main", title: "Main", createdAt: 1 }, { threadId: "legacy", title: "Legacy", createdAt: 2 },
] } as unknown as Bot;
fixture.state.bots = [bot];

describe("continuous chat header", () => {
  it.each([false, true])("has no conversation tabs or new-thread button in Advanced=%s, even when an old feature flag is set", (advanced) => {
    fixture.advanced = advanced;
    localStorage.setItem("aibot-show-threads", "1");
    const markup = renderToStaticMarkup(createElement(Fragment, null,
      createElement(HeaderThreadTabs, { bot }), createElement(NewThreadHeaderButton, { botId: bot.id })));
    expect(markup).toBe("");
    expect(fixture.dispatch).not.toHaveBeenCalled();
    expect(bot.threadId).toBe("main");expect(bot.tasks).toHaveLength(2);
  });
});
