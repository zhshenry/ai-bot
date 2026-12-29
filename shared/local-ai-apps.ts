/**
 * Shared read-only summary & native-session desk contracts for Local AI Apps (REL025 0B).
 * Every app selects one of four honest summary kinds (subscription, balance, checkin, runtime);
 * apps without subscription windows never fabricate synthetic quota bars.
 */

export type LocalAiAlertSeverity = "none" | "warning" | "danger";

export const LOCAL_AI_WARNING_PERCENT = 80;

export interface LocalAiQuotaWindow {
  available: boolean;
  usedPercent: number | null;
  remainingPercent: number | null;
  resetsAt: string | null;
}

export interface LocalAiQuotaBreakdownItem {
  label: string;
  usedPercent?: number | null;
  remainingPercent?: number | null;
  resetsAt?: string | null;
  detail?: string;
}

export type LocalAiSubscriptionStatus =
  | "normal"
  | "warning"
  | "exhausted"
  | "api-key"
  | "expired"
  | "cooldown"
  | "unavailable";

export interface LocalAiSubscriptionSummary {
  kind: "subscription";
  status: LocalAiSubscriptionStatus;
  planLabel?: string;
  channelLabel?: string;
  updatedAt?: string | null;
  fiveHour?: LocalAiQuotaWindow | null;
  weekly?: LocalAiQuotaWindow | null;
  breakdown?: readonly LocalAiQuotaBreakdownItem[];
  loginCommand?: string;
  retryAfterSeconds?: number;
  note?: string;
}

export type LocalAiBalanceStatus = "available" | "account-login" | "expired" | "unavailable";

export interface LocalAiBalanceEntry {
  currency: string;
  total: string;
  toppedUp?: string;
  granted?: string;
}

export interface LocalAiBalanceSummary {
  kind: "balance";
  status: LocalAiBalanceStatus;
  balances: readonly LocalAiBalanceEntry[];
  updatedAt?: string | null;
  note?: string;
}

export type LocalAiCheckinStatus = "claimed" | "pending" | "attention" | "disconnected";

export interface LocalAiCheckinSummary {
  kind: "checkin";
  status: LocalAiCheckinStatus;
  accountName?: string;
  pointsLabel?: string;
  routineSummary?: string;
  updatedAt?: string | null;
  note?: string;
}

export type LocalAiRuntimeStatus = "ready" | "standby" | "attention" | "disconnected";

export interface LocalAiRuntimeRow {
  label: string;
  value: string;
  mono?: boolean;
  tone?: "attention";
}

export interface LocalAiRuntimeSummary {
  kind: "runtime";
  status: LocalAiRuntimeStatus;
  rows: readonly LocalAiRuntimeRow[];
  updatedAt?: string | null;
  note?: string;
}

export type LocalAiAppSummary =
  | LocalAiSubscriptionSummary
  | LocalAiBalanceSummary
  | LocalAiCheckinSummary
  | LocalAiRuntimeSummary;

export interface LocalAiQuickGlanceItem {
  /** Catalog row id used for alert dots (e.g. `cli-codex`, `workbuddy-desktop`). */
  catalogId: string;
  /** Target identifier used to jump straight to that app's detail view. */
  targetId: string;
  targetKind: "native" | "desktop-app";
  name: string;
  summary: LocalAiAppSummary;
}

export type LocalAiSessionFilter = "all" | "running" | "bound";
export type LocalAiSessionState = "idle" | "running" | "waiting-user" | "unknown";
export type LocalAiSessionOrigin = "local" | "cloud";

export interface LocalAiNativeSession {
  id: string;
  title: string;
  cwd?: string;
  updatedAt?: string;
  state: LocalAiSessionState;
  origin?: LocalAiSessionOrigin;
  boundBotId?: string;
  boundBotName?: string;
  canContinue?: boolean;
  model?: string;
  resumeCommand?: string;
  canOpenNative?: boolean;
  canBind?: boolean;
  canRename?: boolean;
  canFork?: boolean;
  canCompact?: boolean;
  canStop?: boolean;
  stopToken?: string;
}

export interface LocalAiSelectOption {
  id: string;
  label: string;
}

