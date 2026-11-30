// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({
  instances: [] as InstanceInfo[], bots: [] as Bot[], dispatch: vi.fn(),
  refreshInstances: vi.fn(async () => {}), refreshModels: vi.fn(async () => {}),
}));
vi.mock("@/state/store", async original => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: { instances: fixture.instances, bots: fixture.bots, modelVariantSessions: {}, config: {} },
    dispatch: fixture.dispatch, refreshInstances: fixture.refreshInstances, refreshModels: fixture.refreshModels }),
}));
vi.mock("@/state/store-select", async original =>
  (await import("../testing/plain-store-select")).plainStoreSelect(await original()));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("./MenuMotion", () => ({ useMenuMotion: (open: boolean) => ({ shown: open, closing: false, className: "", exitProps: {} }) }));
vi.mock("./Avatar", () => ({ BotAvatar: () => null }));
vi.mock("./EngineUsage", () => ({ USAGE_WARN_WIDENS: "", UsageBars: () => null, UsageMenuRows: () => null }));

const { ModelPicker } = await import("./ModelPicker");
const { LOCAL_PROBE_TIMEOUT_MS, offersLocalModels, probeLocalModels } = await import("./local-model-probe");
let host: HTMLDivElement, root: Root;
const menu = () => document.querySelector<HTMLElement>("[data-model-picker-content]")!;
const settle = async () => { for (let n = 0; n < 4; n++) await new Promise(resolve => setTimeout(resolve, 0)); };
async function open() {
  flushSync(() => root.render(createElement(ModelPicker, { bot: fixture.bots[0], threadId: "thread" })));
  flushSync(() => host.querySelector<HTMLButtonElement>('[data-tour="model"]')!.click());
  await settle();
}
const native = (driverKind: string): InstanceInfo => ({
  instanceId: driverKind, driverKind, displayName: `Native ${driverKind}`, access: "subscription",
  snapshot: { state: "available", version: "fixture", authenticated: true },
  models: { default: "native-model", options: [{ id: "native-model", label: "Native cloud model" }, { id: "ollama::qwen3", label: "Native local model", custom: true }] },
});

beforeEach(() => {
  vi.clearAllMocks();
  fixture.instances = [{ instanceId: "primary", driverKind: "pi-agent", displayName: "My connection", access: "api",
    snapshot: { state: "available" }, models: { default: "model", options: [{ id: "model", label: "Chat model" }] }, capabilities: {} }];
  fixture.bots = [{ id: "bot", threadId: "thread", name: "Scout", title: "", description: "", color: "blue", unread: false,
    notifications: true, messages: [], modelSelection: { instanceId: "primary", model: "model" } }];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  vi.useRealTimers();
  flushSync(() => root.unmount());
  host.remove();
  localStorage.clear();
});

describe("primary model interaction and delegated CLI boundaries", () => {
  it.each(["claudeAgent", "codex", "cursorAgent", "geminiAgent"])("does not offer installed %s as a primary model", async driver => {
    fixture.instances.push(native(driver));
    await open();
    expect(menu().textContent).toContain("Chat model");
    expect(menu().textContent).not.toContain("Native cloud model");
    expect(menu().textContent).not.toContain("Native local model");
    expect(menu().querySelector("[data-model-local-entry]")).toBeNull();
    expect(menu().querySelector("[data-engine-setup-on-host]")).toBeNull();
    expect(fixture.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "setModel" }));
  });

  it.each(["claudeAgent", "codex", "cursorAgent", "geminiAgent"])("keeps model configuration reachable with only legacy %s available", async driver => {
    fixture.instances = [native(driver)];
    await open();
    expect(menu().textContent).toContain(t("model.simple.noModels"));
    expect(menu().querySelector("[data-simple-set-up]")).toBeNull();
    flushSync(() => menu().querySelector<HTMLButtonElement>("[data-simple-manage]")!.click());
    expect(fixture.dispatch).toHaveBeenCalledWith({ type: "toggleAppSettings", open: true, section: "engines" });
    expect(fixture.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "setModel" }));
  });

  it("uses the model connection settings instead of a removed API-key section", async () => {
    await open();
    flushSync(() => menu().querySelector<HTMLButtonElement>("[data-simple-manage]")!.click());
    expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "toggleAppSettings", open: true, section: "engines" });
    expect(menu()).toBeNull();
  });

  it("does not change the selected model when opening and closing the menu", async () => {
    await open();
    flushSync(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    await settle();
    expect(menu()).toBeNull();
    expect(fixture.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "setModel" }));
    expect(fixture.bots[0].modelSelection).toEqual({ instanceId: "primary", model: "model" });
  });
});

describe("local model discovery helpers", () => {
  it("keeps CLI discovery separate from primary model availability", () => {
    const signedIn = native("claudeAgent");
    expect(offersLocalModels(signedIn, 0)).toBe(true);
    expect(offersLocalModels({ ...signedIn, snapshot: { state: "available", authenticated: false } }, 0)).toBe(true);
    expect(offersLocalModels({ ...signedIn, snapshot: { state: "unavailable", reason: "not found" } }, 0)).toBe(false);
    expect(offersLocalModels({ ...signedIn, policy: { organizationName: "Fixture", reason: "Not allowed" } }, 0)).toBe(false);
    expect(offersLocalModels(native("codex"), 0)).toBe(false);
    expect(offersLocalModels(native("codex"), 2)).toBe(true);
    expect(offersLocalModels(undefined, 0)).toBe(false);
  });

  it("bounds a stuck probe and handles rejection", async () => {
    vi.useFakeTimers();
    let settled = false;
    void probeLocalModels("claude", () => new Promise(() => {})).then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(LOCAL_PROBE_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    await expect(probeLocalModels("claude", () => Promise.reject(new Error("offline")))).resolves.toBeUndefined();
  });
});
