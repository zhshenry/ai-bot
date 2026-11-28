// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "@/lib/i18n";
import type { Message } from "@/state/store";


const f = vi.hoisted(() => ({ here: true, state: null as object | null, act: null as unknown }));
vi.mock("@/lib/companion-bridge", () => ({ pageIsThisComputer: () => f.here }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: { config: {} }, dispatch: () => {} }), api: async () => ({}) }));
const { RichMessageRow, richRowKind } = await import("./RichMessageRow");

const TEXT = "Your other computers: this is turned on in MausBot on the computer itself, in Settings → Devices, with the switch on the Private network row.";
const message = { id: "m1", role: "bot", kind: "text", text: TEXT, settingsCard: { id: "other-computers" } } as unknown as Message;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLocale("en");
  f.here = true;
  f.act = vi.fn(async () => null);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

async function show(row: Message = message) {
  flushSync(() => root.render(createElement(RichMessageRow, { botId: "kiwi", botName: "Kiwi", threadId: "t-kiwi", message: row })));
  await vi.waitFor(() => expect(host.querySelector("[data-settings-card] [data-route-row], [data-settings-card-elsewhere], p")).not.toBeNull());
  return host;
}
const rowOf = (within: ParentNode) => within.querySelector('[data-settings-block="computers"]');

describe("a settings card in chat", () => {
  it("is drawn as a card row, not as the bot's text", () => {
    expect(richRowKind(message)).toBe("widget");
  });

  it("on a Cloud's page, a browser or another computer's window, says where it is set and draws no switch", async () => {
    f.here = false;
    const chat = await show();
    expect(chat.querySelector("[data-settings-card-elsewhere]")!.textContent).toBe("Device pairing is in development. Open AI Bot on the computer itself, then Settings → Devices.");
    expect(chat.querySelector('[role="switch"]')).toBeNull();
    expect(chat.querySelector("button")).toBeNull();
    expect(rowOf(chat)).toBeNull();
  });

  it("falls back to the row's own words for a card this version does not know", async () => {
    const chat = await show({ ...message, settingsCard: { id: "phone-pairing" } } as unknown as Message);
    expect(chat.textContent).toBe(TEXT);
    expect(chat.querySelector('[role="switch"]')).toBeNull();
  });
});

it("keeps the other-computers card as pending without switches", async () => {
  await show(message);
  expect(host.querySelector("[data-pairing-pending]")?.textContent).toContain("In development");
  expect(host.querySelector("[role=switch]")).toBeNull();
});
