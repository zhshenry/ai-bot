import { use, useRef, useState } from "react";
import { ChevronDown, CircleAlert, Globe2, Hand, Loader2, PanelRightOpen } from "lucide-react";
import { LiveToolsContext } from "@/hooks/use-live-tool-ids";
import { browserIssue } from "@/lib/activity-runs";
import { cn } from "@/lib/cn";
import { rememberComputerPanelOpen } from "@/lib/computer-panel-focus";
import { writeComputerPanelView } from "@/lib/computer-panel-view";
import { t } from "@/lib/i18n";
import { formatTime, type Message } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { HandoffPreview } from "./HandoffPreview";

function stepName(message: Message) {
  const name = message.tool!.name.toLowerCase();
  if (name.endsWith("_reload") || name.endsWith("_navigate") && /"action"\s*:\s*"reload"/.test(message.tool!.input ?? "")) return t("browserActivity.reload");
  if (name.endsWith("_screenshot")) return t("browserActivity.screenshot");
  if (name.endsWith("_wait")) return t("browserActivity.wait");
  if (name.endsWith("_eval")) return t("browserActivity.script");
  if (/_(open|navigate|back|forward|tabs)$/.test(name)) return t("browserActivity.open");
  if (/_(read|snapshot|get_text|inspect)$/.test(name)) return t("browserActivity.read");
  if (/_(fill|type|select|select_option|check)$/.test(name)) return t("browserActivity.fill");
  if (name.endsWith("_click")) return t("browserActivity.click");
  if (name.endsWith("_upload")) return t("browserActivity.upload");
  if (name.endsWith("_download")) return t("browserActivity.download");
  return t("browserActivity.action");
}

