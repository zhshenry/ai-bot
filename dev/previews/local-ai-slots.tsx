import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Terminal } from "lucide-react";
import { loadLocale, setLocale } from "../../src/lib/i18n";
import { AppCatalogRow, CatalogQuotaAlerts } from "../../src/components/AppCatalogRow";
import { LocalAiAppSlots } from "../../src/components/LocalAiAppSlots";
import { LocalAiQuotaPopover } from "../../src/components/LocalAiQuotaPopover";
import { LocalAiSummaryBlock } from "../../src/components/LocalAiSummaryBlock";
import type {
  LocalAiAppSummary,
  LocalAiAuthorizedBot,
  LocalAiNativeSession,
  LocalAiQuickGlanceItem,
  LocalAiSessionCapabilities,
} from "../../shared/local-ai-apps";
import "../../src/styles.css";

const params = new URLSearchParams(location.search);
const lang = params.get("lang") === "en" ? "en" : "zh";
document.documentElement.lang = lang;
document.documentElement.dataset.skin = params.get("skin") === "midnight" ? "midnight" : "daylight";

const GLANCE_ITEMS: LocalAiQuickGlanceItem[] = [
  {
    catalogId: "cli-codex",
    targetId: "codex",
    targetKind: "native",
    name: "Codex",
    summary: {
      kind: "subscription",
      status: "warning",
      planLabel: "ChatGPT Plus",
      channelLabel: "RPC + HTTP",
      updatedAt: new Date().toISOString(),
      fiveHour: { available: true, usedPercent: 84, remainingPercent: 16, resetsAt: new Date(Date.now() + 102 * 60_000).toISOString() },
      weekly: { available: true, usedPercent: 52, remainingPercent: 48, resetsAt: new Date(Date.now() + 36 * 3_600_000).toISOString() },
      breakdown: [
        { label: "gpt-5.4 · 5h", usedPercent: 60 },
        { label: "Monthly spend", usedPercent: 35, detail: "USD 17.50 / 50.00" },
      ],
    },
  },
  {
    catalogId: "cli-claude",
    targetId: "claude",
    targetKind: "native",
    name: "Claude Code",
    summary: {
      kind: "subscription",
      status: "normal",
      planLabel: "Max 20x",
      channelLabel: "OAuth",
      updatedAt: new Date().toISOString(),
      fiveHour: { available: true, usedPercent: 31, remainingPercent: 69, resetsAt: new Date(Date.now() + 195 * 60_000).toISOString() },
      weekly: { available: true, usedPercent: 28, remainingPercent: 72, resetsAt: new Date(Date.now() + 48 * 3_600_000).toISOString() },
    },
  },
  {
    catalogId: "cli-deepseek",
    targetId: "deepseek",
    targetKind: "native",
    name: "DeepSeek Harness",
    summary: {
      kind: "balance",
      status: "available",
      updatedAt: new Date().toISOString(),
      balances: [{ currency: "CNY", total: "142.80", toppedUp: "124.30", granted: "18.50" }],
    },
  },
  {
    catalogId: "workbuddy-desktop",
    targetId: "workbuddy-desktop",
    targetKind: "desktop-app",
    name: "WorkBuddy",
    summary: {
      kind: "checkin",
      status: "claimed",
      accountName: "henry@example.com",
      pointsLabel: "+30 (420)",
      routineSummary: "09:00",
    },
  },
];

const EXTRA_VARIANTS: readonly LocalAiAppSummary[] = [
  { kind: "subscription", status: "exhausted", planLabel: "Codex Plus", fiveHour: { available: true, usedPercent: 100, remainingPercent: 0, resetsAt: new Date(Date.now() + 45 * 60_000).toISOString() } },
  { kind: "subscription", status: "api-key", planLabel: "OpenAI API" },
  { kind: "subscription", status: "expired", planLabel: "Claude Code", loginCommand: "claude login" },
  { kind: "subscription", status: "cooldown", planLabel: "Grok Build" },
  { kind: "balance", status: "account-login", balances: [] },
  { kind: "runtime", status: "ready", rows: [{ label: "Version", value: "v1.12.0", mono: true }, { label: "Sources", value: "CodeAI Desktop" }] },
];

const BOTS: LocalAiAuthorizedBot[] = [
  { id: "bot-dev", name: lang === "en" ? "Dev Assistant" : "研发主助手", approvalMode: "auto" },
  { id: "bot-ops", name: lang === "en" ? "Ops Monitor" : "自动化巡检 Bot", approvalMode: "ask" },
];

