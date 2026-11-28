import { useCallback, useEffect, useRef } from "react";

import { openExternalLink } from "./app-links";

export interface PanelPage { botId: string; url: string; nonce: number; at: number }

let pending: PanelPage | null = null;
let nonce = 0;
const takers = new Set<() => void>();
const PANEL_PAGE_FRESH_MS = 10_000;

export function requestPanelPage(botId: string, url: string, now = Date.now()): void {
  pending = { botId, url, nonce: ++nonce, at: now };
  for (const take of takers) take();
}

export function usePanelPage(botId: string, open: (page: PanelPage) => void): void {
  const latest = useRef(open);
  latest.current = open;
  useEffect(() => {
    const take = () => {
      const page = pending;
      if (!page || page.botId !== botId) return;
      pending = null;
      if (Date.now() - page.at <= PANEL_PAGE_FRESH_MS) latest.current(page);
    };
    take();
    takers.add(take);
    return () => { takers.delete(take); };
  }, [botId]);
}

const SIDE_PANELS = ["toggleComputer", "toggleSettings", "toggleInspector", "toggleActivity"] as const;

type SidePanelDispatch = (action: { type: (typeof SIDE_PANELS)[number]; open: false }) => void;

export function closeSidePanels(dispatch: SidePanelDispatch): void {
  for (const type of SIDE_PANELS) dispatch({ type, open: false });
}

export function usePageOpener(): (url: string) => void {
  return useCallback((url: string) => { void openExternalLink(url).catch(() => {}); }, []);
}
