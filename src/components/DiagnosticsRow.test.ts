// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { DiagnosticsRow } from "./DiagnosticsRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
const FOLDER = "C:\\Users\\Ash\\AppData\\Roaming\\AI Bot\\logs";

beforeEach(() => {
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (window as { ogb?: unknown }).ogb;
});
async function render() { await act(async () => root.render(createElement(DiagnosticsRow))); }
const button = (label: string) => [...host.querySelectorAll("button")].find((candidate) => candidate.textContent === label);
async function click(label: string) {
  await act(async () => button(label)!.click());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

it("opens this computer's logs from Troubleshooting while export remains available", async () => {
  const openLogsFolder = vi.fn().mockResolvedValue({ folder: FOLDER, opened: true });
  (window as { ogb?: unknown }).ogb = { openLogsFolder, exportDiagnostics: vi.fn() };
  await render();
  expect(button("Open logs folder")).toBeUndefined();
  expect(button("Export diagnostics…")).toBeDefined();
  expect(openLogsFolder).not.toHaveBeenCalled();
  await click("Troubleshooting");
  await click("Open logs folder");
  expect(openLogsFolder).toHaveBeenCalledExactlyOnceWith();
  expect(host.querySelector("[data-logs-folder]")!.textContent).toBe(`Logs are in ${FOLDER}.`);
  expect(button("Export diagnostics…")).toBeDefined();
});

it("when the folder cannot be opened, says where it is instead", async () => {
  (window as { ogb?: unknown }).ogb = { openLogsFolder: vi.fn().mockResolvedValue({ folder: FOLDER, opened: false, error: "Failed to open path" }), exportDiagnostics: vi.fn() };
  await render();
  await click("Troubleshooting");
  await click("Open logs folder");
  expect(host.querySelector("[role=alert]")!.textContent).toBe(`Could not open the logs folder. It is ${FOLDER}.`);
});

it("on My Cloud's page (no desktop bridge) offers no buttons that do nothing, and says where logs are kept", async () => {
  (window as { ogb?: unknown }).ogb = { platform: "win32" };
  await render();
  expect(host.querySelectorAll("button")).toHaveLength(0);
  expect(host.querySelector("[data-logs-help]")!.textContent).toContain("AI Bot Cloud support can read the Cloud's.");
});

it("exports while troubleshooting is closed, preserving pending state and success feedback", async () => {
  let finish!: (path: string) => void;
  const exportDiagnostics = vi.fn(() => new Promise<string>(resolve => { finish = resolve; }));
  const openLogsFolder = vi.fn();
  (window as { ogb?: unknown }).ogb = { exportDiagnostics, openLogsFolder };
  await render();
  await click("Export diagnostics…");
  expect(button("Exporting…")!.disabled).toBe(true);
  expect(button("Open logs folder")).toBeUndefined();
  const path = "C:\\Temp\\ai-bot-diagnostics.txt";
  await act(async () => finish(path));
  expect(exportDiagnostics).toHaveBeenCalledExactlyOnceWith();
  expect(openLogsFolder).not.toHaveBeenCalled();
  expect(button("Export diagnostics…")!.disabled).toBe(false);
  expect(host.querySelector('[role="status"]')!.textContent).toBe(`Saved to ${path}`);
});
