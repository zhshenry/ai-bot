import type { SendKey } from "./send-key";
import { t } from "@/lib/i18n";
import { en, type LocaleKey } from "@/locales";

export interface ShortcutItem {
  id: string;
  description: string;
  winKeys: string[];
}

export interface ShortcutGroup {
  category: string;
  items: ShortcutItem[];
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    category: "Navigation",
    items: [
      {
        id: "command-palette",
        description: "Open command palette (switcher & transcript search)",

        winKeys: ["Ctrl", "K"],
      },
      {
        id: "new-bot",
        description: "Create a new bot",

        winKeys: ["Ctrl", "N"],
      },
      {
        id: "new-thread",
        description: "Start a new thread with the selected bot",

        winKeys: ["Ctrl", "Shift", "N"],
      },
      {
        id: "jump-bot",
        description: "Jump to bot 1–9 in the roster",

        winKeys: ["Ctrl", "1–9"],
      },
      {
        id: "toggle-sidebar",
        description: "Collapse or expand the sidebar",

        winKeys: ["Ctrl", "\\"],
      },
      {
        id: "switch-bot",
        description: "Switch to previous / next bot",
        winKeys: ["Ctrl", "Shift", "[ / ]"],
      },
      {
        id: "switch-thread",
        description: "Switch to the bot's next / previous thread",

        winKeys: ["Ctrl", "Tab / Shift+Tab"],
      },
      {
        id: "find-conversation",
        description: "Find in conversation",

        winKeys: ["Ctrl", "F"],
      },
    ],
  },
  {
    category: "Chat & Composer",
    items: [
      {
        id: "send-message",
        description: "Send message",

        winKeys: ["Enter"],
      },
      {
        id: "new-line",
        description: "Insert new line without sending",

        winKeys: ["Shift", "Enter"],
      },
      {
        id: "send-follow-up",
        description: "While a bot works: queue instead of steering, or the other way round",

        winKeys: ["Ctrl", "Enter"],
      },
      {
        id: "edit-last-message",
        description: "Edit last message (when composer is empty)",

        winKeys: ["↑"],
      },
      {
        id: "dictation-toggle",
        description: "Start or stop dictation",

        winKeys: ["Ctrl", "D"],
      },
      {
        id: "close-panel",
        description: "Close active drawer, modal, or find bar",

        winKeys: ["Esc"],
      },
      {
        id: "shortcuts-cheat-sheet",
        description: "Show keyboard shortcuts cheat sheet",

        winKeys: ["Ctrl", "/"],
      },
    ],
  },
  {
    category: "Calls",
    items: [
      {
        id: "live-call-mute",
        description: "Mute or unmute a Live call",

        winKeys: ["Ctrl", "Shift", "M"],
      },
      {
        id: "live-call-hang-up",
        description: "Hang up a Live call",

        winKeys: ["Ctrl", "Shift", "H"],
      },
    ],
  },
  {
    category: "Management & Groups",
    items: [
      {
        id: "save-bulletin",
        description: "Save group instruction changes",

        winKeys: ["Ctrl", "Enter"],
      },
      {
        id: "reorder-section",
        description: "Reorder sidebar sections (focus a section heading)",

        winKeys: ["Alt", "↑ / ↓"],
      },
    ],
  },
];

const CATEGORY_KEY: Record<string, LocaleKey> = {
  Navigation: "shortcuts.category.navigation",
  "Chat & Composer": "shortcuts.category.chat",
  Calls: "shortcuts.category.calls",
  "Management & Groups": "shortcuts.category.groups",
};

export const shortcutDescription = (item: ShortcutItem): string => {
  const key = `shortcuts.${item.id}`;
  return Object.hasOwn(en, key) ? t(key as LocaleKey) : item.description;
};
export const shortcutCategory = (group: ShortcutGroup): string => {
  const key = CATEGORY_KEY[group.category];
  return key ? t(key) : group.category;
};

type Keys = Pick<ShortcutItem, "winKeys">;
const ENTER: Keys = { winKeys: ["Enter"] };
const SHIFT_ENTER: Keys = { winKeys: ["Shift", "Enter"] };
const MOD_ENTER: Keys = { winKeys: ["Ctrl", "Enter"] };
const SEND_ROWS: Record<Exclude<SendKey, "enter">, [Keys, Keys, Keys]> = {
  "shift-enter": [SHIFT_ENTER, ENTER, MOD_ENTER],
  "mod-enter": [MOD_ENTER, ENTER, { winKeys: ["Ctrl", "Shift", "Enter"] }],
};

export function shortcutGroupsFor(sendKey: SendKey): readonly ShortcutGroup[] {
  if (sendKey === "enter") return SHORTCUT_GROUPS;
  const [send, newLine, followUp] = SEND_ROWS[sendKey];
  return SHORTCUT_GROUPS.map((group) => ({
    ...group,
    items: group.items.map((item) =>
      item.id === "send-message" ? { ...item, ...send }
        : item.id === "new-line" ? { ...item, ...newLine }
          : item.id === "send-follow-up" ? { ...item, ...followUp }
            : item),
  }));
}

export function isSidebarToggle(event: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "defaultPrevented">): boolean {
  return !event.defaultPrevented && event.key === "\\" && event.ctrlKey && !event.shiftKey && !event.altKey;
}


export function botCycleStep(event: Pick<KeyboardEvent, "key">): 1 | -1 | null {
  if (event.key === "]" || event.key === "}") return 1;
  if (event.key === "[" || event.key === "{") return -1;
  return null;
}


export function threadCycleStep(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "defaultPrevented" | "isComposing" | "keyCode" | "target">): 1 | -1 | null {
  if (event.key !== "Tab" || !event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented || event.isComposing || event.keyCode === 229) return null;
  const target = event.target;
  if (typeof Element !== "undefined" && target instanceof Element && target.closest("dialog, [role=dialog], [role=alertdialog]")) return null;
  return event.shiftKey ? -1 : 1;
}


export function isDictationToggle(
  event: Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey" | "defaultPrevented" | "isComposing">,
): boolean {
  if (event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey) return false;
  if (!event.ctrlKey || event.metaKey) return false;
  const key = event.key.toLowerCase();
  return key === "d" || (event.code === "KeyD" && !/^[a-z]$/.test(key));
}

export function shouldOpenKeyboardShortcuts(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing || event.altKey) return false;
  const helpKey = event.key === "?" && !event.metaKey && !event.ctrlKey;
  const helpChord = event.key === "/" && event.ctrlKey && !event.shiftKey;
  if (!helpKey && !helpChord) return false;
  const target = event.target;
  return !(target instanceof HTMLElement && (
    target.isContentEditable || target.closest("input, textarea, select, dialog, [role=dialog]")
  ));
}


export function shortcutKeysForPlatform(
  item: ShortcutItem,
): string[] {
  return item.winKeys;
}

export function filterShortcutGroups(
  groups: readonly ShortcutGroup[],
  query: string,
): ShortcutGroup[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...groups];

  return groups
    .map((group) => {
      const filteredItems = group.items.filter((item) => {
        const keys = shortcutKeysForPlatform(item).join(" ").toLowerCase();
        return (
          shortcutDescription(item).toLowerCase().includes(normalized) ||
          shortcutCategory(group).toLowerCase().includes(normalized) ||
          keys.includes(normalized)
        );
      });
      return { ...group, items: filteredItems };
    })
    .filter((group) => group.items.length > 0);
}
