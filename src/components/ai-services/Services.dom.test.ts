// @vitest-environment happy-dom
import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppState, ConfigStatus } from "@/state/store";
import { setLocale, t } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ config: null as ConfigStatus | null, api: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/state/store", () => ({ api: fixture.api, useStore: () => ({ state: { config: fixture.config }, dispatch: fixture.dispatch }) }));
vi.mock("@/state/store-select", () => ({
  useStoreSelector: (select: (state: AppState) => unknown) => select({ config: fixture.config } as AppState),
  useStoreDispatch: () => fixture.dispatch,
}));
const { ImageGenerationSettings } = await import("../ImageGenerationSettings");
const { DecisionModelSettings } = await import("../DecisionModelSettings");
const { SpeechServiceSettings } = await import("./SpeechServiceSettings");
const { RealtimeServiceSettings } = await import("./RealtimeServiceSettings");
const { openKeySettings, requestKeyFocus } = await import("../keys/key-focus");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let container: HTMLElement;
const image = (extra: object = {}) => ({ primary: { provider: "openai", model: "gpt-image-2", configured: true }, openaiConfigured: true, ...extra });
async function mount(Component: ComponentType, config: object = {}) {
  fixture.config = config as ConfigStatus;
  fixture.api.mockImplementation(async () => fixture.config);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => { root!.render(createElement(Component)); });
}
async function edit(id: string) {
  await act(async () => container.querySelector<HTMLButtonElement>(`[data-service-edit="${id}"]`)!.click());
  return container.querySelector<HTMLFormElement>(`[data-service-form="${id}"]`)!;
}
async function type(form: HTMLElement, selector: string, value: string) {
  const input = form.querySelector<HTMLInputElement>(selector)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function choose(form: HTMLElement, value: string) {
  const select = form.querySelector("select")!;
  await act(async () => { select.value = value; select.dispatchEvent(new Event("change", { bubbles: true })); });
}
const submit = (form: HTMLElement) => act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
const patches = () => fixture.api.mock.calls.filter(([, init]) => init?.method === "PUT").map(([, init]) => JSON.parse(init.body));
beforeEach(() => { setLocale("en"); fixture.api.mockReset(); fixture.dispatch.mockReset(); });
afterEach(async () => { await act(async () => { root?.unmount(); requestKeyFocus(); }); root = null; container?.remove(); });

describe("functional service connections", () => {
  it("saves a dedicated SiliconFlow image connection with its native model", async () => {
    await mount(ImageGenerationSettings, { imageGen: image() });
    const form = await edit("images-primary"); await choose(form, "siliconflow"); await type(form, '[name="key"]', "sf-image-only"); await submit(form);
    expect(patches()).toEqual([{ imageGen: { primary: { provider: "siliconflow", model: "Qwen/Qwen-Image" }, siliconflowKey: "sf-image-only" } }]);
  });

  it("offers SiliconFlow editing models, explains their reference requirement and saves the chosen ID", async () => {
    await mount(ImageGenerationSettings, { imageGen: image() });
    const form = await edit("images-primary"); await choose(form, "siliconflow");
    const options = [...form.querySelectorAll("datalist option")].map((option) => option.getAttribute("value"));
    expect(options).toContain("Qwen/Qwen-Image-Edit-2509"); expect(options).toContain("Kwai-Kolors/Kolors");
    expect(form.textContent).toContain("requires a reference");
    await type(form, 'input[list]', "Qwen/Qwen-Image-Edit-2509"); await type(form, '[name="key"]', "sf-edit-only"); await submit(form);
    expect(patches()).toEqual([{ imageGen: { primary: { provider: "siliconflow", model: "Qwen/Qwen-Image-Edit-2509" }, siliconflowKey: "sf-edit-only" } }]);
  });

  it.each(["qwen", "doubao"] as const)("saves %s speech with its own key, model and voice", async (provider) => {
    await mount(SpeechServiceSettings, { tts: { provider: "none", ready: false } });
    const form = await edit("speech"); await choose(form, provider); await type(form, '[name="key"]', "native-key"); await type(form, '[name="model"]', "native-model"); await type(form, '[name="voice"]', "native-voice"); await submit(form);
    expect(patches()).toEqual([{ tts: { provider, model: "native-model", voice: "native-voice", [provider === "qwen" ? "qwenKey" : "doubaoKey"]: "native-key", ...(provider === "qwen" ? { qwenUrl: "https://dashscope.aliyuncs.com/api/v1" } : {}) } }]);
  });

  it("requires both Tencent credentials and keeps SecretId masked in the editor", async () => {
    await mount(SpeechServiceSettings, { tts: { provider: "none", ready: false } });
    const form = await edit("speech"); await choose(form, "tencent"); await type(form, '[name="key"]', "secret-key"); await submit(form);
    expect(patches()).toEqual([]); expect(form.querySelector('[name="account"]')?.getAttribute("aria-invalid")).toBe("true");
    expect(form.querySelector('[name="account"]')?.getAttribute("type")).toBe("password");
    await type(form, '[name="account"]', "secret-id"); await submit(form);
    expect(patches()).toEqual([{ tts: { provider: "tencent", model: "1", voice: "101001", tencentSecretId: "secret-id", tencentSecretKey: "secret-key" } }]);
  });

  it("preserves and independently removes the saved Tencent credential pair", async () => {
    await mount(SpeechServiceSettings, { tts: { provider: "tencent", ready: true, model: "1", voice: "101001" }, savedKeys: { tencentTtsSecretId: { configured: true }, tencentTtsSecretKey: { configured: true } } });
    const form = await edit("speech"); await submit(form);
    expect(patches()).toEqual([{ tts: { provider: "tencent", model: "1", voice: "101001" } }]);
    const again = await edit("speech"); await act(async () => again.querySelector<HTMLButtonElement>("[data-danger]")!.click());
    expect(patches()[1]).toEqual({ tts: { tencentSecretId: "", tencentSecretKey: "" } });
  });

  it("saves the Qwen realtime workspace, voice and dedicated key together", async () => {
    await mount(RealtimeServiceSettings, { live: { provider: "openai", configured: false } });
    const form = await edit("realtime"); await choose(form, "qwen");
    await type(form, '[name="url"]', "wss://workspace.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime"); await type(form, '[name="key"]', "realtime-only"); await type(form, '[name="model"]', "qwen3.8-omni-flash-realtime"); await submit(form);
    expect(patches()).toEqual([{ live: { provider: "qwen", qwenUrl: "wss://workspace.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime", qwenKey: "realtime-only", domesticVoice: "Tina", model: "qwen3.8-omni-flash-realtime" } }]);
  });

  it("requires the Doubao App ID and clears key reuse when it changes", async () => {
    await mount(RealtimeServiceSettings, { live: { provider: "doubao", configured: true, model: "1.2.1.1", doubaoAppId: "app-one", domesticVoice: "zh_female_vv_jupiter_bigtts", keySource: "doubao" }, savedKeys: { doubaoLiveKey: { configured: true } } });
    const form = await edit("realtime"); await type(form, '[name="account"]', "app-two"); await submit(form); expect(patches()).toEqual([]);
    await type(form, '[name="key"]', "new-app-token"); await submit(form);
    expect(patches()).toEqual([{ live: { provider: "doubao", model: "1.2.1.1", doubaoAppId: "app-two", doubaoKey: "new-app-token", domesticVoice: "zh_female_vv_jupiter_bigtts" } }]);
  });

  it.each([["qwenTts", "speechServices", "speech", "qwen", SpeechServiceSettings], ["doubaoLive", "realtimeServices", "realtime", "doubao", RealtimeServiceSettings], ["imageSiliconflow", "imageGeneration", "images-primary", "siliconflow", ImageGenerationSettings]] as const)("opens the %s credential at its functional owner", async (id, section, formId, provider, component) => {
    expect(openKeySettings(id)).toMatchObject({ section }); await mount(component);
    const form = container.querySelector<HTMLFormElement>(`[data-service-form="${formId}"]`)!;
    expect(form.querySelector<HTMLSelectElement>("select")!.value).toBe(provider);
  });

  it.each(["seedream", "bailian"] as const)("saves a native %s image supplier with its address, key and model", async (provider) => {
    await mount(ImageGenerationSettings, { imageGen: image() });
    const form = await edit("images-primary"); await choose(form, provider);
    expect(form.querySelector<HTMLInputElement>('[name="url"]')!.readOnly).toBe(false);
    expect(form.querySelectorAll('datalist option').length).toBeGreaterThan(0);
    await type(form, '[name="url"]', "https://workspace.example.test/api/v1");
    await type(form, '[name="key"]', "native-image-secret"); await type(form, '[name="model"]', "custom-native-model"); await submit(form);
    expect(patches()).toEqual([{ imageGen: { primary: { provider, model: "custom-native-model" }, [provider === "seedream" ? "seedreamUrl" : "bailianUrl"]: "https://workspace.example.test/api/v1", [provider === "seedream" ? "seedreamKey" : "bailianKey"]: "native-image-secret" } }]);
  });

  it("preserves a native image key on model edits and requires a key again after an address change", async () => {
    await mount(ImageGenerationSettings, { imageGen: image({ primary: { provider: "bailian", model: "qwen-image-2.0", configured: true }, bailianConfigured: true, bailianUrl: "https://dashscope.aliyuncs.com/api/v1" }) });
    let form = await edit("images-primary"); await type(form, '[name="model"]', "qwen-image-2.0-pro"); await submit(form);
    expect(patches()[0]).toEqual({ imageGen: { primary: { provider: "bailian", model: "qwen-image-2.0-pro" }, bailianUrl: "https://dashscope.aliyuncs.com/api/v1" } });
    form = await edit("images-primary"); await type(form, '[name="url"]', "https://workspace.ap-southeast-1.maas.aliyuncs.com/api/v1"); await submit(form);
    expect(patches()).toHaveLength(1); expect(form.querySelector('[name="key"]')?.getAttribute("aria-invalid")).toBe("true");
    await type(form, '[name="key"]', "regional-key"); await submit(form);
    expect(patches()[1].imageGen.bailianKey).toBe("regional-key");
  });

  it("reuses the saved native supplier key when switching and reports configuration-only checks honestly", async () => {
    await mount(ImageGenerationSettings, { imageGen: image({ bailianConfigured: true, bailianUrl: "https://dashscope.aliyuncs.com/api/v1" }) });
    const form = await edit("images-primary"); await choose(form, "bailian"); await submit(form);
    expect(patches()[0]).toEqual({ imageGen: { primary: { provider: "bailian", model: "qwen-image-2.0-pro" }, bailianUrl: "https://dashscope.aliyuncs.com/api/v1" } });
    fixture.config = { imageGen: image({ primary: { provider: "bailian", model: "qwen-image-2.0-pro", configured: true }, bailianConfigured: true }) } as ConfigStatus;
    fixture.api.mockResolvedValueOnce({ ok: true, check: "configuration" });
    await act(async () => root!.render(createElement(ImageGenerationSettings)));
    await act(async () => [...container.querySelectorAll('button')].find((button) => button.textContent === t("keys.test"))!.click());
    expect(container.textContent).toContain(t("imageGen.test.configurationOnly"));
  });

  it("opens the selected native service from its credential link and removes only its image key", async () => {
    requestKeyFocus("imageBailian");
    await mount(ImageGenerationSettings, { imageGen: image({ primary: { provider: "bailian", model: "qwen-image-2.0-pro", configured: true }, bailianConfigured: true }) });
    const form = container.querySelector<HTMLFormElement>('[data-service-form="images-primary"]')!;
    expect(form.querySelector<HTMLSelectElement>('select')!.value).toBe("bailian");
    await act(async () => form.querySelector<HTMLButtonElement>('[data-danger]')!.click());
    expect(patches()).toEqual([{ imageGen: { bailianKey: "" } }]);
    expect(openKeySettings("imageSeedream")).toMatchObject({ section: "imageGeneration" });
  });

  it("keeps image credentials with each service and saves URL, key and model together", async () => {
    await mount(ImageGenerationSettings, { imageGen: image() });
    expect(container.querySelectorAll('input[type="password"]')).toHaveLength(0);
    const form = await edit("images-primary");
    await choose(form, "custom");
    await type(form, 'input[type="url"]', "https://images.example/v1");
    await type(form, 'input[type="password"]', "image-secret");
    await type(form, "input[list]", "seedream-custom");
    expect(patches()).toEqual([]);
    await submit(form);
    expect(patches()).toEqual([{ imageGen: { primary: { provider: "custom", model: "seedream-custom" }, customUrl: "https://images.example/v1", customModel: "seedream-custom", customApiKey: "image-secret" } }]);
    expect(container.querySelector("form")).toBeNull();
  });

  it("preserves a saved key when only the model changes, without putting it in the DOM", async () => {
    await mount(ImageGenerationSettings, { imageGen: image() });
    const form = await edit("images-primary");
    expect(form.querySelector<HTMLInputElement>('input[type="password"]')!.value).toBe("");
    await type(form, "input[list]", "gpt-image-new"); await submit(form);
    expect(patches()).toEqual([{ imageGen: { primary: { provider: "openai", model: "gpt-image-new" } } }]);
  });

  it("clears an unsaved key when changing the selected service", async () => {
    await mount(ImageGenerationSettings, { imageGen: image({ fallback: { provider: "xai", model: "grok-image", configured: true } }) });
    const form = await edit("images-primary");
    await type(form, 'input[type="password"]', "old-draft"); await choose(form, "xai");
    expect(form.querySelector<HTMLInputElement>('input[type="password"]')!.value).toBe("");
    await submit(form); expect(patches()).toEqual([]);
    await type(form, 'input[type="password"]', "xai-new"); await submit(form);
    expect(patches()[0]).toMatchObject({ imageGen: { primary: { provider: "xai" } }, xai: { key: "xai-new" } });
    expect(patches()[0].imageGen).not.toHaveProperty("fallback");
  });

  it("hides legacy backups and can disable the selected service without hidden fields", async () => {
    await mount(ImageGenerationSettings, { imageGen: image({ fallback: { provider: "gemini", model: "image", configured: true } }) });
    expect(container.querySelector('[data-service-edit="images-fallback"]')).toBeNull();
    const form = await edit("images-primary"); await choose(form, "none"); await submit(form);
    expect(patches()).toEqual([{ imageGen: { primary: { provider: "none", model: "" } } }]);
  });

  it("keeps live OpenRouter model suggestions and tests the saved connection", async () => {
    await mount(ImageGenerationSettings, { imageGen: image({ primary: { provider: "openrouter", model: "acme/painter", configured: true }, openrouterConfigured: true }) });
    fixture.api.mockImplementation(async (path: string) => path === "/api/images/openrouter-models" ? { source: "openrouter", models: [{ id: "acme/painter", name: "Painter" }] } : { ok: false, reason: "model_missing", model: "acme/painter" });
    await act(async () => { root!.render(createElement(ImageGenerationSettings, { key: "catalog" })); });
    const form = await edit("images-primary"); expect(form.querySelector('datalist option[value="acme/painter"]')).not.toBeNull();
    await act(async () => [...form.querySelectorAll("button")].find((button) => button.textContent === "Cancel")!.click());
    const test = [...container.querySelectorAll("button")].find((button) => button.textContent === "Test")!;
    await act(async () => test.click());
    expect(container.textContent).toContain("OpenRouter has no model acme/painter"); expect(patches()).toEqual([]);
  });

  it("retains edits after a failed save, supports retry, and discards Escape edits", async () => {
    await mount(ImageGenerationSettings, { imageGen: image() });
    const form = await edit("images-primary"); await type(form, "input[list]", "draft-image");
    fixture.api.mockRejectedValueOnce(new Error("save unavailable")); await submit(form);
    expect(form.textContent).toContain("save unavailable"); expect(form.querySelector<HTMLInputElement>("input[list]")!.value).toBe("draft-image");
    await submit(form); expect(container.querySelector("form")).toBeNull();
    const again = await edit("images-primary"); await type(again, 'input[type="password"]', "discard-me");
    await act(async () => again.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(container.querySelector("form")).toBeNull(); expect(patches()).toHaveLength(2);
  });

  it("keeps the image count control and shows option save failures", async () => {
    await mount(ImageGenerationSettings, { imageGen: image({ primary: { provider: "openai", model: "gpt-image-2.6-flare", configured: true } }) });
    const select = container.querySelector<HTMLSelectElement>(`select[aria-label="${t("imageGen.maxPerTurn.label")}"]`)!;
    expect(select).not.toBeNull(); fixture.api.mockRejectedValueOnce(new Error("try later"));
    await act(async () => { select.value = "2"; select.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(patches()).toEqual([{ imageGen: { maxPerTurn: 2 } }]); expect(container.textContent).toContain("try later");
  });

  it("saves an authenticated compatible speech service with its voice", async () => {
    await mount(SpeechServiceSettings, { tts: { provider: "none" } });
    const form = await edit("speech"); await choose(form, "chatterbox");
    await type(form, 'input[type="url"]', "https://api.siliconflow.cn/v1");
    await type(form, 'input[type="password"]', "speech-secret"); await type(form, "input[list]", "FunAudioLLM/CosyVoice2-0.5B");
    const voice = [...form.querySelectorAll("label")].find((label) => label.firstElementChild?.textContent === "Voice ID")!.querySelector("input")!;
    await type(form, `input:not([type]):not([list])`, "FunAudioLLM/CosyVoice2-0.5B:alex");
    expect(voice.value).toContain(":alex"); await submit(form);
    expect(patches()).toEqual([{ tts: { provider: "chatterbox", baseUrl: "https://api.siliconflow.cn/v1", customKey: "speech-secret", model: "FunAudioLLM/CosyVoice2-0.5B", voice: "FunAudioLLM/CosyVoice2-0.5B:alex" } }]);
  });

  it("forgets a compatible speech key when its API address changes", async () => {
    await mount(SpeechServiceSettings, { tts: { provider: "chatterbox", baseUrl: "https://old.example/v1", model: "voice", voice: "alex", configured: true }, savedKeys: { customTtsKey: { configured: true } } });
    const form = await edit("speech"); await type(form, 'input[type="url"]', "https://new.example/v1"); await submit(form);
    expect(patches()[0].tts.customKey).toBe("");
  });

  it("saves a custom realtime connection atomically without a native-model restriction", async () => {
    await mount(RealtimeServiceSettings, { live: { provider: "openai", configured: false } });
    const form = await edit("realtime"); await choose(form, "custom");
    await type(form, 'input[type="url"]', "https://realtime.example/v1"); await type(form, 'input[type="password"]', "call-secret"); await type(form, "input[list]", "vendor/realtime"); await submit(form);
    expect(patches()).toEqual([{ live: { provider: "custom", customEndpoint: "https://realtime.example/v1", customModel: "vendor/realtime", key: "call-secret" } }]);
  });

  it("offers only Jev in its independent decision block and requires a new key for a new URL", async () => {
    await mount(DecisionModelSettings, { decider: { provider: "jev", configured: true, enabled: true, jobs: { roomRouting: true } } });
    const form = await edit("jev"); expect([...form.querySelectorAll("select option")].map((option) => option.textContent)).toEqual(["TypeSafe Jev"]);
    expect(container.textContent).not.toContain("Cloudflare"); await type(form, 'input[type="url"]', "https://jev.example");
    await submit(form); expect(patches()).toEqual([]);
    await type(form, 'input[type="password"]', "jev-secret"); await type(form, "input[list]", "jev-pinned"); await submit(form);
    expect(patches()).toEqual([{ decider: { provider: "jev", baseUrl: "https://jev.example", key: "jev-secret", model: "jev-pinned" } }]);
  });

  it("routes legacy links to their functional owners and opens the requested connection", async () => {
    expect(openKeySettings("vps")).toMatchObject({ section: "computer" });
    expect(openKeySettings("onePassword")).toMatchObject({ section: "logins" });
    expect(openKeySettings("liveKey")).toMatchObject({ section: "realtimeServices" });
    expect(openKeySettings("geminiTts")).toMatchObject({ section: "speechServices" });
    expect(openKeySettings("workersAi")).toMatchObject({ section: "decisionModel" });
    requestKeyFocus("imageOpenai"); await mount(ImageGenerationSettings, { imageGen: image() });
    expect(container.querySelector('[data-service-form="images-primary"]')).not.toBeNull();
  });

  it("associates invalid fields with their error and focuses the first error", async () => {
    await mount(ImageGenerationSettings, { imageGen: image() });
    const form = await edit("images-primary"); await choose(form, "custom");
    await type(form, 'input[type="url"]', "not-an-address"); await submit(form);
    const input = form.querySelector<HTMLInputElement>('[name="url"]')!;
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(document.getElementById(input.getAttribute("aria-describedby")!)?.getAttribute("role")).toBe("alert");
    await vi.waitFor(() => expect(document.activeElement).toBe(input)); expect(patches()).toEqual([]);
  });

  it("prevents a second save while the first save is pending", async () => {
    await mount(ImageGenerationSettings, { imageGen: image() });
    let finish!: (value: unknown) => void;
    fixture.api.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const form = await edit("images-primary"); await submit(form); await submit(form);
    expect(patches()).toHaveLength(1); expect(form.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    await act(async () => finish(fixture.config)); expect(container.querySelector("form")).toBeNull();
  });

  it("removes the displayed saved credential without changing its model", async () => {
    await mount(ImageGenerationSettings, { imageGen: image() });
    const form = await edit("images-primary");
    await act(async () => [...form.querySelectorAll("button")].find((button) => button.textContent === "Remove the saved key")!.click());
    expect(patches()).toEqual([{ imageGen: { key: "" } }]); expect(container.querySelector("form")).toBeNull();
  });

  it("routes a legacy backup key link to the single connection editor without changing the saved service", async () => {
    requestKeyFocus("imageGemini");
    await mount(ImageGenerationSettings, { imageGen: image({ fallback: { provider: "gemini", model: "gemini-image", configured: true } }) });
    expect(container.querySelector('[data-service-form="images-fallback"]')).toBeNull();
    expect(container.querySelector<HTMLSelectElement>('[data-service-form="images-primary"] select')!.value).toBe("gemini");
    expect(patches()).toEqual([]);
  });

  it("opens the requested speech supplier even when speech is currently off", async () => {
    requestKeyFocus("geminiTts"); await mount(SpeechServiceSettings, { tts: { provider: "none" } });
    expect(container.querySelector<HTMLSelectElement>('[data-service-form="speech"] select')!.value).toBe("gemini");
    expect(container.querySelector('[data-service-form="speech"] input[type="password"]')).not.toBeNull();
  });
});
