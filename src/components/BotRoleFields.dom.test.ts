// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ api: vi.fn(), flush: vi.fn(), dispatch: vi.fn(), patch: vi.fn() }));
vi.mock("@/state/store", () => ({ api: fixture.api, useStore: () => ({ dispatch: fixture.dispatch, flushBotPatches: fixture.flush }) }));
vi.mock("@/state/store-ref", () => ({ useStoreRef: () => ({ state: () => ({ bots: [] }) }) }));
vi.mock("./Avatar", () => ({ BotAvatar: () => null }));
vi.mock("./BotProfileAvatarCard", () => ({ BotProfileAvatarCard: () => null }));
vi.mock("./bot-settings/PackageProvenance", () => ({ PackageProvenance: () => null }));
vi.mock("./bot-settings/ProposalStatus", () => ({ ProposalStatus: () => null }));

import { SoulField } from "./SoulField";
import { IdentitySection } from "./bot-settings/IdentitySection";
import { BotEditorContext } from "./bot-settings/BotEditorContext";

const bot = {
  id: "minutes", name: "Minutes", title: "Meeting notes", description: "PUBLIC-DISPLAY-BIO", soul: "ROLE-INSTRUCTIONS: record decisions and action owners.",
  color: "blue", notifications: true, unread: false, messages: [], modelSelection: { instanceId: "pi-agent", model: "fixture-model" },
} as unknown as Bot;
let host: HTMLDivElement, root: Root;
const previewButton = () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.includes("View role instructions"))!;
const renderRole = async (creationDraft: boolean) => {
  await act(async () => root.render(createElement(BotEditorContext.Provider, { value: { request: fixture.api, draft: creationDraft } },
    createElement(SoulField, { bot, onPatch: fixture.patch }))));
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  fixture.flush.mockResolvedValue(null);
  fixture.api.mockResolvedValue({ soul: bot.soul, revision: "r1", bytes: 55, limit: 24000, file: "SOUL.md", drift: false });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("keeps the public bio editor separate from the role preview", async () => {
  await act(async () => root.render(createElement(IdentitySection, { bot, patch: fixture.patch, activeState: "idle", mascotMotion: null, parts: ["blurb"] })));
  expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="Public display description"]')?.value).toBe(bot.description);
  expect(previewButton()).toBeUndefined();
  expect(host.querySelector('[role="dialog"]')).toBeNull();
  expect(fixture.patch).not.toHaveBeenCalled();
});

it.each([false, true])("opens the role preview from its own editor, with creation draft %s", async creationDraft => {
  await renderRole(creationDraft);
  const reads = fixture.api.mock.calls.length;
  await act(async () => previewButton().click());
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain(bot.soul);
  expect(dialog.textContent).not.toContain(bot.description);
  expect(host.contains(dialog)).toBe(creationDraft);
  expect(fixture.api).toHaveBeenCalledTimes(reads);
  expect(fixture.patch).not.toHaveBeenCalled();
});

it("closes only the preview on Escape and returns focus without losing the role draft", async () => {
  const parentEscape = vi.fn();
  window.addEventListener("keydown", parentEscape);
  try {
    await renderRole(true);
    const trigger = previewButton();
    trigger.focus();
    await act(async () => trigger.click());
    await act(async () => document.querySelector('[role="dialog"]')!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(parentEscape).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);
    expect(host.querySelector("textarea")?.value).toBe(bot.soul);
    expect(fixture.patch).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("keydown", parentEscape);
  }
});