const INITIAL_SESSIONS: LocalAiNativeSession[] = [
  {
    id: "sess-1",
    title: lang === "en" ? "Cross-team quarterly OKR review" : "跨部门季度 OKR 汇总与风险核对",
    cwd: "cloud",
    updatedAt: "2m",
    state: "running",
    origin: "cloud",
    boundBotId: "bot-ops",
    boundBotName: BOTS[1]!.name,
    resumeCommand: "codex resume sess-1",
    canOpenNative: true,
    canRename: true,
    canFork: true,
    canCompact: true,
    canStop: true,
  },
  {
    id: "sess-2",
    title: lang === "en" ? "Contract clause comparison" : "供应商合同条款比对",
    cwd: "C:\\Projects\\ai_bot",
    updatedAt: "14m",
    state: "waiting-user",
    origin: "local",
    boundBotId: "bot-dev",
    boundBotName: BOTS[0]!.name,
    canOpenNative: true,
    canRename: true,
  },
  {
    id: "sess-3",
    title: lang === "en" ? "Connector package minor bump" : "连接器包 1.1.0 守卫检查",
    cwd: "C:\\Projects\\ai_bot",
    updatedAt: "1h",
    state: "idle",
    origin: "local",
    canRename: true,
    canFork: true,
  },
];

const CAPABILITIES: LocalAiSessionCapabilities = {
  canCreate: true,
  canBind: true,
  canSelectModel: true,
  canSelectEffort: true,
  models: [{ id: "gpt-5.4", label: "GPT-5.4" }, { id: "gpt-5.4-mini", label: "GPT-5.4 Mini" }],
  effortLevels: [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" }],
};

const ALERTS = new Map<string, "warning" | "danger">([
  ["cli-codex", "warning"],
  ["cli-expired", "danger"],
]);

function Preview() {
  const [sessions, setSessions] = useState(INITIAL_SESSIONS);
  const [selectedNotice, setSelectedNotice] = useState("");
  const icon = (
    <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-control/70 text-ink-secondary">
      <Terminal size={18} />
    </div>
  );

  return (
    <main className="apps-surface mx-auto max-w-[780px] space-y-5 bg-app p-4 text-ink sm:p-6" data-local-ai-preview="">
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-hairline bg-menu px-4 py-3">
        <h1 className="text-[16px] font-semibold">REL025 · 0B Preview</h1>
        <div className="flex items-center gap-1">
          <LocalAiQuotaPopover
            items={GLANCE_ITEMS}
            onRefresh={() => setSelectedNotice("refreshed")}
            onOpenApp={(item) => setSelectedNotice(`opened:${item.catalogId}`)}
          />
        </div>
      </header>
      {selectedNotice && <p data-preview-notice="" className="text-[12px] text-ink-secondary">{selectedNotice}</p>}

      <section className="rounded-2xl border border-hairline bg-menu p-2">
        <CatalogQuotaAlerts.Provider value={ALERTS}>
          <AppCatalogRow id="cli-codex" name="Codex" icon={icon} connected onOpen={() => {}} />
          <AppCatalogRow id="cli-claude" name="Claude Code" icon={icon} connected onOpen={() => {}} />
          <AppCatalogRow id="cli-expired" name="Grok Build" icon={icon} connected onOpen={() => {}} />
        </CatalogQuotaAlerts.Provider>
      </section>

      <div className="flex flex-col gap-5">
        <LocalAiAppSlots
          appName="Codex"
          summary={GLANCE_ITEMS[0]!.summary}
          onRefreshSummary={() => {}}
          sessions={sessions}
          sessionCapabilities={CAPABILITIES}
          bots={BOTS}
          sessionActions={{
            onRefresh: () => {},
            onCreate: (payload) => {
              const bot = BOTS.find((b) => b.id === payload.botId);
              setSessions((prev) => [{
                id: `new-${prev.length + 1}`,
                title: payload.prompt.slice(0, 48),
                cwd: payload.projectPath,
                updatedAt: "now",
                state: "running",
                origin: "local",
                boundBotId: bot?.id,
                boundBotName: bot?.name,
              }, ...prev]);
            },
            onContinue: (s) => setSelectedNotice(`continue:${s.id}`),
            onBind: (s, botId) => {
              const bot = BOTS.find((b) => b.id === botId);
              setSessions((prev) => prev.map((row) => row.id === s.id ? { ...row, boundBotId: bot?.id, boundBotName: bot?.name } : row));
            },
            onRename: (s, next) => setSessions((prev) => prev.map((row) => row.id === s.id ? { ...row, title: next } : row)),
            onFork: (s) => setSelectedNotice(`fork:${s.id}`),
            onCompact: (s) => setSelectedNotice(`compact:${s.id}`),
            onStop: (s) => setSessions((prev) => prev.map((row) => row.id === s.id ? { ...row, state: "idle" } : row)),
            onOpenNative: (s) => setSelectedNotice(`open:${s.id}`),
          }}
        />
      </div>

      <section className="space-y-3" data-extra-variants="">
        {GLANCE_ITEMS.slice(2).map((item) => (
          <LocalAiSummaryBlock key={item.catalogId} summary={item.summary} />
        ))}
        {EXTRA_VARIANTS.map((summary, idx) => (
          <LocalAiSummaryBlock key={idx} summary={summary} />
        ))}
      </section>
    </main>
  );
}

void loadLocale(lang).then(() => {
  setLocale(lang);
  createRoot(document.getElementById("root")!).render(<Preview />);
});
