// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { RoutineStatePanel } from "./RoutineStatePanel";

const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", () => ({ api }));
let host: HTMLDivElement, root: Root;
const checkpoint = { updatedAt: 10, revision: "v1", state: { cursor: "test-17" }, log: [] };
const click = async (label: string) => {
  const button = Array.from(host.querySelectorAll("button")).find(el => el.textContent?.includes(label));
  expect(button).toBeDefined();
  await act(async () => button!.click());
};

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  api.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(createElement(RoutineStatePanel, { id: "monitor" })));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("loads on demand, confirms a reset and keeps the old progress on conflict", async () => {
  expect(api).not.toHaveBeenCalled();
  api.mockResolvedValueOnce({ checkpoint });
  await click("Task progress");
  expect(host.textContent).toContain("test-17");
  await click("Reset progress");
  await click("Cancel");
  expect(api).toHaveBeenCalledOnce();
  await click("Reset progress");
  api.mockRejectedValueOnce({ status: 409 });
  await click("Confirm reset");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("Wait");
  expect(host.textContent).toContain("test-17");
  api.mockResolvedValueOnce({ checkpoint: null });
  await click("Confirm reset");
  expect(JSON.parse(api.mock.calls.at(-1)![1].body)).toEqual({ action: "reset", revision: "v1" });
  expect(host.textContent).toContain("No saved progress");
});

it("imports only selected JSON contents after confirmation", async () => {
  api.mockResolvedValueOnce({ checkpoint: null });
  await click("Task progress");
  const input = host.querySelector("input")!;
  Object.defineProperty(input, "files", { value: [new File(["{}"], "state.json"), new File(['{"key":"a"}'], "alerts.jsonl")] });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(api).toHaveBeenCalledOnce();
  api.mockResolvedValueOnce({ checkpoint });
  await click("Import selected files");
  expect(api.mock.calls[1][0]).toBe("/api/routines/monitor/state");
  expect(JSON.parse(api.mock.calls[1][1].body)).toEqual({ action: "import", revision: null, state: "{}", alerts: '{"key":"a"}' });
  expect(host.querySelector("input")).toBeNull();
});
