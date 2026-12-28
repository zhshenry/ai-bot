import { useState } from "react";
import { ChevronDown, CirclePlay, Clock3, Folder, FolderOpen, History } from "lucide-react";
import { activeLocale, t } from "@/lib/i18n";
import { overviewGroups, type CodexOverview } from "../../shared/codex-overview";
import { ProviderMark } from "./ProviderIcons";
import { ELEVATED_CARD, ELEVATED_TINT } from "./elevated";

type Source = CodexOverview["sources"][number];
type Session = Source["sessions"][number];
type Row = { session: Session; source: Source };
const products = {
  codex: { name: "Codex", driver: "codex" },
  claude: { name: "Claude", driver: "claudeAgent" },
  cursor: { name: "Cursor", driver: "cursorAgent" },
  grok: { name: "Grok Build", driver: "grok" },
  deepseek: { name: "DeepSeek", driver: "deepseekAgent" },
  pi: { name: "Pi", driver: "piAgent" },
  hermes: { name: "Hermes", driver: "hermesAgent" },
  "trae-cn": { name: "Trae CN", logo: "trae-cn.png" },
  "qoder-cn": { name: "Qoder CN", logo: "qoder-cn.png" },
  workbuddy: { name: "WorkBuddy", logo: "workbuddy.png" },
  codeai: { name: "CodeAI", logo: "codeai.svg" },
};
function priority(row: Session) {
  return row.state.startsWith("waiting") ? 0 : row.state === "running" ? 1 : 2;
}

function taskPriority(row: Session) {
  return Math.min(priority(row), ...(row.children ?? []).map(priority));
}

function channel(source: Source) {
  return source.application.endsWith("-desktop") ? t("codexOverview.desktop") : "CLI";
}

const disclosure = `flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-1.5 focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden ${ELEVATED_TINT}`;
function Arrow() {
  return <ChevronDown aria-hidden size={16} className="ms-auto shrink-0 text-ink-secondary [details[open]>summary>&]:rotate-180" />;
}

function SessionLine({ row, way }: { row: Session; way?: string }) {
  const waiting = row.state.startsWith("waiting");
  return <li className="min-w-0 rounded-[10px] bg-ink/[0.04] px-3 py-2.5">
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
      <div className="min-w-0 flex-1 basis-32">
        <bdi className="font-medium [overflow-wrap:anywhere]">{row.title || t("codexOverview.untitled")}</bdi>
        {way && <div className="mt-0.5 text-[13px] text-ink-secondary">{way}</div>}
      </div>
      <span className={`inline-flex items-center gap-1.5 text-[13px] ${waiting ? "text-warning" : row.state === "running" ? "text-success" : "text-ink-secondary"}`}>
        {waiting ? <Clock3 size={15} aria-hidden /> : row.state === "running" && <CirclePlay size={15} aria-hidden />}
        {t(`codexOverview.${row.state}`)}
      </span>
    </div>
    {!!row.children?.length && <details className="mt-1" open={row.children.some(child => priority(child) === 0)}>
      <summary className={`${disclosure} text-[13px] text-ink-secondary`}>{t("codexOverview.children", { count: row.children.length })}<Arrow /></summary>
      <ul className="space-y-1.5">{row.children.map((child, i) => <SessionLine key={i} row={child} way={child.project !== row.project ? child.project : undefined} />)}</ul>
    </details>}
  </li>;
}

function ProjectList({ rows, multiple }: { rows: Row[]; multiple: boolean }) {
  const groups = Map.groupBy(rows, row => row.session.project);
  return <>{Array.from(groups, ([folder, entries]) =>
    <details key={JSON.stringify([folder])} open data-project-group="" className="group/folder my-2.5">
      <summary className={`${disclosure} text-[16px] font-semibold`}>
        <Folder size={19} aria-hidden className="shrink-0 fill-blue-500/15 text-blue-500 group-open/folder:hidden" />
        <FolderOpen size={19} aria-hidden className="hidden shrink-0 fill-blue-500/15 text-blue-500 group-open/folder:block" />
        <bdi className="min-w-0 [overflow-wrap:anywhere]">{folder || t("codexOverview.folder")}</bdi>
        <span className="rounded-full bg-ink/[0.07] px-1.5 text-xs font-medium tabular-nums text-ink-secondary">{entries.length}</span>
        <Arrow />
      </summary>
      <ul className="ms-[21px] mt-1 space-y-2 border-s border-hairline ps-4 @max-[395px]:ps-2.5">
        {entries.map(({ source, session }, i) => <SessionLine key={i} row={session} way={multiple ? channel(source) : undefined} />)}
      </ul>
    </details>)}</>;
}

