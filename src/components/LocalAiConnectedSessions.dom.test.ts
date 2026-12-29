// @vitest-environment happy-dom
import { act, createElement, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { LocalAiConnectedSessions } from "./LocalAiConnectedSessions";
import { LocalSessionDialog } from "./LocalSessionDialog";

vi.mock("@/state/api", () => ({ api: vi.fn() }));
const read = vi.mocked(api);
let host: HTMLDivElement, root: Root;
const show = (id = "codex", onContinue = vi.fn()) => act(async () => {
  root.render(createElement(LocalAiConnectedSessions, { appName: "Codex", sources: [{ id, name: id }], onContinue }));
});
const click = (selector: string) => act(async () => { document.querySelector<HTMLButtonElement>(selector)!.click(); });
const response = {
  bots: [{ id: "dev", name: "Developer", approvalMode: "ask", canBind: true }], selectedBotId: "dev",
  capabilities: { canBind: true }, threads: [
    { id: "one", title: "Running", state: "running", canBind: false, canStop: true, stopToken: "snapshot", origin: "local" },
    { id: "two", title: "Uncertain", state: "unknown", canStop: true, origin: "cloud" },
    { id: "three", title: "No snapshot", state: "running", canStop: true },
  ],
};

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  read.mockReset();
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

const showDialog = (application: string, onContinue = vi.fn()) => act(async () => {
  root.render(createElement(StrictMode, null, createElement(LocalSessionDialog, {
    application, appName: "Fixture", onContinue, onClose: () => root.render(null),
  })));
});
const escape = () => act(async () => {
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
});

it("loads only the requested page, keeps opaque cursors with the selected Bot and replaces old actions", async () => {
  read.mockResolvedValueOnce({ ...response, nextCursor: "opaque +/=" })
    .mockResolvedValueOnce({ ...response, threads: [], nextCursor: "opaque +/=" })
    .mockResolvedValueOnce(response);
  await showDialog("workbuddy-desktop");
  expect(read).toHaveBeenCalledTimes(1);
  expect(document.querySelector("[data-native-session-row=one]")).not.toBeNull();
  const dialog = document.querySelector("[data-local-session-dialog]");
  document.querySelector<HTMLButtonElement>("[data-session-page=next]")!.focus();
  await click("[data-session-page=next]");
  expect(document.activeElement).toBe(dialog);
  expect(read.mock.calls[1][0]).toBe("/api/local-ai/sessions?application=workbuddy-desktop&view=page&botId=dev&cursor=opaque+%2B%2F%3D");
  expect(document.querySelector("[data-native-session-row=one]")).toBeNull();
  expect(document.querySelector<HTMLButtonElement>("[data-session-page=next]")?.disabled).toBe(true);
  document.querySelector<HTMLButtonElement>("[data-session-page=previous]")!.focus();
  await click("[data-session-page=previous]");
  expect(document.activeElement).toBe(dialog);
  expect(read.mock.calls[2][0]).toBe("/api/local-ai/sessions?application=workbuddy-desktop&view=page&botId=dev");
  expect(document.querySelector("[data-native-session-row=one]")).not.toBeNull();
  await escape();
  expect(document.querySelector("[data-local-session-dialog]")).toBeNull();
});

it("loads one source once, aborts on switch and close, and restores focus", async () => {
  const opener = document.body.insertBefore(document.createElement("button"), host);
  opener.focus();
  try {
    read.mockImplementation(() => new Promise(() => {}));
    await showDialog("trae-cn");
    await showDialog("trae-cn");
    expect(read).toHaveBeenCalledTimes(1);
    expect(read.mock.calls[0][0]).toBe("/api/local-ai/sessions?application=trae-cn&view=page");
    expect(document.activeElement?.closest("[data-local-session-dialog]")).toBeTruthy();
    await showDialog("trae-cn-desktop");
    expect(read.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(read.mock.calls[1][0]).toBe("/api/local-ai/sessions?application=trae-cn-desktop&view=page");
    expect(document.querySelector("[data-local-session-dialog] select")).toBeNull();
    await escape();
    expect(read.mock.calls[1][1]?.signal?.aborted).toBe(true);
    expect(document.querySelector("[data-local-session-dialog]")).toBeNull();
    expect(document.activeElement).toBe(opener);
  } finally { opener.remove(); }
});

it("keeps the session dialog open when dismissing nested controls and continues the bound Bot", async () => {
  const onContinue = vi.fn();
  read.mockResolvedValueOnce({ ...response, threads: [{ ...response.threads[0], boundBotId: "dev", boundBotName: "Developer" }] });
  await showDialog("workbuddy-desktop", onContinue);
  await click("[data-session-more=one]");
  document.querySelector<HTMLButtonElement>("[data-session-menu=one] button")!.focus();
  await escape();
  expect(document.querySelector("[data-session-menu=one]")).toBeNull();
  expect(document.activeElement).toBe(document.querySelector("[data-session-more=one]"));
  await click("[data-session-more=one]");
  document.querySelector<HTMLButtonElement>("[data-session-menu=one] button")!.focus();
  await click("[data-session-menu=one] button");
  expect(document.querySelector('[role="alertdialog"]')).toBeTruthy();
  await escape();
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(document.activeElement).toBe(document.querySelector("[data-session-more=one]"));
  expect(read).toHaveBeenCalledTimes(1);
  await click("[data-session-continue=one]");
  expect(onContinue).toHaveBeenCalledWith("dev");
  await click("[data-local-session-dialog] header button");
  expect(document.querySelector("[data-local-session-dialog]")).toBeNull();
});

it("confirms a scoped restore and refreshes the selected Bot without starting a task", async () => {
  const token = "a".repeat(64);
  read.mockResolvedValueOnce({ ...response, profile: { token, legacy: false }, unavailable: true })
    .mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ...response, profile: { token: "new", legacy: true } });
  await show("qoder-cn");
  expect(host.textContent).toContain(t("localAi.sessions.loadError"));
  await click("[data-profile-switch]");
  expect(read).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("Developer");
  await click('[role="alertdialog"] button:last-child');
  expect(JSON.parse(String(read.mock.calls[1][1]?.body))).toEqual({
    application: "qoder-cn", botId: "dev", action: "profile", legacy: true, token, confirmed: true,
  });
  expect(host.textContent).toContain(t("localAi.sessions.currentProfile"));
  expect(host.querySelector("[data-native-session-row=one]")).not.toBeNull();
});

