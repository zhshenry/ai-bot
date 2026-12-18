// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Routine } from "@/lib/routines";
import type { Bot } from "@/state/store";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), confirm: vi.fn(), config: {} as { routinesUnreadable?: boolean; heldBots?: string[] }, load: "ready" }));
vi.mock("@/state/store-select", () => ({ sameFields: () => false, useStoreDispatch: () => fixture.dispatch, useStoreSelector: (select: (state: unknown) => unknown) => select({ config: fixture.config, routinesLoadState: fixture.load }) }));
vi.mock("../RoutinesPage", () => ({ RoutineEditor: ({ routine, onClose, onLogs }: { routine?: Routine; onClose: () => void; onLogs?: () => void }) => createElement("div", null, createElement("button", { "data-test-editor": routine?.id ?? "new", autoFocus: true, onClick: onClose }, "Close editor"), onLogs && createElement("button", { "data-test-logs": true, onClick: onLogs }, "Logs")) }));
import { OverviewRoutines } from "./OverviewRoutines";

const bot = { id: "watch", color: "red" } as Bot;
const routine = (id: string): Routine => ({ id, botId: bot.id, name: `Task ${id}`, prompt: "Check", enabled: true, schedule: { type: "interval", everyMinutes: 30, anchorAt: Date.now() + 86400000 }, nextRunAt: Date.now() + 86400000 } as Routine);
let host: HTMLDivElement, root: Root;
const render = async (routines: Routine[]) => { await act(async () => root.render(createElement(OverviewRoutines, { bot, routines }))); };
const menu = () => document.querySelector<HTMLElement>('[role="menu"]:not([aria-hidden="true"])');
const contextMenu = async (id = "one") => {
  const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 240, clientY: 120 });
  await act(async () => host.querySelector(`[data-panel-routine="${id}"]`)!.dispatchEvent(event));
  return event;
};
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fixture.dispatch.mockReset(); fixture.config = {}; fixture.load = "ready"; setLocale("en");
  fixture.confirm.mockReset().mockReturnValue(false); vi.stubGlobal("confirm", fixture.confirm);
  document.documentElement.dataset.reducedMotion = "true";
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); delete document.documentElement.dataset.reducedMotion; vi.unstubAllGlobals(); });

it("puts names, schedules and switches in one shared group", async () => {
  await render([routine("one"), routine("two"), routine("three")]);
  expect(host.querySelectorAll("[data-panel-card-surface]")).toHaveLength(1);
  expect(host.querySelectorAll("[data-panel-routine]")).toHaveLength(3);
  expect(host.querySelectorAll('[role="switch"]')).toHaveLength(3);
  for (const row of host.querySelectorAll("[data-panel-routine]")) {
    expect(row.textContent).toMatch(/Task .*30/);
    expect(row.className).toContain("hover:bg-ink/");
    expect(row.querySelector("button")!.className).not.toContain("hover:bg-ink/");
  }
  expect(fixture.dispatch).not.toHaveBeenCalled();
});

it("toggles only the task while clicking its text opens its editor", async () => {
  await render([routine("one")]);
  await act(async () => host.querySelector<HTMLButtonElement>('[role="switch"]')!.click());
  expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "updateRoutine", routineId: "one", patch: { enabled: false } });
  expect(document.querySelector("[data-test-editor]")).toBeNull();
  await act(async () => host.querySelector<HTMLButtonElement>('[data-panel-routine] > button')!.click());
  expect(document.querySelector('[data-test-editor="one"]')).not.toBeNull();
  expect(fixture.dispatch).toHaveBeenCalledTimes(1);
  await act(async () => document.querySelector<HTMLButtonElement>("[data-test-logs]")!.click());
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "showRoutines", section: "logs", botId: bot.id, routineId: "one" });
  expect(document.querySelector("[data-test-editor]")).toBeNull();
});

it("adds from the empty group and does not switch a finished one-time task", async () => {
  await render([]);
  await act(async () => host.querySelector<HTMLButtonElement>('[data-panel-card-surface] > button')!.click());
  expect(document.querySelector('[data-test-editor="new"]')).not.toBeNull();
  await render([routine("saved")]);
  await act(async () => document.querySelector<HTMLButtonElement>("[data-test-editor]")!.click());
  expect(document.activeElement).toBe(host.querySelector('[data-panel-action="new-routine"]'));
  await render([{ ...routine("done"), schedule: { type: "once", at: Date.now() - 1000 }, nextRunAt: null }]);
  expect(host.querySelector('[role="switch"]')).toBeNull();
  expect(host.textContent).toContain("Finished");
});

it("returns focus to the task row after an autofocusing editor closes", async () => {
  await render([routine("one")]);
  const trigger = host.querySelector<HTMLButtonElement>('[data-panel-routine] > button')!;
  trigger.focus();
  await act(async () => trigger.click());
  expect(document.activeElement).toBe(document.querySelector("[data-test-editor]"));
  await act(async () => document.querySelector<HTMLButtonElement>("[data-test-editor]")!.click());
  expect(document.activeElement).toBe(trigger);
});