export function BrowserActivityCard({ botId, botName, threadId, steps, focusedId, canPreview, showTools }: {
  botId: string; botName: string; threadId: string; steps: Message[]; focusedId?: string | null; canPreview?: boolean; showTools: boolean;
}) {
  const liveTools = use(LiveToolsContext);
  const last = steps[steps.length - 1]!;
  const active = !!last.turnId && liveTools.has(last.id) && Array.from(liveTools).at(-1) === last.id;
  const dispatch = useStoreDispatch();
  const view = useStoreSelector(state => {
    if (!canPreview || !active || state.activeView !== "chat" || state.selectedId !== botId || !state.config?.features?.browser) return null;
    const bot = state.bots.find(candidate => candidate.id === botId);
    if (!bot?.busy || bot.threadId !== threadId || bot.switchingTo || bot.awaitingThreadSnapshot || bot.browser === false || bot.computer === "off") return null;
    if (state.config.browserProfiles?.some(p => p.id === bot.browserProfile && p.browser === "chrome")) return null;
    return state.computerOpen ? "panel" : state.config.browserEngine?.engine ?? "agent-browser";
  });
  const [manual, setManual] = useState<{ active: boolean; open: boolean }>();
  const [showSteps, setShowSteps] = useState(false);
  const [held, setHeld] = useState(false);
  const header = useRef<HTMLButtonElement>(null);
  const focused = focusedId && steps.some(row => row.id === focusedId);
  const open = focused || (manual?.active === active ? manual.open : active);
  const issues = steps.map(row => {
    const issue = browserIssue(row);
    if (row.tool?.browserDispatch === "notOpened") return "notPerformed";
    if (issue === "failed" && row.tool?.browserDispatch === "unknown") return "resultUnknown";
    return issue;
  });
  const warning = issues.includes("unknown") ? "unknown" : issues.includes("blocked") ? "blocked" : issues.findLast(Boolean);
  const waiting = active && held && view === "chrome";
  const source = steps.findLast(row => row.tool?.browserReading)?.tool?.browserReading;
  const sourceLabel = source === "supplement" ? t("browserActivity.supplement") : source === "preview" ? t("browserActivity.preview")
    : source === "unverified" ? t("browserActivity.unverified") : source === "notOpened" ? t("browserActivity.notOpened")
    : source === "forbidden" ? t("browserActivity.forbidden") : source === "failedDocument" ? t("browserActivity.failed")
    : source === "unknown" ? t("browserActivity.unverified") : "";
  const summary = warning === "unknown" ? t("browserActivity.unknown") : waiting ? t("browserActivity.held")
    : source === "notOpened" || source === "forbidden" || source === "unknown" || source === "failedDocument" ? sourceLabel
    : warning === "blocked" ? t("browserActivity.blocked")
    : warning === "notPerformed" ? t("browserActivity.notPerformed")
    : warning === "resultUnknown" ? t("browserActivity.resultUnknown")
    : warning === "failed" ? t("browserActivity.failed")
    : sourceLabel ? sourceLabel
    : active ? stepName(last) : last.tool?.ok === undefined ? t("browserActivity.missing") : t("browserActivity.finished", { count: steps.length });
  const showPanel = () => {
    writeComputerPanelView(botId, "browser");
    rememberComputerPanelOpen({ botId, opener: header.current, tabs: true, browser: true, view: "browser" });
    dispatch({ type: "toggleComputer", open: true });
  };
  if (!showTools) {
    if (warning !== "unknown" && warning !== "blocked") return null;
    return (
      <div role="status" className="flex min-w-0 flex-wrap items-center gap-2 text-[13px] text-warning">
        <CircleAlert className="shrink-0" size={16} aria-hidden />
        <span>{summary}</span>
        {view && <button type="button" ref={header} onClick={showPanel} className="rounded-lg px-2 py-1 text-accent-text hover:bg-control focus-visible:ring-2 focus-visible:ring-focus">
          {t("browserActivity.watch")}
        </button>}
      </div>
    );
  }
  return (
    <section data-browser-activity={warning ?? (active ? "active" : "ended")} className="min-w-0 w-full max-w-[520px] overflow-hidden rounded-[22px] bg-inset p-2.5 text-ink">
      <button type="button" aria-expanded={!!open} onClick={() => setManual({ active, open: !open })} ref={header}
        className="flex w-full items-center gap-3 rounded-2xl p-1 pe-2 text-start hover:bg-control/50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-card text-accent-text"><Globe2 size={24} aria-hidden /></span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[15px] font-semibold">{t("browserActivity.title", { name: botName })}</span>
          <span aria-live="polite" className={cn("text-[13px] leading-5", warning ? "text-warning" : "text-ink-secondary")}>{summary}</span>
          {warning === "failed" && sourceLabel && summary !== sourceLabel && <span className="text-[13px] text-ink-secondary">{sourceLabel}</span>}
        </span>
        {warning ? <CircleAlert className="shrink-0 text-warning" size={17} aria-hidden /> : waiting ? <Hand size={17} aria-hidden /> :
          active && <Loader2 className="shrink-0 text-accent-text motion-safe:animate-spin" size={17} aria-hidden />}
        <ChevronDown className={cn("shrink-0 text-ink-secondary", open && "rotate-180")} size={16} aria-hidden />
      </button>
      {open && <>
        {view === "panel" ? <button type="button" onClick={showPanel} className="mt-2 flex w-full items-center justify-center gap-2 rounded-2xl bg-card px-3 py-6 text-[13px] text-ink-secondary">
          <PanelRightOpen size={16} aria-hidden />{t("browserActivity.panel")}
        </button> : view && <HandoffPreview key={view} botId={botId} threadId={threadId} place="browser" watchOnly onHeld={setHeld}
          label={t("browserActivity.watch")} onOpen={showPanel} />}
        {view && !focused && !warning && <button type="button" aria-expanded={showSteps} onClick={() => setShowSteps(value => !value)}
          className="mt-1 flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] text-ink-secondary hover:bg-control">
          {t("chat.run.showSteps")} · {steps.length}<ChevronDown size={13} className={showSteps ? "rotate-180" : ""} aria-hidden />
        </button>}
        {(!view || focused || warning || showSteps) && <ol className="mt-2 max-h-52 overflow-y-auto border-t border-hairline/50 px-3 py-1 text-[13px] text-ink-secondary">
          {steps.map((row, index) => <li key={row.id} data-mid={row.id} className="flex items-center justify-between gap-2 py-1.5">
            <span>{stepName(row)}{issues[index] && <span className="ms-2 text-warning">{t(`browserActivity.${issues[index]}` as const)}</span>}</span>
            <time className="shrink-0 text-[12px] tabular-nums">{formatTime(row.at)}</time>
          </li>)}
        </ol>}
      </>}
    </section>
  );
}
