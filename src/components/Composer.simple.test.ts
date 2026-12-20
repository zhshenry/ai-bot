// @vitest-environment happy-dom
// Simple mode's composer: one pill with a round + (attach, Work until done or Finish together, Teach a task), a chip for a
// mode only while this conversation turns it on, and one round button in the bot's tone that calls, sends or stops.
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, Group, InstanceInfo } from "@/state/store";
import { IMAGE_INPUT_STATES, PI_AGENT_DRIVER } from "../../shared/pi-agent";
import { restoreComposerDraft } from "@/lib/drafts";
import { setCallMode } from "@/lib/call-mode";
import { userBubbleTone } from "@/lib/user-bubble-tone";
import { BOT_BUTTON, botButtonTone } from "@/lib/bot-button";

const fixture = vi.hoisted(() => ({
  advanced: false,
  admin: true,
  agentsMcp: true,
  dispatch: vi.fn(),
  call: null as Record<string, unknown> | null,
  groupCall: null as Record<string, unknown> | null,
  liveCall: null as unknown,
  config: undefined as unknown,
  instances: null as InstanceInfo[] | null,
}));
const ENGINE = "claude-3f0c2b1e-9d1a-4c55-8a51-0a3a6f1e2b7c";
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({
    state: { ...original.initialState, routines: [{ id: "check", botId: bot.id, target: "bot", name: "Daily check", schedule: { type: "daily", weekdays: [0,1,2,3,4,5,6], time: "10:30" } }], config: fixture.config ?? original.initialState.config, bots: [bot, peer], liveCall: fixture.liveCall, instances: fixture.instances ?? [{
      instanceId: ENGINE, driverKind: "claudeAgent", displayName: "Claude", capabilities: { agentsMcp: fixture.agentsMcp },
    }] },
    dispatch: fixture.dispatch,
  }) };
});
vi.mock("@/lib/cloud-guest", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/cloud-guest")>(), useReactor: () => "user" }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));

vi.mock("./CallView", () => ({ CallButton: (props: Record<string, unknown>) => {
  fixture.call = props;
  return null;
} }));
vi.mock("./GroupCallView", () => ({ GroupCallButton: (props: Record<string, unknown>) => {
  fixture.groupCall = props;
  return null;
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

let root: Root;
let container: HTMLDivElement;
const render = (props: Parameters<typeof Composer>[0]) => flushSync(() => root.render(createElement(Composer, props)));
const plus = () => container.querySelector<HTMLElement>("[data-composer-plus]")?.closest("button") ?? null;
const menu = () => document.body.querySelector<HTMLElement>("[data-composer-menu], [data-sidebar-popover-menu=\"anchored\"]");
const item = (key: string) => document.body.querySelector<HTMLButtonElement>(`[data-menu-key="${key}"]`);
const click = (element: Element | null) => {
  if (!element) throw new Error("nothing to click");
  flushSync(() => (element as HTMLElement).click());
};
/** The bot's own button: its bubble's fill and ink, with the darker hover and press steps. */
function expectBotButton(button: HTMLElement | null, color: Bot["color"]) {
  const tone = botButtonTone(color);
  expect(button?.className.split(" ")).toContain(BOT_BUTTON);
  expect(button?.style.getPropertyValue("--bot-button")).toBe(tone.fill);
  expect(button?.style.getPropertyValue("--bot-button-ink")).toBe(tone.ink);
  expect(button?.style.getPropertyValue("--bot-button-hover")).toBe(tone.hover);
  expect(button?.style.getPropertyValue("--bot-button-pressed")).toBe(tone.pressed);
}
const sendButton = () => container.querySelector<HTMLButtonElement>('button[aria-label="Send message"]');

function openPlus() {
  click(plus());
  expect(menu()).not.toBeNull();
}

beforeEach(() => {
  fixture.advanced = false;
  fixture.admin = true;
  fixture.agentsMcp = true;
  fixture.liveCall = null;
  fixture.config = undefined;
  fixture.instances = null;
  setCallMode("turns");
  fixture.call = null;
  fixture.groupCall = null;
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

describe("the Simple composer in a bot chat", () => {
  it("requires a request, sends the task id separately and restores the reference on failure", () => {
    const id = `bot:${bot.id}:${bot.threadId}`;
    const attachments = [{ kind: "routine" as const, id: "check" }];
    restoreComposerDraft(id, { text: "", attachments });
    render({ bot });
    expect(container.querySelector("[data-routine-reference]")?.textContent).toContain("Daily check");
    expect(sendButton()).toBeNull();
    flushSync(() => restoreComposerDraft(id, { text: "Move it to 9", attachments }));
    click(sendButton()!);
    const action = fixture.dispatch.mock.calls.find(([a]) => a.type === "send")![0];
    expect(action).toMatchObject({ text: "Move it to 9", routineRef: "check", botId: bot.id, threadId: bot.threadId });
    expect(container.querySelector("[data-routine-reference]")).toBeNull();
    flushSync(() => action.onError());
    click(container.querySelector<HTMLButtonElement>("[data-routine-reference] button")!);
    expect(container.querySelector("[data-routine-reference]")).toBeNull();
    click(sendButton()!);
    expect(fixture.dispatch.mock.calls.at(-1)![0].routineRef).toBeUndefined();
  });
  it("keeps image previews inside the composer and sends only the remaining image without a caption", () => {
    fixture.instances = [{ instanceId: ENGINE, driverKind: "claudeAgent", displayName: "Claude", snapshot: { state: "available" },
      capabilities: { images: true }, models: { default: "fake", options: [{ id: "fake", label: "Model" }] } }];
    const attachments = ["first.png", "second.png"].map(name => ({
      kind: "image" as const, id: name, name, path: "/" + name, mime: "image/png", size: 12000,
    }));
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "", attachments });
    render({ bot });
    const shell = container.querySelector('[data-tour="composer"]')!;
    const strip = shell.querySelector("[data-composer-images]")!;
    expect(strip?.querySelectorAll("img")).toHaveLength(2);
    expect(strip.textContent).toBe("");
    expect(shell.querySelector("textarea")?.placeholder).toBe("Enter a message or send now");
    click(strip.querySelector('button[aria-label="Remove image first.png"]'));
    expect(strip.querySelectorAll("img")).toHaveLength(1);
    expect(strip.querySelector("img")?.alt).toBe("second.png");
    click(sendButton());
    const sent = fixture.dispatch.mock.calls.map(([value]) => value).find(value => value.type === "send");
    expect(sent.text).toContain("second.png");
    expect(sent.text).not.toContain("first.png");
  });

  it("returns to the normal composer after removing the last image without losing the draft", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "Keep me", attachments: [
      { kind: "image", id: "photo", name: "photo.png", path: "/photo.png", mime: "image/png", size: 12 },
      { kind: "file", id: "file", name: "report.txt", path: "/fixture/report.txt", size: 40 },
    ] });
    render({ bot });
    click(container.querySelector('button[aria-label="Remove image photo.png"]'));
    expect(container.querySelector("[data-composer-images]")).toBeNull();
    expect(container.querySelector("[data-composer-row]")!.className).not.toContain("flex-wrap");
    expect(container.querySelector("textarea")?.value).toBe("Keep me");
    expect(container.textContent).toContain("report.txt");
  });

  it("keeps pasted text in the input shell and expands it without losing text or other attachments", () => {
    const text = Array.from({ length: 13 }, (_, index) => `Line ${index + 1}: preserve the full pasted content.`).join("\n");
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "Please read", attachments: [
      { kind: "paste", id: "paste", text, lines: 13, size: text.length },
      { kind: "file", id: "file", name: "report.txt", path: "/fixture/report.txt", size: 40 },
    ] });
    render({ bot });
    const shell = container.querySelector('[data-tour="composer"]')!;
    const card = container.querySelector("[data-pasted-text-attachment]");
    expect(shell.contains(card)).toBe(true);
    expect(card?.textContent).toContain("13 lines");
    expect(shell.textContent).not.toContain("report.txt");
    click(card!.querySelector('button[aria-label="Expand pasted text into input"]'));
    expect(container.querySelector("[data-pasted-text-attachment]")).toBeNull();
    expect(container.querySelector("textarea")?.value).toBe(`Please read\n\n${text}`);
    expect(container.textContent).toContain("report.txt");
  });

  it("removes one pasted attachment and sends the other's full body once", () => {
    const text = `${"Keep this full body. ".repeat(80)}END_OF_PASTED_BODY`;
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "Read the remaining text", attachments: [
      { kind: "paste", id: "remove", text: "Remove this body", lines: 1, size: 16 },
      { kind: "paste", id: "keep", text, lines: 1, size: text.length },
    ] });
    render({ bot });
    click(container.querySelector('[data-pasted-text-attachment] button[aria-label="Remove pasted text"]'));
    expect(container.querySelectorAll("[data-pasted-text-attachment]")).toHaveLength(1);
    click(sendButton());
    const action = fixture.dispatch.mock.calls.map(([value]) => value).find((value) => value.type === "send");
    expect(action.text).toContain(text);
    expect(action.text).not.toContain("Remove this body");
    expect(action.text.split("END_OF_PASTED_BODY")).toHaveLength(2);
  });

  it.each(IMAGE_INPUT_STATES.flatMap((support) => [{ support, group: false }, { support, group: true }]))("uses the selected Pi model's $support image declaration for an image draft (room: $group)", ({ support, group }) => {
    fixture.instances = [{ instanceId: ENGINE, driverKind: PI_AGENT_DRIVER, displayName: "Pi", snapshot: { state: "available" },
      capabilities: { images: true }, models: { default: "other", options: [{ id: "chosen", label: "Chosen" }, { id: "other", label: "Other" }] },
      modelConnection: { url: "https://model.example/v1", protocol: "openai-completions", hasKey: false, models: ["chosen", "other"],
        imageInput: { chosen: support, other: "supported" }, contextWindow: 128_000, maxTokens: 16_384 } }];
    const chosen = { ...bot, modelSelection: { instanceId: ENGINE, model: "chosen" } };
    const other = { ...peer, modelSelection: { instanceId: ENGINE, model: "other" } };
    const draftId = group ? `group:${room.id}:${room.threadId}` : `bot:${bot.id}:${bot.threadId}`;
    restoreComposerDraft(draftId, { text: "Read this image", attachments: [{ kind: "image", id: "picture", path: "/fixture.png", name: "fixture.png", mime: "image/png", size: 10 }] });
    render(group ? { group: room, members: [chosen, other] } : { bot: chosen });
    click(sendButton());
    if (support !== "unsupported") {
      expect(fixture.dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: group ? "sendGroup" : "send", text: expect.stringContaining("<attached-image ") }));
    } else {
      expect(fixture.dispatch).toHaveBeenCalledWith({ type: "error", message: "The selected responder does not support image attachments." });
      expect(fixture.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: group ? "sendGroup" : "send" }));
    }
  });

  it("is one pill: a round + with conversation actions, the field, and one round button in the bot's tone", () => {
    render({ bot });
    expect(plus()?.getAttribute("aria-label")).toBe("Add");
    const pill = container.querySelector('[data-tour="composer"]')!.className.split(" ");
    expect(pill).toEqual(expect.arrayContaining(["rounded-[22px]", "bg-composer", "p-2", "ring-[0.5px]", "hover:ring-ink/[0.22]", "focus-within:ring-ink/[0.22]",
      "[transition:border-radius_300ms,box-shadow_150ms]"]));
    expect(pill.filter((name) => name.startsWith("shadow"))).toEqual(["shadow-(--shadow-composer)"]);
    expect(pill).toContain("composer-shell");
    expect(container.querySelector("[data-composer-row]")!.className).not.toContain("flex-wrap");
    expect(container.querySelector("[data-composer-actions]")!.className.split(" ")).toContain("gap-2");
    expect(container.querySelector("[data-composer-plus]")!.className.split(" ")).toEqual(expect.arrayContaining(["size-7", "bg-ink/[0.06]", "inset-ring-[0.5px]", "inset-ring-ink/[0.08]", "text-ink-tertiary"]));
    expect(container.querySelector('button[aria-label="Attach a file"]')).toBeNull();
    expect(container.querySelector("[data-goal-chip]")).toBeNull();
    expect(container.querySelector("[data-approval-chip]")).toBeNull();
    const tone = userBubbleTone("purple");
    expect(fixture.call).toMatchObject({ bot: { id: "atlas" }, placement: "composer", fill: tone.background, ink: tone.ink });
    openPlus();
    expect([...menu()!.querySelectorAll("[data-menu-key]")].map((row) => row.getAttribute("data-menu-key"))).toEqual(["attach", "goal", "teach"]);
    expect([...menu()!.querySelectorAll("[data-menu-key]")].map((row) => row.textContent)).toEqual(["Attach files", "Work until done", "Teach a task"]);
    const row = menu()!.querySelector("[data-menu-key='attach']")!.className.split(" ");
    expect(row).toEqual(expect.arrayContaining(["h-8", "gap-2", "px-2", "rounded-md", "text-[14px]", "leading-5"]));
    expect(menu()!.className.split(" ")).toContain("popover-surface");
  });

  it("has no place picker, and only marks a conversation an Advanced choice put somewhere other than its bot", () => {
    const onVm = { ...bot, computer: "vm" as const };
    const chat = (surface?: "cloud" | "vm", surfaceAuto?: true) => ({ ...onVm, tasks: [{ threadId: bot.threadId, title: "Chat", createdAt: 1, surface, surfaceAuto }] });
    render({ bot: chat() });
    expect(container.querySelector('[data-testid="place-chip"]')).toBeNull();
    expect(container.querySelector('[data-testid="place-mark"]')).toBeNull();
    openPlus();
    expect([...menu()!.querySelectorAll("[data-menu-key]")].map((row) => row.getAttribute("data-menu-key"))).toEqual(["attach", "goal", "teach"]);
    expect(document.body.textContent).not.toContain("Works on");

    for (const [shown, marked] of [[chat("cloud"), true], [chat("vm"), false], [chat("cloud", true), false]] as const) {
      flushSync(() => root.unmount());
      root = createRoot(container);
      render({ bot: shown });
      const mark = container.querySelector<HTMLElement>('[data-testid="place-mark"]');
      expect(Boolean(mark), JSON.stringify(shown.tasks)).toBe(marked);
      expect(container.querySelector('[data-testid="place-chip"]')).toBeNull();
      if (!mark) continue;
      expect(mark.getAttribute("aria-label")).toBe("Where this conversation works: Cloud desktop");
      expect(mark.closest("button")).toBeNull();
      expect(mark.querySelector("button, [role=menu], [tabindex]")).toBeNull();
    }
    expect(fixture.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "updateTask" }));
  });

  it("starts a /learn draft from Teach a task, ahead of anything already typed", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "how I file expenses", attachments: [] });
    render({ bot });
    openPlus();
    click(item("teach"));
    expect(container.querySelector("textarea")!.value).toBe("/learn how I file expenses");
  });

  it("opens the file picker straight from the + when attaching is its only row", () => {
    fixture.config = { features: { skillAuthoring: false } };
    const picker = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    render({ group: { ...room, dm: true }, members: [bot, peer] });
    const attach = container.querySelector<HTMLButtonElement>('button[aria-label="Attach files"]')!;
    expect(attach.getAttribute("aria-haspopup")).toBeNull();
    click(attach);
    expect(picker).toHaveBeenCalledOnce();
    expect(menu()).toBeNull();
  });

  it("keeps the plain placeholder while the bot works and says what Send does in the bot's terms", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "and this", attachments: [] });
    render({ bot: { ...bot, busy: true } });
    expect(container.querySelector("textarea")!.getAttribute("placeholder")).toBe("Message Atlas");
    const send = container.querySelector<HTMLButtonElement>('button[aria-label="Sends when Atlas is done"]')!;
    expect(send.getAttribute("title")).toBe("Sends when Atlas is done");
  });

  it("rounds its corners in from 22 to 18 once the message takes a second line", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "one\ntwo", attachments: [] });
    render({ bot });
    const pill = container.querySelector('[data-tour="composer"]')!;
    expect(pill.hasAttribute("data-multiline")).toBe(true);
    expect(pill.className.split(" ")).toContain("rounded-[18px]");
  });

  it("sets the composer on plain canvas from its top edge down, with no fade above it", () => {
    render({ bot });
    const backdrop = container.querySelector("[data-composer-backdrop]")!.className.split(" ");
    expect(backdrop).toEqual(expect.arrayContaining(["bg-app", "top-0", "-bottom-4", "-left-4", "-right-4"]));
    expect(backdrop.some((name) => /gradient|blur|^from-|^to-|^opacity/.test(name))).toBe(false);
  });

  it("attaches through the same file picker as the paperclip", () => {
    const picker = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(() => {});
    render({ bot });
    openPlus();
    click(item("attach"));
    expect(picker).toHaveBeenCalledOnce();
    expect(plus()?.getAttribute("aria-expanded")).toBe("false");
  });

  it("turns its round button into Send while there is text, in the bot's colour", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "hello", attachments: [] });
    render({ bot });
    const send = sendButton()!;
    expect(send.className.split(" ")).toContain("size-7");
    expectBotButton(send, "purple");
    expect(send.className).not.toMatch(/\bbg-accent\b|brightness/);
    expect(fixture.call).toBeNull();
    render({ bot: { ...bot, color: "yellow" } });
    expectBotButton(sendButton(), "yellow");
  });

  it("keeps Call beside Stop while the bot works, including while typing", () => {
    const busy = { ...bot, busy: true };
    render({ bot: busy });
    const slot = container.querySelector<HTMLButtonElement>('[data-composer-stop="slot"]')!;
    expect(slot.getAttribute("aria-label")).toBe("Stop this turn");
    expectBotButton(slot, "purple");
    expect(fixture.call).toMatchObject({ bot: { id: "atlas" }, placement: "composer" });
    click(slot);
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "interrupt", botId: "atlas", threadId: "atlas-thread" });

    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "and also this", attachments: [] });
    fixture.call = null;
    render({ bot: busy });
    expect(container.querySelector('[data-composer-stop="beside"]')).not.toBeNull();
    expect(container.querySelector('[data-composer-stop="slot"]')).toBeNull();
    expect(fixture.call).toMatchObject({ bot: { id: "atlas" }, placement: "composer" });
  });

  it("keeps all approval controls out of the composer, including a saved conversation override", () => {
    for (const candidate of [bot, { ...bot, tasks: [{ threadId: bot.threadId, title: "Saved", createdAt: 1, approvalMode: "full" as const }] }]) {
      render({ bot: candidate });
      expect(container.querySelector("[data-approval-chip]")).toBeNull();
      openPlus();
      expect(item("approval")).toBeNull();
      expect(item("approval:full")).toBeNull();
      click(plus());
    }
    expect(fixture.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "updateTask" }));
  });

  it("shows Work until done as a chip with a × only while it is on, and turns it off from there", () => {
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "", attachments: [], channelMode: "goal" });
    render({ bot });
    const chip = container.querySelector<HTMLButtonElement>("[data-goal-chip]")!;
    expect(chip.textContent).toBe("Work until done");
    expect(chip.querySelector(".lucide-x")).not.toBeNull();
    expect(chip.getAttribute("aria-label")).toBe("Turn off Work until done");
    expect(chip.hasAttribute("aria-pressed")).toBe(false);
    expect(chip.className.split(" ")).toEqual(expect.arrayContaining(["h-7", "gap-1", "px-2.5", "text-[13px]"]));
    click(chip);
    expect(container.querySelector("[data-goal-chip]")).toBeNull();
  });
});

