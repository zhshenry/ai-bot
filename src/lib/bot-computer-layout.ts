import { createContext, useLayoutEffect, useMemo, useState, type RefObject } from "react";
import { useSidebarDensity } from "./sidebar-preferences";

export const BOT_COLUMN_WIDTH = 320;
export const COMPUTER_MIN_WIDTH = 360;
export const COMPUTER_MAX_WIDTH = 960;
export const COMPUTER_DEFAULT_WIDTH = 400;
export const COMPUTER_WIDTH_KEY = "aibot-computer-panel-width";
export const CHAT_MIN_WIDTH = 360;
export const CHAT_COMFORTABLE_WIDTH = 520;
export const CHAT_FLEX_WIDTH = CHAT_COMFORTABLE_WIDTH - 40;
const SIDEBAR_WIDTH = 280;
const SIDEBAR_ICONS_WIDTH = 92;
const SIDEBAR_RESTORE_MARGIN = 64;

interface LayoutInput {
  width: number;
  botOpen: boolean;
  computerOpen: boolean;
  activePanel: "bot" | "computer";
  preferredWidth: number;
  sidebarIcons: boolean;
  sidebarShown?: boolean;
  phone?: boolean;
  sidebarExpanded?: boolean;
  sidebarWasCollapsed?: boolean;
}

export function readComputerPanelWidth(key = COMPUTER_WIDTH_KEY, fallback = COMPUTER_DEFAULT_WIDTH): number {
  try {
    const value = Number(localStorage.getItem(key));
    if (Number.isFinite(value) && value >= COMPUTER_MIN_WIDTH) return value;
  } catch {}
  return fallback;
}

export function resolveBotComputerLayout({ width, botOpen, computerOpen, activePanel, preferredWidth, sidebarIcons, sidebarShown = true, phone = width < 768, sidebarExpanded = false, sidebarWasCollapsed = false }: LayoutInput) {
  const preferred = Math.min(COMPUTER_MAX_WIDTH, Math.max(COMPUTER_MIN_WIDTH, preferredWidth));
  const needed = CHAT_FLEX_WIDTH + (botOpen ? BOT_COLUMN_WIDTH : 0) + (computerOpen ? preferred : 0);
  const restoreMargin = sidebarWasCollapsed ? SIDEBAR_RESTORE_MARGIN : 0;
  const sidebarCollapsed = sidebarShown && !phone && (sidebarIcons || !sidebarExpanded && (botOpen || computerOpen) && width - SIDEBAR_WIDTH < needed + restoreMargin);
  const sidebarWidth = !sidebarShown || phone ? 0 : sidebarCollapsed ? SIDEBAR_ICONS_WIDTH : SIDEBAR_WIDTH;
  const available = Math.max(0, width - sidebarWidth);
  const bothFit = botOpen && computerOpen && !phone && available >= CHAT_FLEX_WIDTH + BOT_COLUMN_WIDTH + preferred;
  const botVisible = botOpen && (!computerOpen || bothFit || activePanel === "bot");
  const computerVisible = computerOpen && (!botOpen || bothFit || activePanel === "computer");
  const fullScreen = (botVisible || computerVisible) && (phone || available < CHAT_MIN_WIDTH + (computerVisible ? COMPUTER_MIN_WIDTH : BOT_COLUMN_WIDTH));
  const maxComputerWidth = fullScreen ? available : Math.max(COMPUTER_MIN_WIDTH, Math.min(COMPUTER_MAX_WIDTH, available - CHAT_FLEX_WIDTH));
  const computerWidth = fullScreen ? available : Math.min(preferred, maxComputerWidth);
  return { sidebarCollapsed, botVisible, computerVisible, bothFit, fullScreen, computerWidth, maxComputerWidth };
}

export type BotComputerLayoutState = ReturnType<typeof resolveBotComputerLayout> & {
  preferredWidth: number;
  setPreferredWidth: (width: number) => void;
};

export const BotComputerLayoutContext = createContext<BotComputerLayoutState | null>(null);

export function useBotComputerLayout({ containerRef, botOpen, computerOpen, activePanel, sidebarShown = true, phone, sidebarExpanded = false }: Omit<LayoutInput, "width" | "preferredWidth" | "sidebarIcons" | "sidebarWasCollapsed"> & { containerRef: RefObject<HTMLElement | null> }): BotComputerLayoutState {
  const [width, setWidth] = useState(() => typeof window === "undefined" ? 1536 : window.innerWidth);
  const [preferredWidth, setPreferredWidth] = useState(() => readComputerPanelWidth());
  const sidebarIcons = useSidebarDensity() === "icons";
  const [sidebarWasCollapsed, setSidebarWasCollapsed] = useState(false);
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const read = () => {
      const next = Math.floor(container.getBoundingClientRect().width);
      if (next > 0) setWidth(next);
    };
    const observer = new ResizeObserver(read);
    observer.observe(container);
    read();
    return () => observer.disconnect();
  }, [containerRef]);
  useLayoutEffect(() => {
    if (computerOpen) setPreferredWidth(readComputerPanelWidth());
  }, [computerOpen]);
  const layout = useMemo(() => ({
    ...resolveBotComputerLayout({ width, botOpen, computerOpen, activePanel, preferredWidth, sidebarIcons, sidebarShown, phone, sidebarExpanded, sidebarWasCollapsed }),
    preferredWidth,
    setPreferredWidth,
  }), [width, botOpen, computerOpen, activePanel, preferredWidth, sidebarIcons, sidebarShown, phone, sidebarExpanded, sidebarWasCollapsed]);
  useLayoutEffect(() => {
    setSidebarWasCollapsed(layout.sidebarCollapsed && !sidebarIcons && !sidebarExpanded);
  }, [layout.sidebarCollapsed, sidebarIcons, sidebarExpanded]);
  return layout;
}
