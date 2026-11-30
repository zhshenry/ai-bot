// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SendKey } from "@/lib/send-key";
import { setLocale } from "@/lib/i18n";
import { SettingsLook } from "../../SettingsPrimitives";

const fixture = vi.hoisted(() => ({ sendKey: "enter" as SendKey }));
vi.mock("@/lib/send-key", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/send-key")>(),
  useSendKey: () => fixture.sendKey,
}));

import { ShortcutsPage } from "./ShortcutsPage";

let host: HTMLDivElement, root: Root;
const rows = () => host.querySelectorAll("[data-shortcut-id]");
const input = () => host.querySelector<HTMLInputElement>("input")!;
const keys = (id: string) => [...host.querySelectorAll(`[data-shortcut-id="${id}"] kbd`)].map(key => key.textContent);
const mount = () => act(async () => root.render(createElement(SettingsLook.Provider, { value: true }, createElement(ShortcutsPage))));
async function search(value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), value);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fixture.sendKey = "enter";
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

describe("Shortcuts Settings page", () => {
  it("renders the searchable catalog inside shared settings rows", async () => {
    await mount();
    expect(input().getAttribute("aria-label")).toBe("Search shortcuts");
    expect(host.querySelector("dialog")).toBeNull();
    expect(host.querySelectorAll("[data-settings-rows]").length).toBeGreaterThan(0);
    expect(rows().length).toBeGreaterThan(10);
    expect(host.textContent).not.toContain("Double-click");
  });

  it.each([
    ["enter", ["Enter"], ["Shift", "Enter"]],
    ["shift-enter", ["Shift", "Enter"], ["Enter"]],
    ["mod-enter", ["Ctrl", "Enter"], ["Enter"]],
  ] as const)("follows the configured send key %s", async (sendKey, send, newLine) => {
    fixture.sendKey = sendKey;
    await mount();
    expect(keys("send-message")).toEqual(send);
    expect(keys("new-line")).toEqual(newLine);
  });

  it("filters, announces no results and clears back to the full list", async () => {
    await mount();
    const total = rows().length;
    await search("Send message");
    expect(rows()).toHaveLength(1);
    expect(keys("send-message")).toEqual(["Enter"]);
    await search("no-matching-shortcut");
    expect(rows()).toHaveLength(0);
    expect(host.querySelector('[role="status"]')?.textContent).toContain("No shortcuts found");
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Clear search"]')!.click());
    expect(input().value).toBe("");
    expect(rows()).toHaveLength(total);
    expect(document.activeElement).toBe(input());
  });
});
