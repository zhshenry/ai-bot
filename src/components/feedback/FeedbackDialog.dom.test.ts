// @vitest-environment happy-dom
import { feedbackSnapshot, trackFeedbackFrame, trackFeedbackRequest } from "../../lib/feedback-events";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import type { FeedbackBridge, FeedbackDelivery, FeedbackImageContent, FeedbackImageUpload, FeedbackLoginState, FeedbackRecord } from "../../../shared/feedback.mjs";
import { FeedbackDialog } from "./FeedbackDialog";

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0]);
let root: Root, host: HTMLDivElement, bridge: FeedbackBridge;
let files: FeedbackImageContent[], saved: FeedbackRecord | undefined, sequence: number;
let loginListener: ((state: FeedbackLoginState) => void) | undefined;
const closed = vi.fn(), send = vi.fn(), images = vi.fn();
const online: FeedbackDelivery = { mode: "auto", channel: "online", company: false, online: true, receiver: "fixture", cliAvailable: false };
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find(item => item.textContent?.trim() === label || item.getAttribute("aria-label") === label)!;
const click = (label: string) => act(async () => { button(label).click(); });
const render = () => act(async () => root.render(createElement(FeedbackDialog, { onClose: closed })));
const type = (text: string) => act(async () => {
  const field = document.querySelector<HTMLTextAreaElement>("textarea")!;
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, text);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const add = (count = 1) => act(async () => {
  const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(input, "files", { configurable: true, value: Array.from({ length: count }, (_, index) => new File([png], `shot-${index}.png`, { type: "image/png" })) });
  input.dispatchEvent(new Event("change", { bubbles: true }));
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("URL", class extends URL { static createObjectURL = vi.fn(() => "blob:fixture"); static revokeObjectURL = vi.fn(); });
  setLocale("en"); closed.mockReset(); send.mockReset(); images.mockReset(); files = []; saved = undefined; sequence = 0;
  bridge = {
    remove: vi.fn(async () => {}),
    clearExpired: vi.fn(async () => []),
    checkLogin: vi.fn(async (): Promise<FeedbackLoginState> => ({ phase: "ready", message: "fixture ready" })),
    login: vi.fn(async (): Promise<FeedbackLoginState> => ({ phase: "waiting", message: "fixture waiting" })),
    cancelLogin: vi.fn(async (): Promise<FeedbackLoginState> => ({ phase: "cancelled", message: "fixture cancelled" })),
    openLoginUrl: vi.fn(async () => {}), openLoginTerminal: vi.fn(async (): Promise<FeedbackLoginState> => ({ phase: "external", message: "fixture external" })),
    onLoginState: vi.fn(callback => { loginListener = callback; return () => { loginListener = undefined; }; }),
    prepare: vi.fn(async (description: string, _page: string, uploads: FeedbackImageUpload[] = []) => {
      files = uploads.map((image, index) => ({ name: `${index + 1}.png`, label: image.name, type: "image/png", bytes: image.data.length, data: image.data }));
      saved = { payload: { feedbackId: `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`, product: "ai_bot", appVersion: "test", description: description.trim(), diagnostics: { platform: "win32", arch: "x64", osVersion: "test", electronVersion: "test", nodeVersion: "test", page: "settings/app", events: [] } }, createdAt: "2026-12-09T00:00:00Z", status: "local", ...(files.length ? { attachments: files.map(({ data: _data, ...metadata }) => metadata) } : {}) };
      return saved;
    }),
    list: vi.fn(async () => saved ? [saved] : []),
    delete: vi.fn(async (id: string) => { if (saved?.payload.feedbackId === id) saved = undefined; return saved ? [saved] : []; }),
    images: images.mockImplementation(async () => files),
    chooseCli: vi.fn(async () => online), resetCli: vi.fn(async () => online), installCli: vi.fn(async () => online),
    delivery: vi.fn(async () => online), setMode: vi.fn(async mode => ({ ...online, mode })),
    send: send.mockImplementation(async () => ({ ...saved!, status: "submitted", images: { count: files.length, status: "submitted", expiresAt: "2027-01-08T00:00:00Z" } })),
    refresh: vi.fn(async () => saved!), export: vi.fn(async () => true), copy: vi.fn(async () => {}), copyWelink: vi.fn(async () => ({ record: saved!, opened: false })),
  };
  Object.defineProperty(window, "ogb", { configurable: true, value: { feedback: bridge } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); Reflect.deleteProperty(window, "ogb"); vi.unstubAllGlobals(); });

it("keeps summary sending closed through QR and phone scan until an independent login check succeeds", async () => {
  vi.mocked(bridge.delivery).mockResolvedValue({ ...online, channel: "welink", cliAvailable: true, cliPath: "D:/fixture/welink-cli.exe" });
  vi.mocked(bridge.checkLogin).mockResolvedValue({ phase: "required", message: "fixture required" });
  vi.mocked(bridge.login).mockResolvedValue({ phase: "waiting", message: "fixture waiting", qr: "data:image/svg+xml;base64,PHN2Zy8+", url: "https://example.test/sign-in" });
  await render(); await type("Login fixture"); await click(t("feedback.preview"));
  expect(button(t("feedback.sendSummary"))).toBeUndefined(); expect(bridge.login).not.toHaveBeenCalled();
  await click(t("welinkLogin.start"));
  expect(document.querySelector<HTMLImageElement>(".feedback-login-qr")?.src).toContain("data:image/svg+xml;base64,");
  expect(document.querySelector(".feedback-login-options")).toBeNull();
  expect(document.querySelectorAll(".feedback-login-controls > button")).toHaveLength(2);
  expect(document.querySelector<HTMLDetailsElement>(".feedback-tool-details")?.open).toBe(false);
  expect(document.querySelector<HTMLDetailsElement>(".feedback-handoff")?.open).toBe(false);
  expect(button(t("feedback.sendSummary")).disabled).toBe(true); expect(button(t("welinkCli.choose")).disabled).toBe(true);
  await act(async () => loginListener!({ phase: "scanned", message: "Scan successful" }));
  expect(button(t("feedback.sendSummary")).disabled).toBe(true); expect(document.querySelector(".feedback-login-qr")).toBeNull();
  vi.mocked(bridge.checkLogin).mockResolvedValue({ phase: "ready", message: "fixture ready" });
  await click(t("welinkLogin.check")); expect(button(t("feedback.sendSummary")).disabled).toBe(false);
  expect(send).not.toHaveBeenCalled();
});

it("regenerates, cancels and cleans up QR login without sending or losing the frozen feedback", async () => {
  vi.mocked(bridge.delivery).mockResolvedValue({ ...online, channel: "welink", cliAvailable: true, cliPath: "D:/fixture/welink-cli.exe" });
  vi.mocked(bridge.checkLogin).mockResolvedValue({ phase: "required", message: "fixture required" });
  await render(); await type("Keep the feedback"); await click(t("feedback.preview"));
  await click(t("welinkLogin.start")); await click(t("welinkLogin.more")); await click(t("welinkLogin.restart"));
  expect(bridge.login).toHaveBeenLastCalledWith(true);
  expect(document.querySelector(".feedback-login-options")).toBeNull();
  await click(t("welinkLogin.more")); await click(t("welinkLogin.cancel")); expect(bridge.cancelLogin).toHaveBeenCalledTimes(1);
  expect(document.querySelector(".feedback-problem p")?.textContent).toBe("Keep the feedback");
  await click(t("welinkLogin.start")); await act(async () => root.render(createElement("div")));
  expect(bridge.cancelLogin).toHaveBeenCalledTimes(2); expect(send).not.toHaveBeenCalled();
});

it("closes summary sending and offers login again when the send-time check expires", async () => {
  vi.mocked(bridge.delivery).mockResolvedValue({ ...online, channel: "welink", cliAvailable: true, cliPath: "D:/fixture/welink-cli.exe" });
  await render(); await type("Expired login fixture"); await click(t("feedback.preview"));
  expect(button(t("feedback.sendSummary")).disabled).toBe(false);
  send.mockImplementation(async () => {
    loginListener!({ phase: "required", message: "fixture expired" });
    return { ...saved!, handoff: { state: "saved", receiver: "fixture", packagePath: "fixture.json", error: "fixture expired" } };
  });
  await click(t("feedback.sendSummary"));
  expect(button(t("feedback.sendSummary"))).toBeUndefined(); expect(button(t("welinkLogin.start"))).toBeDefined();
  expect(send).toHaveBeenCalledTimes(1);
});

it("shows selected and fallback CLI paths and preserves the feedback while choosing or resetting", async () => {
  let state: FeedbackDelivery = { ...online, channel: "welink", cliAvailable: false, cliInstall: { phase: "idle" } };
  vi.mocked(bridge.delivery).mockImplementation(async () => state);
  vi.mocked(bridge.chooseCli).mockImplementation(async () => state = { ...state, cliAvailable: true, cliPath: "D:/Portable/welink-cli.exe", cliSelectedPath: "D:/Portable/welink-cli.exe" });
  vi.mocked(bridge.resetCli).mockImplementation(async () => state = { ...state, cliPath: "E:/Automatic/welink-cli.exe", cliSelectedPath: undefined });
  await render(); await type("Keep this draft");
  expect(bridge.checkLogin).not.toHaveBeenCalled();
  expect(bridge.prepare).not.toHaveBeenCalled();
  await click(t("feedback.preview"));
  await click(t("welinkCli.choose")); expect(document.body.textContent).toContain("D:/Portable/welink-cli.exe");
  state = { ...state, cliPath: "E:/Automatic/welink-cli.exe" };
  await click(t("feedback.recheck")); expect(document.body.textContent).toContain(t("welinkCli.fallback"));
  await click(t("welinkCli.reset")); expect(document.body.textContent).not.toContain(t("welinkCli.fallback"));
  await click(t("feedback.back"));
  expect(document.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("Keep this draft");
  expect(bridge.prepare).toHaveBeenCalledOnce(); expect(send).not.toHaveBeenCalled();
});

it("installs only on click, polls installation, then enables summary sending after explicit preview", async () => {
  let state: FeedbackDelivery = { ...online, channel: "welink", cliAvailable: false, cliInstall: { phase: "idle" } };
  vi.mocked(bridge.delivery).mockImplementation(async () => state);
  vi.mocked(bridge.installCli).mockImplementation(async () => state = { ...state, cliInstall: { phase: "checking" } });
  await render(); await type("Installation fixture"); await click(t("feedback.preview"));
  expect(button(t("feedback.sendSummary")).disabled).toBe(true);
  expect(bridge.installCli).not.toHaveBeenCalled(); await click(t("welinkCli.install"));
  expect(document.body.textContent).toContain(t("welinkCli.phase.checking"));
  expect(button(t("welinkCli.install")).disabled).toBe(true);
  state = { ...state, cliAvailable: true, cliPath: "C:/managed/welink-cli.exe", cliInstall: { phase: "done" } };
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 1100)); });
  expect(document.body.textContent).toContain("C:/managed/welink-cli.exe");
  expect(button(t("feedback.sendSummary")).disabled).toBe(false); expect(send).not.toHaveBeenCalled();
});