export interface LocalAiSessionCapabilities {
  canCreate?: boolean;
  canSelectModel?: boolean;
  canSelectEffort?: boolean;
  models?: readonly LocalAiSelectOption[];
  effortLevels?: readonly LocalAiSelectOption[];
  canBind?: boolean;
  canOpenNative?: boolean;
  syncBoundaryHint?: string;
}

export interface LocalAiAuthorizedBot {
  id: string;
  name: string;
  /** Bot's existing 3-tier approval level; displayed read-only without per-app overrides. */
  approvalMode: "ask" | "auto" | "full" | "edits" | "custom";
}

export interface LocalAiNewSessionPayload {
  botId: string;
  projectPath: string;
  prompt: string;
  model?: string;
  effort?: string;
}

export interface LocalAiSessionDeskActions {
  onRefresh?(): Promise<void> | void;
  onCreate?(payload: LocalAiNewSessionPayload): Promise<void> | void;
  onContinue?(session: LocalAiNativeSession): Promise<void> | void;
  onBind?(session: LocalAiNativeSession, botId: string): Promise<void> | void;
  onUnbind?(session: LocalAiNativeSession): Promise<void> | void;
  onRename?(session: LocalAiNativeSession, nextTitle: string): Promise<void> | void;
  onFork?(session: LocalAiNativeSession): Promise<void> | void;
  onCompact?(session: LocalAiNativeSession): Promise<void> | void;
  onStop?(session: LocalAiNativeSession): Promise<void> | void;
  onOpenNative?(session: LocalAiNativeSession): Promise<void> | void;
}

/** Shape compatible with `/api/plan-usage` rows (`server/plan-usage.ts`). */
export interface PlanUsageRowLike {
  id: string;
  name: string;
  driver: string;
  ok: boolean;
  error: string | null;
  plan: string | null;
  fiveHour?: LocalAiQuotaWindow | null;
  weekly?: LocalAiQuotaWindow | null;
  extra?: readonly {
    label: string;
    usedPercent: number;
    remainingPercent: number;
    resetsAt: string | null;
    spend?: { usedMinor: number; limitMinor: number; currency: string; exponent: number };
  }[];
  models?: readonly {
    name: string;
    windows: readonly { label: string; usedPercent: number; remainingPercent: number; resetsAt: string | null }[];
  }[];
  codexCredits?: true;
}

export function usedPercentOf(window?: LocalAiQuotaWindow | null): number | null {
  if (!window || !window.available) return null;
  if (typeof window.usedPercent === "number" && Number.isFinite(window.usedPercent)) {
    return Math.max(0, Math.min(100, Math.round(window.usedPercent)));
  }
  if (typeof window.remainingPercent === "number" && Number.isFinite(window.remainingPercent)) {
    return Math.max(0, Math.min(100, Math.round(100 - window.remainingPercent)));
  }
  return null;
}

export function tightestQuotaWindow(
  summary: LocalAiSubscriptionSummary,
): { slot: "fiveHour" | "weekly"; usedPercent: number; remainingPercent: number; resetsAt: string | null } | null {
  const candidates: Array<{ slot: "fiveHour" | "weekly"; usedPercent: number; remainingPercent: number; resetsAt: string | null }> = [];
  for (const slot of ["fiveHour", "weekly"] as const) {
    const window = summary[slot];
    const used = usedPercentOf(window);
    if (used === null) continue;
    const remaining = typeof window?.remainingPercent === "number" && Number.isFinite(window.remainingPercent)
      ? Math.max(0, Math.min(100, Math.round(window.remainingPercent)))
      : 100 - used;
    candidates.push({ slot, usedPercent: used, remainingPercent: remaining, resetsAt: window?.resetsAt ?? null });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => b.usedPercent - a.usedPercent);
  return candidates[0]!;
}

/** Catalog rows only show a lightweight dot for >=80% warning, exhausted quota, expired sign-in, or attention states. */
export function localAiAlertSeverity(summary: LocalAiAppSummary | null | undefined): LocalAiAlertSeverity {
  if (!summary) return "none";
  if (summary.kind === "subscription") {
    if (summary.status === "exhausted" || summary.status === "expired") return "danger";
    if (summary.status === "warning" || summary.status === "cooldown") return "warning";
    const tightest = tightestQuotaWindow(summary);
    if (tightest) {
      if (tightest.usedPercent >= 100 || tightest.remainingPercent <= 0) return "danger";
      if (tightest.usedPercent >= LOCAL_AI_WARNING_PERCENT) return "warning";
    }
    return "none";
  }
  if (summary.kind === "balance") {
    return summary.status === "expired" ? "danger" : "none";
  }
  if (summary.kind === "checkin") {
    return summary.status === "attention" ? "warning" : "none";
  }
  return summary.status === "attention" ? "warning" : "none";
}

