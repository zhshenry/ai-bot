// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { InstanceInfo } from "@/state/store";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({ instances: [] as InstanceInfo[], api: vi.fn(), refresh: vi.fn(), dispatch: vi.fn() }));
vi.mock("@/state/store", () => ({ api: (path: string, init: RequestInit) => fx.api(path, init), useStore: () => ({ state: { instances: fx.instances }, dispatch: fx.dispatch, refreshInstances: fx.refresh }) }));
vi.mock("@/state/store-select", () => ({ useStoreActions: () => ({ refreshInstances: fx.refresh }), useStoreSelector: (select: (state: { instances: InstanceInfo[] }) => unknown) => select({ instances: fx.instances }) }));
const { PiModelSettings } = await import("./PiModelSettings");
const { LmStudioServer } = await import("./OpenAiCompatServers");
let host: HTMLDivElement, root: Root;
const button = (text: string) => [...host.querySelectorAll("button")].find((node) => node.textContent === text)!;
const ids = () => [...host.querySelectorAll<HTMLInputElement>("[data-pi-model-input]")].map((input) => input.value);
const type = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
});
const click = async (text: string) => act(async () => button(text).click());
const draw = async () => act(async () => root.render(createElement(PiModelSettings)));

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);setLocale("en");
  fx.instances = [{ instanceId: "openai-compat-fixture", driverKind: "pi-agent", displayName: "Migrated fixture", models: { default: "manual-model", options: [{ id: "manual-model", label: "manual-model" }] },
    modelConnection: { url: "http://127.0.0.1:54321/v1", hasKey: true, protocol: "openai-completions", models: ["manual-model"], contextWindow: 128000, maxTokens: 16384 } } as InstanceInfo];
  fx.api.mockReset().mockResolvedValue({ models: ["manual-model", "server-model"] });fx.refresh.mockReset().mockResolvedValue(undefined);fx.dispatch.mockReset();
  host = document.createElement("div");document.body.append(host);root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount());host.remove();vi.unstubAllGlobals(); });

it("reads a model list on request, preserves manual IDs and does not save until Save", async () => {
  await draw();await click("Edit connection");expect(fx.api).not.toHaveBeenCalled();
  await click("Read models");expect(ids()).toEqual(["manual-model", "server-model"]);
  expect(host.textContent).toContain("Read 2 model IDs");expect(fx.api).toHaveBeenCalledOnce();
  const [path, init] = fx.api.mock.calls[0];expect(path).toBe("/api/instances/pi-agent/models");
  expect(JSON.parse(init.body)).toEqual({ instanceId: "openai-compat-fixture", url: "http://127.0.0.1:54321/v1", protocol: "openai-completions" });
  await click("Save");expect(fx.refresh).toHaveBeenCalledOnce();
  expect(JSON.parse(fx.api.mock.calls[1][1].body)).toMatchObject({ instanceId: "openai-compat-fixture", models: ["manual-model", "server-model"] });
  expect(JSON.parse(fx.api.mock.calls[1][1].body)).not.toHaveProperty("key");
});

