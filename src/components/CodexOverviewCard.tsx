import { activeLocale, t } from "@/lib/i18n";
import type { CodexOverview } from "../../shared/codex-overview";
import { ELEVATED_CARD } from "./elevated";

type Session = CodexOverview["sources"][number]["sessions"][number];

function SessionLine({ row }: { row: Session }) {
  return <li className="min-w-0">
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
      <bdi className="min-w-0 flex-1 basis-40 [overflow-wrap:anywhere]">
        {row.project && <span className="text-ink-secondary">{row.project} / </span>}
        {row.title || t("codexOverview.untitled")}
      </bdi>
      <span className={row.state.startsWith("waiting") ? "text-warning" : row.state === "running" ? "text-success" : "text-ink-secondary"}>
        {t(`codexOverview.${row.state}`)}
      </span>
    </div>
    {!!row.children?.length && <details className="mt-1 border-s border-hairline ps-3">
      <summary className="cursor-pointer text-[13px] text-ink-secondary">{t("codexOverview.children", { count: row.children.length })}</summary>
      <ul className="mt-1 space-y-1">{row.children.map((child, i) => <SessionLine key={i} row={child} />)}</ul>
    </details>}
  </li>;
}

export function CodexOverviewCard({ snapshot }: { snapshot: CodexOverview }) {
  const title = t("codexOverview.title");
  const format = new Intl.DateTimeFormat(activeLocale(), { dateStyle: "short", timeStyle: "short" });
  return <section aria-label={title} data-codex-overview="" className={`w-full max-w-[560px] min-w-0 space-y-3 rounded-[26px] p-4 text-[14px] leading-5 text-ink ${ELEVATED_CARD}`}>
    <h3 className="text-[16px] font-semibold">{title}</h3>
    {snapshot.sources.map(source => <section key={source.application} className="space-y-2 border-t border-hairline pt-3">
      <header className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 className="font-semibold">{source.application === "codex" ? "Codex CLI" : "Codex Desktop"}</h4>
        <time className="text-[13px] text-ink-secondary" dateTime={source.observedAt}>{format.format(new Date(source.observedAt))}</time>
      </header>
      <p className="text-[13px] text-ink-secondary">{t("codexOverview.counts", {
        running: source.sessions.filter(row => row.state === "running").length,
        waiting: source.sessions.filter(row => row.state.startsWith("waiting")).length,
      })}</p>
      <ul className="space-y-2">{source.sessions.slice(0, 3).map((row, i) => <SessionLine key={i} row={row} />)}</ul>
      {source.sessions.length > 3 && <details>
        <summary className="cursor-pointer text-[13px] text-ink-secondary">{t("codexOverview.more", { count: source.sessions.length - 3 })}</summary>
        <ul className="mt-2 space-y-2">{source.sessions.slice(3).map((row, i) => <SessionLine key={i} row={row} />)}</ul>
      </details>}
      {!!source.unattachedChildren?.length && <details>
        <summary className="cursor-pointer text-[13px] text-ink-secondary">{t("codexOverview.unattached", { count: source.unattachedChildren.length })}</summary>
        <ul className="mt-2 space-y-2">{source.unattachedChildren.map((row, i) => <SessionLine key={i} row={row} />)}</ul>
      </details>}
    </section>)}
    {snapshot.partial && <p className="text-[13px] text-warning">{t("codexOverview.partial")}</p>}
  </section>;
}
