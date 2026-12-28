import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, RotateCcw, TrendingUp, ChartColumn, FileDiff, Maximize2, Minimize2 } from "lucide-react";
import { useModalDialog } from "../hooks/use-modal-dialog";
import { Select } from "../components/Select.tsx";
import { t } from "../lib/i18n";
import { useActiveLocale } from "../lib/use-active-locale";
import type { UiProgram } from "../../shared/intelligent-ui.ts";
import type { Grant, Aggregate } from "./data.ts";
import type { UiDataCell, UiDataPage, UiDataQuery } from "../../shared/intelligent-ui-data.ts";
import { api } from "../state/api";
import { ContinueDraft } from "./ContinueDraft";
import { session } from "./session.ts";
import { Chart, Diff, RangeBar, Tabs, timeline } from "./visuals.tsx";
import type { Control, Frame, Value, View } from "./validate.ts";

const format = new Intl.NumberFormat("zh-CN", {maximumFractionDigits: 6});
const fixed = Array.from({length: 7}, (_, digits) =>
  new Intl.NumberFormat("zh-CN", {minimumFractionDigits: digits, maximumFractionDigits: digits}));

function display(value: UiDataCell | undefined, decimals?: number) {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "—";
    return (decimals === undefined ? format : fixed[decimals]).format(value);
  }
  if (decimals !== undefined && typeof value === "string" && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) &&
      Number.isFinite(Number(value))) return fixed[decimals].format(value as `${number}`);
  return String(value ?? "—");
}

function useResult(grant: Grant, query: UiDataQuery) {
  const body = JSON.stringify(query);
  const [result, update] = useState<{body: string; page?: UiDataPage}>();
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    api<UiDataPage>(grant.url, {method:"POST", body, signal, timeoutMs: 8000})
      .then(page => { if (!signal.aborted) update({body, page}); })
      .catch(() => { if (!signal.aborted) update({body}); });
    return () => controller.abort();
  }, [grant,body]);
  return result?.body === body ? result.page ?? null : undefined;
}

function Computed({query, grant}: {query: Aggregate & {decimals?: number}; grant: Grant}) {
  const page = useResult(grant, {filters: query.filters, aggregate: query.aggregate, offset: 0, limit: 1});
  if (page === undefined) return <>…</>;
  return <>{display(page?.value, query.decimals)}</>;
}

function Table({query, grant}: {query: Extract<View,{type:"Table"}>["p"]; grant: Grant}) {
  const [sort, setSort] = useState(query.sort);
  const [page, setPage] = useState(0);
  const result = useResult(grant, {filters: query.filters, sort, offset: page * query.pageSize, limit: query.pageSize});
  if (!result) return <small role="status">{result === null ? t("intelligentUi.readFailed") : t("data.loading")}</small>;
  const {total, rows, columns} = result;
  const pages = Math.max(1, Math.ceil(total / query.pageSize));
  return <section className="details">
    <div className="between"><strong>{t("intelligentUi.details")}</strong><small>{t("intelligentUi.total", {count: format.format(total)})}</small></div>
    <div className="table-scroll"><table aria-label={t("intelligentUi.details")}>
      <thead><tr>{columns.map(key => {
        const direction = sort?.column === key ? sort.direction : undefined;
        const Icon = direction === "desc" ? ArrowDown : direction === "asc" ? ArrowUp : ArrowUpDown;
        return <th key={key} aria-sort={direction === "asc" ? "ascending" : direction ? "descending" : "none"}>
          <button type="button" onClick={() => {
            setSort({column: key, direction: direction === "desc" ? "asc" : "desc"});
            setPage(0);
          }}>{key} <Icon size={13}/></button>
        </th>;
      })}</tr></thead>
      <tbody>{rows.map((row,i) => <tr key={i}>
        {columns.map(column => <td key={column}>{query.decimals && Object.hasOwn(query.decimals, column)
          ? display(row[column], query.decimals[column]) : String(row[column] ?? "—")}</td>)}
      </tr>)}</tbody>
    </table></div>
    {!rows.length && <p>{t("intelligentUi.noMatches")}</p>}
    <div className="pagination"><button aria-label={t("intelligentUi.previous")} disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft/></button>
      <span>{page + 1} / {pages}</span>
      <button aria-label={t("intelligentUi.next")} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}><ChevronRight/></button>
    </div>
  </section>;
}

type Events = {
  axis: ReturnType<typeof timeline>;
  slider?: Extract<Control,{type:"Slider"}>;
  grant: Grant | undefined;
  draft?: {path: string; value: Value};
  change: (node: Control, value: Value) => void;
};