function Recent({ rows, multiple }: { rows: Row[]; multiple: boolean }) {
  const [shown, setShown] = useState(5);
  return <details data-recent="" onToggle={event => { if (!event.currentTarget.open) setShown(5); }}>
    <summary className={`${disclosure} text-[13px] text-ink-secondary`}>{t("codexOverview.recent", { count: rows.length })}<Arrow /></summary>
    <ProjectList rows={rows.slice(0, shown)} multiple={multiple} />
    {shown < rows.length && <button type="button" className={`${disclosure} mx-auto text-[13px]`} onClick={() => setShown(n => n + 5)}>
      {t("codexOverview.next", { count: Math.min(5, rows.length - shown) })}<ChevronDown size={15} aria-hidden />
    </button>}
  </details>;
}

function incompleteSource(source: Source) {
  return !source.complete || source.timedOut || !!source.unattachedChildren?.length ||
    source.sessions.some(row => row.state === "unknown" || row.children?.some(child => child.state === "unknown"));
}

function ApplicationOverview({ id, sources, partial }: { id: string; sources: Source[]; partial: boolean }) {
  const app = products[id as keyof typeof products];
  const multiple = sources.length > 1;
  const rows = sources.flatMap(source => source.sessions.map(session => ({ source, session })));
  const active = rows.filter(({ session }) => taskPriority(session) < 2)
    .sort((a, b) => taskPriority(a.session) - taskPriority(b.session));
  const recent = rows.filter(({ session }) => taskPriority(session) === 2);
  const unlinked = sources.flatMap(source => source.unattachedChildren ?? []);
  const incomplete = partial || sources.some(incompleteSource);
  const observations = sources.every(source => source.observedAt === sources[0].observedAt) ? sources.slice(0, 1) : sources;
  const timedOut = sources.filter(source => source.timedOut);
  const format = new Intl.DateTimeFormat(activeLocale(), { dateStyle: "short", timeStyle: "short" });
  const notice = timedOut.length ? "timeout" : active.length || unlinked.some(child => priority(child) < 2) ? (incomplete ? "partial" : null)
    : !incomplete ? "empty" : recent.length && recent.every(row => row.session.state === "unknown") ? "history" : "unavailable";
  return <section aria-label={t("codexOverview.overview", { name: app.name })} data-app-overview={id}
    data-codex-overview={id === "codex" ? "" : undefined}
    className={`@container w-full min-w-0 max-w-[560px] rounded-[24px] px-4 pt-4 pb-2.5 text-[14px] leading-5 text-ink ${ELEVATED_CARD}`}>
    <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-xl" aria-hidden>
          {"logo" in app ? <img alt="" src={`/app-logos/${app.logo}`} className="size-full object-contain" />
            : <ProviderMark driverKind={app.driver} size={30} />}
        </span>
        <div><h3 className="text-[17px] leading-6 font-semibold">{app.name}</h3>
          <div className="text-[13px] text-ink-secondary">{sources.map(channel).join(" · ")}</div>
        </div>
      </div>
      <div className="text-end text-xs tabular-nums text-ink-secondary">
        {observations.map(source => <time className="block" key={source.application} dateTime={source.observedAt}>
          {observations.length > 1 && channel(source) + " · "}{format.format(new Date(source.observedAt))}
        </time>)}
      </div>
    </header>
    <ProjectList rows={active} multiple={multiple} />
    {notice && <p className={`my-2 flex items-start gap-1.5 text-[13px] ${notice === "partial" || timedOut.length ? "text-warning" : "text-ink-secondary"}`}>
      <History aria-hidden size={15} className="mt-0.5 shrink-0" />
      <span>{multiple && timedOut.length > 0 && timedOut.map(channel).join(" · ") + " · "}{t(`codexOverview.${notice}`)}</span>
    </p>}
    {!!recent.length && <Recent rows={recent} multiple={multiple} />}
    {sources.map(source => !!source.unattachedChildren?.length && <details key={source.application} open={source.unattachedChildren.some(child => priority(child) < 2)}>
      <summary className={`${disclosure} text-[13px] text-ink-secondary`}>{t("codexOverview.unattached", { count: source.unattachedChildren.length })}<Arrow /></summary>
      <ul className="space-y-2">{source.unattachedChildren.map((child, i) =>
        <SessionLine key={i} row={child} way={[child.project, multiple && channel(source)].filter(Boolean).join(" · ")} />)}</ul>
    </details>)}
  </section>;
}

export function CodexOverviewCard({ snapshot }: { snapshot: CodexOverview }) {
  const groups = overviewGroups(snapshot.sources);
  return <div className="w-full min-w-0 space-y-3">
    {Array.from(groups, ([id, sources]) => <ApplicationOverview key={id} id={id} sources={sources} partial={groups.size === 1 && snapshot.partial} />)}
    {groups.size > 1 && snapshot.partial && !snapshot.sources.some(incompleteSource) &&
      <p className="max-w-[560px] text-[13px] text-warning">{t("codexOverview.partial")}</p>}
  </div>;
}
