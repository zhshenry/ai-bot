// @vitest-environment happy-dom
import { createElement, useReducer } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TraceDetail, TraceRootSummary } from "../../../shared/usage-trace";
import { BotEditorStore, initialState, reducer, type Bot } from "@/state/store";
import { setLocale, t } from "@/lib/i18n";
import { ExecutionPanel } from "./ExecutionPanel";
import { DigestChip } from "../DigestChip";
import { publishLiveFrame } from "@/lib/live-events";

vi.mock("../DesktopCapabilities", async (original) => ({ ...await original<typeof import("../DesktopCapabilities")>(), useCaptionChrome: () => ({}) }));

const at = Date.UTC(2026, 10, 27, 6, 32);
const summary = (id: string, title: string, patch: Partial<TraceRootSummary> = {}): TraceRootSummary => ({
  id: `thread~${id}`, title, source: "person", startedAt: at, endedAt: at + 12_400, running: false, timed: true,
  bots: [{ id: "bot", name: "AI Bot" }], usageStatus: "complete", durationMs: 12_400, costUsd: 0.004, tokens: 2846,
  input: 2230, cachedInput: 0, output: 616, steps: 1, tools: 1, errors: 0, ...patch,
});
const failed = summary("failed", "Check the build", { errors: 1 });
const complete = summary("complete", "List tools", { startedAt: at - 60_000 });
const untimed = summary("untimed", "Old record", { startedAt: at - 120_000, timed: false, durationMs: 0, tokens: 0, costUsd: null, usageStatus: "unavailable" });
const bot: Bot = { id: "bot", name: "AI Bot", title: "", description: "", notifications: true, unread: false, color: "chrome", threadId: "thread", messages: [], busy: false, tasks: [{ threadId: "thread", title: "AI Bot", createdAt: 1 }], modelSelection: { instanceId: "fake", model: "m" } };
const detail = (root: TraceRootSummary): TraceDetail => ({ root, requestMessageId: "request-1", turns: [{
  kind: "turn", id: root.id, threadId: "thread", turnId: root.id.split("~")[1], botId: "bot", botName: "AI Bot", model: "m", driverKind: "fake",
  startedAt: root.startedAt, endedAt: root.endedAt, timed: root.timed, status: root.errors ? "error" : "ok", costUsd: root.costUsd, tokens: { input: root.input, output: root.output, cachedInput: 0 }, usageStatus: root.usageStatus,
  children: [{ kind: "tool", id: "build", name: "shell", icon: "terminal", startedAt: at + 1_000, endedAt: at + 12_400, status: root.errors ? "error" : "ok", error: root.errors ? "Missing export" : undefined, timedBy: "aibot" }],
}] });
const fetched: string[] = [];
const dispatch = vi.fn();
let root: Root;
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0)); };

beforeEach(() => {
  setLocale("en"); fetched.length = 0; dispatch.mockClear();
  vi.stubGlobal("fetch", async (raw: string) => {
    const path = String(raw); fetched.push(path);
    if (path.startsWith("/api/usage/traces?")) return Response.json({ from: "", to: "", totals: {}, roots: [failed, complete, untimed] });
    if (path.startsWith("/api/usage/traces/")) return Response.json(detail([failed, complete, untimed].find((item) => path.includes(item.id)) ?? failed));
    if (path.includes("/activity?")) return Response.json({ rows: [{ at: new Date(at + 1_000).toISOString(), threadId: "thread", turnId: "failed", tool: "shell", label: "Build project", app: null, outcome: "allowed" }] });
    if (path.includes("/events?")) return Response.json({ total: { runtime: 1, native: 1 }, entries: [
      { kind: "runtime", at: new Date(at + 1_000).toISOString(), data: { eventId: "event-1", provider: "codex", type: "item.started", itemType: "tool", threadId: "thread", turnId: "failed", title: "This execution", createdAt: new Date(at + 1_000).toISOString() } },
      { kind: "native", at: new Date(at + 1_000).toISOString(), data: { at: new Date(at + 1_000).toISOString(), dir: "out", source: "fixture", msg: { type: "native-check", data: "retained" } } },
    ] });
    return Response.json({});
  });
});
afterEach(() => { root?.unmount(); document.body.replaceChildren(); vi.unstubAllGlobals(); setLocale("en"); });

async function mount(props = {}, wait = true) {
  const host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  const value = { state: { ...initialState, bots: [bot], selectedId: bot.id, inspectorOpen: true }, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ExecutionPanel, { bot, ...props }) })));
  if (wait) {
    await vi.waitFor(() => expect(document.querySelectorAll("article")).toHaveLength(3));
    await vi.waitFor(() => expect(document.querySelector("ol")?.textContent).toContain("Missing export"));
  }
}