describe("the composer after Set me up", () => {
  it("asks for the job and shows a chip to stop it while the conversation waits, and neither once it does not", () => {
    render({ bot: { ...bot, tasks: [{ threadId: bot.threadId, title: "New thread", createdAt: 1, setupRequest: { at: 2 } }] } });
    expect(container.querySelector("textarea")!.getAttribute("placeholder")).toBe("Tell Atlas what you'd like help with");
    expect(container.querySelector("[data-setup-request]")?.textContent).toContain("Atlas is ready to be set up");
    expect(container.querySelector(`[aria-label="Stop setting up Atlas"]`)).not.toBeNull();
    render({ bot: { ...bot, tasks: [{ threadId: bot.threadId, title: "New thread", createdAt: 1 }] } });
    expect(container.querySelector("textarea")!.getAttribute("placeholder")).toBe("Message Atlas");
    expect(container.querySelector("[data-setup-request]")).toBeNull();
  });
});

describe("the Simple composer in a group chat", () => {
  it("offers Finish together in the + menu and keeps its chip in view while it is on", () => {
    render({ group: room, members: [bot, peer] });
    expect(container.querySelector("[data-goal-chip]")).toBeNull();
    expect(container.querySelector("textarea")!.getAttribute("placeholder")).toBe("Message Launch planning");
    expect(fixture.groupCall).toMatchObject({ group: { id: "room" }, placement: "composer", fill: "var(--color-accent)", ink: "var(--color-accent-ink)" });
    restoreComposerDraft(`group:${room.id}:${room.threadId}`, { text: "hello room", attachments: [] });
    render({ group: room, members: [bot, peer] });
    const send = sendButton()!;
    expect(send.className.split(" ")).not.toContain(BOT_BUTTON);
    expect(send.style.backgroundColor).toBe("var(--color-accent)");
    expect(send.style.color).toBe("var(--color-accent-ink)");
    restoreComposerDraft(`group:${room.id}:${room.threadId}`, { text: "", attachments: [] });
    render({ group: room, members: [bot, peer] });
    openPlus();
    expect([...menu()!.querySelectorAll("[data-menu-key]")].map((row) => row.getAttribute("data-menu-key"))).toEqual(["attach", "goal", "teach"]);
    click(item("goal"));
    const chip = container.querySelector("[data-goal-chip]");
    expect(chip?.getAttribute("aria-label")).toBe("Turn off Finish together");
    expect(container.querySelector("textarea")!.getAttribute("placeholder")).toContain("finish together");
    openPlus();
    expect(item("goal")!.querySelector(".lucide-check")).not.toBeNull();
    click(chip);
    expect(container.querySelector("[data-goal-chip]")).toBeNull();
  });

  it("keeps the room's @ hint only when the room answers to mentions", () => {
    render({ group: { ...room, defaultResponder: { kind: "mentions" } }, members: [bot, peer] });
    expect(container.querySelector("textarea")!.getAttribute("placeholder")).toBe("Message Launch planning (@ to bring a bot in)");
  });
});