it("shows exact controls only, confirms a snapshot-bound stop and reads back its state", async () => {
  read.mockResolvedValueOnce(response).mockResolvedValueOnce({ ok: true, status: "stop-requested" }).mockResolvedValueOnce(response);
  await show();
  expect(host.querySelector("[data-session-bind=one]")).toBeNull();
  expect(host.querySelector("[data-session-more=three]")).toBeNull();
  expect(host.querySelector("[data-session-more=two]")).toBeNull();
  expect(host.textContent).toContain(t("localAi.sessions.state.unknown"));
  await click("[data-session-filter=running]");
  expect(host.querySelector("[data-native-session-row=two]")).toBeNull();
  await click("[data-session-more=one]");
  await click("[data-session-menu=one] button");
  expect(read).toHaveBeenCalledTimes(1);
  await click('[role="alertdialog"] button:last-child');
  expect(JSON.parse(String(read.mock.calls[1][1]?.body))).toEqual({
    application: "codex", botId: "dev", action: "stop", threadId: "one", stopToken: "snapshot", confirmed: true,
  });
  expect(host.textContent).toContain(t("localAi.sessions.stopRequested"));
  expect(read.mock.calls[2][0]).toBe("/api/local-ai/sessions?application=codex&botId=dev");
});

it("drops the previous source's response and clears failed operations before retry", async () => {
  let resolve!: (result: unknown) => void;
  read.mockImplementationOnce(() => new Promise(done => { resolve = done; }))
    .mockResolvedValueOnce({ ...response, threads: [{ id: "other", title: "Desktop", state: "idle", canOpenNative: true }] })
    .mockRejectedValueOnce(new Error("Operation refused"))
    .mockResolvedValueOnce({ ...response, threads: [] });
  await show();
  await show("codex-desktop");
  expect(read.mock.calls[0][1]?.signal?.aborted).toBe(true);
  await act(async () => resolve(response));
  expect(host.querySelector("[data-native-session-row=one]")).toBeNull();
  await click("[data-session-open-native=other]");
  expect(host.querySelector("[role=alert]")?.textContent).toContain(t("localAi.sessions.actionError"));
  expect(host.querySelector("[data-native-session-row]")).toBeNull();
  await click("[role=alert] button");
  expect(host.querySelector("[role=alert]")).toBeNull();
  expect(read.mock.calls.at(-1)?.[0]).toBe("/api/local-ai/sessions?application=codex-desktop&botId=dev");
});

it.each([["compacted", "compacted"], ["started", "compactStarted"], ["skipped", "compactSkipped"]] as const)(
  "shows %s only after confirming compact and reading back the same bot", async (status, notice) => {
    const snapshot = { ...response, threads: [{ id: "one", state: "idle", canCompact: true, title: "Conversation" }] };
    read.mockResolvedValueOnce(snapshot).mockResolvedValueOnce({ ok: true, status }).mockResolvedValueOnce(snapshot);
    await show();
    await click("[data-session-more=one]");
    await click("[data-session-menu=one] button");
    expect(read).toHaveBeenCalledTimes(1);
    await click('[role="alertdialog"] button:last-child');
    expect(JSON.parse(String(read.mock.calls[1][1]?.body))).toMatchObject({ action: "compact", botId: "dev", confirmed: true });
    expect(host.textContent).toContain(t(`localAi.sessions.${notice}`));
  }
);
