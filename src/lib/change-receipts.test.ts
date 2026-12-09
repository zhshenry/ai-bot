import { afterEach, expect, it } from "vitest";
import type { OptionCardData } from "@/state/store";
import type { WebhookRequestCardData } from "../../shared/webhook-request";
import { setLocale } from "./i18n";
import { canUndoWebhookReceipt, sharedMemoryReceipt, webhookReceiptFields, webhookReceiptSummary, webhookReceiptValue } from "./change-receipts";

const memory = (subtitle: string): OptionCardData => ({ title: "Remember", subtitle, options: [], teamMemoryRequest: { section: "", entryId: "entry", kind: "decision", revision: "v1" } });
const webhook = (): WebhookRequestCardData => ({ version: 1, requestId: "request", botId: "bot", threadId: "chat", createdAt: 1, resultId: "hook",
  operation: { action: "update", webhookId: "hook", changes: { eventTypes: ["order.created", "order.paid"] } },
  undo: { name: "Orders", appliedUpdatedAt: 2, before: { name: "Orders", instructions: "Fixture only", runOn: "maus", enabled: true, eventTypes: ["order.created"] } },
});
afterEach(() => setLocale("en"));

it("reads the saved memory name and content without a live lookup", () => {
  expect(sharedMemoryReceipt(memory("Decision: Project reports — Conclusion first."))).toEqual({ name: "Project reports", body: "Conclusion first." });
});

it.each(["Decision: Project — Reports — Conclusion first.", "Decision: Project reports — Conclusion — Evidence.", "Old record without a structured heading", "Decision: Project reports — "])("preserves an ambiguous or incomplete memory record verbatim: %s", subtitle => {
  expect(sharedMemoryReceipt(memory(subtitle))).toEqual({ body: subtitle });
});

it("compares only saved webhook changes and preserves their snapshot", () => {
  const request = webhook(), original = structuredClone(request);
  const fields = webhookReceiptFields(request);
  expect(fields).toEqual([{ key: "eventTypes", label: "receipt.webhook.events", beforeKnown: true, before: ["order.created"], after: ["order.created", "order.paid"] }]);
  expect(webhookReceiptSummary(fields)).toBe("Events received: added order.paid");
  expect(request).toEqual(original);
  setLocale("zh");expect(webhookReceiptSummary(fields)).toBe("接收事件：新增 order.paid");
});

it("does not claim a missing before-value or all-event filter was an explicit removed event", () => {
  const request = webhook();delete request.undo!.before;
  expect(webhookReceiptFields(request)[0].beforeKnown).toBe(false);
  expect(webhookReceiptSummary(webhookReceiptFields(request))).toBe("Updated: Events received");
  request.undo!.before = { name: "Orders", instructions: "", runOn: "maus", enabled: true };
  expect(webhookReceiptSummary(webhookReceiptFields(request))).toBe("Updated: Events received");
  expect(webhookReceiptValue("eventTypes", [])).toBe("All events");
  expect(webhookReceiptValue("payloadFilter", undefined)).toBe("No filters");
});

it("omits fields unchanged in the saved snapshot and keeps a removed filter explicit", () => {
  const request = webhook();request.operation = { action: "update", webhookId: "hook", changes: { name: "Orders", payloadFilter: {} } };
  request.undo!.before!.payloadFilter = { region: "north" };
  const fields = webhookReceiptFields(request);
  expect(fields.map(field => field.key)).toEqual(["payloadFilter"]);
  expect(webhookReceiptValue("payloadFilter", fields[0].before)).toContain("north");
  expect(webhookReceiptValue("payloadFilter", fields[0].after)).toBe("No filters");
});

it("offers only an original webhook operation the undo endpoint can identify", () => {
  const request = webhook();expect(canUndoWebhookReceipt(request)).toBe(true);
  delete request.undo!.before;expect(canUndoWebhookReceipt(request)).toBe(false);
  request.operation = { action: "pause", webhookId: "hook" };expect(canUndoWebhookReceipt(request)).toBe(true);
  delete request.undo!.appliedUpdatedAt;expect(canUndoWebhookReceipt(request)).toBe(false);
  request.operation = { action: "delete", webhookId: "hook" };expect(canUndoWebhookReceipt(request)).toBe(true);
  request.operation = { action: "run_now", webhookId: "hook" };expect(canUndoWebhookReceipt(request)).toBe(false);
  request.operation = { action: "delete", webhookId: "hook" };delete request.resultId;expect(canUndoWebhookReceipt(request)).toBe(false);
});
