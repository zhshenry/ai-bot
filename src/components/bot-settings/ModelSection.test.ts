import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

vi.mock("@/state/store-select", async (importOriginal) => (await import("@/testing/plain-store-select")).plainStoreSelect(await importOriginal()));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: { ...original.initialState, instances: [] }, dispatch: vi.fn() }) };
});
vi.mock("../ModelPicker", () => ({ ModelPicker: ({ label }: { label: ReactNode }) => label, EffortRow: () => null }));
const { ModelSection } = await import("./ModelSection");
const { BotEditorContext } = await import("./BotEditorContext");

describe("the bot's model in Bot settings", () => {
  const hint = "A new bot starts on this installation&#x27;s default model unless you pick another here.";
  const render = (draft: boolean) => renderToStaticMarkup(createElement(BotEditorContext.Provider, { value: { request: vi.fn() as never, draft } },
    createElement(ModelSection, { bot: { id: "bot-1", modelSelection: { instanceId: "pi-agent", model: "primary" } } as Bot })));

  it("says where a new bot's model comes from", () => {
    expect(render(false)).toContain(hint);
  });

  it("leaves the hint out while a bot is still being made", () => {
    expect(render(true)).not.toContain(hint);
  });
});
