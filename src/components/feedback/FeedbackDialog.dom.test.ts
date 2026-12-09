// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import type { FeedbackBridge, FeedbackDelivery, FeedbackImageContent, FeedbackImageUpload, FeedbackRecord } from "../../../shared/feedback.mjs";
import { FeedbackDialog } from "./FeedbackDialog";

const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0]);
let root: Root, host: HTMLDivElement, bridge: FeedbackBridge;
let files: FeedbackImageContent[], saved: FeedbackRecord | undefined, sequence: number;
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
    prepare: vi.fn(async (description: string, _page: string, uploads: FeedbackImageUpload[] = []) => {
      files = uploads.map((image, index) => ({ name: `${index + 1}.png`, label: image.name, type: "image/png", bytes: image.data.length, data: image.data }));
      saved = { payload: { feedbackId: `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`, product: "ai_bot", appVersion: "test", description: description.trim(), diagnostics: { platform: "win32", arch: "x64", osVersion: "test", electronVersion: "test", nodeVersion: "test", page: "settings/app", events: [] } }, createdAt: "2026-12-09T00:00:00Z", status: "local", ...(files.length ? { attachments: files.map(({ data: _data, ...metadata }) => metadata) } : {}) };
      return saved;
    }),
    list: vi.fn(async () => saved ? [saved] : []),
    images: images.mockImplementation(async () => files),
    delivery: vi.fn(async () => online), setMode: vi.fn(async mode => ({ ...online, mode })),
    send: send.mockImplementation(async () => ({ ...saved!, status: "submitted", images: { count: files.length, status: "submitted", expiresAt: "2027-01-08T00:00:00Z" } })),
    refresh: vi.fn(async () => saved!), export: vi.fn(async () => true), copy: vi.fn(async () => {}), copyWelink: vi.fn(async () => ({ record: saved!, opened: false })),
  };
  Object.defineProperty(window, "ogb", { configurable: true, value: { feedback: bridge } });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); Reflect.deleteProperty(window, "ogb"); vi.unstubAllGlobals(); });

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