it.each(["en", "zh"] as const)("freezes images and the unchanged description before explicit send in %s", async locale => {
  setLocale(locale); await render(); await type("Original problem\nSecond line"); await add();
  expect(document.querySelectorAll(".feedback-thumbnails figure")).toHaveLength(1);
  expect(send).not.toHaveBeenCalled();
  await click(t("feedback.preview"));
  expect(document.querySelector("[data-dialog-title]")?.textContent).toContain(t("feedback.confirm"));
  expect(document.querySelector(".feedback-problem p")?.textContent).toBe("Original problem\nSecond line");
  expect(document.querySelector(".feedback-tabs")).toBeNull();
  expect(document.querySelector<HTMLDetailsElement>(".feedback-details")!.open).toBe(false);
  expect(document.querySelector(".feedback-id")!.closest("details")).toBe(document.querySelector(".feedback-details"));
  expect(send).not.toHaveBeenCalled();
  await click(t("feedback.send"));
  expect(send).toHaveBeenCalledWith(saved!.payload.feedbackId, "online");
  expect(document.querySelector(".feedback-delivery")?.textContent).toContain(t("feedback.imagesUploaded"));
});
it("retains accepted images when a batch exceeds the limit", async () => {
  await render(); await add(6);
  expect(document.querySelectorAll(".feedback-thumbnails figure")).toHaveLength(5);
  expect(document.querySelector("[role=alert]")?.textContent).toContain("shot-5.png");
  expect(document.querySelector("[role=alert]")?.textContent).toContain(t("feedback.imageCountLimit"));
});
it("starts a new feedback without carrying over the previously frozen description or images", async () => {
  await render(); await type("Previous feedback"); await add(); await click(t("feedback.preview")); await click(t("feedback.send"));
  await click(t("feedback.new"));
  expect(document.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("");
  expect(document.querySelectorAll(".feedback-thumbnails figure")).toHaveLength(0);
  expect(button(t("feedback.preview")).disabled).toBe(true);
});
it("retries a failed image receipt under the original submitted feedback ID", async () => {
  await render(); await type("Retry the image"); await add(); await click(t("feedback.preview"));
  const id = saved!.payload.feedbackId;
  send.mockResolvedValueOnce({ ...saved!, status: "submitted", images: { count: 1, status: "failed", expiresAt: "2027-01-08T00:00:00Z" } });
  await click(t("feedback.send"));
  expect(document.querySelector(".feedback-delivery")?.textContent).toContain(t("feedback.imagesFailed"));
  await click(t("feedback.retryImages"));
  expect(send).toHaveBeenCalledTimes(2); expect(send).toHaveBeenLastCalledWith(id, "online");
  expect(document.querySelector(".feedback-delivery")?.textContent).toContain(t("feedback.imagesUploaded"));
});
it("keeps the frozen UUID when returning to preview without changing content", async () => {
  await render(); await type("Keep this content"); await add(); await click(t("feedback.preview"));
  const id = saved!.payload.feedbackId;
  await click(t("feedback.back")); await click(t("feedback.preview"));
  expect(saved!.payload.feedbackId).toBe(id); expect(bridge.prepare).toHaveBeenCalledOnce();
  await click(t("feedback.back")); await type("Changed description"); await click(t("feedback.preview"));
  expect(saved!.payload.feedbackId).not.toBe(id); expect(bridge.prepare).toHaveBeenCalledTimes(2);
});
it("rechecks automatic delivery after a network event without sending or losing the preview", async () => {
  await render(); await type("Network fixture"); await click(t("feedback.preview"));
  expect(document.querySelector(".feedback-channel")?.textContent).toBe(t("feedback.statusOnline"));
  vi.mocked(bridge.delivery).mockResolvedValue({ ...online, channel: "unavailable", online: false });
  await act(async () => { window.dispatchEvent(new Event("offline")); });
  expect(bridge.delivery).toHaveBeenLastCalledWith(true);
  expect(document.querySelector(".feedback-channel")?.textContent).toBe(t("feedback.statusOffline"));
  expect(button(t("feedback.keepDraft"))).toBeDefined();
  vi.mocked(bridge.delivery).mockResolvedValue({ ...online, channel: "welink", company: true });
  await act(async () => { window.dispatchEvent(new Event("online")); });
  expect(document.querySelector(".feedback-channel")?.textContent).toBe(t("feedback.statusOnline"));
  expect(document.querySelector(".feedback-id")?.textContent).toBe(saved!.payload.feedbackId);
  expect(send).not.toHaveBeenCalled();
});
it("refuses a changed delivery route and retains the reviewed record", async () => {
  await render(); await type("Route fixture"); await click(t("feedback.preview"));
  vi.mocked(bridge.delivery).mockResolvedValue({ ...online, channel: "welink", company: true });
  await click(t("feedback.send"));
  expect(send).not.toHaveBeenCalled(); expect(document.querySelector("[role=alert]")?.textContent).toBe(t("feedback.networkChanged"));
  expect(document.querySelector(".feedback-id")?.textContent).toBe(saved!.payload.feedbackId);
});
it("returns from image preview without closing feedback and restores thumbnail focus", async () => {
  await render(); await add();
  await act(async () => document.querySelector<HTMLButtonElement>(".feedback-thumbnail")!.click());
  expect(document.querySelector(".feedback-viewer img")).not.toBeNull();
  await click(t("common.close"));
  expect(closed).not.toHaveBeenCalled(); expect(document.querySelector(".feedback-viewer")).toBeNull();
  expect(document.activeElement).toBe(document.querySelector(".feedback-thumbnail"));
});
it.each(["draft", "history"])("closing from %s permits continuing or saving a dirty draft locally without sending", async page => {
  await render(); await type("Do not lose this"); await add();
  if (page === "history") await click(t("feedback.history"));
  await click(t("common.close"));
  expect(document.activeElement).toBe(button(t("feedback.keepEditing"))); expect(closed).not.toHaveBeenCalled();
  await click(t("feedback.keepEditing"));
  expect(document.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("Do not lose this");
  await click(t("common.close")); await click(t("feedback.keepDraft"));
  expect(closed).toHaveBeenCalledOnce(); expect(bridge.prepare).toHaveBeenCalledOnce(); expect(send).not.toHaveBeenCalled();
});
it("missing local attachments block sending the reviewed payload", async () => {
  await render(); await type("Missing fixture"); await add(); images.mockRejectedValue(new Error("missing"));
  await click(t("feedback.preview"));
  expect(button(t("feedback.send")).disabled).toBe(true);
  expect(document.querySelector("[role=alert]")?.textContent).toBe(t("feedback.imageLoad"));
  expect(send).not.toHaveBeenCalled();
});

it("keeps routing out of the editor, discloses privacy and preserves a draft through history", async () => {
  setLocale("zh"); await render();
  expect(document.querySelector("[data-dialog-title]")?.contains(button(t("feedback.history")))).toBe(true);
  expect(document.querySelector(".feedback-route, [role=tablist]")).toBeNull();
  expect(document.querySelector(".feedback-editor textarea")).toBe(document.activeElement);
  expect(document.querySelector<HTMLElement>("#feedback-privacy")!.hidden).toBe(true);
  await click(t("feedback.privacyShort"));
  expect(document.querySelector<HTMLElement>("#feedback-privacy")!.hidden).toBe(false);
  await type("保留草稿");
  const drop = new Event("drop", { bubbles: true, cancelable: true });
  Object.defineProperty(drop, "dataTransfer", { value: { files: [new File([png], "draft.png")] } });
  await act(async () => { document.querySelector(".feedback-editor")!.dispatchEvent(drop); });
  await click(t("feedback.history")); await click(t("feedback.new"));
  expect(document.querySelector("textarea")!.value).toBe("保留草稿");
  expect(document.querySelectorAll(".feedback-editor figure")).toHaveLength(1);
  expect(bridge.prepare).not.toHaveBeenCalled();
});

it("removes stale destinations while checking and provides local recovery after a failed check", async () => {
  setLocale("zh");
  vi.mocked(bridge.delivery).mockResolvedValue({ ...online, checkedAt: "2026-12-20T14:36:00" });
  await render(); await type("刷新"); await click(t("feedback.preview"));
  expect(document.querySelector(".feedback-channel")?.textContent).toContain("14:36");
  expect(document.querySelector(".feedback-route")!.outerHTML).not.toMatch(/内网|公网|公有网络|外网/);
  let reject!: () => void;
  vi.mocked(bridge.delivery).mockImplementationOnce(() => new Promise((_, fail) => { reject = fail; }));
  await click(t("feedback.recheck"));
  expect(document.querySelector(".feedback-channel")?.textContent).toBe(t("feedback.detecting"));
  expect(document.querySelector("#feedback-route")).toBeNull();
  expect(button(t("feedback.send")).disabled).toBe(true);
  await act(async () => reject());
  expect(document.querySelector(".feedback-channel")?.textContent).toBe(t("feedback.statusOffline"));
  await click(t("feedback.keepDraft"));
  expect(closed).toHaveBeenCalledOnce(); expect(send).not.toHaveBeenCalled();
});

it("retains manual forwarding and distinguishes unavailable connectivity from a ready login", async () => {
  setLocale("zh");
  vi.mocked(bridge.setMode).mockResolvedValue({ ...online, mode: "intranet", online: false, channel: "welink", cliAvailable: true, cliPath: "D:/fixture/welink-cli.exe" });
  await render(); await type("手动转交"); await click(t("feedback.preview"));
  const choice = document.querySelector<HTMLSelectElement>("#feedback-route")!;
  await act(async () => { choice.value = "intranet"; choice.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(bridge.setMode).toHaveBeenCalledWith("intranet");
  expect(document.querySelector(".feedback-channel")?.textContent).toBe(t("feedback.statusOffline"));
  expect(document.querySelector(".feedback-route")!.outerHTML).not.toMatch(/内网|公网|公有网络|外网/);
  expect(document.querySelector(".feedback-login")).toBeNull();
  expect(document.querySelector(".feedback-details .feedback-tool-details")).not.toBeNull();
  expect(button(t("feedback.sendSummary")).disabled).toBe(false);
  expect(document.querySelector(".feedback-meta")?.textContent).toContain("fixture");
  expect(send).not.toHaveBeenCalled();
});

it("requires an explicit decision before replacing unfinished input with a saved draft", async () => {
  await bridge.prepare("Older draft", "settings/app");
  await render(); await type("Unfinished"); await add();
  await click(t("feedback.history"));
  const selectRecord = () => act(async () => document.querySelector<HTMLButtonElement>(".feedback-history-select")!.click());
  await selectRecord(); await click(t("feedback.keepEditing"));
  expect(document.querySelector("textarea")!.value).toBe("Unfinished");
  expect(document.querySelector(".feedback-thumbnail")).not.toBeNull();
  await click(t("feedback.history")); await selectRecord(); await click(t("feedback.keepDraft"));
  expect(document.querySelector(".feedback-problem p")?.textContent).toBe("Older draft");
  expect(saved!.payload.description).toBe("Unfinished");
  expect(closed).not.toHaveBeenCalled(); expect(send).not.toHaveBeenCalled();
});

it.each(["en", "zh"] as const)("deletes one history record after inline confirmation in %s and keeps the draft", async locale => {
  setLocale(locale);
  const older: FeedbackRecord = { payload: { feedbackId: "00000000-0000-4000-8000-000000000001", product: "ai_bot", appVersion: "test", description: "Older record", diagnostics: { platform: "win32", arch: "x64", osVersion: "test", electronVersion: "test", nodeVersion: "test", page: "settings/app", events: [] } }, createdAt: "2026-12-09T00:00:00Z", status: "submitted" };
  const newer: FeedbackRecord = { payload: { ...older.payload, feedbackId: "00000000-0000-4000-8000-000000000002", description: "Newer record" }, createdAt: "2026-12-10T00:00:00Z", status: "local" };
  let records = [newer, older];
  vi.mocked(bridge.list).mockImplementation(async () => records);
  vi.mocked(bridge.delete).mockImplementation(async id => records = records.filter(item => item.payload.feedbackId !== id));
  await render(); await type("Keep this draft"); await click(t("feedback.history"));
  expect(document.querySelectorAll(".feedback-history-row")).toHaveLength(2);
  expect(document.querySelector(".feedback-history-select button, .feedback-history-delete button")).toBeNull();
  await act(async () => document.querySelector<HTMLButtonElement>(`[aria-label="${t("feedback.deleteHistory", { name: "Newer record" })}"]`)!.click());
  expect(document.body.textContent).toContain(t("feedback.deleteHint"));
  expect(bridge.delete).not.toHaveBeenCalled();
  await click(t("common.cancel"));
  expect(bridge.delete).not.toHaveBeenCalled(); expect(document.querySelectorAll(".feedback-history-row")).toHaveLength(2);
  await act(async () => document.querySelector<HTMLButtonElement>(`[aria-label="${t("feedback.deleteHistory", { name: "Newer record" })}"]`)!.click());
  await click(t("feedback.confirmDelete"));
  expect(bridge.delete).toHaveBeenCalledWith(newer.payload.feedbackId);
  expect(document.querySelectorAll(".feedback-history-row")).toHaveLength(1);
  expect(document.body.textContent).toContain("Older record"); expect(document.body.textContent).not.toContain("Newer record");
  expect(document.body.textContent).toContain(t("feedback.deleted"));
  await click(t("feedback.new"));
  expect(document.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("Keep this draft");
});

it("collapses the preview of a deleted history record without clearing the description", async () => {
  const kept: FeedbackRecord = { payload: { feedbackId: "00000000-0000-4000-8000-000000000003", product: "ai_bot", appVersion: "test", description: "Keep preview", diagnostics: { platform: "win32", arch: "x64", osVersion: "test", electronVersion: "test", nodeVersion: "test", page: "settings/app", events: [] } }, createdAt: "2026-12-09T00:00:00Z", status: "submitted" };
  let records = [kept];
  vi.mocked(bridge.list).mockImplementation(async () => records);
  vi.mocked(bridge.delete).mockImplementation(async id => records = records.filter(item => item.payload.feedbackId !== id));
  await render(); await type("Unsaved description"); await click(t("feedback.history"));
  await act(async () => document.querySelector<HTMLButtonElement>(".feedback-history-select")!.click());
  expect(document.querySelector(".feedback-problem p")?.textContent).toBe("Keep preview");
  await click(t("feedback.history"));
  await act(async () => document.querySelector<HTMLButtonElement>(`[aria-label="${t("feedback.deleteHistory", { name: "Keep preview" })}"]`)!.click());
  await click(t("feedback.confirmDelete"));
  expect(document.querySelector(".feedback-problem")).toBeNull();
  expect(document.querySelector(".feedback-history")).not.toBeNull();
  await click(t("feedback.new"));
  expect(document.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe("Unsaved description");
});

it("allows preview again after deleting one of 100 local records", async () => {
  const records = Array.from({ length: 100 }, (_, index) => ({ payload: { feedbackId: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`, product: "ai_bot" as const, appVersion: "test", description: `Saved ${index}`, diagnostics: { platform: "win32", arch: "x64", osVersion: "test", electronVersion: "test", nodeVersion: "test", page: "settings/app", events: [] } }, createdAt: "2026-12-09T00:00:00Z", status: "local" as const }));
  vi.mocked(bridge.list).mockImplementation(async () => records);
  vi.mocked(bridge.prepare).mockImplementation(async () => { if (records.length >= 100) throw new Error("本机已保存 100 条反馈，请先备份并整理反馈历史。"); throw new Error("prepared"); });
  vi.mocked(bridge.delete).mockImplementation(async id => { records.splice(records.findIndex(item => item.payload.feedbackId === id), 1); return records; });
  await render(); await type("Need another slot"); await click(t("feedback.preview"));
  expect(document.querySelector("[role=alert]")?.textContent).toBe(t("feedback.failed"));
  await click(t("feedback.history"));
  await act(async () => document.querySelector<HTMLButtonElement>(`[aria-label="${t("feedback.deleteHistory", { name: "Saved 0" })}"]`)!.click());
  await click(t("feedback.confirmDelete"));
  expect(records).toHaveLength(99);
  await click(t("feedback.new")); await click(t("feedback.preview"));
  expect(bridge.prepare).toHaveBeenCalledTimes(2);
});

it("captures AI and connector outcomes without identifiers, model output, query strings or tool input", () => {
  const base = { eventId: "private-event", threadId: "private-thread", provider: "codex", turnId: "private-turn", createdAt: new Date().toISOString() };
  trackFeedbackFrame({ kind: "runtime", event: { ...base, type: "turn.started" } });
  trackFeedbackFrame({ kind: "runtime", event: { ...base, type: "item.started", itemType: "tool", itemId: "private-id", title: "WeLink private", input: "private" } });
  trackFeedbackFrame({ kind: "runtime", event: { ...base, type: "item.completed", itemType: "tool", itemId: "private-id", ok: false, output: "private" } });
  trackFeedbackFrame({ kind: "runtime", event: { ...base, type: "runtime.error", message: "private" } });
  trackFeedbackRequest("/api/native-office/welink?private", Date.now(), 503);
  const result = JSON.stringify(feedbackSnapshot());
  expect(result).not.toContain("private");
  for (const label of ["ai-request", "tool-call", "RUNTIME", "welink", "HTTP_503"]) expect(result).toContain(label);
  for (let i = 0; i < 110; i++) trackFeedbackRequest("/api/private", Date.now(), 500);
  expect(feedbackSnapshot()).toHaveLength(100);
});

it("only includes optional diagnostics when selected and never queries an online receipt for a WeLink delivery", async () => {
  vi.mocked(bridge.delivery).mockResolvedValue({ ...online, channel: "welink", company: true, cliAvailable: true, cliPath: "D:/fixture/welink-cli.exe" });
  await render(); await type("Fixture");
  await click(t("feedback.privacyShort"));
  const checkbox = document.querySelector<HTMLInputElement>(".feedback-log-option input")!;
  expect(checkbox.checked).toBe(false);
  await act(async () => checkbox.click());
  await click(t("feedback.preview"));
  expect(vi.mocked(bridge.prepare).mock.calls[0][3]).toMatchObject({ detailed: true, internalOnly: true });
  send.mockImplementation(async () => ({ ...saved!, handoff: { state: "sent", fileState: "sent", receiver: "fixture", packagePath: "" } }));
  await click(t("feedback.send"));
  expect(document.body.textContent).toContain(t("feedback.fullSent"));
  expect(button(t("feedback.refresh"))).toBeUndefined();
  await click(t("feedback.done"));
  expect(bridge.refresh).not.toHaveBeenCalled();
});
