// A failed turn that one setting fixes offers that setting on its row, so nobody has to find it in Settings.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo, Message } from "@/state/store";
import { failedTurnTool } from "../../shared/failed-turn";
import { SPEND_LIMIT_REFUSAL } from "../../shared/setting-fixes";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => {
  vi.stubGlobal("window", {});
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  return { dispatch: vi.fn(), bots: [] as Bot[], admin: true as boolean | null, advanced: true, phone: false };
});
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({
    state: { ...original.initialState, config: {}, instances: [] as InstanceInfo[], bots: fixture.bots },
    dispatch: fixture.dispatch, refreshInstances: vi.fn(), refreshModels: vi.fn(),
  }) };
});
vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "win32" }, localComputer: { available: true } }, ready: true }),
  useCaptionChrome: () => ({}),
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));

vi.mock("@/lib/use-media-query", async (importOriginal) => ({ ...await importOriginal<typeof import("@/lib/use-media-query")>(), useMediaQuery: () => fixture.phone }));

const { FailedTurnRow } = await import("./ChatView");

const CREDITS = "Your OpenRouter account is out of credits. Add credits with OpenRouter, then run it again.";
const SPEND = `${SPEND_LIMIT_REFUSAL} of $5.00 — an admin can raise it under your configured usage limits`;
const show = (tool: NonNullable<Message["tool"]>, room = false) =>
  renderToStaticMarkup(createElement(FailedTurnRow, { tool, engine: undefined, onRetry: vi.fn(), botId: "scout", threadId: room ? undefined : "t-scout" }));
const buttons = (html: string) => (html.match(/<button[^>]*>[\s\S]*?<\/button>/g) ?? []).map((button) => button.replace(/<[^>]+>/g, ""));

beforeEach(() => {
  setLocale("en");
  Object.assign(fixture, { admin: true, advanced: true, phone: false });
  fixture.bots = [{ id: "scout", name: "Scout", threadId: "t-scout", modelSelection: { instanceId: "openrouter", model: "free-model" } } as Bot];
});

describe("a failed turn one setting fixes", () => {
  it.each([
    ["zh", "设置 → AI → 模型连接"],
    ["en", "Settings → AI → Model connections"],
  ] as const)("links the model connection path in %s and keeps Retry", (locale, path) => {
    setLocale(locale);
    const html = renderToStaticMarkup(createElement(FailedTurnRow, {
      tool: failedTurnTool(`请先在「${path}」配置 Pi Agent 的 API 地址和模型。`),
      engine: undefined, onRetry: vi.fn(), botId: "scout", threadId: "t-scout",
    }));
    expect(html).toContain('data-failed-turn-settings="providers"');
    expect(buttons(html).map((label) => label.trim())).toEqual([path, locale === "zh" ? "重试" : "Retry"]);
  });

  it("keeps the model connection hint as plain text for a member without AI settings access", () => {
    fixture.admin = false;
    const html = show(failedTurnTool("请先在「设置 → AI → 模型连接」配置 Pi Agent 的 API 地址和模型。"));
    expect(html).toContain("设置 → AI → 模型连接");
    expect(html).not.toContain("data-failed-turn-settings");
  });
  it("offers the bot's model picker when its AI is out of credits or limited, beside Retry", () => {
    for (const cause of [CREDITS, "Groq hit a rate limit (HTTP 429). Wait a minute, then run it again."]) {
      const html = show(failedTurnTool(cause));
      expect(html, cause).toContain('data-failed-turn-fix="model"');
      expect(html, cause).toContain("Switch model");
      expect(buttons(html).some((label) => label.includes("Retry")), cause).toBe(true);
    }
  });

  it("leaves the picker out in a room's row and on the phone layout, as the header does", () => {
    expect(show(failedTurnTool(CREDITS), true)).not.toContain("data-failed-turn-fix");
    fixture.phone = true;
    expect(show(failedTurnTool(CREDITS))).not.toContain("data-failed-turn-fix");
  });

  it("does not offer retired spending settings and keeps the member permission boundary", () => {
    expect(buttons(show(failedTurnTool(SPEND)))).toEqual([]);
    fixture.advanced = false;
    const simple = show(failedTurnTool(SPEND));
    expect(buttons(simple)).toEqual([]);
    expect(simple).not.toContain("Turn on Advanced mode");
    fixture.admin = false;
    const member = show(failedTurnTool(SPEND));
    expect(buttons(member)).toEqual([]);
    expect(member).toContain("Ask the owner to raise the spend limit.");
  });

  it("adds nothing to a failure no setting fixes, or for a bot it does not know", () => {
    expect(show(failedTurnTool("the process running this turn's AI ended — the turn was stopped"))).not.toContain("data-failed-turn-fix");
    fixture.bots = [];
    expect(show(failedTurnTool(CREDITS))).not.toContain("data-failed-turn-fix");
  });
});