it("edits model image input and keeps it when reading more models", async () => {
  await draw();await click("Edit connection");
  const first = host.querySelector<HTMLButtonElement>("[data-pi-image-input]")!;
  expect(first.tagName).toBe("BUTTON");expect(first.getAttribute("aria-pressed")).toBe("true");
  expect(first.nextElementSibling?.hasAttribute("data-pi-remove-model")).toBe(true);
  await act(async () => first.click());
  expect(first.getAttribute("aria-pressed")).toBe("false");expect(fx.api).not.toHaveBeenCalled();
  await act(async () => first.click());expect(first.getAttribute("aria-pressed")).toBe("true");
  await act(async () => first.click());
  await click("Read models");
  expect([...host.querySelectorAll("[data-pi-image-input]")].map((toggle) => toggle.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
  await click("Save");
  expect(JSON.parse(fx.api.mock.calls[1][1].body)).toMatchObject({ models: ["manual-model", "server-model"], imageInput: { "manual-model": "unsupported" } });
});

it("cancels model image input edits and enables a renamed model by default", async () => {
  fx.instances[0].modelConnection!.imageInput = { "manual-model": "unsupported" };
  await draw();await click("Edit connection");
  expect(host.querySelector("[data-pi-image-input]")?.getAttribute("aria-pressed")).toBe("false");
  await type(host.querySelector("[data-pi-model-input]")!, "another-model");
  expect(host.querySelector("[data-pi-image-input]")?.getAttribute("aria-pressed")).toBe("true");
  await click("Cancel");expect(fx.api).not.toHaveBeenCalled();
  await click("Edit connection");
  expect(host.querySelector("[data-pi-image-input]")?.getAttribute("aria-pressed")).toBe("false");
});

it("defaults to automatic 128K and saves per-model budgets while preserving discovery and eye controls", async () => {
  await draw();await click("Edit connection");
  const budget = host.querySelector<HTMLInputElement>("[data-pi-budget-input]")!;
  expect(budget.value).toBe("");expect(budget.placeholder).toBe("Auto · 128");
  expect(host.textContent).toContain("All conversations using this model follow this setting.");
  expect(host.querySelector("[data-pi-context-budget]")?.nextElementSibling?.hasAttribute("data-pi-image-input")).toBe(true);
  await type(budget, "64");await click("Read models");
  expect([...host.querySelectorAll<HTMLInputElement>("[data-pi-budget-input]")].map(input => input.value)).toEqual(["64", ""]);
  await click("Save");
  expect(JSON.parse(fx.api.mock.calls[1][1].body).contextBudgets).toEqual({ "manual-model": 64_000 });
});

it("clears a manual budget back to automatic and cancels unsaved edits", async () => {
  fx.instances[0].modelConnection!.contextBudgets = { "manual-model": 64_000 };
  await draw();await click("Edit connection");
  expect(host.querySelector<HTMLInputElement>("[data-pi-budget-input]")!.value).toBe("64");
  await type(host.querySelector("[data-pi-budget-input]")!, "32");await click("Cancel");
  await click("Edit connection");expect(host.querySelector<HTMLInputElement>("[data-pi-budget-input]")!.value).toBe("64");
  await type(host.querySelector("[data-pi-budget-input]")!, "");await click("Save");
  expect(JSON.parse(fx.api.mock.calls[0][1].body).contextBudgets).toEqual({});
});

it.each(["0", "-1", "NaN", "Infinity", "0.0001", "9007199254740992"])("keeps invalid budget %s in the draft and prevents saving", async (value) => {
  await draw();await click("Edit connection");await type(host.querySelector("[data-pi-budget-input]")!, value);
  expect(button("Save").disabled).toBe(true);expect(host.querySelector("[data-pi-budget-input]")?.getAttribute("aria-invalid")).toBe("true");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("positive budget");
  await act(async () => host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(fx.api).not.toHaveBeenCalled();
});

it("preserves budget drafts after a failed save and defaults renamed models to automatic", async () => {
  fx.api.mockRejectedValueOnce(new Error("Fixture save failed"));
  await draw();await click("Edit connection");await type(host.querySelector("[data-pi-budget-input]")!, "64.5");await click("Save");
  expect(host.querySelector<HTMLInputElement>("[data-pi-budget-input]")!.value).toBe("64.5");
  expect(JSON.parse(fx.api.mock.calls[0][1].body).contextBudgets).toEqual({ "manual-model": 64_500 });
  await type(host.querySelector("[data-pi-model-input]")!, "renamed-model");
  expect(host.querySelector<HTMLInputElement>("[data-pi-budget-input]")!.value).toBe("");
});

it.each(["address", "protocol"])("clears image input declarations after changing the API %s", async (field) => {
  fx.instances[0].modelConnection!.imageInput = { "manual-model": "unsupported" };
  await draw();await click("Edit connection");
  if (field === "address") await type(host.querySelector('input[type="url"]')!, "http://127.0.0.1:54322/v1");
  else await act(async () => { const select = host.querySelector("select")!;select.value = "anthropic-messages";select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(host.querySelector("[data-pi-image-input]")?.getAttribute("aria-pressed")).toBe("true");
  await click("Save");expect(JSON.parse(fx.api.mock.calls[0][1].body).imageInput).toEqual({});
});

it("starts new model rows enabled and waits for a model ID before allowing a toggle", async () => {
  await draw();await click("Edit connection");await click("Add model");
  const added = host.querySelectorAll<HTMLButtonElement>("[data-pi-image-input]")[1];
  expect(added.getAttribute("aria-pressed")).toBe("true");expect(added.disabled).toBe(true);
  await type(host.querySelectorAll<HTMLInputElement>("[data-pi-model-input]")[1], "new-model");
  expect(added.disabled).toBe(false);await act(async () => added.click());
  expect(added.getAttribute("aria-pressed")).toBe("false");
});

it("keeps editable models after a read failure, and allows retry", async () => {
  fx.api.mockRejectedValueOnce(new Error("Fixture list unavailable"));
  await draw();await click("Edit connection");await click("Read models");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("Fixture list unavailable");expect(ids()).toEqual(["manual-model"]);
  expect(button("Save").disabled).toBe(false);await click("Read models");expect(ids()).toEqual(["manual-model", "server-model"]);
});

it("aborts and ignores an old model list after the address changes", async () => {
  let answer!: (value: unknown) => void;
  fx.api.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
  await draw();await click("Edit connection");await click("Read models");
  const signal = fx.api.mock.calls[0][1].signal as AbortSignal;
  expect(button("Read models")).toBeUndefined();expect(button("Save").disabled).toBe(true);
  await type(host.querySelector('input[type="url"]')!, "http://127.0.0.1:54322/v1");expect(signal.aborted).toBe(true);
  await act(async () => answer({ models: ["stale-model"] }));expect(ids()).toEqual(["manual-model"]);expect(button("Read models").disabled).toBe(false);
});

it("allows manual IDs and one-row Enter addition without reading the server", async () => {
  await draw();await click("Edit connection");await type(host.querySelector("[data-pi-model-input]")!, "manual-replacement");
  await act(async () => host.querySelector("[data-pi-model-input]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  expect(ids()).toEqual(["manual-replacement", ""]);await click("Save");
  expect(fx.api).toHaveBeenCalledOnce();expect(fx.api.mock.calls[0][0]).toBe("/api/instances/pi-agent");
  expect(JSON.parse(fx.api.mock.calls[0][1].body).models).toEqual(["manual-replacement"]);
});

it("cancels an in-flight read on Escape without persisting draft edits", async () => {
  fx.api.mockReturnValue(new Promise(() => {}));await draw();await click("Edit connection");await click("Read models");
  const signal = fx.api.mock.calls[0][1].signal as AbortSignal;
  await act(async () => host.querySelector("form")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
  expect(host.querySelector("form")).toBeNull();expect(signal.aborted).toBe(true);expect(fx.refresh).not.toHaveBeenCalled();
});

it("adds detected LM Studio models as a Pi connection without a placeholder credential", async () => {
  fx.instances = [];fx.api.mockResolvedValueOnce({ models: ["local-chat"] }).mockResolvedValueOnce({ instances: [] });
  await act(async () => root.render(createElement(LmStudioServer)));
  await click("Add LM Studio");expect(fx.api.mock.calls.map(([path]) => path)).toEqual(["/api/instances/pi-agent/models", "/api/instances/pi-agent"]);
  expect(JSON.parse(fx.api.mock.calls[1][1].body)).toEqual({ displayName: "LM Studio", url: "http://127.0.0.1:1234/v1", key: "", catalog: "lmstudio", protocol: "openai-completions", models: ["local-chat"] });
});

it("does not save an LM Studio connection when discovery fails", async () => {
  fx.instances = [];fx.api.mockRejectedValueOnce(new Error("Fixture model list unavailable"));await act(async () => root.render(createElement(LmStudioServer)));
  await click("Add LM Studio");expect(fx.api).toHaveBeenCalledOnce();expect(host.textContent).toContain("Fixture model list unavailable");expect(button("Add LM Studio").disabled).toBe(false);
});
