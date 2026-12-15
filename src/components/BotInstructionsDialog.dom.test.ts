// @vitest-environment happy-dom
import { act, createElement, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
import { setLocale } from "@/lib/i18n";
import { BotInstructionsDialog } from "./BotInstructionsDialog";

vi.mock("./Avatar", () => ({ BotAvatar: () => null }));

function Picker() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault(); event.stopPropagation(); setOpen(false);
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [open]);
  return createElement("button", { "aria-haspopup": "dialog", "aria-expanded": open, onClick: () => setOpen(true) }, "Choose model");
}

it("lets a child picker own Escape even while its trigger keeps focus", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); setLocale("en");
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host), close = vi.fn();
  try {
    await act(async () => root.render(createElement(BotInstructionsDialog, { bot: { id: "watch", name: "Watch" } as Bot, title: "Model", onClose: close }, createElement(Picker))));
    const trigger = document.querySelector<HTMLButtonElement>('[aria-haspopup="dialog"]')!;
    trigger.focus();
    await act(async () => trigger.click());
    await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(close).not.toHaveBeenCalled();
    await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(close).toHaveBeenCalledOnce();
    expect(document.querySelector('[role="dialog"]')?.getAttribute("aria-label")).toBe("Model");
    expect(document.querySelector('button[aria-label="Close"]')).not.toBeNull();
  } finally {
    await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  }
});

it("prevents backdrop mousedown from undoing focus restoration", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); setLocale("en");
  function Editor() {
    const [open, setOpen] = useState(false);
    return createElement("div", null,
      createElement("button", { "data-folder-entry": true, onClick: () => setOpen(true) }, "Working folder"),
      open && createElement(BotInstructionsDialog, { bot: { id: "watch", name: "Watch" } as Bot, title: "Working folder", onClose: () => setOpen(false) }));
  }
  const host = document.createElement("div"); document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(createElement(Editor)));
    const entry = host.querySelector<HTMLButtonElement>("[data-folder-entry]")!;
    entry.focus();
    await act(async () => entry.click());
    const backdrop = document.querySelector('[role="dialog"]')!.parentElement!;
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    await act(async () => backdrop.dispatchEvent(down));
    expect(down.defaultPrevented).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(entry);
  } finally {
    await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  }
});
