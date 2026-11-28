// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppState, ConfigStatus } from "@/state/store";
import { setLocale, t } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ config: {} as ConfigStatus, api: vi.fn(), dispatch: vi.fn(),
  playback: { status: "idle", botId: undefined, error: undefined } as { status: string; botId?: string; error?: string }, speak: vi.fn(), stop: vi.fn() }));
vi.mock("@/state/store", () => ({ api: fixture.api, useStore: () => ({ state: { config: fixture.config }, dispatch: fixture.dispatch }) }));
vi.mock("@/state/store-select", () => ({
  useStoreSelector: (select: (state: AppState) => unknown) => select({ config: fixture.config } as AppState), useStoreDispatch: () => fixture.dispatch,
}));
vi.mock("@/lib/tts", () => ({ speaker: { get state() { return fixture.playback; }, speak: fixture.speak, stop: fixture.stop } }));
vi.mock("@/lib/tts/useSpeech", () => ({ useSpeech: () => fixture.playback }));
const { SpeechServiceSettings } = await import("./SpeechServiceSettings");
const { openKeySettings, requestKeyFocus } = await import("../keys/key-focus");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let host: HTMLDivElement;
const render = () => act(async () => root.render(createElement(SpeechServiceSettings)));
const config = (provider: "minimax" | "siliconflow", ready = true) => ({ tts: { provider, configured: ready, ready, voice: "saved-voice", model: "saved-model" }, savedKeys: { minimaxTtsKey: { configured: ready }, siliconflowTtsKey: { configured: ready } } }) as ConfigStatus;
const form = () => host.querySelector<HTMLFormElement>('[data-service-form="speech"]')!;
const preview = () => host.querySelector<HTMLButtonElement>("[data-speech-preview]")!;
async function edit() { await act(async () => host.querySelector<HTMLButtonElement>('[data-service-edit="speech"]')!.click()); }
async function input(name: string, value: string) {
  const field = form().querySelector<HTMLInputElement>(`[name="${name}"]`)!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value); field.dispatchEvent(new Event("input", { bubbles: true })); });
}
const submit = () => act(async () => form().dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
const patches = () => fixture.api.mock.calls.filter(([, init]) => init?.method === "PUT").map(([, init]) => JSON.parse(init.body));

beforeEach(() => {
  setLocale("en"); fixture.api.mockReset(); fixture.dispatch.mockReset(); fixture.speak.mockReset(); fixture.stop.mockReset();
  fixture.playback = { status: "idle" }; fixture.config = config("minimax"); fixture.api.mockImplementation(async () => fixture.config);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => { root.unmount(); requestKeyFocus(); }); host.remove(); });

it.each(["minimax", "siliconflow"] as const)("offers native %s presets and saves its own key, model and voice atomically", async (provider) => {
  fixture.config = { tts: { provider: "none", ready: false } } as ConfigStatus;
  await render(); await edit();
  const supplier = form().querySelector("select")!;
  await act(async () => { supplier.value = provider; supplier.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(form().querySelector<HTMLInputElement>('[name="url"]')!.readOnly).toBe(true);
  expect(form().querySelectorAll("#speech-models option").length).toBeGreaterThan(0);
  expect(form().querySelectorAll("#speech-voices option").length).toBeGreaterThan(1);
  await input("key", "native-secret"); await input("model", "custom-speech-model"); await input("voice", "custom-voice"); await submit();
  expect(patches()).toEqual([{ tts: { provider, model: "custom-speech-model", voice: "custom-voice", [provider === "minimax" ? "minimaxKey" : "siliconflowKey"]: "native-secret" } }]);
});

it("preserves native keys on model-only edits and removes only the selected supplier's key", async () => {
  await render(); await edit(); await input("model", "speech-2.8-turbo"); await submit();
  expect(patches()).toEqual([{ tts: { provider: "minimax", voice: "saved-voice", model: "speech-2.8-turbo" } }]);
  await edit();
  await act(async () => form().querySelector<HTMLButtonElement>("[data-danger]")!.click());
  expect(patches()[1]).toEqual({ tts: { minimaxKey: "" } });
});

it("switches to a previously configured native supplier without asking for its key again", async () => {
  await render(); await edit();
  const supplier = form().querySelector("select")!;
  await act(async () => { supplier.value = "siliconflow"; supplier.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(form().querySelector('[data-danger]')).toBeNull();
  expect(form().textContent).toContain(t("piAgent.keepKey"));
  await submit();
  expect(patches()).toEqual([{ tts: { provider: "siliconflow", model: "FunAudioLLM/CosyVoice2-0.5B", voice: "alex" } }]);
});

it("routes supplier search links to the correct speech form and clears a different supplier's draft key", async () => {
  requestKeyFocus("siliconflowTts"); await render();
  expect(openKeySettings("minimaxTts")).toMatchObject({ section: "speechServices" });
  expect(form().querySelector<HTMLSelectElement>("select")!.value).toBe("siliconflow");
  await input("key", "siliconflow-draft");
  const supplier = form().querySelector("select")!;
  await act(async () => { supplier.value = "minimax"; supplier.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(form().querySelector<HTMLInputElement>('[name="key"]')!.value).toBe("");
});

it("previews the saved connection and offers stop while audio is preparing", async () => {
  let finish!: () => void;
  fixture.speak.mockImplementation(() => { fixture.playback = { status: "preparing", botId: "settings-speech-preview" }; return new Promise<void>((resolve) => { finish = resolve; }); });
  fixture.stop.mockImplementation(() => { fixture.playback = { status: "idle" }; finish(); });
  await render(); await edit(); await input("voice", "unsaved-voice");
  await act(async () => preview().click()); await render();
  expect(fixture.speak).toHaveBeenCalledExactlyOnceWith(t("voice.sample"), { botId: "settings-speech-preview" });
  expect(preview().textContent).toBe(t("aiServices.stopPreview"));
  await act(async () => preview().click());
  expect(fixture.stop).toHaveBeenCalledOnce(); expect(patches()).toEqual([]);
});

it("keeps errors visible and allows the sample to be retried", async () => {
  fixture.speak.mockImplementationOnce(async () => { fixture.playback = { status: "idle", error: "Check the model" }; });
  await render(); await act(async () => preview().click());
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Check the model");
  fixture.speak.mockImplementationOnce(async () => { fixture.playback = { status: "idle" }; });
  await act(async () => preview().click());
  expect(host.querySelector('[role="alert"]')).toBeNull(); expect(fixture.speak).toHaveBeenCalledTimes(2);
});

it("disables an unconfigured sample and stops its own audio when the selected model changes", async () => {
  fixture.config = config("minimax", false); await render(); expect(preview().disabled).toBe(true);
  fixture.config = config("minimax"); await render(); expect(preview().disabled).toBe(false);
  fixture.playback = { status: "speaking", botId: "settings-speech-preview" };
  fixture.config = { ...fixture.config, tts: { ...fixture.config.tts!, model: "different" } }; await render();
  expect(fixture.stop).toHaveBeenCalledOnce();
});
