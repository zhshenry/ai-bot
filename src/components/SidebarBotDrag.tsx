import { useEffect, useRef, useState, type Dispatch, type DragEvent, type PointerEventHandler } from "react";
import { BOT_DRAG_TYPE } from "./routines/LimitResetMarkers";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { nextRename } from "@/lib/rename";
import { BOTS_SECTION_ID, userSectionName } from "@/lib/sidebar-layout";
import { BOT_ROW_DRAG_TYPE, botDropPlace, botListOf, planBotDrop, sameBotDrop, stepBot, unusedName, type BotDrop, type BotDropPlace, type BotMove } from "@/lib/sidebar-bot-drop";
import type { Action, Bot } from "@/state/store";
import { moveBotsToSection, renameDepartment, saveBotOrder, useMayMoveBots } from "./bot-sections";

/** The department being named, before it exists. The server trims names and never keeps a control character. */
export const NEW_DEPARTMENT = "\u0000new";

type DropHandlers = { onDragOver: (event: DragEvent<HTMLElement>) => void; onDrop: (event: DragEvent<HTMLElement>) => void };

export type BotRowDrag = {
  row(botId: string): DropHandlers & { draggable: true; onPointerDown: PointerEventHandler<HTMLElement>; onDragStart: (event: DragEvent<HTMLElement>) => void; onDragEnd: () => void };
  step(botId: string, direction: -1 | 1): void;
};

export type SectionNaming = { value: string; label: string; onCommit: (name: string) => void; onCancel: () => void };

type Naming = { kind: "new"; botIds: string[]; name: string } | { kind: "rename"; section: string };

type Arranged = { calendar?: boolean; enabled: boolean; lists: Map<string, string[]>; bots: Bot[]; taken: string[]; withinList: boolean };
const carries = (event: DragEvent<HTMLElement>) => event.dataTransfer.types.includes(BOT_ROW_DRAG_TYPE);
const failure = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

const listFor = (sectionId: string) => (sectionId === BOTS_SECTION_ID ? "" : userSectionName(sectionId));
// Between rows, or under the last one, the nearest row places the bot; a department's heading takes it in.
const zoneDrop = (zone: HTMLElement, clientY: number, list: string, lists: Arranged["lists"]): BotDrop => {
  const ids = lists.get(list)!;
  const rows = [...zone.querySelectorAll<HTMLElement>("[data-sidebar-bot-row]")]
    .filter((element) => ids.includes(element.dataset.sidebarBotRow ?? "")).map((element) => ({ botId: element.dataset.sidebarBotRow!, box: element.getBoundingClientRect() }));
  if (!rows.length || (list !== "" && clientY < rows[0]!.box.top)) return { kind: "end", list };
  const row = rows.find(({ box }) => clientY < box.bottom) ?? rows.at(-1)!;
  return { kind: "row", botId: row.botId, place: clientY < row.box.top + row.box.height / 2 ? "before" : "after" };
};

export function botRowDropClass(drop: BotDropPlace | null | undefined, dragging: boolean | undefined): string {
  return cn(dragging && "opacity-40", drop === "group" && "rounded-[8px] bg-accent/10 outline outline-2 -outline-offset-2 outline-accent/70");
}

export function BotDropLine({ place }: { place: BotDropPlace | null | undefined }) {
  if (place !== "before" && place !== "after") return null;
  return <span aria-hidden="true" className={cn("pointer-events-none absolute inset-x-2 z-10 h-0.5 rounded-full bg-accent", place === "before" ? "-top-[2px]" : "-bottom-[2px]")} />;
}

/** Dragging bots between the rows outside any department and each department's, onto a bot to start a department,
 * Alt+Up/Down, and the name field a new or renamed department shows in its heading. With `withinList` a drop may only
 * reorder the bot inside the list it already belongs to: the icons-only rail draws no department heading, so it shows
 * neither the department a bot would join nor the field that names a new one. */
