// The tab strip and address bar above a bot's browser. The address bar follows pingdotgg/t3code@00cdceb1
// apps/web/src/components/preview/PreviewChromeRow.tsx, MIT License, Copyright (c) 2026 T3 Tools Inc. (full text in
// third_party/t3-code/LICENSE); modified: OpenMausBot's tabs, control pill and profile button.
import { AppWindow, ArrowLeft, ArrowRight, Globe, Hand, Loader2, Maximize, Minimize, Plus, RotateCw, Shrink, Undo2, UserRound, X } from "lucide-react";
import { forwardRef, useState, type ReactNode } from "react";

import type { PreviewStreamControl } from "@/lib/browser-stream-client";
import type { BrowserTakeStatus } from "@/lib/browser-control";
import { t } from "@/lib/i18n";

export interface BrowserTab {
  tabId: string;
  title: string;
  url: string;
  active: boolean;
}

export interface BrowserNav {
  url: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
}

const button = "rounded-md p-1.5 text-ink-secondary hover:bg-inset hover:text-ink disabled:cursor-not-allowed disabled:opacity-40";

export type PillState = "connecting" | "watching" | "bot" | "yours" | "held" | "elsewhere" | "taking" | "waiting";

/** What the pill says: who has the browser now, from this viewer's side. */
export function controlPill(connected: boolean, control: PreviewStreamControl | null, takeStatus: BrowserTakeStatus): PillState {
  if (!connected || !control) return "connecting";
  if (takeStatus === "pending") return "taking";
  if (takeStatus === "slow") return "waiting";
  if (control.controller === "you") return "yours";
  // The person's hold, used from another view of theirs or not granted yet: they can hand it back from here.
  if (control.owned) return "held";
  if (control.controller === "another-viewer") return "elsewhere";
  return control.controller === "agent" ? "bot" : "watching";
}

const PILL_TEXT: Record<PillState, (bot: string) => string> = {
  connecting: () => t("browser.panel.connecting"),
  watching: () => t("browser.control.available"),
  bot: (bot) => t("browser.control.botHas", { name: bot }),
  yours: () => t("browser.control.yours"),
  held: (bot) => t("browser.control.held", { name: bot }),
  elsewhere: () => t("browser.control.elsewhere"),
  taking: () => t("browser.control.taking"),
  waiting: (bot) => t("browser.control.waiting", { name: bot }),
};

export function BrowserControlBar({ botName, connected, control, takeStatus, onTake, onHandBack }: {
  botName: string; connected: boolean; control: PreviewStreamControl | null; takeStatus: BrowserTakeStatus;
  onTake: () => void; onHandBack: () => void;
}) {
  const pill = controlPill(connected, control, takeStatus);
  const handsBack = pill === "yours" || pill === "held";
  const pending = pill === "taking" || pill === "waiting";
  const label = t(pending ? "browser.control.pending" : handsBack ? "browser.control.handBack" : "browser.control.take");
  const Icon = pending ? Loader2 : handsBack ? Undo2 : Hand;
  const color = handsBack ? "text-success" : pending ? "text-warning" : pill === "bot" ? "text-accent-text" : "text-ink-secondary";
  return <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-t border-hairline/40 bg-inset/40 ps-3 pe-2 text-[12px]">
    <span role="status" className={`flex min-w-0 items-center gap-2 ${color}`}>
      <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
      <span className="truncate">{PILL_TEXT[pill](botName)}</span>
    </span>
    <button type="button" data-pill={pill} disabled={!control?.canOperate || pill === "elsewhere" || pill === "connecting" || pending}
      title={handsBack ? t("browser.control.keptHint", { name: botName }) : label}
      className="flex h-7 shrink-0 items-center gap-1.5 rounded-lg border border-accent-border bg-accent/10 px-2 font-medium text-accent-text hover:bg-accent/15 disabled:opacity-60"
      onClick={handsBack ? onHandBack : onTake}>
      <Icon size={14} aria-hidden="true" className={pending ? "animate-spin" : undefined} />{label}
    </button>
  </div>;
}

