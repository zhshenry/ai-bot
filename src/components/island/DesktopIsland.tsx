import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { intlLocale, t } from "@/lib/i18n";
import { effectiveLanguage, useLanguageChoice, usePageLanguage } from "@/lib/language-preference";
import { serverFetch } from "@/lib/relay-server";
import { IconButton, IslandIcon, IslandMascot, IslandMenu } from "./IslandControls";
import { IslandShelf } from "./IslandShelf";
import { useIslandState } from "./island-state";
import "./island.css";

const dockLabels = { top: "island.positionTop", left: "island.positionLeft", right: "island.positionRight" } as const;
const docks = ["top", "left", "right"] as const;

export function DesktopIsland() {
  const [workspaceLanguage, setWorkspaceLanguage] = useState<string>();
  usePageLanguage(effectiveLanguage(useLanguageChoice(), workspaceLanguage));
  useEffect(() => {
    const controller = new AbortController();
    void serverFetch("/api/config", { signal: controller.signal }).then(response => response.ok ? response.json() as Promise<{ language?: unknown }> : null)
      .then(value => { if (!controller.signal.aborted && typeof value?.language === "string") setWorkspaceLanguage(value.language); }, () => {});
    return () => controller.abort();
  }, []);
  const { state, error } = useIslandState();
  const api = window.ogb!.island!;
  const [now, setNow] = useState(Date.now), [busy, setBusy] = useState(false), [failed, setFailed] = useState(false), [dragging, setDragging] = useState(false);
  const root = useRef<HTMLElement>(null), summary = useRef<HTMLButtonElement>(null);
  const preview = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const suppressHover = useRef(false);
  const previous = useRef<boolean | null>(null), working = useRef(false);
  const settings = state?.settings, expanded = state?.expanded ?? false;
  const cancelPreview = () => clearTimeout(preview.current);
  const change = (open: boolean) => {
    void api.expand(open, window.matchMedia("(prefers-reduced-motion: reduce)").matches).catch(() => setFailed(true));
  };
  const run = async (action: () => Promise<unknown>): Promise<boolean> => {
    if (working.current) return false;
    working.current = true; setBusy(true); setFailed(false);
    try { await action(); return true; }
    catch { setFailed(true); return false; }
    finally { working.current = false; setBusy(false); }
  };
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.classList.add("island-document");
    const scale = () => html.style.setProperty("--island-scale", String(window.innerWidth / window.outerWidth || 1));
    scale(); window.addEventListener("resize", scale);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearInterval(tick); cancelPreview(); window.removeEventListener("resize", scale); html.classList.remove("island-document"); html.style.removeProperty("--island-scale"); };
  }, []);
  useLayoutEffect(() => {
    const node = root.current;
    if (!node || !settings) return;
    const version = state?.layoutVersion;
    node.style.transition = "none";
    node.getBoundingClientRect();
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        node.style.removeProperty("transition");
        if (version !== undefined) void api.painted?.(version).catch(() => setFailed(true));
      });
    });
    return () => { cancelAnimationFrame(frame); node.style.removeProperty("transition"); };
  }, [settings?.dock, state?.layoutVersion, api]);
  useEffect(() => {
    const doc = document.documentElement;
    const leave = () => {
      suppressHover.current = false; cancelPreview();
      if (expanded && !settings?.pinned && !working.current && previous.current === null && !root.current?.querySelector(":popover-open, .island-shelf-confirm")) change(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || root.current?.querySelector(":popover-open, .island-shelf-confirm") || settings?.pinned) return;
      suppressHover.current = true; cancelPreview(); change(false);
      requestAnimationFrame(() => summary.current?.focus({ preventScroll: true }));
    };
    doc.addEventListener("mouseleave", leave); window.addEventListener("keydown", key);
    return () => { doc.removeEventListener("mouseleave", leave); window.removeEventListener("keydown", key); };
  }, [expanded, settings?.pinned, api]);
  if (!state || !settings) return <main className="desktop-island island-loading" role="status">{t(error ? "island.failed" : "island.loading")}</main>;
  const side = settings.dock !== "top";
  const dimensions = { "--island-width": (side ? expanded ? 320 : 64 : 580) + "px", "--island-height": (side ? expanded ? 560 : 360 : expanded ? 270 : 40) + "px", "--island-duration": expanded ? "200ms" : "160ms" } as CSSProperties;
  const assistant = <button type="button" className="island-mascot-entry" title={t("island.chat")} aria-label={t("island.chat")} aria-haspopup="dialog"
    onMouseEnter={cancelPreview} onClick={() => { cancelPreview(); void run(() => api.chat("show")); }}>
    <IslandMascot moving={!settings.reducedMotion} />
  </button>;
  const date = new Date(now);
  return <div className="island-viewport"><main ref={root} data-island="" data-dock={settings.dock} data-page="files" data-expanded={expanded} data-reduced-motion={settings.reducedMotion}
    className={"desktop-island is-" + (expanded ? "expanded" : "collapsed")} style={dimensions}
    onDragOver={event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault(); event.dataTransfer.dropEffect = "copy"; cancelPreview();
      if (previous.current === null) { previous.current = expanded; setDragging(true); change(true); }
    }}
    onDragLeave={event => {
      if (previous.current === null || event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
      const rect = event.currentTarget.getBoundingClientRect();
      if (event.clientX > rect.left && event.clientX < rect.right && event.clientY > rect.top && event.clientY < rect.bottom) return;
      const restore = settings.pinned || previous.current && event.currentTarget.matches(":hover");
      previous.current = null; setDragging(false); change(restore);
    }}
    onDrop={event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault(); previous.current = null; setDragging(false);
      const paths = Array.from(event.dataTransfer.files, file => api.filePath(file)).filter(Boolean);
      if (paths.length) void run(() => api.filesAdd(paths));
    }}>
    <div className="island-body">
      {!expanded && <div className="island-summary-row">{assistant}<button ref={summary} type="button" className="island-summary" aria-label={t("island.expand")}
        onMouseEnter={() => { cancelPreview(); if (settings.hoverPreview && !suppressHover.current) preview.current = setTimeout(() => change(true), 30); }} onMouseLeave={() => { suppressHover.current = false; cancelPreview(); }} onClick={() => { cancelPreview(); change(true); }}>
        <span className="island-summary-details"><span className="island-summary-shelf"><IslandIcon name="folder" /><span>{t("island.shelf")}</span></span>
          <span className="island-summary-counts"><span>{t("island.fileCount", { count: state.files.length })}</span><span>{t("island.noteCount", { count: state.notes.length })}</span></span>
        </span>
      </button></div>}
      <div className="island-panel" hidden={!expanded}>
        <header className="island-header"><span className="island-section-label">{expanded && assistant}<span className="island-section-title"><IslandIcon name="folder" />{t("island.shelf")}</span></span>
          <time>{date.toLocaleDateString(intlLocale(), { month: "long", day: "numeric", weekday: "short" })}<b>{date.toLocaleTimeString(intlLocale(), { hour: "2-digit", minute: "2-digit", hour12: false })}</b></time>
          <div className="island-header-actions">
            <IslandMenu label={t("island.position")} dock icon={settings.dock} active={expanded}>{close => docks.map(dock =>
              <button type="button" role="menuitemradio" className="select-option" key={dock} aria-checked={dock === settings.dock} onClick={() => { close(); void run(() => api.patch({ dock })); }}><IslandIcon name={dock} size={17} />{t(dockLabels[dock])}</button>)}</IslandMenu>
            <IconButton label={t(settings.pinned ? "island.unpin" : "island.pin")} aria-pressed={settings.pinned} onClick={() => void run(() => api.patch({ pinned: !settings.pinned }))}><IslandIcon name={settings.pinned ? "pinned" : "pin"} size={17} /></IconButton>
            <IconButton label={t("island.settings")} onClick={() => void run(() => api.navigate("settings"))}><IslandIcon name="settings" size={17} /></IconButton>
            <IconButton label={t("island.hide")} onClick={() => void run(() => api.patch({ enabled: false }))}><IslandIcon name="close" size={17} /></IconButton>
          </div>
        </header>
        <section className="island-content island-content-pages" aria-label={t("island.shelf")}><div className="island-page-track"><div className="island-page" data-island-page="files">
          <IslandShelf state={state} busy={busy} run={run} now={now} />
        </div></div></section>
        <footer className="island-footer"><nav aria-label={t("island.title")}><button type="button" aria-current="page" aria-label={t("island.shelf")} className="selected" onClick={() => root.current?.querySelector(".island-page")?.scrollTo({ top: 0 })}><span className="island-tab-indicator" aria-hidden="true" /><IslandIcon name="folder" /><span>{t("island.shelf")}</span></button></nav></footer>
      </div>
      {(failed || state.error) && <div className="island-error" role="alert"><span>{t(state.error ? "island.storageError" : "island.failed")}</span>{!state.error && <IconButton label={t("common.close")} onClick={() => setFailed(false)}><IslandIcon name="close" size={14} /></IconButton>}</div>}
      {dragging && <div className="island-drop-target"><IslandIcon name="folder" size={28} /><b>{t("island.releaseFiles")}</b><span>{t("island.keepFiles")}</span></div>}
    </div>
  </main></div>;
}