function Element({node, events}: {node: View; events: Events}) {
  const children = node.children.map(item => typeof item === "string" ? item :
    <Element key={item.path} node={item} events={events}/>);
  const draft = events.draft?.path === node.path ? events.draft.value : undefined;
  switch (node.type) {
    case "Box": case "Row": return <div className={node.type} style={{gap:node.p.gap}}>{children}</div>;
    case "Text": return <div className={node.p.variant ?? "body"}>{children}</div>;
    case "Chart": {
      const slider = events.slider;
      return <Chart chart={node.p} slider={slider?.p} onSelect={slider ? value => events.change(slider, value) : undefined}/>;
    }
    case "RangeBar": return <RangeBar {...node.p} {...events.axis}/>;
    case "Diff": return <Diff {...node.p}/>;
    case "Button": return <button className="local-action" type="button" onClick={() => events.change(node,"click")}>{children}</button>;
    case "Tabs": return <Tabs {...node.p} value={String(draft ?? node.p.value)} onChange={v => events.change(node,v)}/>;
    case "Metric": return <div className="metric">
      <span>{node.p.label}</span><b key={"value" in node.p ? node.p.value : "computed"}>{!("value" in node.p) ? <Computed grant={events.grant!} query={node.p}/> :
        display(node.p.value, node.p.decimals)}
        {node.p.unit && <em>{node.p.unit}</em>}</b></div>;
    case "Progress": {
      const pct = Math.round(node.p.value * 100) + "%";
      return <div className="progress"><span>{node.p.label}</span>
        <progress aria-label={node.p.label || t("widget.progress")} max={1} value={node.p.value}/><b>{pct}</b></div>;
    }
    case "Select": {
      const value = draft ?? node.p.value;
      const {label, options} = node.p;
      return <label className="select">{label}
        <Select popup="menu" size="lg" aria-label={label} value={value}
          data-selected-label={options.find(o => o.value === value)?.label}
          onChange={e => events.change(node, e.target.value)}>
          {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
      </label>;
    }
    case "Slider": {
      const {min, max, step, label, unit} = node.p;
      const v = Number(draft ?? node.p.value);
      const fill = ((v - min) * 100 / (max - min)) + "%";
      return <label className="slider">
        <span className="between">{label}<strong>{format.format(v)}{unit}</strong></span>
        <input aria-label={label} type="range" min={min} max={max} step={step} value={v}
          style={{background: `linear-gradient(to right, var(--blue) ${fill},var(--track) ${fill})`}}
          onChange={e => events.change(node, e.target.valueAsNumber)}/>
        <span className="between ticks"><span>{min}{unit}</span><span>{format.format((min + max) / 2)}{unit}</span><span>{max}{unit}</span></span>
      </label>;
    }
    case "Table": return <Table key={JSON.stringify(node.p)} query={node.p} grant={events.grant!}/>;
  }
}

export function Placeholder({title}: {title: string}) {
  return <div className="card placeholder" role="status"><strong>{title}</strong><div/><div/></div>;
}

type CardProps = {
  program: UiProgram;
  threadId?: string;
  grant: Grant | undefined;
  title: string;
  onFrame?: (result?: Frame) => void;
  initial?: Value[];
};

function Body({program, grant, title, onFrame, initial, threadId, onDraft}: CardProps & {onDraft: () => void}) {
  const [view, setView] = useState<Frame>();
  const [draft, setDraft] = useState<Events["draft"]>();
  const [issue, setIssue] = useState("");
  const runner = useRef<ReturnType<typeof session> | null>(null);
  useEffect(() => {
    const active = session(program, grant, result => {
      onFrame?.(result);
      setView(result);
      setDraft(undefined);
      setIssue("");
    }, message => {onFrame?.(); setDraft(undefined); setIssue(message);}, undefined, initial);
    runner.current = active;
    void active.render();
    return active.close;
  }, [program, grant, onFrame, initial]);
  const axis = useMemo(() => view && timeline(view.tree), [view]);
  const control = view?.controls.size === 1 ? view.controls.values().next().value : undefined;
  return <>
    {issue && <div className="notice" role="status">{issue}<button onClick={() => void runner.current?.render()}>{t("chat.retry")}</button></div>}
    {view && axis ? <div className="surface" aria-busy={!!draft}>
      <Element node={view.tree} events={{grant, draft, axis, slider:control?.type==="Slider" ? control : undefined, change(node, value) {
        setDraft({path: node.path, value});
        runner.current?.change(node, value);
      }}}/>
      {program.omittedChart && <small className="omitted">{t("intelligentUi.chartOmitted")}</small>}
      {threadId && !draft && !issue && <ContinueDraft threadId={threadId} view={view} onAdded={onDraft}/>}
    </div> : !issue && <Placeholder title={title}/>}
  </>;
}

function Expanded({stage, close}: {stage: RefObject<HTMLDivElement | null>; close: () => void}) {
  useLayoutEffect(() => {
    const target = stage.current!;
    target.showPopover?.();
    return () => { if (target.hidePopover && target.matches(":popover-open")) target.hidePopover(); };
  }, [stage]);
  useModalDialog(stage, close);
  return null;
}

export const Card = memo(function Card({program, grant, title, onFrame, initial, threadId}: CardProps) {
  useActiveLocale();
  const [reset, setReset] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const [height, expand] = useState<number>();
  const expanded = height !== undefined;
  const label = t(expanded ? "chat.preview.exitFullScreen" : "chat.preview.fullScreen");
  function close() {
    expand(undefined);
    toggle.current?.focus({preventScroll:true});
  }
  const ref = program.binding?.ref;
  const Icon = !ref ? TrendingUp : ref === "result" ? ChartColumn : FileDiff;
  return <div style={{height}}>
    <div ref={stage} className="card-stage" popover={expanded ? "manual" : undefined}
      role={expanded ? "dialog" : undefined} aria-modal={expanded || undefined} aria-label={expanded ? title : undefined}
      tabIndex={expanded ? -1 : undefined} onClick={event => { if (expanded && event.target === event.currentTarget) close(); }}>
      {expanded && <Expanded stage={stage} close={close}/>}
      <article className="card" aria-label={title}>
        <div className="between card-heading"><h2><Icon/>{title}</h2>
          <div className="card-actions">
            <button type="button" className="reset" onClick={() => setReset(x => x + 1)}><RotateCcw/>{t("intelligentUi.reset")}</button>
            <button type="button" ref={toggle} aria-label={label} title={label} onClick={() => expanded ? close() : expand(stage.current!.offsetHeight)}>
              {expanded ? <Minimize2/> : <Maximize2/>}
            </button>
          </div>
        </div>
        <Body key={reset} threadId={threadId} title={title} program={program} grant={grant} onFrame={onFrame}
          initial={reset ? undefined : initial} onDraft={() => expand(undefined)}/>
      </article>
    </div>
  </div>;
});
