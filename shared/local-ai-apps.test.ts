import { describe, expect, it } from "vitest";
import {
  filterLocalAiSessions,
  localAiAlertSeverity,
  planRowToSubscriptionSummary,
  tightestQuotaWindow,
  validateNewLocalAiSession,
  type LocalAiNativeSession,
  type PlanUsageRowLike,
} from "./local-ai-apps.ts";

const baseRow: PlanUsageRowLike = {
  id: "codex",
  name: "Codex",
  driver: "codex",
  ok: true,
  error: null,
  plan: "ChatGPT Plus",
  fiveHour: { available: true, usedPercent: 40, remainingPercent: 60, resetsAt: "2026-12-25T12:00:00Z" },
  weekly: { available: true, usedPercent: 52, remainingPercent: 48, resetsAt: "2026-12-28T00:00:00Z" },
};

describe("shared local AI summary contracts", () => {
  it("maps /api/plan-usage rows across normal, warning, exhausted, api-key, expired, and cooldown states", () => {
    const healthy = planRowToSubscriptionSummary(baseRow, { fetchedAt: "2026-12-25T09:00:00Z" });
    expect(healthy.status).toBe("normal");
    expect(localAiAlertSeverity(healthy)).toBe("none");
    expect(tightestQuotaWindow(healthy)).toMatchObject({ slot: "weekly", usedPercent: 52, remainingPercent: 48 });

    const warning = planRowToSubscriptionSummary({
      ...baseRow,
      fiveHour: { available: true, usedPercent: 84, remainingPercent: 16, resetsAt: "2026-12-25T11:00:00Z" },
    });
    expect(warning.status).toBe("warning");
    expect(localAiAlertSeverity(warning)).toBe("warning");
    expect(tightestQuotaWindow(warning)).toMatchObject({ slot: "fiveHour", usedPercent: 84, remainingPercent: 16 });

    const exhausted = planRowToSubscriptionSummary({
      ...baseRow,
      fiveHour: { available: true, usedPercent: 100, remainingPercent: 0, resetsAt: "2026-12-25T11:00:00Z" },
    });
    expect(exhausted.status).toBe("exhausted");
    expect(localAiAlertSeverity(exhausted)).toBe("danger");

    const apiKey = planRowToSubscriptionSummary({ ...baseRow, ok: false, error: "Using API key pay-as-you-go billing" });
    expect(apiKey.status).toBe("api-key");
    expect(localAiAlertSeverity(apiKey)).toBe("none");

    const expired = planRowToSubscriptionSummary(
      { ...baseRow, ok: false, error: "HTTP 401 token expired" },
      { loginCommand: "codex login" },
    );
    expect(expired.status).toBe("expired");
    expect(expired.loginCommand).toBe("codex login");
    expect(localAiAlertSeverity(expired)).toBe("danger");

    const cooldown = planRowToSubscriptionSummary({ ...baseRow, ok: false, error: "HTTP 429 rate limit cooldown" });
    expect(cooldown.status).toBe("cooldown");
    expect(localAiAlertSeverity(cooldown)).toBe("warning");
  });

  it("flattens extra spend budgets and per-model windows into breakdown items", () => {
    const summary = planRowToSubscriptionSummary({
      ...baseRow,
      extra: [{
        label: "Monthly spend",
        usedPercent: 35,
        remainingPercent: 65,
        resetsAt: null,
        spend: { usedMinor: 1750, limitMinor: 5000, currency: "USD", exponent: 2 },
      }],
      models: [{
        name: "gpt-5.4",
        windows: [{ label: "5h", usedPercent: 20, remainingPercent: 80, resetsAt: "2026-12-25T11:00:00Z" }],
      }],
    });
    expect(summary.breakdown).toEqual([
      { label: "Monthly spend", usedPercent: 35, remainingPercent: 65, resetsAt: null, detail: "USD 17.50 / 50.00" },
      { label: "gpt-5.4 · 5h", usedPercent: 20, remainingPercent: 80, resetsAt: "2026-12-25T11:00:00Z" },
    ]);
  });

  it("keeps balance account-login and healthy runtime summaries alert-free", () => {
    expect(localAiAlertSeverity({ kind: "balance", status: "account-login", balances: [] })).toBe("none");
    expect(localAiAlertSeverity({ kind: "balance", status: "available", balances: [{ currency: "CNY", total: "142.80" }] })).toBe("none");
    expect(localAiAlertSeverity({ kind: "balance", status: "expired", balances: [] })).toBe("danger");
    expect(localAiAlertSeverity({ kind: "checkin", status: "claimed" })).toBe("none");
    expect(localAiAlertSeverity({ kind: "checkin", status: "attention" })).toBe("warning");
    expect(localAiAlertSeverity({ kind: "runtime", status: "ready", rows: [] })).toBe("none");
  });
});

describe("native session filtering and creation validation", () => {
  const sessions: LocalAiNativeSession[] = [
    { id: "s1", title: "Fix auth flow", cwd: "C:/work/api", state: "running", origin: "local", boundBotId: "b1", boundBotName: "Dev Bot" },
    { id: "s2", title: "Quarterly OKR review", cwd: "cloud", state: "waiting-user", origin: "cloud", boundBotId: "b2", boundBotName: "Ops Bot" },
    { id: "s3", title: "Refactor CSS tokens", cwd: "C:/work/ui", state: "idle", origin: "local" },
  ];

  it("filters sessions by state, binding, and search query across title/cwd/id/bot", () => {
    expect(filterLocalAiSessions(sessions, "all", "").map((s) => s.id)).toEqual(["s1", "s2", "s3"]);
    expect(filterLocalAiSessions(sessions, "running", "").map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(filterLocalAiSessions(sessions, "bound", "").map((s) => s.id)).toEqual(["s1", "s2"]);
    expect(filterLocalAiSessions(sessions, "all", "okr").map((s) => s.id)).toEqual(["s2"]);
    expect(filterLocalAiSessions(sessions, "all", "c:/work/ui").map((s) => s.id)).toEqual(["s3"]);
    expect(filterLocalAiSessions(sessions, "all", "dev bot").map((s) => s.id)).toEqual(["s1"]);
  });

  it("validates authorized bot, absolute directory path, and first prompt", () => {
    expect(validateNewLocalAiSession({ botId: "", projectPath: "C:\\repo", prompt: "go" })).toBe("bot");
    expect(validateNewLocalAiSession({ botId: "b1", projectPath: "relative/path", prompt: "go" })).toBe("path");
    expect(validateNewLocalAiSession({ botId: "b1", projectPath: "C:\\repo", prompt: "   " })).toBe("prompt");
    expect(validateNewLocalAiSession({ botId: "b1", projectPath: "C:\\repo", prompt: "Fix tests" })).toBeNull();
    expect(validateNewLocalAiSession({ botId: "b1", projectPath: "/home/dev/repo", prompt: "Fix tests" })).toBeNull();
  });
});