describe("the Simple composer beside Advanced", () => {
  it("keeps Advanced's footer and its quiet + out of the pill, and the call button's own mode menu", () => {
    render({ bot });
    expect(container.querySelector("[data-composer-tools]")).toBeNull();
    expect(container.querySelector(".mention-editor")!.className.split(" ")).not.toContain("basis-full");
    expect(fixture.call?.modeMenu).toBe(true);
  });

  it("never stacks the field over its buttons, however long the message", () => {
    render({ bot });
    const field = container.querySelector("textarea")!;
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, "a".repeat(25) + "\nb");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelector(".mention-editor")!.className.split(" ")).not.toContain("basis-full");
    expect(container.querySelector("[data-composer-row]")!.className).not.toContain("flex-wrap");
  });
});

it.each([false, true])("keeps Call for a shared viewer without Stop permission (waiting for teammates: %s)", waiting => {
  fixture.admin = false;
  fixture.config = { team: true };
  const shared: Bot = { ...bot, tasks: [{ threadId: bot.threadId, title: "Shared", createdAt: 1, busy: !waiting, waitingForTeammates: waiting, askedBy: { id: "other-person", name: "Other person" } }] };
  restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, { text: "Follow-up from another viewer", attachments: [] });
  render({ bot: shared });
  expect(container.querySelector('[aria-label="Stop this turn"]')).toBeNull();
  expect(fixture.call).toMatchObject({ bot: { id: "atlas" }, placement: "composer" });
});