function formatSpendMinor(spend: { usedMinor: number; limitMinor: number; currency: string; exponent: number }): string {
  const divisor = 10 ** Math.max(0, spend.exponent);
  const used = (spend.usedMinor / divisor).toFixed(spend.exponent);
  const limit = (spend.limitMinor / divisor).toFixed(spend.exponent);
  return `${spend.currency} ${used} / ${limit}`;
}

/** Adapts an existing `/api/plan-usage` provider row into the unified 0B subscription summary contract. */
export function planRowToSubscriptionSummary(
  row: PlanUsageRowLike,
  options?: { fetchedAt?: string | null; loginCommand?: string },
): LocalAiSubscriptionSummary {
  const breakdown: LocalAiQuotaBreakdownItem[] = [];
  for (const extra of row.extra ?? []) {
    breakdown.push({
      label: extra.label,
      usedPercent: extra.usedPercent,
      remainingPercent: extra.remainingPercent,
      resetsAt: extra.resetsAt,
      ...(extra.spend ? { detail: formatSpendMinor(extra.spend) } : {}),
    });
  }
  for (const model of row.models ?? []) {
    for (const win of model.windows) {
      breakdown.push({
        label: `${model.name} · ${win.label}`,
        usedPercent: win.usedPercent,
        remainingPercent: win.remainingPercent,
        resetsAt: win.resetsAt,
      });
    }
  }
  const base: Omit<LocalAiSubscriptionSummary, "status"> = {
    kind: "subscription",
    ...(row.plan ? { planLabel: row.plan } : {}),
    updatedAt: options?.fetchedAt ?? null,
    fiveHour: row.fiveHour ?? null,
    weekly: row.weekly ?? null,
    ...(breakdown.length ? { breakdown } : {}),
    ...(options?.loginCommand ? { loginCommand: options.loginCommand } : {}),
  };

  if (!row.ok) {
    const err = (row.error ?? "").toLowerCase();
    if (/429|rate.?limit|too many|cooldown|retry/i.test(err)) {
      return { ...base, status: "cooldown", note: row.error ?? undefined };
    }
    if (/api.?key|pay.?as.?you.?go|no subscription/i.test(err)) {
      return { ...base, status: "api-key", note: row.error ?? undefined };
    }
    if (/401|403|expired|sign.?in|auth|login|token|credential|unauthorized/i.test(err)) {
      return { ...base, status: "expired", note: row.error ?? undefined };
    }
    return { ...base, status: "unavailable", note: row.error ?? undefined };
  }

  const tightest = tightestQuotaWindow({ ...base, status: "normal" });
  const status: LocalAiSubscriptionStatus = !tightest
    ? "normal"
    : tightest.usedPercent >= 100 || tightest.remainingPercent <= 0
      ? "exhausted"
      : tightest.usedPercent >= LOCAL_AI_WARNING_PERCENT
        ? "warning"
        : "normal";

  return { ...base, status };
}

export function filterLocalAiSessions(
  sessions: readonly LocalAiNativeSession[],
  filter: LocalAiSessionFilter,
  query: string,
): LocalAiNativeSession[] {
  const needle = query.trim().toLowerCase();
  return sessions.filter((session) => {
    if (filter === "running" && session.state !== "running" && session.state !== "waiting-user") return false;
    if (filter === "bound" && !session.boundBotId) return false;
    if (!needle) return true;
    const haystack = [session.title, session.cwd ?? "", session.id, session.boundBotName ?? "", session.model ?? ""]
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export function isAbsoluteProjectPath(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  return /^[a-zA-Z]:[\\/]/.test(trimmed) || trimmed.startsWith("\\\\") || trimmed.startsWith("/");
}

export function validateNewLocalAiSession(payload: LocalAiNewSessionPayload): "bot" | "path" | "prompt" | null {
  if (!payload.botId.trim()) return "bot";
  if (!isAbsoluteProjectPath(payload.projectPath)) return "path";
  if (!payload.prompt.trim()) return "prompt";
  return null;
}
