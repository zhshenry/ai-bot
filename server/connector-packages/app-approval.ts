import { createHash, randomUUID } from "node:crypto";
import type { CapabilityDeclaration } from "../../shared/app-capabilities.ts";
import type { ApprovalMode } from "../../shared/approval-mode.ts";
import { effectiveOutboundPolicy, type OutboundPolicy } from "../../shared/outbound.ts";
import { autoVerdict } from "../auto-approve.ts";
import type { AppBot, AppHost } from "./app-host.ts";

export interface ApprovalBinding {
  approvalId: string;
  botId: string;
  source: "public" | "enterprise";
  appId: string;
  connectorId: string;
  instanceId: string;
  accountIdentity: string;
  grantInstance: string;
  connectionEpoch: number;
  packageSha256: string;
  capabilityId: string;
  operationDigest: string;
}

type Outcome = "allowed" | "denied" | "invalidated" | "timeout";
export interface ApprovalPort {
  mode: ApprovalMode;
  outbound?: OutboundPolicy;
  draftOnly?: boolean;
  remembered?(identity: Readonly<ApprovalBinding>, tool: string): boolean;
  open(requestId: string, tool: string, summary: string): void;
  settle(requestId: string, outcome: Outcome): void;
}

export function operationDigest(detail: object) {
  const canonical = JSON.stringify(detail, (_, value) =>
    value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value);
  return createHash("sha256").update(canonical).digest("hex");
}

export class AppInvalidated extends Error {
  constructor() { super("应用、账号、权限或操作内容已变化，本次确认已失效，请重新发起操作。"); this.name = "AppInvalidated"; }
}

export function decision(port: ApprovalPort, cap: Pick<CapabilityDeclaration, "operation" | "confirmation">,
  tool: string, binding: Readonly<ApprovalBinding>) {
  const { operation, confirmation } = cap;
  const full = port.mode === "full";
  const outbound = operation === "outbound";
  if (outbound && port.draftOnly) return "denied";
  const manual = confirmation === "always" || operation === "transaction"
    || (outbound && (!full || effectiveOutboundPolicy(port.outbound, full).policy !== "allow"))
    || (confirmation === "required" && !full);
  const verdict = autoVerdict(port.mode, tool, {
    requiresExplicitApproval: manual,
    toolAllowed: !manual && port.mode === "auto" && (operation === "read" || !!port.remembered?.(binding, tool)),
  });
  return verdict.approve && !(operation !== "read" && verdict.source === "web-search") ? "allowed" : "ask";
}

interface Card {
  threadId: string;
  current(): boolean;
  finish(outcome: Outcome): boolean;
}

export class AppApprovals {
  private cards = new Map<string, Card>();

  answer(threadId: string, requestId: string, allow: boolean) {
    const card = this.cards.get(requestId);
    if (!card || card.threadId !== threadId) return "unavailable";
    return card.finish(allow ? "allowed" : "denied") ? "allowed-once" : "rejected";
  }

  recheck() {
    for (const card of this.cards.values()) if (!card.current()) card.finish("invalidated");
  }

  async request(threadId: string, port: ApprovalPort, signal: AbortSignal, tool: string, summary: string,
    cap: Pick<CapabilityDeclaration, "operation" | "confirmation">, capture: (id: string) => ApprovalBinding | undefined) {
    const id = "managed-app-" + randomUUID();
    const initial = capture(id);
    if (!initial || signal.aborted) throw new AppInvalidated();
    const frozen = Object.freeze({ ...initial });
    const current = () => {
      try {
        const live = !signal.aborted && capture(id);
        return !!live && (Object.keys(frozen) as (keyof ApprovalBinding)[]).every(k => live[k] === frozen[k]);
      } catch { return false; }
    };
    const verdict = decision(port, cap, tool, frozen);
    if (verdict !== "ask") return verdict === "allowed" && current();
    if (summary.length > 22000) return false;
    return new Promise<boolean>((resolve, reject) => {
      const invalidate = () => finish("invalidated");
      const finish = (attempt: Outcome) => {
        if (!this.cards.delete(id)) return false;
        clearInterval(watch);
        clearTimeout(timer);
        signal.removeEventListener("abort", invalidate);
        const outcome = current() ? attempt : "invalidated";
        try { port.settle(id, outcome); } catch { reject(new AppInvalidated()); return false; }
        if (outcome === "invalidated") reject(new AppInvalidated());
        else resolve(outcome === "allowed");
        return outcome === "allowed";
      };
      const timer = setTimeout(() => finish("timeout"), 120000);
      const watch = setInterval(() => { if (!current()) invalidate(); }, 200);
      signal.addEventListener("abort", invalidate, { once: true });
      this.cards.set(id, { threadId, current, finish });
      try { port.open(id, tool, summary); } catch { invalidate(); }
    });
  }
}

export function appApproval(cards: AppApprovals, port: ApprovalPort, ctx: {
  threadId: string; bot: AppBot; signal: AbortSignal; host: AppHost; key: string;
  cap: CapabilityDeclaration; tool: string; details: object; valid(): boolean;
}) {
  const { host, bot, key, cap, tool, details } = ctx;
  const capture = (approvalId: string): ApprovalBinding | undefined => {
    if (!ctx.valid()) return;
    const app = host.active(bot).find(a => a.key === key && a.authorizedCapabilities.includes(cap.id));
    if (!app || !app.canInvoke(tool)) return;
    const connectorId = app.pkg.id;
    const parent = host.inspectApps(bot).find(a => a.connectors.some(c => c.connectorId === connectorId));
    if (!parent) return;
    return {
      approvalId, botId: bot.id, source: host.kind, appId: parent.appId, connectorId,
      instanceId: app.instance.instanceId, accountIdentity: app.instance.accountIdentity,
      grantInstance: app.botGrant.grantInstance, connectionEpoch: app.instance.connectionEpoch,
      packageSha256: app.packageSha256, capabilityId: cap.id, operationDigest: operationDigest({ tool, details }),
    };
  };
  const identity = capture("");
  if (!identity) throw new AppInvalidated();
  const summary = JSON.stringify({ action: cap.name, app: identity.appId, connector: key, account: identity.accountIdentity,
    capability: cap.id, operation: cap.operation, ...details }, (key, value) =>
    /^(authorization|proxyAuthorization|cookie|password|passphrase|token|apiKey|accessToken|secret)$/i.test(key.replace(/[-_]/g, ""))
      ? "[redacted]" : value, 2);
  return cards.request(ctx.threadId, port, ctx.signal, tool, summary, cap, capture);
}
