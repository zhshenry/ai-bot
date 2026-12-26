// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { loadLocale, setLocale } from "@/lib/i18n";
import { AppCatalogRow, CatalogQuotaAlerts } from "./AppCatalogRow";
import { LocalAiAppSlots } from "./LocalAiAppSlots";
import { LocalAiQuotaPopover } from "./LocalAiQuotaPopover";
import { LocalAiSummaryBlock } from "./LocalAiSummaryBlock";
import type {
  LocalAiAppSummary,
  LocalAiAuthorizedBot,
  LocalAiNativeSession,
  LocalAiQuickGlanceItem,
  LocalAiSessionCapabilities,
} from "../../shared/local-ai-apps";

const copyMock = vi.hoisted(() => vi.fn().mockResolvedValue(true));
vi.mock("@/lib/copy-text", () => ({ copyText: copyMock }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement;
let root: Root;

function render(node: ReturnType<typeof createElement>) {
  act(() => root.render(node));
}

function clickButton(selectorOrText: string, rootNode: ParentNode = document) {
  const bySelector = rootNode.querySelector<HTMLButtonElement>(selectorOrText);
  const target = bySelector ?? [...rootNode.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.textContent?.includes(selectorOrText));
  if (!target) throw new Error(`Missing button: ${selectorOrText}`);
  act(() => target.click());
}

beforeEach(async () => {
  await loadLocale("zh");
  setLocale("zh");
  copyMock.mockClear();
  container = document.createElement("div");
  container.className = "apps-surface";
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("LocalAiQuotaPopover & AppCatalogRow alert dot", () => {
  const items: LocalAiQuickGlanceItem[] = [
    {
      catalogId: "cli-codex",
      targetId: "codex",
      targetKind: "native",
      name: "Codex",
      summary: {
        kind: "subscription",
        status: "warning",
        planLabel: "ChatGPT Plus",
        fiveHour: { available: true, usedPercent: 84, remainingPercent: 16, resetsAt: "2099-01-01T12:00:00Z" },
        weekly: { available: true, usedPercent: 52, remainingPercent: 48, resetsAt: "2099-01-05T00:00:00Z" },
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
        balances: [{ currency: "CNY", total: "142.80", granted: "18.50" }],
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
        pointsLabel: "今日已签到 +30 积分",
      },
    },
  ];

  it("opens topbar quick-glance popover, refreshes, navigates to detail, and dismisses on Escape", () => {
    const onRefresh = vi.fn();
    const onOpenApp = vi.fn();
    render(createElement(LocalAiQuotaPopover, { items, onRefresh, onOpenApp }));

    expect(container.querySelector("[data-quota-trigger-dot='warning']")).not.toBeNull();
    clickButton("[data-apps-quota-trigger]", container);
    expect(container.querySelector("[data-apps-quota-popover]")).not.toBeNull();
    expect(container.textContent).toContain("Codex · ChatGPT Plus");
    expect(container.textContent).toContain("CNY 142.80");
    expect(container.textContent).toContain("今日已签到 +30 积分");

    clickButton("全部刷新", container);
    expect(onRefresh).toHaveBeenCalledTimes(1);

    clickButton("[data-quota-item='cli-codex']", container);
    expect(onOpenApp).toHaveBeenCalledWith(items[0]);
    expect(container.querySelector("[data-apps-quota-popover]")).toBeNull();

    clickButton("[data-apps-quota-trigger]", container);
    act(() => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(container.querySelector("[data-apps-quota-popover]")).toBeNull();
  });

  it("shows a compact dot in AppCatalogRow only for warning/danger alerts and omits it when healthy", () => {
    const alerts = new Map<string, "warning" | "danger">([["cli-codex", "warning"]]);
    render(createElement(
      CatalogQuotaAlerts.Provider,
      { value: alerts },
      createElement("div", null,
        createElement(AppCatalogRow, { id: "cli-codex", name: "Codex", icon: createElement("span"), connected: true, onOpen: vi.fn() }),
        createElement(AppCatalogRow, { id: "cli-claude", name: "Claude Code", icon: createElement("span"), connected: true, onOpen: vi.fn() }),
      ),
    ));

    const codexRow = container.querySelector("[data-app-tile='cli-codex']")!;
    const claudeRow = container.querySelector("[data-app-tile='cli-claude']")!;
    expect(codexRow.querySelector("[data-quota-alert='warning']")).not.toBeNull();
    expect(codexRow.querySelector("[data-quota-meter-fill]")).toBeNull();
    expect(claudeRow.querySelector("[data-quota-alert]")).toBeNull();
  });
});

describe("LocalAiSummaryBlock honest 4-variant rendering", () => {
  it.each([
    ["normal", { kind: "subscription", status: "normal", planLabel: "Claude Max", fiveHour: { available: true, usedPercent: 31, remainingPercent: 69, resetsAt: null }, weekly: { available: true, usedPercent: 45, remainingPercent: 55, resetsAt: null }, breakdown: [{ label: "Sonnet", usedPercent: 20 }] }],
    ["warning", { kind: "subscription", status: "warning", planLabel: "ChatGPT Plus", fiveHour: { available: true, usedPercent: 84, remainingPercent: 16, resetsAt: null } }],
    ["exhausted", { kind: "subscription", status: "exhausted", planLabel: "ChatGPT Plus", fiveHour: { available: true, usedPercent: 100, remainingPercent: 0, resetsAt: null } }],
    ["api-key", { kind: "subscription", status: "api-key", planLabel: "OpenAI API" }],
    ["expired", { kind: "subscription", status: "expired", planLabel: "Claude", loginCommand: "claude login" }],
    ["cooldown", { kind: "subscription", status: "cooldown", planLabel: "Codex" }],
    ["balance-available", { kind: "balance", status: "available", balances: [{ currency: "CNY", total: "142.80", toppedUp: "124.30", granted: "18.50" }] }],
    ["balance-account", { kind: "balance", status: "account-login", balances: [] }],
    ["checkin-claimed", { kind: "checkin", status: "claimed", accountName: "alice", pointsLabel: "+30", routineSummary: "每日 09:00" }],
    ["runtime-honest", { kind: "runtime", status: "ready", rows: [{ label: "版本", value: "v1.12.0", mono: true }] }],
  ] as Array<[string, LocalAiAppSummary]>)("renders %s cleanly without fabricating quota bars for non-window states", async (variant, summary) => {
    render(createElement(LocalAiSummaryBlock, { summary }));
    expect(container.querySelector("[data-connection-card]")).not.toBeNull();

    const expectsBars = ["normal", "warning", "exhausted"].includes(variant);
    expect(Boolean(container.querySelector("[data-local-ai-quota-bars]"))).toBe(expectsBars);

    if (variant === "expired") {
      await act(async () => {
        const btn = [...container.querySelectorAll<HTMLButtonElement>("button")].find((el) => el.textContent?.includes("复制登录命令"));
        btn?.click();
      });
      expect(copyMock).toHaveBeenCalledWith("claude login");
    }
    if (variant === "balance-account") {
      expect(container.textContent).toContain("账号直连登录态");
    }
    if (variant === "runtime-honest") {
      expect(container.textContent).toContain("v1.12.0");
      expect(container.textContent).toContain("不提供订阅额度窗口");
    }
  });
});

describe("LocalAiAppSlots & LocalAiSessionsDesk interactive flows (zh + en)", () => {
  const bots: LocalAiAuthorizedBot[] = [
    { id: "bot-1", name: "研发主助手", approvalMode: "auto" },
    { id: "bot-2", name: "巡检 Bot", approvalMode: "ask" },
  ];
  const sessions: LocalAiNativeSession[] = [
    {
      id: "sess-cloud",
      title: "跨部门季度 OKR 汇总",
      cwd: "cloud",
      state: "running",
      origin: "cloud",
      boundBotId: "bot-1",
      boundBotName: "研发主助手",
      resumeCommand: "codex resume sess-cloud",
      canOpenNative: true,
      canRename: true,
      canFork: true,
      canCompact: true,
      canStop: true,
    },
    {
      id: "sess-local",
      title: "修复连接器版本守卫",
      cwd: "C:\\Projects\\ai_bot",
      state: "idle",
      origin: "local",
      canRename: true,
    },
  ];
  const capabilities: LocalAiSessionCapabilities = {
    canCreate: true,
    canBind: true,
    canSelectModel: true,
    canSelectEffort: true,
    models: [{ id: "gpt-5.4", label: "GPT-5.4" }],
    effortLevels: [{ id: "high", label: "High" }],
  };

  it("supports filtering, searching, continuing, binding, confirmed fork/stop, rename, copy, and creating a new native session", async () => {
    const actions = {
      onCreate: vi.fn(),
      onContinue: vi.fn(),
      onBind: vi.fn(),
      onRename: vi.fn(),
      onFork: vi.fn(),
      onCompact: vi.fn(),
      onStop: vi.fn(),
      onOpenNative: vi.fn(),
    };
    render(createElement(LocalAiAppSlots, {
      appName: "Codex",
      summary: { kind: "runtime", status: "ready", rows: [{ label: "版本", value: "v0.168.0", mono: true }] },
      sessions,
      sessionCapabilities: capabilities,
      bots,
      sessionActions: actions,
    }));

    expect(container.querySelectorAll("[data-native-session-row]")).toHaveLength(2);
    expect(container.querySelector("[data-session-badge='cloud']")).not.toBeNull();
    expect(container.querySelector("[data-session-badge='local']")).not.toBeNull();
    expect(container.querySelector("[data-session-sync-boundary]")?.textContent).toContain("相互独立");

    // Filter to running
    clickButton("[data-session-filter='running']", container);
    expect(container.querySelectorAll("[data-native-session-row]")).toHaveLength(1);
    clickButton("[data-session-filter='all']", container);

    // Search
    const search = container.querySelector<HTMLInputElement>("[data-session-search]")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "守卫");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelectorAll("[data-native-session-row]")).toHaveLength(1);
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });

    // Continue & Open native
    clickButton("[data-session-continue='sess-cloud']", container);
    expect(actions.onContinue).toHaveBeenCalledWith(sessions[0]);
    clickButton("[data-session-open-native='sess-cloud']", container);
    expect(actions.onOpenNative).toHaveBeenCalledWith(sessions[0]);

    // Overflow menu -> Fork -> ConfirmDialog
    clickButton("[data-session-more='sess-cloud']", container);
    clickButton("分叉会话", container);
    clickButton("分叉会话", document.body);
    expect(actions.onFork).toHaveBeenCalledWith(sessions[0]);

    // Overflow menu -> Copy resume command
    clickButton("[data-session-more='sess-cloud']", container);
    clickButton("复制恢复命令", container);
    expect(copyMock).toHaveBeenCalledWith("codex resume sess-cloud");

    // Bind unbound session via Bot picker dialog
    clickButton("[data-session-bind='sess-local']", container);
    clickButton("[data-session-bind-confirm]", document.body);
    expect(actions.onBind).toHaveBeenCalledWith(sessions[1], "bot-1");

    // New conversation modal: validates relative path, then submits valid payload
    setLocale("en");
    clickButton("[data-local-ai-new-session]", container);
    const modal = document.body.querySelector("[data-local-ai-new-session-modal]")!;
    expect(modal.querySelector("[data-bot-approval-mode='auto']")).not.toBeNull();
    expect(modal.querySelector("[data-new-session-model]")).not.toBeNull();
    expect(modal.querySelector("[data-new-session-effort]")).not.toBeNull();

    const pathInput = modal.querySelector<HTMLInputElement>("[data-new-session-path]")!;
    const promptInput = modal.querySelector<HTMLTextAreaElement>("[data-new-session-prompt]")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(pathInput, "relative/dir");
      pathInput.dispatchEvent(new Event("input", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(promptInput, "Audit tests");
      promptInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    clickButton("[data-new-session-submit]", modal);
    expect(modal.querySelector("[role='alert']")).not.toBeNull();
    expect(actions.onCreate).not.toHaveBeenCalled();

    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(pathInput, "C:\\Projects\\ai_bot");
      pathInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      modal.querySelector<HTMLButtonElement>("[data-new-session-submit]")!.click();
    });
    expect(actions.onCreate).toHaveBeenCalledWith({
      botId: "bot-1",
      projectPath: "C:\\Projects\\ai_bot",
      prompt: "Audit tests",
      model: "gpt-5.4",
      effort: "high",
    });
  });

  it("hides model and effort selects when capabilities omit them and renders empty state cleanly", () => {
    setLocale("en");
    render(createElement(LocalAiAppSlots, {
      appName: "CodeAI",
      sessions: [],
      sessionCapabilities: { canCreate: true },
      bots,
      sessionActions: { onCreate: vi.fn() },
    }));
    expect(container.textContent).toContain("No native conversations found yet.");
    clickButton("[data-local-ai-new-session]", container);
    const modal = document.body.querySelector("[data-local-ai-new-session-modal]")!;
    expect(modal.querySelector("[data-new-session-model]")).toBeNull();
    expect(modal.querySelector("[data-new-session-effort]")).toBeNull();
  });
});