it("loads this bot's executions, merges approval and tool, and does not load technical data until expanded", async () => {
  await mount();
  expect(fetched.some((path) => path.includes("botId=bot"))).toBe(true);
  expect(document.querySelectorAll("ol li")).toHaveLength(1);
  expect(document.querySelector("ol")?.textContent).toContain("Approved");
  expect(fetched.some((path) => path.includes("/events?"))).toBe(false);
  const summary = [...document.querySelectorAll("summary")].find((item) => item.textContent?.includes("Technical details"))!;
  flushSync(() => { (summary.parentElement as HTMLDetailsElement).open = true; summary.parentElement!.dispatchEvent(new Event("toggle")); });
  await vi.waitFor(() => expect(document.querySelector("[data-execution-technical]")).not.toBeNull());
  await vi.waitFor(() => expect(document.body.textContent).toContain("This execution"));
  const raw = [...document.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((tab) => tab.textContent === "raw")!;
  flushSync(() => raw.click()); await settle();
  expect(document.body.textContent).toContain("native-check");
});

it("filters failure records without replacing the chat or opening a second panel", async () => {
  await mount();
  const filter = [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Failed")!;
  flushSync(() => filter.click());
  expect(document.querySelectorAll("article")).toHaveLength(1);
  expect(document.querySelectorAll('[data-bot-record-panel="execution"]')).toHaveLength(1);
  expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "select" }));
});

it("switches the technical view to the selected participant without replacing the execution", async () => {
  const original = globalThis.fetch;
  vi.stubGlobal("fetch", async (path: string) => {
    const response = await original(path);
    if (!String(path).includes("/api/usage/traces/" + failed.id)) return response;
    const next = await response.json() as TraceDetail;
    const turn = next.turns[0]!;
    turn.children.push({ ...turn, id: "helper~assist", threadId: "helper", turnId: "assist", botId: "helper-bot", botName: "Helper", children: [] });
    return Response.json(next);
  });
  await mount();
  const summary = [...document.querySelectorAll("summary")].find(item => item.textContent?.includes("Technical details"))!;
  flushSync(() => {
    (summary.parentElement as HTMLDetailsElement).open = true;
    summary.parentElement!.dispatchEvent(new Event("toggle"));
  });
  const select = await vi.waitFor(() => {
    const control = document.querySelector<HTMLSelectElement>('select[data-look="select"]');
    expect(control?.labels?.[0]?.textContent).toBe(t("execution.participant"));
    return control!;
  });
  expect(select.value).toBe(failed.id);
  flushSync(() => {
    select.value = "helper~assist";
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await vi.waitFor(() => expect(fetched.some(path => path.includes("/helper/events?"))).toBe(true));
  expect(select.value).toBe("helper~assist");
  expect(document.querySelectorAll("article")).toHaveLength(3);
});

it("uses the Bot panel's scroll and Escape handling when embedded below its tabs", async () => {
  const opener = document.createElement("button"); document.body.append(opener); opener.focus();
  await mount({ embedded: true });
  expect(document.activeElement).toBe(opener);
  expect(document.querySelector('[data-bot-record-panel="execution"]')).toBeNull();
  expect(document.querySelector("#execution-panel")).not.toBeNull();
  expect(document.querySelector(".overflow-y-auto")).toBeNull();
  expect(document.querySelector('[aria-label="Reload execution records"]')).not.toBeNull();
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
  expect(dispatch).not.toHaveBeenCalled();
});

it("keeps missing timing, token usage and cost distinguishable from zero", async () => {
  await mount();
  const old = [...document.querySelectorAll("article")].find((item) => item.textContent?.includes("Old record"))!;
  expect(old.textContent).toContain("Not timed");
  expect(old.textContent).toContain("— tokens");
  expect(old.textContent).not.toContain("$0");
});

it("locates the original request by its message id and closes both legacy panel aliases", async () => {
  await mount();
  const locate = [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Locate message")!;
  flushSync(() => locate.click());
  expect(dispatch).toHaveBeenCalledWith({ type: "focusMessage", threadId: "thread", messageId: "request-1" });
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="Close execution records"]')!.click());
  expect(dispatch).toHaveBeenCalledWith({ type: "toggleInspector", open: false });
  expect(dispatch).toHaveBeenCalledWith({ type: "toggleActivity", open: false });
});

it("opens a cost record in the shared panel, retaining deleted-bot history without inventing a bot", () => {
  const next = reducer({ ...initialState, bots: [bot], selectedId: "bot", appSettingsOpen: true, activityOpen: true }, { type: "openExecution", root: failed });
  expect(next).toMatchObject({ inspectorOpen: true, activityOpen: false, appSettingsOpen: false, executionTarget: { id: failed.id, at, botId: "bot" } });
  const old = reducer({ ...initialState, bots: [], selectedId: "" }, { type: "openExecution", root: failed });
  expect(old.executionTarget).toMatchObject({ id: failed.id, name: "AI Bot" });
  expect(old.executionTarget?.botId).toBeUndefined(); expect(old.bots).toEqual([]);
  const fromRoom = reducer({ ...initialState, bots: [bot], selectedId: "room" }, { type: "openExecution", target: { id: failed.id, at, botId: bot.id } });
  expect(fromRoom.selectedId).toBe("room");
  expect(fromRoom.executionTarget?.botId).toBe("bot");
  expect(reducer(next, { type: "select", id: "other" }).executionTarget).toBeNull();
});

it("opens a message receipt in the same panel by its actual turn reference", () => {
  const host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  const value = { state: { ...initialState, bots: [bot] }, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(DigestChip, { message: { id: "receipt", role: "bot", kind: "digest", at, digest: { botId: "bot", threadId: "thread", turnId: "failed", at, durationMs: 12400, tools: [], toolsDropped: 0, memory: [], reply: "Done", hookCoverage: "preview" } } }) })));
  flushSync(() => document.querySelector<HTMLButtonElement>('[data-testid="view-trace"]')!.click());
  expect(dispatch).toHaveBeenCalledWith({ type: "openExecution", target: { id: "thread~failed", at, botId: "bot" } });
  expect(document.querySelector('[role="dialog"]')).toBeNull();
});

