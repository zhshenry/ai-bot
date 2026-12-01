// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, Group } from "@/state/store";
import { restoreComposerDraft } from "@/lib/drafts";
import { setCallMode } from "@/lib/call-mode";
import { BOT_BUTTON, botButtonTone } from "@/lib/bot-button";

const fixture = vi.hoisted(() => ({
  agentsMcp: true,
  dispatch: vi.fn(),
  call: null as Record<string, unknown> | null,
  groupCall: null as Record<string, unknown> | null,
  model: null as Record<string, unknown> | null,
  config: undefined as unknown,
}));
const ENGINE = "pi-agent";
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({
    state: { ...original.initialState, config: fixture.config ?? original.initialState.config, bots: [bot, peer], instances: [{
      instanceId: ENGINE, driverKind: "pi-agent", displayName: "Pi", capabilities: { agentsMcp: fixture.agentsMcp },
    }] },
    dispatch: fixture.dispatch,
  }) };
});
vi.mock("@/lib/cloud-guest", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/cloud-guest")>(), useReactor: () => "user" }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));

vi.mock("./CallView", () => ({ CallButton: (props: Record<string, unknown>) => {
  fixture.call = props;
  return null;
} }));
vi.mock("./GroupCallView", () => ({ GroupCallButton: (props: Record<string, unknown>) => {
  fixture.groupCall = props;
  return null;
} }));
vi.mock("./ModelPicker", () => ({ ModelPicker: (props: Record<string, unknown>) => {
  fixture.model = props;
  return createElement("span", { "data-test-model": true });
} }));

import { Composer } from "./Composer";

const bot: Bot = {
  id: "atlas", threadId: "atlas-thread", name: "Atlas", title: "", description: "",
  color: "purple", notifications: false, unread: false, busy: false, messages: [], approvalMode: "ask",
  modelSelection: { instanceId: ENGINE, model: "fake" },
};
const peer: Bot = { ...bot, id: "juniper", threadId: "juniper-thread", name: "Juniper", color: "teal" };
const room: Group = {
  id: "room", threadId: "room-thread", name: "Launch planning", memberIds: [bot.id, peer.id],
  defaultResponder: { kind: "member", botId: bot.id }, bulletin: "", unread: false,
  createdAt: 1, setupCompletedAt: 1, messages: [],
};
const task = { threadId: bot.threadId, title: "New thread", createdAt: 1 };

let root: Root;
let container: HTMLDivElement;
const render = (props: Parameters<typeof Composer>[0]) => flushSync(() => root.render(createElement(Composer, props)));
const plus = () => container.querySelector<HTMLElement>("[data-composer-plus]")?.closest("button") ?? null;
const popover = () => document.body.querySelector<HTMLElement>('[data-sidebar-popover-menu="anchored"]');
const item = (key: string) => document.body.querySelector<HTMLButtonElement>(`[data-menu-key="${key}"]`);
const keys = () => [...document.body.querySelector<HTMLElement>("[data-composer-menu]")!.querySelectorAll("[data-menu-key]")].map((row) => row.getAttribute("data-menu-key"));
const classes = (selector: string) => container.querySelector(selector)!.className.split(" ");
const click = (element: Element | null) => {
  if (!element) throw new Error("nothing to click");
  flushSync(() => (element as HTMLElement).click());
};
const type = (value: string) => {
  const field = container.querySelector("textarea")!;
  flushSync(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const sendButton = () => container.querySelector<HTMLButtonElement>('button[aria-label="Send message"]');
function openPlus() {
  click(plus());
  expect(document.body.querySelector("[data-composer-menu]")).not.toBeNull();
}

beforeEach(() => {
  fixture.agentsMcp = true;
  fixture.config = undefined;
  fixture.call = null;
  fixture.groupCall = null;
  fixture.model = null;
  setCallMode("turns");
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  for (const id of [`bot:${bot.id}:${bot.threadId}`, `group:${room.id}:${room.threadId}`]) restoreComposerDraft(id, { text: "", attachments: [] });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  document.body.innerHTML = "";
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the unified composer in a bot chat", () => {
  it("keeps the field and actions in one composer pill, including while typing", () => {
    render({ bot });
    expect(classes('[data-tour="composer"]')).toEqual(expect.arrayContaining(["rounded-[22px]", "bg-composer", "ring-[0.5px]", "composer-shell", "shadow-(--shadow-composer)"]));
    expect(classes(".mention-editor")).not.toContain("basis-full");
    expect(classes("[data-composer-row]")).not.toContain("flex-wrap");
    expect(classes("[data-composer-backdrop]")).toContain("top-0");
    type("a short one");
    expect(classes(".mention-editor")).not.toContain("basis-full");
  });

  it("keeps Add, Context and a call button without duplicating model configuration", () => {
    render({ bot });
    expect(plus()?.getAttribute("aria-label")).toBe("Add");
    expect(classes("[data-composer-plus]")).toEqual(expect.arrayContaining(["size-7", "text-ink-tertiary"]));
    expect(container.querySelector("[data-composer-tools]")).toBeNull();
    expect(container.querySelector("[data-test-model]")).toBeNull();
    expect(fixture.model).toBeNull();
    expect(container.querySelector("[data-goal-chip]")).toBeNull();
    expect(container.querySelector("[data-approval-chip]")).toBeNull();
    expect(container.querySelector("[data-composer-context]")).not.toBeNull();
    expect(fixture.call).toMatchObject({ bot: { id: "atlas" }, placement: "composer", modeMenu: true });
    expect(fixture.call?.fill).toBe(botButtonTone("purple").fill);
  });

  it("keeps file, goal and learning actions in Add without duplicating environment, permissions or call settings", () => {
    render({ bot });
    openPlus();
    expect(keys()).toEqual(["attach", "goal", "teach"]);
    for (const removed of ["place", "approval", "call:turns", "call:live"]) expect(item(removed)).toBeNull();
  });

  it("attaches through the file picker", () => {
    const picker = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    render({ bot });
    openPlus();
    click(item("attach"));
    expect(picker).toHaveBeenCalledOnce();
  });

  it("starts a /learn draft from Teach a task, ahead of anything typed", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "how I file expenses", attachments: [] });
    render({ bot });
    openPlus();
    click(item("teach"));
    expect(container.querySelector("textarea")!.value).toBe("/learn how I file expenses");
  });

  it.each([
    ["skill authoring is off", () => { fixture.config = { features: { skillAuthoring: false } }; }],
    ["the engine can't run agents", () => { fixture.agentsMcp = false; }],
  ])("leaves Teach a task out when %s", (_, setup) => {
    setup();
    render({ bot });
    openPlus();
    expect(keys()).not.toContain("teach");
  });

  it("shows Work until done as a chip only while it is on", () => {
    render({ bot });
    openPlus();
    click(item("goal"));
    const chip = container.querySelector<HTMLButtonElement>("[data-goal-chip]")!;
    expect(chip.getAttribute("aria-label")).toBe("Turn off Work until done");
    click(chip);
    expect(container.querySelector("[data-goal-chip]")).toBeNull();
  });

  it("shows a conversation permission override and resets it without changing the Bot default", () => {
    render({ bot: { ...bot, tasks: [{ ...task, approvalMode: "full" }] } });
    const chip = container.querySelector("[data-approval-chip]")!;
    expect(chip.getAttribute("data-approval-chip")).toBe("full");
    click(chip.closest("button"));
    expect(popover()).not.toBeNull();
    click(item("approval:ask"));
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "updateTask", botId: "atlas", threadId: "atlas-thread", patch: { approvalMode: "ask" } });
    expect(bot.approvalMode).toBe("ask");
    render({ bot });
    expect(container.querySelector("[data-approval-chip]")).toBeNull();
  });

  it("shows the place mark only while this conversation is pinned to a place", () => {
    render({ bot: { ...bot, tasks: [{ ...task, surface: "browser", surfaceAuto: true }] } });
    expect(container.querySelector('[data-testid="place-mark"]')).toBeNull();
    render({ bot: { ...bot, tasks: [{ ...task, surface: "browser" }] } });
    expect(container.querySelector('[data-testid="place-mark"]')?.getAttribute("aria-label")).toContain("Browser");
  });

  it("swaps the call button for Send while there is something to send, in the bot's colour, and drops the call modes", () => {
    render({ bot });
    expect(sendButton()).toBeNull();
    fixture.call = null;
    type("hello");
    expect(fixture.call).toBeNull();
    const send = sendButton()!;
    expect(send.className.split(" ")).toContain("size-7");
    const tone = botButtonTone("purple");
    expect(send.style.getPropertyValue("--bot-button")).toBe(tone.fill);
    openPlus();
    expect(keys().some((key) => key?.startsWith("call:"))).toBe(false);
  });

  it("keeps Stop and the call button while the bot works, with a queued message waiting to send", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "and also this", attachments: [] });
    render({ bot: { ...bot, busy: true } });
    expect(container.querySelector('button[aria-label="Stop this turn"]')).not.toBeNull();
    expect(fixture.call).toMatchObject({ placement: "composer", modeMenu: true });
  });

  it("locks the field and removes editing controls during setup", () => {
    render({ bot, locked: true });
    expect(plus()).toBeNull();
    expect(container.querySelector("[data-test-model]")).toBeNull();
    expect(container.querySelector("textarea")!.disabled).toBe(true);
  });
});

describe("the unified composer in a room", () => {
  it("offers Finish together in the +, shows no model, and keeps the room's accent Send", () => {
    render({ group: room, members: [bot, peer] });
    expect(container.querySelector("[data-test-model]")).toBeNull();
    expect(fixture.groupCall).toMatchObject({ group: { id: room.id }, placement: "composer" });
    openPlus();
    expect(keys()).toEqual(["attach", "goal", "teach"]);
    expect(item("goal")!.textContent).toBe("Finish together");
    restoreComposerDraft(`group:${room.id}:${room.threadId}`, { text: "hello room", attachments: [] });
    render({ group: room, members: [bot, peer] });
    expect(sendButton()!.className.split(" ")).not.toContain(BOT_BUTTON);
    expect(sendButton()!.style.backgroundColor).toBe("var(--color-accent)");
  });
});