export const ChromeRow = forwardRef<HTMLInputElement, {
  tabs: BrowserTab[];
  nav: BrowserNav;
  connected: boolean;
  inactive?: boolean;
  /** Toolbar commands are open while connected and the browser is not held on another device. */
  commandsReady: boolean;
  profileName: string;
  fullscreen: boolean;
  /** Maximized: the panel overlays the whole window, instead of its usual share of it. */
  maximized: boolean;
  menu: ReactNode;
  onCommand: (command: { type: "navigate"; url: string } | { type: "history"; delta: -1 | 1 } | { type: "reload" } | { type: "tabSelect"; tabId: string } | { type: "tabClose"; tabId: string } | { type: "tabNew" }) => void;
  onAddress: (text: string) => void;
  onFullscreen: () => void;
  onMaximize: () => void;
  onProfiles: () => void;
}>(function ChromeRow(props, addressRef) {
  const { tabs, nav, connected, commandsReady } = props;
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const shown = nav.url === "about:blank" ? "" : nav.url;
  return (
    <div className="shrink-0 border-b border-hairline/40">
      <div className="flex min-h-10 items-center gap-1 px-2 pt-1">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" role="tablist" aria-label={t("browser.panel.tabs")}>
          {tabs.length ? tabs.map((tab) => (
            <div key={tab.tabId} className={`flex max-w-52 shrink-0 items-center gap-1 rounded-xl px-1 text-[12px] ${tab.active ? "bg-inset text-ink" : "text-ink-secondary"}`}>
              <Globe size={13} className="ml-1.5 shrink-0 opacity-60" aria-hidden="true" />
              <button role="tab" aria-selected={tab.active} className="truncate px-1 py-1.5 text-left disabled:cursor-default" disabled={!commandsReady} onClick={() => props.onCommand({ type: "tabSelect", tabId: tab.tabId })} title={tab.title || tab.url}>{tab.title || t("browser.panel.newTab")}</button>
              <button className={button} aria-label={t("browser.panel.closeTab", { title: tab.title || t("browser.panel.tab") })} disabled={!commandsReady} onClick={() => props.onCommand({ type: "tabClose", tabId: tab.tabId })}><X size={13} /></button>
            </div>
          )) : <div className="flex items-center gap-2 rounded-xl bg-inset px-3 py-1.5 text-[12px] text-ink-secondary"><Globe size={13} aria-hidden="true" />{t("browser.panel.newTab")}</div>}
          <button className={`${button} shrink-0`} disabled={!commandsReady} aria-label={t("browser.panel.newTab")} title={t("browser.panel.newTab")} onClick={() => props.onCommand({ type: "tabNew" })}><Plus size={16} /></button>
        </div>
        <button className={button} title={t(props.maximized ? "browser.panel.restore" : "browser.panel.maximizeHint")} aria-label={t(props.maximized ? "browser.panel.restore" : "browser.panel.maximize")} onClick={props.onMaximize}>{props.maximized ? <Shrink size={15} /> : <AppWindow size={15} />}</button>
        <button className={button} title={t(props.fullscreen ? "browser.panel.exitFullscreen" : "browser.panel.fullscreenHint")} aria-label={t(props.fullscreen ? "browser.panel.exitFullscreen" : "browser.panel.fullscreen")} onClick={props.onFullscreen}>{props.fullscreen ? <Minimize size={15} /> : <Maximize size={15} />}</button>
        <button className={`${button} rounded-xl bg-inset p-1.5`} title={t("browser.panel.profileTitle", { name: props.profileName })} aria-label={t("browser.panel.profiles")} onClick={props.onProfiles}><UserRound size={15} /></button>
      </div>
      <form
        className="relative flex h-10 items-center gap-1 px-2"
        onSubmit={(event) => {
          event.preventDefault();
          props.onAddress(draft);
          (addressRef && typeof addressRef === "object" ? addressRef.current : null)?.blur();
        }}
      >
        <div className="flex shrink-0 items-center" role="group" aria-label={t("browser.panel.navigation")}>
          <button type="button" className={button} disabled={!commandsReady || !nav.canGoBack} aria-label={t("browser.panel.back")} title={t("browser.panel.back")} onClick={() => props.onCommand({ type: "history", delta: -1 })}><ArrowLeft size={16} /></button>
          <button type="button" className={button} disabled={!commandsReady || !nav.canGoForward} aria-label={t("browser.panel.forward")} title={t("browser.panel.forward")} onClick={() => props.onCommand({ type: "history", delta: 1 })}><ArrowRight size={16} /></button>
          <button type="button" className={button} disabled={!commandsReady} aria-label={t(nav.loading ? "browser.panel.loadingReload" : "browser.panel.reload")} title={t("browser.panel.reloadShort")} onClick={() => props.onCommand({ type: "reload" })}>
            {nav.loading ? <Loader2 size={16} className="animate-spin" /> : <RotateCw size={16} />}
          </button>
        </div>
        <input
          ref={addressRef}
          aria-label={t("browser.panel.address")}
          readOnly={!commandsReady}
          value={editing ? draft : shown}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => {
            setDraft(shown);
            setEditing(true);
            if (commandsReady) queueMicrotask(() => event.target.select());
          }}
          onBlur={() => setEditing(false)}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.preventDefault();
            setDraft(shown);
            event.currentTarget.blur();
          }}
          placeholder={props.inactive ? "" : t(connected ? "browser.panel.searchOrAddress" : "browser.panel.connecting")}
          spellCheck={false}
          className="mx-1 min-w-0 flex-1 rounded-lg bg-transparent px-2 py-1.5 text-center text-[12px] outline-none placeholder:text-ink-secondary focus:bg-inset focus:text-left"
        />
        {props.menu}
        <div aria-hidden="true" data-loading={nav.loading} className={`pointer-events-none absolute bottom-0 left-0 h-0.5 bg-accent transition-[width,opacity] duration-500 ${nav.loading ? "w-2/3 opacity-100" : "w-full opacity-0"}`} />
      </form>
    </div>
  );
});