it("refreshes a root when an already identified helper thread completes", async () => {
  const original = globalThis.fetch;
  vi.stubGlobal("fetch", async (path: string) => {
    const response = await original(path);
    if (!String(path).startsWith("/api/usage/traces/")) return response;
    const next = await response.json() as TraceDetail;
    next.turns[0]!.children.push({ ...next.turns[0]!, id: "helper~child", botId: "helper", threadId: "helper-thread", turnId: "child", costUsd: null, tokens: { input: 0, cachedInput: 0, output: 0 }, children: [] });
    return Response.json(next);
  });
  await mount();
  const count = fetched.filter((path) => path.startsWith("/api/usage/traces?")).length;
  publishLiveFrame({ kind: "runtime", event: { eventId: "helper-done", type: "turn.completed", provider: "codex", threadId: "helper-thread", turnId: "child", ok: true, createdAt: new Date(at).toISOString() } });
  await vi.waitFor(() => expect(fetched.filter((path) => path.startsWith("/api/usage/traces?")).length).toBeGreaterThan(count));
});

it("returns focus to the chat profile when the originating cost-page control has unmounted", async () => {
  function Harness() {
    const [state, send] = useReducer(reducer, { ...initialState, bots: [bot], selectedId: bot.id, appSettingsOpen: true });
    const value = { state, dispatch: send, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
    return createElement(BotEditorStore, { value, children: createElement("div", null,
      createElement("button", { "data-chathead-pill": "" }, "AI Bot"),
      state.appSettingsOpen && createElement("button", { "data-cost-origin": "", onClick: () => send({ type: "openExecution", root: failed }) }, "Cost record"),
      state.inspectorOpen && createElement(ExecutionPanel, { bot, target: state.executionTarget ?? undefined }),
    ) });
  }
  const host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  flushSync(() => root.render(createElement(Harness)));
  const entry = document.querySelector<HTMLButtonElement>("[data-chathead-pill]")!;
  const origin = document.querySelector<HTMLButtonElement>("[data-cost-origin]")!;
  origin.focus(); flushSync(() => origin.click());
  await vi.waitFor(() => expect(document.querySelector("#execution-panel")).not.toBeNull());
  flushSync(() => document.querySelector<HTMLButtonElement>('[aria-label="Close execution records"]')!.click());
  await vi.waitFor(() => expect(document.activeElement).toBe(entry));
});

it.each([false, true])("recovers an initially failed %s target and keeps keyboard focus on refresh", async (targeted) => {
  const original = globalThis.fetch;
  let unavailable = true;
  vi.stubGlobal("fetch", (path: string) => {
    if (unavailable && String(path).startsWith(targeted ? "/api/usage/traces/" : "/api/usage/traces?")) return Promise.resolve(new Response("fixture offline", { status: 503 }));
    return original(path);
  });
  await mount(targeted ? { target: { id: failed.id, at, botId: "bot" } } : {}, false);
  await vi.waitFor(() => expect(document.querySelector('[role="alert"]')).not.toBeNull());
  unavailable = false;
  const refresh = document.querySelector<HTMLButtonElement>('[aria-label="Reload execution records"]')!;
  refresh.focus(); flushSync(() => refresh.click());
  expect(document.activeElement).toBe(refresh);
  await vi.waitFor(() => expect(document.querySelector("ol")?.textContent).toContain("Missing export"));
  expect(document.querySelector('[role="alert"]')).toBeNull();
  expect(document.activeElement).toBe(refresh);
});
