import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/state/api";
import type { InstanceInfo } from "@/state/store";
import type { WorkBuddyStatus } from "../../shared/workbuddy";
import { intlLocale, t } from "@/lib/i18n";
import {
  localAiAlertSeverity,
  planRowToSubscriptionSummary,
  type LocalAiAlertSeverity,
  type LocalAiAppSummary,
  type LocalAiBalanceSummary,
  type LocalAiCheckinSummary,
  type LocalAiQuickGlanceItem,
  type PlanUsageRowLike,
} from "../../shared/local-ai-apps";

interface PlanUsageResponse {
  fetchedAt?: string;
  providers?: PlanUsageRowLike[];
}

const PLAN_FAMILY_BY_PRODUCT: Record<string, "claude" | "codex" | "grok"> = {
  claude: "claude",
  codex: "codex",
  grok: "grok",
};

const LOGIN_COMMAND_BY_PRODUCT: Record<string, string> = {
  claude: "claude login",
  codex: "codex login",
  grok: "grok login",
};

export interface LocalAiProductDescriptor {
  productId: string;
  catalogId: string;
  targetId: string;
  targetKind: "native" | "desktop-app";
  name: string;
  connected: boolean;
  checkin?: LocalAiCheckinSummary;
  version?: string;
  sourceLabels?: readonly string[];
  /** Present when the underlying native CLI driver has an InstanceInfo snapshot. */
  instance?: InstanceInfo;
}

export type DesktopActivity = { sessions: boolean; checkin?: LocalAiCheckinSummary };
export type ReportDesktopActivity = (id: string, sessions: boolean, signin?: WorkBuddyStatus) => void;

export function checkinSummary(signin?: WorkBuddyStatus): LocalAiCheckinSummary | undefined {
  if (!signin?.configured && !signin?.connected) return;
  const result = signin.checkin;
  if ((!result || result.status === "unavailable") && !signin.problem) return;
  if (signin.problem || !signin.connected || !result) return { kind: "checkin", status: "attention" };
  return {
    kind: "checkin",
    status: result.status === "claimed" ? "claimed" : result.status === "ready" ? "pending" : "attention",
    accountName: signin.account?.name,
    pointsLabel: typeof result.reward === "number" ? String(result.reward) : undefined,
    note: result.status === "pending" ? t("workbuddy.checkin.pending") : undefined,
  };
}

export function formatLocalAiCountdown(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const target = Date.parse(iso);
  if (!Number.isFinite(target)) return null;
  const diffMs = target - now;
  if (diffMs <= 0) return t("localAi.resetSoon");
  const totalMinutes = Math.max(1, Math.round(diffMs / 60_000));
  if (totalMinutes < 60) {
    return t("localAi.resetInMinutes", { minutes: totalMinutes });
  }
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours < 24) {
    return minutes > 0
      ? t("localAi.resetInHoursMinutes", { hours, minutes })
      : t("localAi.resetInHours", { hours });
  }
  const date = new Date(target);
  return t("localAi.resetAt", {
    time: date.toLocaleString(intlLocale(), { weekday: "short", hour: "2-digit", minute: "2-digit" }),
  });
}

export function formatLocalAiUpdatedAt(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const at = Date.parse(iso);
  if (!Number.isFinite(at)) return null;
  const diffSec = Math.max(0, Math.round((now - at) / 1_000));
  if (diffSec < 60) return t("localAi.updatedJustNow");
  const minutes = Math.floor(diffSec / 60);
  if (minutes < 60) return t("localAi.updatedMinutesAgo", { minutes });
  const date = new Date(at);
  return date.toLocaleTimeString(intlLocale(), { hour: "2-digit", minute: "2-digit" });
}

function buildRuntimeSummary(product: LocalAiProductDescriptor): LocalAiAppSummary {
  const rows = [];
  if (product.version) {
    rows.push({ label: t("localAi.runtime.version"), value: `v${product.version}`, mono: true });
  }
  if (product.sourceLabels?.length) {
    rows.push({ label: t("localAi.runtime.sources"), value: product.sourceLabels.join(" · ") });
  }
  if (product.instance?.nativeConfig?.directory) {
    rows.push({ label: t("localAi.runtime.configDir"), value: product.instance.nativeConfig.directory, mono: true });
  }
  return {
    kind: "runtime",
    status: product.connected ? "ready" : "disconnected",
    rows,
    note: t("localAi.runtime.noQuotaNote"),
  };
}