it("keeps blocked and unreadable data visible without enabling its switch", async () => {
  fixture.config = { heldBots: [bot.id], routinesUnreadable: true }; fixture.load = "error";
  await render([routine("held")]);
  expect(host.querySelector('[role="status"]')?.textContent).toBeTruthy();
  expect(host.querySelector<HTMLButtonElement>('[role="switch"]')?.disabled).toBe(true);
  expect(host.textContent).toContain("Task held");
  await contextMenu("held");
  expect([...menu()!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].map(button => button.disabled)).toEqual([true, false, true]);
});

it("opens task actions on right-click and pauses or resumes only that task", async () => {
  await render([routine("one"), routine("two")]);
  expect((await contextMenu()).defaultPrevented).toBe(true);
  expect(menu()?.getAttribute("aria-label")).toBe("Task one");
  expect([...menu()!.querySelectorAll('[role="menuitem"]')].map(button => button.textContent)).toEqual(["Pause", "Edit", "Delete"]);
  expect(menu()!.querySelectorAll("svg")).toHaveLength(3);
  expect(menu()!.querySelector('[role="separator"]')).not.toBeNull();
  expect(document.querySelector("[data-test-editor]")).toBeNull();
  expect(fixture.dispatch).not.toHaveBeenCalled();
  await act(async () => menu()!.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click());
  expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "updateRoutine", routineId: "one", patch: { enabled: false } });
  expect(menu()).toBeNull();
  await render([{ ...routine("one"), enabled: false }]);
  await contextMenu();
  expect(menu()!.querySelector('[role="menuitem"]')!.textContent).toBe("Resume");
  await act(async () => menu()!.querySelector<HTMLButtonElement>('[role="menuitem"]')!.click());
  expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "updateRoutine", routineId: "one", patch: { enabled: true } });
});

it("edits from the context menu and returns focus to the same task", async () => {
  await render([routine("one")]);
  const trigger = host.querySelector<HTMLButtonElement>('[data-panel-routine] > button')!;
  await contextMenu();
  await act(async () => menu()!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[1].click());
  expect(menu()).toBeNull();
  expect(document.querySelector('[data-test-editor="one"]')).not.toBeNull();
  await act(async () => document.querySelector<HTMLButtonElement>("[data-test-editor]")!.click());
  expect(document.activeElement).toBe(trigger);
  expect(fixture.dispatch).not.toHaveBeenCalled();
});

const deletion = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const requestDelete = async (id: string) => {
  await contextMenu(id);
  await act(async () => menu()!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')[2].click());
};

it.each(["cancel", "escape", "backdrop"])("dismisses the in-app deletion dialog via %s and restores task focus", async method => {
  await render([routine("one"), routine("two")]);
  await requestDelete("two");
  expect(menu()).toBeNull();
  expect(fixture.confirm).not.toHaveBeenCalled();
  expect(deletion()?.textContent).toContain("Task two");
  expect(deletion()?.textContent).toContain("run history");
  expect(document.activeElement?.textContent).toBe("Cancel");
  await act(async () => {
    if (method === "cancel") deletion()!.querySelector("button")!.click();
    else if (method === "escape") document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    else {
      const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
      deletion()!.parentElement!.dispatchEvent(down);
      expect(down.defaultPrevented).toBe(true);
    }
  });
  expect(deletion()).toBeNull();
  expect(document.activeElement).toBe(host.querySelector('[data-panel-routine="two"] > button'));
  expect(fixture.dispatch).not.toHaveBeenCalled();
});

it("deletes only the selected task after explicit confirmation even if the list reorders", async () => {
  await render([routine("one"), routine("two")]);
  await requestDelete("two");
  await render([routine("two"), routine("one")]);
  expect(fixture.dispatch).not.toHaveBeenCalled();
  const remove = deletion()!.querySelectorAll("button")[1];
  expect(remove.textContent).toBe("Delete");
  await act(async () => remove.click());
  expect(deletion()).toBeNull();
  expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "deleteRoutine", routineId: "two" });
  expect(document.activeElement).toBe(host.querySelector('[data-panel-action="new-routine"]'));
});

it("blocks confirmation if routines become unreadable or the target disappears", async () => {
  await render([routine("one"), routine("two")]);
  await requestDelete("one");
  fixture.config = { routinesUnreadable: true };
  await render([routine("one"), routine("two")]);
  expect(deletion()!.querySelectorAll("button")[1].disabled).toBe(true);
  await render([routine("two")]);
  expect(deletion()).toBeNull();
  expect(fixture.dispatch).not.toHaveBeenCalled();
});

it("supports the keyboard context menu and keeps finished tasks from resuming", async () => {
  await render([{ ...routine("one"), schedule: { type: "once", at: Date.now() - 1000 }, nextRunAt: null }]);
  const trigger = host.querySelector<HTMLButtonElement>('[data-panel-routine] > button')!;
  trigger.focus();
  await act(async () => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true })));
  expect(menu()).not.toBeNull();
  expect(menu()!.querySelector<HTMLButtonElement>('[role="menuitem"]')!.disabled).toBe(true);
  expect(document.activeElement?.textContent).toBe("Edit");
  await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })));
  expect(document.activeElement?.textContent).toBe("Delete");
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  await act(async () => document.activeElement!.dispatchEvent(escape));
  expect(escape.defaultPrevented).toBe(true);
  expect(menu()).toBeNull();
  expect(document.activeElement).toBe(trigger);
});
