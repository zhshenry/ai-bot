// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot, InstanceInfo } from "@/state/store";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({
  state: { bots: [] as Bot[], instances: [] as InstanceInfo[] },
  admin: true,
  dispatch: vi.fn(),
  flush: vi.fn(),
}));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch, flushBotPatches: fixture.flush }) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));
vi.mock("./Avatar", () => ({ BotAvatar: () => null }));
vi.mock("./AppGrantPrompt", () => ({ botsForApps: (bots: Bot[]) => bots.filter(bot => !bot.hidden) }));

import { AppBotAccess } from "./AppBotAccess";

let host: HTMLDivElement;
let root: Root;
const bot = (id: string, extra: Partial<Bot> = {}): Bot => ({ id, name: id, color: "blue", busy: false, ...extra } as Bot);
const switches = () => [...host.querySelectorAll<HTMLButtonElement>('[role="switch"]')];
const mount = async (access: Parameters<typeof AppBotAccess>[0]["access"] = { kind: "email" }) => {
  await act(async () => root.render(createElement(AppBotAccess, { app: "Email", access })));
  const details = host.querySelector("details");
  if (details) details.open = true;
};

beforeEach(() => {
  vi.clearAllMocks();
  setLocale("en");
  fixture.admin = true;
  fixture.state = { bots: [bot("Minutes"), bot("Dev", { connectorScopes: { apps: {} } })], instances: [] };
  fixture.dispatch.mockImplementation(({ botId, patch }) => {
    fixture.state.bots = fixture.state.bots.map(current => current.id === botId ? { ...current, ...patch } : current);
  });
  fixture.flush.mockImplementation(async (id: string) => fixture.state.bots.find(current => current.id === id));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it("shows inherited access and existing restrictions without changing them when opened", async () => {
  await mount();
  expect(switches().map(control => control.getAttribute("aria-checked"))).toEqual(["true", "false"]);
  expect(fixture.dispatch).not.toHaveBeenCalled();
});

it("enables one bot without discarding other apps' read-only account limits or tool choices", async () => {
  fixture.state.bots[1] = bot("Dev", {
    connectorScopes: { apps: { calendar: "read" }, accounts: { calendar: ["work"] } },
    connectorTools: { email: { tools: ["EMAIL_SEARCH_MESSAGES"] }, calendar: { tools: "*" } },
  });
  await mount();
  await act(async () => switches()[1]!.click());
  expect(fixture.dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "Dev", patch: {
    connectorScopes: { apps: { calendar: "read", email: "write" }, accounts: { calendar: ["work"] } },
  } });
  expect(fixture.state.bots[1]!.connectorTools?.email?.tools).toEqual(["EMAIL_SEARCH_MESSAGES"]);
  expect(fixture.state.bots[0]!.connectorScopes).toBeUndefined();
  expect(host.querySelector('[role="status"]')?.textContent).toBe("Saved");
});

it("keeps a failed save open, shows the reconciled permission and allows retry", async () => {
  fixture.flush.mockImplementationOnce(async () => {
    fixture.state.bots[1] = bot("Dev", { connectorScopes: { apps: {} } });
    return fixture.state.bots[1];
  });
  await mount();
  await act(async () => switches()[1]!.click());
  expect(host.querySelector('[role="alert"]')?.textContent).toBeTruthy();
  expect(host.querySelector('[role="status"]')).toBeNull();
  expect(switches()[1]!.getAttribute("aria-checked")).toBe("false");
  await act(async () => switches()[1]!.click());
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(switches()[1]!.getAttribute("aria-checked")).toBe("true");
});

it("blocks duplicate changes while saving and does not offer permission changes to members", async () => {
  let finish!: (value: Bot) => void;
  fixture.flush.mockImplementationOnce(() => new Promise<Bot>(resolve => { finish = resolve; }));
  await mount();
  await act(async () => { switches()[1]!.click(); switches()[1]!.click(); });
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  expect(switches().every(control => control.getAttribute("aria-disabled") === "true")).toBe(true);
  await act(async () => finish(fixture.state.bots[1]!));
  fixture.admin = false;
  await mount();
  expect(host.querySelector("details")).toBeNull();
});

it("changes MCP membership for just the selected bot and respects server ownership and health restrictions", async () => {
  const servers = [{ name: "notes", enabled: true }, { name: "docs", enabled: true }, { name: "private", enabled: true, bot: "Dev" }];
  await mount({ kind: "mcp", server: servers[0]!, servers });
  await act(async () => switches()[0]!.click());
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "updateBot", botId: "Minutes", patch: { mcpServers: ["docs"] } });
  expect(fixture.state.bots[1]!.mcpServers).toBeUndefined();
  await mount({ kind: "mcp", server: { ...servers[0]!, offFor: ["Dev"] }, servers });
  expect(switches()[1]!.disabled).toBe(true);
  await mount({ kind: "mcp", server: servers[2]!, servers });
  expect(switches()).toHaveLength(1);
  expect(host.textContent).not.toContain("Minutes");
});
