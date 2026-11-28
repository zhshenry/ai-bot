// @vitest-environment happy-dom
// The Language row's menu lists what the app offers, and nothing else that ships: System, English and Simplified Chinese.
import { createElement, type ComponentType } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ config: null as null | { language?: string } }));
vi.mock("@/state/store-select", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store-select")>(),
  useStoreSelector: (selector: (value: { config: null | { language?: string } }) => unknown) => selector({ config: state.config }),
}));

let root: Root;
let LanguageRow: ComponentType<{ simple?: boolean }>;
let setLanguageChoice: (language: string) => void;
const container = document.createElement("div");
// Both Settings pages that show the row pass `simple`.
const draw = () => flushSync(() => root.render(createElement(LanguageRow, { simple: true })));
const menu = () => {
  const select = container.querySelector<HTMLSelectElement>("select[aria-label]");
  return {
    label: select?.getAttribute("aria-label"),
    value: select?.value,
    options: [...(select?.options ?? [])].map((option) => [option.value, option.textContent]),
  };
};

beforeEach(async () => {
  // Nothing picked and nothing saved, as on a first run.
  localStorage.clear();
  vi.resetModules();
  ({ LanguageRow } = await import("./AppSettingsRows"));
  ({ setLanguageChoice } = await import("@/lib/language-preference"));
  state.config = null;
  root = createRoot(container);
});
afterEach(() => {
  flushSync(() => root.unmount());
});

it("the language menu offers Follow system, English and Simplified Chinese", async () => {
  const { offeredLocaleChoices } = await import("@/locales");
  expect(offeredLocaleChoices.map(({ code }) => code)).toEqual(["en", "zh"]);
  draw();
  expect(menu()).toEqual({ label: "App language", value: "", options: [["", "Follow system"], ["en", "English"], ["zh", "简体中文"]] });
});

it("the menu shows the pick, else the server's language when the app offers it, else System", () => {
  draw();
  expect(menu().value).toBe("");
  state.config = { language: "fr" };
  draw();
  expect(menu().value, "a server language the app doesn't offer picks nothing").toBe("");
  state.config = { language: "en" };
  draw();
  expect(menu().value).toBe("en");
  setLanguageChoice("zh");
  draw();
  expect(menu().value, "the pick outranks the server's").toBe("zh");
});
