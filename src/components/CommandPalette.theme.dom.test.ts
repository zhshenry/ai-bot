// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
vi.mock("@/lib/default-bot", async (original) => ({ ...await original<typeof import("@/lib/default-bot")>(), useViewerEmail: () => null }));

vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return {
    ...original,
    api: vi.fn(async () => ({ hits: [] })),
    useStore: () => ({ state: { ...original.initialState, bots: [bot], groups: [] }, dispatch: vi.fn() }),
  };
});

import { CommandPalette, openCommandPalette } from "./CommandPalette";

const bot: Bot = {
  id: "theme-bot", threadId: "theme-thread", name: "Juniper", title: "", description: "",
  color: "blue", notifications: false, unread: false, busy: false, messages: [], section: "",
  modelSelection: { instanceId: "claude", model: "fake" },
};

const values = new Map<string, string>();
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  values.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  });
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.skin;
});

function open(skin: string) {
  document.documentElement.dataset.skin = skin;
  flushSync(() => root.render(createElement(CommandPalette)));
  flushSync(() => openCommandPalette());
  return document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
}

function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  flushSync(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const command = () => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((button) => button.textContent === "Toggle light/dark");
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

it("does not offer the removed light/dark command and keeps the chosen theme", () => {
  values.set("aibot-skin", "midnight");
  open("midnight");
  expect(command()).toBeUndefined();
  expect(document.querySelector('[role="dialog"]')!.textContent).not.toContain("Commands");
  expect(document.documentElement.dataset.skin).toBe("midnight");
  expect(values.get("aibot-skin")).toBe("midnight");
});

it.each(["dark", "Toggle light/dark"])("does not expose a theme toggle when searching for %s", async (query) => {
  values.set("aibot-skin", "linen");
  const input = open("linen");
  type(input, query);
  expect(command()).toBeUndefined();
  flushSync(() => input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
  await settle();
  expect(document.documentElement.dataset.skin).toBe("linen");
  expect(values.get("aibot-skin")).toBe("linen");
});

it("keeps bot search available", () => {
  const input = open("midnight");
  type(input, "juniper");
  expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Juniper");
  expect(command()).toBeUndefined();
});
