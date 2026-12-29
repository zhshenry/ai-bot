import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { AppState, Bot, InstanceInfo, Message } from "@/state/store";

const features = vi.hoisted(() => ({ showToolCalls: false }));
vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
});
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({
    state: { ...original.initialState, config: { ...original.initialState.config, features }, instances: [{ instanceId: "test", driverKind: "codex", displayName: "Test" } as InstanceInfo] },
    dispatch: vi.fn(),
  }) };
});
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" }, localComputer: { available: false } }, ready: true }),
}));
vi.mock("./ModelPicker", () => ({ ModelPicker: () => null }));

const { ChatView } = await import("./ChatView");
const { initialState, reducer } = await import("@/state/store");
afterAll(() => vi.unstubAllGlobals());

const IMAGE = 'src="/api/threads/t1/messages/shot/image"';
const greeting: Message = { id: "hi", role: "bot", kind: "text", text: "Hello", at: 1 };
const bot = (messages: Message[]): Bot => ({
  id: "bot", threadId: "t1", name: "Pepper", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages, activeLeafId: messages.at(-1)?.id,
  modelSelection: { instanceId: "test", model: "m" },
});
const render = (b: Bot) => renderToStaticMarkup(createElement(ChatView, { bot: b }));

it("keeps the browser log in the chat after the turn settles without publishing input or output", () => {
  const conversation = bot([greeting,
    { id: "open", role: "bot", kind: "activity", turnId: "a", at: 2, parentId: "hi", tool: { name: "mcp__browser__agent_browser_open", ok: true, input: "secret-url" } },
    { id: "fill", role: "bot", kind: "activity", turnId: "a", at: 3, parentId: "open", tool: { name: "agent_browser_fill", ok: true, output: "secret-email" } },
    { id: "reply", role: "bot", kind: "text", turnId: "a", turnTerminal: true, at: 4, parentId: "fill", text: "Answer" },
  ]);
  expect(render(conversation)).not.toMatch(/data-browser-activity|Pepper’s browser|secret-url|secret-email|data-preview-phase/);
  features.showToolCalls = true;
  const markup = render(conversation);
  features.showToolCalls = false;
  expect(markup.match(/data-browser-activity="ended"/g)).toHaveLength(1);
  expect(markup).toContain("Pepper’s browser");
  expect(markup).not.toMatch(/secret-url|secret-email|data-preview-phase/);
});

it("shows one submission warning across a hidden automatic review", () => {
  const markup = render(bot([greeting,
    { id: "send", role: "bot", kind: "activity", turnId: "a", at: 2, parentId: "hi", tool: { name: "agent_browser_click", ok: false, output: '{"code":"write_unknown"}' } },
    { id: "review", role: "bot", kind: "activity", turnId: "a", at: 3, parentId: "send", tool: { name: "notice: Automatic review: allow. PRIVATE_STEP" } },
    { id: "retry", role: "bot", kind: "activity", turnId: "a", at: 4, parentId: "review", tool: { name: "agent_browser_click", ok: false, output: "AI Bot 安全检查 [already_attempted]" } },
  ]));
  expect(markup.match(/Submission unverified/g)).toHaveLength(1);
  expect(markup).not.toMatch(/PRIVATE_STEP|agent_browser_click|already_attempted|write_unknown/);
});

describe("ChatView screenshot", () => {
  it("loads a screenshot from a paged transcript through the image route", () => {
    const markup = render(bot([greeting,
      { id: "shot", role: "bot", kind: "screen", hasImage: true, mime: "image/png", at: 2, parentId: "hi" } as Message]));
    expect(markup).toContain(IMAGE);
  });

  it("loads a live screenshot frame through the image route", () => {
    const state: AppState = { ...initialState, bots: [bot([greeting])] };
    const next = reducer(state, { type: "messageAdded", threadId: "t1",
      message: { id: "shot", role: "bot", kind: "screen", hasImage: true, mime: "image/jpeg", at: 2, parentId: "hi" } as Message });
    const markup = render(next.bots[0]);
    expect(markup).toContain(IMAGE);
    expect(markup).not.toContain("data:image");
  });

  it("loads inline pixels through the image route too, so there is one way to show a screenshot", () => {
    const markup = render(bot([greeting,
      { id: "shot", role: "bot", kind: "screen", png: "PRIVATE_BASE64_PIXELS", mime: "image/png", at: 2, parentId: "hi" } as Message]));
    expect(markup).toContain(IMAGE);
    expect(markup).not.toContain("PRIVATE_BASE64_PIXELS");
  });

  it("shows nothing for a screen message that has no image", () => {
    const markup = render(bot([greeting, { id: "shot", role: "bot", kind: "screen", at: 2, parentId: "hi" } as Message]));
    expect(markup).not.toContain("/messages/shot/image");
  });
});