/** Loads read-only `/api/plan-usage` data for connected local AI products and derives catalog alert dots + topbar quick-glance items. */
export function useLocalAiQuotaOverview(
  products: readonly LocalAiProductDescriptor[],
  refreshKey = 0,
): {
  items: LocalAiQuickGlanceItem[];
  alerts: ReadonlyMap<string, Exclude<LocalAiAlertSeverity, "none">>;
  summaryFor(productId: string, targetId: string): LocalAiAppSummary | null;
  loading: boolean;
  refresh(): Promise<void>;
} {
  const [report, setReport] = useState<PlanUsageResponse | null>(null);
  const [balance,setBalance]=useState<{id:string;summary:LocalAiBalanceSummary}>();
  const deepseek=products.find(p=>p.connected && p.productId==="deepseek" && ["deepseek","deepseek-desktop"].includes(p.targetId));
  const balanceId=deepseek?.targetId;
  const scope=deepseek?.instance?.nativeConfig?.modelScope;
  const balanceRequest = useRef<AbortController | null>(null);
  const fetchBalance=useCallback(async(refresh=false)=>{
    balanceRequest.current?.abort();
    if(!balanceId) return;
    const controller = new AbortController();
    balanceRequest.current = controller;
    const { signal } = controller;
    try {
      const summary=await api<LocalAiBalanceSummary>("/api/deepseek-usage?application="+balanceId+(refresh?"&refresh=1":""),
        {signal,background:!refresh,timeoutMs:17000});
      if(!signal.aborted && summary?.kind==="balance" && Array.isArray(summary.balances)) setBalance({id:balanceId,summary});
    } catch { if(!signal.aborted) setBalance(undefined); }
  },[balanceId]);
  useEffect(()=>{
    setBalance(undefined);
    void fetchBalance();
    return ()=>balanceRequest.current?.abort();
  },[fetchBalance,refreshKey,scope]);
  const [loading, setLoading] = useState(false);

  const hasPlanProduct = useMemo(
    () => products.some((product) => product.connected && Object.hasOwn(PLAN_FAMILY_BY_PRODUCT, product.productId)),
    [products],
  );

  const fetchUsage = useCallback(async (forceRefresh = false, signal?: AbortSignal) => {
    if (!hasPlanProduct) {
      setReport(null);
      return;
    }
    setLoading(true);
    try {
      const data = await api<PlanUsageResponse>(
        forceRefresh ? "/api/plan-usage?refresh=1" : "/api/plan-usage",
        { signal, background: !forceRefresh, timeoutMs: 12_000 },
      );
      if (!signal?.aborted && data && Array.isArray(data.providers)) {
        setReport(data);
      }
    } catch {
      // Degrade silently in offline or mocked catalog environments without breaking the Apps dialog.
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [hasPlanProduct]);

  useEffect(() => {
    if (!hasPlanProduct) {
      setReport(null);
      return;
    }
    const controller = new AbortController();
    void fetchUsage(false, controller.signal);
    return () => controller.abort();
  }, [fetchUsage, hasPlanProduct, refreshKey]);

  const byProduct = useMemo(() => {
    const map = new Map<string, LocalAiAppSummary>();
    const providers = Array.isArray(report?.providers) ? report.providers : [];
    for (const product of products) {
      if (!product.connected) continue;
      if(product.productId==="deepseek" && balance?.id===product.targetId){
        map.set(product.productId,balance.summary);
        continue;
      }
      const family = PLAN_FAMILY_BY_PRODUCT[product.productId];
      if (family) {
        const match = providers.find(row => row.driver === family && row.id === product.targetId);
        if (match) {
          map.set(
            product.productId,
            planRowToSubscriptionSummary(match, {
              fetchedAt: report?.fetchedAt ?? null,
              loginCommand: LOGIN_COMMAND_BY_PRODUCT[product.productId],
            }),
          );
          continue;
        }
      }
      map.set(product.productId, product.checkin ?? buildRuntimeSummary(product));
    }
    return map;
  }, [products, report,balance]);

  const items = useMemo<LocalAiQuickGlanceItem[]>(() => {
    const out: LocalAiQuickGlanceItem[] = [];
    for (const product of products) {
      if (!product.connected) continue;
      const summary = byProduct.get(product.productId);
      if (!summary || summary.kind === "runtime") continue;
      out.push({
        catalogId: product.catalogId,
        targetId: product.targetId,
        targetKind: product.targetKind,
        name: product.name,
        summary,
      });
    }
    return out;
  }, [byProduct, products]);

  const alerts = useMemo(() => {
    const map = new Map<string, Exclude<LocalAiAlertSeverity, "none">>();
    for (const product of products) {
      const severity = localAiAlertSeverity(byProduct.get(product.productId));
      if (severity !== "none") map.set(product.catalogId, severity);
    }
    return map;
  }, [byProduct, products]);

  const refresh = useCallback(async () => {
    await Promise.all([fetchUsage(true),fetchBalance(true)]);
  }, [fetchUsage,fetchBalance]);

  return {
    items,
    alerts,
    summaryFor(productId, targetId) {
      const family = PLAN_FAMILY_BY_PRODUCT[productId];
      if (!family) return byProduct.get(productId) ?? null;
      const row = report?.providers?.find(item => item.driver === family && item.id === targetId);
      return row ? planRowToSubscriptionSummary(row, {
        fetchedAt: report?.fetchedAt ?? null,
        loginCommand: LOGIN_COMMAND_BY_PRODUCT[productId],
      }) : null;
    },
    loading,
    refresh,
  };
}
