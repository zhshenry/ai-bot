// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { configStatusFromFrame, type ConfigStatusFrame } from "@/lib/config-status-frame";
import type { ConfigStatus } from "@/state/config-status";

const fixture = vi.hoisted(() => ({
  config: { pausedByPerson: { bots: [] as string[], departments: [] as string[] }, heldBots: [] as string[] } as Pick<ConfigStatus, "pausedByPerson" | "heldBots">,
}));
vi.mock("@/state/store", () => ({ api: vi.fn(), useStore: () => ({ state: { config: fixture.config, bots: [], groups: [] }, dispatch: vi.fn() }) }));
import { TeamMenuItems } from "./SidebarTeamMenu";
import { RoutineList } from "./routines/RoutineList";

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fixture.config = { pausedByPerson: { bots: [], departments: [] }, heldBots: [] };
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const menu = (onShare = vi.fn()) => createElement(TeamMenuItems, { department: "Sales", onAddBots: vi.fn(), onRename: vi.fn(), onShare, onDelete: vi.fn() });
const baseFrame: ConfigStatusFrame = {
  connectedApps: { configured: false }, box: { configured: false }, vps: { configured: false, sshAlias: "" },
  rooms: { turnTimeoutMinutes: 10 }, localVm: { mode: "shared", maxInstances: 1 },
};

it.each([false, true])("omits team pause, resume and bulk settings while preserving the other actions (paused: %s)", async (paused) => {
  fixture.config = configStatusFromFrame({ ...baseFrame, pausedByPerson: { bots: [], departments: paused ? ["Sales"] : [] }, heldBots: paused ? ["ada"] : [] });
  const onShare = vi.fn();
  await act(async () => root.render(menu(onShare)));
  const items = [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
  expect(items.map((item) => item.textContent)).toEqual(["Add bots", "Rename team", "Share", "Delete team"]);
  expect(container.querySelector("[data-team-pause]")).toBeNull();
  await act(async () => items.find((item) => item.textContent === "Share")!.click());
  expect(onShare).toHaveBeenCalledOnce();
});

it("says on a routine that its bot is paused", async () => {
  const routine = { id: "r1", botId: "ada", name: "Morning report", enabled: true, schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, prompt: "x" };
  await act(async () => root.render(createElement(RoutineList, { routines: [routine] as never, runs: [], bots: [{ id: "ada", name: "Ada" }] as never, heldBots: ["ada"],
    loading: false, error: false, onOpen: vi.fn(), onLogs: vi.fn(), onToggle: vi.fn() })));
  expect(container.querySelector("[data-routine-bot-held]")!.textContent).toBe("Its bot is paused, so this routine won’t run until the bot is resumed.");
});
