// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo } from "@/state/store";
import { t } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({
  ownerOrAdmin: true as boolean | null, instances: [] as InstanceInfo[], bots: [] as Bot[],
  dispatch: vi.fn(), refreshInstances: vi.fn(async () => {}), refreshModels: vi.fn(async () => {}),
}));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({
    state: { instances: fixture.instances, bots: fixture.bots, modelVariantSessions: {}, config: {} },
    dispatch: fixture.dispatch, refreshInstances: fixture.refreshInstances, refreshModels: fixture.refreshModels,
  }),
}));
vi.mock("@/state/store-select", async (original) =>
  (await import("../testing/plain-store-select")).plainStoreSelect(await original()));

vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.ownerOrAdmin }));
vi.mock("./MenuMotion", () => ({ useMenuMotion: (open: boolean) => ({ shown: open, closing: false, className: "", exitProps: {} }) }));
vi.mock("./Avatar", () => ({ BotAvatar: () => null }));
vi.mock("./EngineUsage", () => ({ USAGE_WARN_WIDENS: "", UsageBars: () => null, UsageMenuRows: () => null }));

const { ModelPicker } = await import("./ModelPicker");
let host: HTMLDivElement, root: Root;
const chip = () => host.querySelector<HTMLButtonElement>('[data-tour="model"]')!;
const menu = () => document.querySelector<HTMLElement>("[data-model-picker-content]");
const settle = async () => {
  for (let n = 0; n < 4; n++) await new Promise(resolve => setTimeout(resolve, 0));
};
async function open(contained = false) {
  flushSync(() => root.render(createElement(ModelPicker, { bot: fixture.bots[0], threadId: "thread", contained })));
  flushSync(() => chip().click());
  await settle();
}

beforeEach(() => {
  fixture.ownerOrAdmin = true;
  fixture.dispatch.mockClear();
  fixture.instances = [{
    instanceId: "primary", driverKind: "pi-agent", displayName: "My API connection", access: "api",
    snapshot: { state: "available" },
    models: { default: "model-0", options: Array.from({ length: 8 }, (_, n) => ({ id: `model-${n}`, label: `Model ${n}` })) },
    capabilities: {},
  }];
  fixture.bots = [{
    id: "bot", threadId: "thread", name: "Scout", title: "", description: "",
    color: "blue", unread: false, notifications: true, messages: [],
    modelSelection: { instanceId: "primary", model: "model-3" },
  }];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  localStorage.clear();
});

it.each([true, false, null])("directly lists models with owner authority=%s while preserving the save scope", async ownerOrAdmin => {
  fixture.ownerOrAdmin = ownerOrAdmin;
  await open();
  expect(menu()?.textContent).not.toContain("Pi Agent");
  expect(menu()?.textContent).not.toContain(t("model.simple.apiKey"));
  expect(menu()?.querySelector("[data-simple-show-all]")).toBeNull();
  const rows = [...menu()!.querySelectorAll<HTMLButtonElement>("[data-simple-provider] [data-menu-row]")];
  expect(rows.map(row => row.querySelector("[data-simple-model-text] .truncate .truncate")?.textContent)).toEqual(Array.from({ length: 8 }, (_, n) => `Model ${n}`));
  expect(rows.map(row => row.querySelector("[data-model-image-input]")?.textContent)).toEqual(Array(8).fill(t("piAgent.imageInput.supported")));
  expect(rows.map(row => Boolean(row.firstElementChild?.querySelector("[data-provider-mark]")))).toEqual(Array(8).fill(true));
  expect(rows.map(row => row.querySelector("[data-simple-route]")?.textContent)).toEqual(Array(8).fill("My API connection"));
  expect(rows.filter(row => row.getAttribute("aria-pressed") === "true")).toEqual([rows[3]]);
  expect(document.activeElement).toBe(rows[3]);
  flushSync(() => rows[6].click());
  await settle();
  const action = fixture.dispatch.mock.calls.findLast(([value]) => value.type === "setModel")?.[0];
  expect(action).toMatchObject({
    type: "setModel", botId: "bot", threadId: "thread",
    selection: { instanceId: "primary", model: "model-6" },
  });
  expect(Boolean(action.updateBotDefault)).toBe(ownerOrAdmin === true);
  expect(menu()).toBeNull();
});

it("keeps the connection name beneath a saved model that needs attention", async () => {
  fixture.bots[0] = { ...fixture.bots[0], modelSelection: { instanceId: "primary", model: "saved-model" } };
  await open();
  const selected = menu()!.querySelector("[data-current-model]")!;
  expect(selected.querySelector("[data-simple-model-text] > span")?.textContent).toBe("saved-model");
  expect(selected.querySelector("[data-simple-route]")?.textContent).toBe("My API connection");
  expect(selected.textContent).toContain(t("model.notInCatalog"));
  expect(selected.textContent).not.toContain(t("model.simple.botsModelScope", { name: "Scout" }));
});

it("keeps model settings reachable when no models are configured", async () => {
  fixture.instances[0] = { ...fixture.instances[0], snapshot: { state: "unavailable" }, models: { default: "", options: [] } };
  fixture.bots[0] = { ...fixture.bots[0], modelSelection: { instanceId: "primary", model: "" } };
  await open();
  expect(menu()?.textContent).toContain(t("model.simple.noModels"));
  expect(menu()?.textContent).not.toContain("Pi Agent");
  expect(menu()?.querySelector("[data-simple-set-up]")).toBeNull();
  const manage = menu()!.querySelector<HTMLButtonElement>("[data-simple-manage]")!;
  flushSync(() => manage.click());
  expect(fixture.dispatch).toHaveBeenCalledWith({ type: "toggleAppSettings", open: true, section: "engines" });
});

it.each([false, true])("Escape closes the model list and restores focus with contained=%s", async contained => {
  await open(contained);
  flushSync(() => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
  await settle();
  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(chip());
});
