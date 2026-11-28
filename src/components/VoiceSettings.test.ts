// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({
  api: vi.fn(),
  config: { tts: { configured: true, provider: "none", voice: "" } } as Record<string, unknown>,
}));
vi.mock("@/state/store", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/state/store")>(),
  api: fixture.api,
  useStore: () => ({ state: { config: fixture.config }, dispatch: vi.fn() }),
}));

const { VoiceSettings } = await import("./VoiceSettings");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const bot = (id: string): Bot => ({
  id, threadId: "t", name: id, title: "", description: "", color: "green",
  notifications: true, unread: false, messages: [], modelSelection: { instanceId: "codex", model: "m" },
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  fixture.config = { tts: { configured: true, provider: "none", voice: "" } };
  document.documentElement.dataset.reducedMotion = "true";
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  fixture.api.mockReset();
});

const render = (forBot: Bot, onPatch: (patch: Record<string, unknown>) => void) =>
  act(async () => root.render(createElement(VoiceSettings, { bot: forBot, onPatch })));

describe("OpenAI voice settings", () => {
  const openaiRadio = () => [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((radio) => radio.textContent === "OpenAI")!;
  it("selects marin only after the person chooses OpenAI, without enabling readout", async () => {
    fixture.api.mockResolvedValue({ tts: { provider: "openai", configured: true }, voices: [] });
    const onPatch = vi.fn();
    await render({ ...bot("pepper"), voice: "other-provider-voice" }, onPatch);
    expect(onPatch).not.toHaveBeenCalled();
    await act(async () => openaiRadio().click());
    expect(fixture.api).toHaveBeenCalledWith("/api/config", { method: "PUT", body: JSON.stringify({ tts: { provider: "openai" } }) });
    expect(onPatch).toHaveBeenCalledExactlyOnceWith({ voice: "marin" });
  });
  it("preserves an already selected OpenAI voice", async () => {
    fixture.api.mockResolvedValue({ voices: [] });
    const onPatch = vi.fn();
    await render({ ...bot("pepper"), voice: "cedar" }, onPatch);
    await act(async () => openaiRadio().click());
    expect(onPatch).not.toHaveBeenCalled();
  });
  it("does not assign a voice to another bot if it changes while saving the provider", async () => {
    let resolve!: (v: unknown) => void;
    fixture.api.mockImplementation((path) => path === "/api/config" ? new Promise((done) => { resolve = done; }) : Promise.resolve({ voices: [] }));
    const onPatch = vi.fn();
    await render(bot("pepper"), onPatch);
    await act(async () => openaiRadio().click());
    await render(bot("salt"), onPatch);
    await act(async () => resolve({ tts: { provider: "openai" } }));
    expect(onPatch).not.toHaveBeenCalled();
  });
  it("links a missing key to the existing API key settings and discloses billing and AI voices", async () => {
    fixture.config = { tts: { provider: "openai", configured: false } };
    fixture.api.mockResolvedValue({ voices: [] });
    await render(bot("pepper"), vi.fn());
    expect(host.textContent).toContain("AI-generated");
    expect(host.textContent).toContain("billed by OpenAI");
    expect(host.textContent).toContain("Live call settings are separate");
    expect(host.textContent).toContain("Add an OpenAI API key");
    expect(host.querySelector('input[type="password"]')).toBeNull();
    expect(fixture.api).not.toHaveBeenCalled();
  });
});

describe("DeepSeek voice settings", () => {
  const deepseekRadio = () => [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((radio) => radio.textContent === "DeepSeek")!;
  const STELLA_TIDE = { voices: [{ id: "stella", label: "Stella (female)" }, { id: "tide", label: "Tide (male)" }] };

  it("chooses Stella for a bot whose voice belongs to another service", async () => {
    fixture.api.mockResolvedValue({ tts: { provider: "deepseek", configured: true }, voices: [] });
    const onPatch = vi.fn();
    await render({ ...bot("pepper"), voice: "other-provider-voice" }, onPatch);
    await act(async () => deepseekRadio().click());
    expect(fixture.api).toHaveBeenCalledWith("/api/config", { method: "PUT", body: JSON.stringify({ tts: { provider: "deepseek" } }) });
    expect(onPatch).toHaveBeenCalledExactlyOnceWith({ voice: "stella" });
  });

  it("keeps a saved Tide choice", async () => {
    fixture.api.mockResolvedValue({ voices: [] });
    const onPatch = vi.fn();
    await render({ ...bot("pepper"), voice: "tide" }, onPatch);
    await act(async () => deepseekRadio().click());
    expect(onPatch).not.toHaveBeenCalled();
  });

  it("offers Stella and Tide and saves the pick", async () => {
    fixture.config = { tts: { provider: "deepseek", configured: true, ready: true, voice: "stella" } };
    fixture.api.mockResolvedValue(STELLA_TIDE);
    const onPatch = vi.fn();
    await render({ ...bot("pepper"), voice: "stella" }, onPatch);
    const picker = host.querySelector<HTMLSelectElement>("select[data-voice-picker]")!;
    expect([...picker.options].map((option) => option.textContent)).toEqual(expect.arrayContaining(["Stella (female)", "Tide (male)"]));
    expect(picker.value).toBe("stella");
    await act(async () => { picker.value = "tide"; picker.dispatchEvent(new Event("change", { bubbles: true })); });
    expect(onPatch).toHaveBeenCalledWith({ voice: "tide" });
  });

  it("points a missing key at the existing DeepSeek key, says it also listens, and asks for no second key", async () => {
    fixture.config = { tts: { provider: "deepseek", configured: false } };
    fixture.api.mockResolvedValue({ voices: [] });
    await render(bot("pepper"), vi.fn());
    expect(host.textContent).toContain("Add a DeepSeek API key");
    expect(host.textContent).toContain("speech-to-text");
    expect(host.querySelector("[data-keys-link=\"deepseek\"]")).not.toBeNull();
    expect(host.querySelector('input[type="password"]')).toBeNull();
  });
});

it("sets the default voice even when the provider broadcast arrives before the save response", async () => {
  let resolve!: (v: unknown) => void;
  fixture.api.mockImplementation((path) => path === "/api/config" ? new Promise((done) => { resolve = done; }) : Promise.resolve({ voices: [] }));
  const onPatch = vi.fn();
  const pepper = bot("pepper");
  await render(pepper, onPatch);
  const radio = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((item) => item.textContent === "OpenAI")!;
  await act(async () => radio.click());
  fixture.config = { tts: { provider: "openai", configured: true } };
  await render(pepper, onPatch);
  await act(async () => resolve({ tts: { provider: "openai", configured: true } }));
  expect(onPatch).toHaveBeenCalledExactlyOnceWith({ voice: "marin" });
});

it("keeps a voice selected before the pending provider save completes, even before bot props update", async () => {
  let resolve!: (v: unknown) => void;
  fixture.api.mockImplementation((path) => path === "/api/config"
    ? new Promise((done) => { resolve = done; })
    : Promise.resolve({ voices: [{ id: "cedar", label: "Cedar" }, { id: "marin", label: "Marin" }] }));
  const onPatch = vi.fn();
  const pepper = bot("pepper");
  await render(pepper, onPatch);
  const radio = [...host.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((item) => item.textContent === "OpenAI")!;
  await act(async () => radio.click());
  fixture.config = { tts: { provider: "openai", configured: true } };
  await render(pepper, onPatch);
  const picker = host.querySelector<HTMLSelectElement>('select[data-voice-picker]')!;
  await act(async () => { picker.value = "cedar"; picker.dispatchEvent(new Event("change", { bubbles: true })); });
  await act(async () => resolve({ tts: { provider: "openai", configured: true } }));
  expect(onPatch).toHaveBeenCalledExactlyOnceWith({ voice: "cedar" });
});
