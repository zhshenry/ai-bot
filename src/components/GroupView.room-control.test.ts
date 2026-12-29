// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, Group, Message } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), features: { showToolCalls: false } }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({
    state: { ...original.initialState, bots: [] as Bot[], config: { features: fixture.features } },
    dispatch: fixture.dispatch,
  }) };
});
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" }, localComputer: { available: false, reasonCode: "x", message: "" } }, ready: true }),
  useCaptionChrome: () => ({}),
}));

const { Transcript } = await import("./GroupView");
const { RoomHoldsBanner } = await import("./RoomHoldsBanner");

const room: Group = {
  id: "room", threadId: "room-thread", name: "Launch", memberIds: ["lead", "bee"],
  defaultResponder: { kind: "member", botId: "lead" }, bulletin: "", unread: false,
  createdAt: 1, messages: [],
};
const lead = { id: "lead", name: "Lead", color: "blue" } as Bot;
const bee = { id: "bee", name: "Bee", color: "green" } as Bot;
const from = { botId: "lead", name: "Lead", color: "blue" as const };
const ask: Message = { id: "ask", role: "user", kind: "text", at: 1_000, text: "Fix the title" };
const note = (id: string, text: string, at: number): Message => ({ id, role: "bot", kind: "text", at, text, from, turnId: "turn-1" });

let host: HTMLDivElement;
let root: Root;
const render = (element: ReturnType<typeof createElement>) => flushSync(() => root.render(element));
const transcript = (messages: Message[]) => createElement(Transcript, {
  group: room, members: [lead, bee], locale: "en", messages, transcript: messages, onReply: () => {},
});

beforeEach(() => {
  fixture.dispatch.mockClear();
  fixture.features.showToolCalls = false;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

describe("a member's room reply", () => {
  it("keeps an unknown submission visible without revealing the room's browser step", () => {
    const step: Message = { id: "step", role: "bot", kind: "activity", from, at: 3000, turnId: "turn-1",
      tool: { name: "agent_browser_click", input: "sensitive-query", output: '{"code":"write_unknown"}', ok: false } };
    const retry = { ...step, id: "retry", tool: { ...step.tool!, output: "AI Bot 安全检查 [already_attempted]" } };
    render(transcript([ask, step, { ...step, id: "review", tool: { name: "notice: Automatic review: allow. Auto" } }, retry]));
    expect(host.textContent?.match(/Submission unverified/g)).toHaveLength(1);
    render(transcript([ask, step, { ...retry, from: { ...from, botId: "bee" } }]));
    expect(host.textContent?.match(/Submission unverified/g)).toHaveLength(2);
    expect(host.innerHTML).not.toMatch(/sensitive-query|agent_browser_click|write_unknown/);
  });

  it("shows the final message and folds the turn's working notes above it", () => {
    const messages = [
      ask,
      note("n1", "I'll check my own work history…", 2_000),
      note("n2", "Good, correct layer id…", 3_000),
      { ...note("progress", "Two files require your permission.", 4_000), replyRole: "progress" as const },
      { ...note("final", "Fixed: the title now reads Launch.", 9_000), turnTerminal: true },
    ];
    render(transcript(messages));
    expect(host.textContent).toContain("Fixed: the title now reads Launch.");
    expect(host.textContent).toContain("Two files require your permission.");
    expect(host.textContent).not.toMatch(/Worked for|Good, correct layer id/);
    fixture.features.showToolCalls = true;
    render(transcript(messages));
    expect(host.textContent).toContain("Worked for");
    expect(host.textContent).not.toContain("Good, correct layer id");
    const toggle = [...host.querySelectorAll("button")].find((button) => button.textContent?.includes("Worked for"))!;
    flushSync(() => toggle.click());
    expect(host.textContent).toContain("Good, correct layer id");
    expect(host.textContent!.indexOf("Good, correct layer id")).toBeLessThan(host.textContent!.indexOf("Fixed: the title"));
  });

  it("keeps every line of a turn that is still running", () => {
    render(transcript([ask, note("n1", "I'll check my own work history…", 2_000), note("n2", "Good, correct layer id…", 3_000)]));
    expect(host.textContent).toContain("I'll check my own work history");
    expect(host.textContent).toContain("Good, correct layer id");
    expect(host.textContent).not.toContain("Worked for");
  });
});

describe("held room members", () => {
  it("lists who is held and resumes one from the banner", () => {
    render(createElement(RoomHoldsBanner, { group: { ...room, holds: { bee: { at: 1 } } }, members: [lead, bee] }));
    expect(host.textContent).toContain("Stopped by you: Bee.");
    const resume = [...host.querySelectorAll("button")].find((button) => button.textContent === "Resume Bee")!;
    flushSync(() => resume.click());
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "setGroupHold", groupId: "room", botId: "bee", held: false });
  });

  it("shows nothing when nobody is held", () => {
    render(createElement(RoomHoldsBanner, { group: { ...room, holds: {} }, members: [lead, bee] }));
    expect(host.innerHTML).toBe("");
  });
});