export function useSidebarBotDrag({ dispatch, announce, onNamed, onRenamed, onError, onCancelled }: {
  dispatch: Dispatch<Action>;
  announce: (text: string) => void;
  onNamed: (name: string) => void;
  onRenamed: (from: string, to: string) => void;
  onError: (message: string) => void;
  onCancelled: () => void;
}) {
  const [dragging, setDragging] = useState<string | null>(null);
  const [drop, setDrop] = useState<BotDrop | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const mayMove = useMayMoveBots();
  const latest = useRef<Arranged>({ enabled: false, lists: new Map(), bots: [], taken: [], withinList: false });
  const moving = useRef<{ botId: string | null; drop: BotDrop | null }>({ botId: null, drop: null });
  const pointer = useRef<AbortController | null>(null);
  useEffect(() => () => pointer.current?.abort(), []);
  const controller = useRef<BotRowDrag | null>(null);
  const actions = useRef({ dispatch, announce });
  actions.current = { dispatch, announce };

  const show = (next: BotDrop | null) => {
    if (sameBotDrop(moving.current.drop, next)) return;
    moving.current.drop = next;
    setDrop(next);
  };
  const end = () => {
    pointer.current?.abort();
    pointer.current = null;
    moving.current = { botId: null, drop: null };
    setDragging(null);
    setDrop(null);
  };
  const startNew = (botIds: string[]) => setNaming({ kind: "new", botIds, name: unusedName(t("sidebar.section.newName"), latest.current.taken) });
  const apply = (botId: string, move: BotMove, keyboard: boolean) => {
    if (move.kind === "group") return startNew(move.botIds);
    const { lists, bots } = latest.current;
    const order = move.order;
    const across = botListOf(lists, botId) !== move.section;
    if (across) moveBotsToSection(actions.current.dispatch, [botId], move.section);
    saveBotOrder(actions.current.dispatch, bots, order);
    if (!keyboard) return;
    const name = bots.find((bot) => bot.id === botId)?.name ?? "";
    actions.current.announce(t("sidebar.section.moved", { name, position: order.indexOf(botId) + 1, count: order.length }));
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-sidebar-bot-row="${CSS.escape(botId)}"]`)?.focus());
  };
  const allowed = (botId: string, move: BotMove | null): BotMove | null => {
    if (!move) return null;
    if (!latest.current.withinList) return move;
    const from = botListOf(latest.current.lists, botId);
    if (move.kind !== "move" || move.section !== from) return null;
    return move;
  };
  const finish = (target: BotDrop | null) => {
    const botId = moving.current.botId;
    end();
    const move = botId && target && latest.current.enabled ? planBotDrop(latest.current.lists, botId, target) : null;
    if (botId && move) {
      const next = allowed(botId, move);
      if (next) apply(botId, next, false);
    }
  };
  const rowDrop = (row: HTMLElement, clientY: number, botId: string): BotDrop => {
    const box = row.getBoundingClientRect();
    const canGroup = !latest.current.withinList && botListOf(latest.current.lists, botId) === "";
    return { kind: "row", botId, place: botDropPlace(clientY - box.top, box.height, canGroup) };
  };
  const mouseTarget = (sidebar: HTMLElement, botId: string, event: PointerEvent) => {
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    const zone = hit?.closest<HTMLElement>("[data-sidebar-section-id]");
    if (!zone || !sidebar.contains(zone)) return null;
    const { lists, withinList } = latest.current;
    const list = listFor(zone.dataset.sidebarSectionId!);
    if (list === null || !lists.has(list) || (withinList && botListOf(lists, botId) !== list)) return null;
    const row = hit?.closest<HTMLElement>("[data-sidebar-bot-row]");
    const id = row?.dataset.sidebarBotRow;
    const target = row && id && lists.get(list)!.includes(id)
      ? rowDrop(row, event.clientY, id) : zoneDrop(zone, event.clientY, list, lists);
    return target.kind === "row" && target.botId === botId ? null : target;
  };

  controller.current ??= {
    row: (botId) => ({
      draggable: true,
      onPointerDown: (event) => {
        if (latest.current.calendar || event.pointerType !== "mouse" || event.button !== 0 || event.defaultPrevented || !latest.current.enabled) return;
        const host = event.currentTarget;
        const target = event.target as Element;
        const row = target.closest<HTMLElement>("[data-sidebar-bot-row]");
        const sidebar = host.closest<HTMLElement>("[data-sidebar]");
        if (!sidebar || !row || target.closest("button, input, a")) return;
        event.preventDefault();
        row.focus({ preventScroll: true });
        pointer.current?.abort();
        pointer.current = new AbortController();
        const { signal } = pointer.current;
        const { pointerId, clientX, clientY } = event;
        let last: PointerEvent | undefined;
        const scroller = host.closest<HTMLElement>(".overflow-y-auto");
        const scroll = () => {
          if (!last || !scroller || scroller.scrollHeight <= scroller.clientHeight) return;
          const box = scroller.getBoundingClientRect();
          if (last.clientX < box.left || last.clientX > box.right) return;
          const style = getComputedStyle(scroller);
          const top = box.top + (parseFloat(style.scrollPaddingTop) || 0);
          const bottom = box.bottom - (parseFloat(style.scrollPaddingBottom) || 0);
          const before = scroller.scrollTop;
          scroller.scrollTop += last.clientY < top + 24 ? -12 : last.clientY > bottom - 24 ? 12 : 0;
          if (scroller.scrollTop !== before) show(mouseTarget(sidebar, botId, last));
        };
        window.addEventListener("pointermove", (move) => {
          if (move.pointerId !== pointerId) return;
          if (!(move.buttons & 1) || !host.isConnected || !latest.current.enabled) return end();
          if (!moving.current.botId) {
            if (Math.hypot(move.clientX - clientX, move.clientY - clientY) < 5) return;
            host.setPointerCapture(pointerId);
            moving.current = { botId, drop: null };
            setDragging(botId);
            const timer = window.setInterval(scroll, 40);
            signal.addEventListener("abort", () => window.clearInterval(timer));
          }
          last = move;
          show(mouseTarget(sidebar, botId, move));
        }, { signal });
        window.addEventListener("pointerup", (up) => {
          if (up.pointerId !== pointerId) return;
          if (!last || !host.isConnected) return end();
          finish(last.clientX === up.clientX && last.clientY === up.clientY ? moving.current.drop : mouseTarget(sidebar, botId, up));
        }, { signal });
        window.addEventListener("pointercancel", (cancel) => { if (cancel.pointerId === pointerId) end(); }, { signal });
        window.addEventListener("blur", end, { signal });
        window.addEventListener("keydown", (key) => { if (key.key === "Escape") end(); }, { signal });
      },
      onDragStart: (event) => {
        if (pointer.current) return event.preventDefault();
        if (!latest.current.enabled || botListOf(latest.current.lists, botId) === undefined) return;
        event.stopPropagation();
        event.dataTransfer.effectAllowed = latest.current.calendar ? "copyMove" : "move";
        if (latest.current.calendar) event.dataTransfer.setData(BOT_DRAG_TYPE, botId);
        event.dataTransfer.setData(BOT_ROW_DRAG_TYPE, botId);
        moving.current = { botId, drop: null };
        setDragging(botId);
      },
      onDragEnd: end,
      onDragOver: (event) => {
        if (!carries(event) || !moving.current.botId) return;
        // Within one list only (the collapsed rail): another list's row shows no drop line, since the drop is refused.
        if (latest.current.withinList && botListOf(latest.current.lists, botId) !== botListOf(latest.current.lists, moving.current.botId)) return show(null);
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = "move";
        show(botId === moving.current.botId ? null : rowDrop(event.currentTarget, event.clientY, botId));
      },
      onDrop: (event) => {
        if (!carries(event)) return;
        event.preventDefault();
        event.stopPropagation();
        finish(botId === moving.current.botId ? null : rowDrop(event.currentTarget, event.clientY, botId));
      },
    }),
    step: (botId, direction) => {
      const move = latest.current.enabled ? stepBot(latest.current.lists, botId, direction) : null;
      if (move) apply(botId, move, true);
    },
  };

  const finishNaming = (current: Naming, draft: string) => {
    setNaming(null);
    if (current.kind === "new") {
      const name = draft.trim() || current.name;
      moveBotsToSection(dispatch, current.botIds.filter((id) => latest.current.bots.some((bot) => bot.id === id && !bot.hidden)), name);
      onNamed(name);
      return;
    }
    const to = nextRename(current.section, draft);
    if (to) renameDepartment(dispatch, current.section, to).then(() => onRenamed(current.section, to), (cause) => onError(failure(cause)));
  };

  return {
    pending: naming?.kind === "new" ? [NEW_DEPARTMENT] : [],
    preview: <T extends Bot>(bots: T[]): T[] => naming?.kind === "new" ? bots.map((bot) => (naming.botIds.includes(bot.id) ? { ...bot, section: NEW_DEPARTMENT } : bot)) : bots,
    startNew: (botIds: string[]) => startNew(botIds),
    startRename: (section: string) => setNaming({ kind: "rename", section }),
    arrange({ enabled, calendar, withinList = false, main, sectioned, departments, bots, taken }: {
      enabled: boolean; calendar?: boolean; withinList?: boolean; main: Bot[]; sectioned: Bot[]; departments: string[]; bots: Bot[]; taken: string[];
    }) {
      const movable = enabled && mayMove;
      const lists = new Map<string, string[]>([["", main.map((bot) => bot.id)]]);
      for (const name of departments) if (name !== NEW_DEPARTMENT) lists.set(name, sectioned.filter((bot) => bot.section === name).map((bot) => bot.id));
      latest.current = { enabled: movable, calendar, lists, bots, taken, withinList };
      const listOf = new Map<string, string>();
      for (const [list, ids] of lists) for (const id of ids) listOf.set(id, list);
      const active = movable && dragging !== null && listOf.has(dragging) ? dragging : null;
      const shown = active ? drop : null;
      const mainIds = lists.get("")!.filter((id) => id !== active);
      return {
        row: (botId: string): { botDrag?: BotRowDrag; botDrop?: BotDropPlace | null; botDragging?: boolean } => {
          if (!movable || !listOf.has(botId)) return {};
          const place = shown?.kind === "row" && shown.botId === botId ? shown.place
            : shown?.kind === "end" && shown.list === "" && botId === mainIds.at(-1) ? "after" : null;
          return { botDrag: controller.current!, botDrop: place, botDragging: active === botId };
        },
        into: (name: string | null) => shown?.kind === "end" && name !== null && name !== "" && shown.list === name,
        zone: (sectionId: string, fallback: DropHandlers): DropHandlers => ({
          onDragOver: (event) => {
            if (!carries(event)) return fallback.onDragOver(event);
            const list = listFor(sectionId);
            const dragged = moving.current.botId;
            if (!dragged || list === null || !lists.has(list)) return show(null);
            if (withinList && list !== listOf.get(dragged)) return show(null);
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            const target = zoneDrop(event.currentTarget, event.clientY, list, lists);
            show(target.kind === "row" && target.botId === moving.current.botId ? null : target);
          },
          onDrop: (event) => {
            if (!carries(event)) return fallback.onDrop(event);
            event.preventDefault();
            const list = listFor(sectionId);
            finish(list !== null && lists.has(list) ? zoneDrop(event.currentTarget, event.clientY, list, lists) : null);
          },
        }),
        slot: active !== null && mainIds.length === 0 && listOf.get(active) !== ""
          ? <div data-bot-drop-slot="" className={cn("mx-2 flex h-10 items-center justify-center rounded-[8px] border border-dashed text-[13px] leading-[18px]",
            shown?.kind === "end" && shown.list === "" ? "border-accent bg-accent/10 text-ink" : "border-ink/20 text-ink-secondary")}>{t("sidebar.section.removeFromDepartment")}</div>
          : null,
        naming: (name: string | null): SectionNaming | undefined => {
          if (!naming || name === null) return undefined;
          const value = naming.kind === "new" ? (name === NEW_DEPARTMENT ? naming.name : null) : (name === naming.section ? naming.section : null);
          if (value === null) return undefined;
          return {
            value,
            label: naming.kind === "new" ? t("sidebar.section.newContextAria") : t("team.renameAria", { name }),
            onCommit: (draft) => finishNaming(naming, draft),
            onCancel: () => { setNaming(null); onCancelled(); },
          };
        },
      };
    },
  };
}
