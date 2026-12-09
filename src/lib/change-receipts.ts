import type { OptionCardData } from "@/state/store";
import type { WebhookRequestCardData, WebhookRequestDefinition } from "../../shared/webhook-request";
import { t } from "./i18n";

export function sharedMemoryReceipt(card: OptionCardData): { name?: string; body: string } {
  const kind = card.teamMemoryRequest?.kind;
  const prefix = kind ? `${kind[0]?.toUpperCase()}${kind.slice(1)}: ` : "";
  const parts = prefix && card.subtitle.startsWith(prefix) ? card.subtitle.slice(prefix.length).split(" — ") : [];
  return parts.length === 2 && parts.every(part => part.trim()) ? { name: parts[0], body: parts[1] } : { body: card.subtitle };
}

const WEBHOOK_FIELDS = {
  name: "receipt.webhook.name", instructions: "receipt.webhook.instructions", runOn: "receipt.webhook.runOn",
  eventTypes: "receipt.webhook.events", payloadFilter: "receipt.webhook.filter", sameConversation: "receipt.webhook.sameConversation",
} as const;

export type WebhookReceiptField = { key: keyof WebhookRequestDefinition; label: typeof WEBHOOK_FIELDS[keyof typeof WEBHOOK_FIELDS]; beforeKnown: boolean; before: unknown; after: unknown };

export function webhookReceiptFields(request: WebhookRequestCardData): WebhookReceiptField[] {
  if (request.operation.action !== "update") return [];
  const { changes } = request.operation, before = request.undo?.before;
  return (Object.keys(WEBHOOK_FIELDS) as Array<keyof WebhookRequestDefinition>).filter(key =>
    Object.hasOwn(changes, key) && (!before || JSON.stringify(before[key]) !== JSON.stringify(changes[key]))
  ).map(key => ({ key, label: WEBHOOK_FIELDS[key], beforeKnown: Boolean(before), before: before?.[key], after: changes[key] }));
}

export function webhookReceiptValue(key: keyof WebhookRequestDefinition, value: unknown): string {
  if (key === "eventTypes") return Array.isArray(value) && value.length ? value.join("\n") : t("receipt.webhook.allEvents");
  if (key === "payloadFilter") return value && Object.keys(value).length ? JSON.stringify(value, null, 2) : t("receipt.webhook.noFilter");
  if (key === "sameConversation") return t(value === true ? "receipt.enabled" : "receipt.disabled");
  if (key === "runOn") return value === "maus" ? t("receipt.webhook.botComputer") : value === "cloud" ? t("receipt.webhook.privateDesktop") : String(value ?? "");
  return typeof value === "string" && value ? value : t("receipt.empty");
}

export function webhookReceiptSummary(fields: WebhookReceiptField[]): string {
  const field = fields.length === 1 ? fields[0] : undefined;
  const before = field?.before, after = field?.after;
  if (field?.key === "eventTypes" && field.beforeKnown && Array.isArray(after) && after.length && Array.isArray(before) && before.length) {
    const added = after.filter(event => !before.includes(event));
    const removed = before.filter(event => !after.includes(event));
    if (added.length && !removed.length) return t("receipt.webhook.eventsAdded", { events: added.join(", ") });
    if (removed.length && !added.length) return t("receipt.webhook.eventsRemoved", { events: removed.join(", ") });
  }
  return fields.length ? t("receipt.webhook.changed", { fields: fields.map(field => t(field.label)).join(", ") }) : "";
}

export function canUndoWebhookReceipt(request: WebhookRequestCardData): boolean {
  if (!request.resultId || request.operation.action === "run_now") return false;
  if (request.operation.action === "update") return Boolean(request.undo?.before && request.undo.appliedUpdatedAt !== undefined);
  return request.operation.action === "delete" || request.undo?.appliedUpdatedAt !== undefined;
}
