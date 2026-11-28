import { beforeEach, expect, it, vi } from "vitest";
const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", () => ({ api }));
beforeEach(() => { vi.resetModules(); api.mockReset(); });
it("keeps retired catalog cards empty without contacting the removed service", async () => {
  const cache = await import("./app-catalog-cache");
  const [catalog, cards] = await Promise.all([cache.loadAppCatalog(), cache.loadAppCards()]);
  expect(catalog.cards).toEqual([]);
  expect(cards.size).toBe(0);
  expect(api).not.toHaveBeenCalled();
  expect(await cache.loadAppCards()).toBe(cards);
});
it("notifies mounted catalog listeners while leaving app discovery local", async () => {
  const cache = await import("./app-catalog-cache");
  const heard = vi.fn();
  const stop = cache.onAppCatalog(heard);
  await cache.loadAppCatalog();
  expect(heard).toHaveBeenCalledTimes(1);
  stop();
  await cache.loadAppCatalog();
  expect(heard).toHaveBeenCalledTimes(1);
  expect(api).not.toHaveBeenCalled();
});
