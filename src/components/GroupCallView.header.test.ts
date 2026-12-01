import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, describe, expect, it, vi } from "vitest";
import type { Bot, Group } from "@/state/store";

vi.hoisted(() => {
  vi.stubGlobal("window", { ogb: { speechStart: () => {} } });
});
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, config: { tts: { configured: true, ready: true } } }, dispatch: vi.fn() }) };
});
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { host: { platform: "win32" }, dictation: { available: true } }, ready: true }),
}));

const { GroupCallButton, RoomHeaderCallButton } = await import("./GroupCallView");
afterAll(() => vi.unstubAllGlobals());

const ada: Bot = {
  id: "ada", threadId: "ada-thread", name: "Ada", title: "", description: "", color: "green", voice: "v",
  notifications: true, unread: false, messages: [], modelSelection: { instanceId: "codex", model: "m" },
};
const room: Group = {
  id: "room", threadId: "room-thread", name: "Launch planning", memberIds: ["ada"],
  defaultResponder: { kind: "member", botId: "ada" }, bulletin: "", unread: false, createdAt: 1, setupCompletedAt: 1, messages: [],
};

describe("a room's call button", () => {
  it("keeps room calls out of the header", () => {
    expect(renderToStaticMarkup(createElement(RoomHeaderCallButton, { group: room, members: [ada] }))).toBe("");
  });

  it("offers a call from the room's composer", () => {
    const composer = renderToStaticMarkup(createElement(GroupCallButton, { group: room, members: [ada], placement: "composer", fill: "var(--color-accent)" }));
    expect(composer).toContain('data-call-button="composer"');
    expect(composer).toContain("background-color:var(--color-accent)");
    expect(composer).toContain("rounded-full");
  });
});
