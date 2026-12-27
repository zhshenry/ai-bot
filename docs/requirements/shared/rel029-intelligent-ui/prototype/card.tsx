import { memo, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, RotateCcw, TrendingUp, ChartColumn, Globe, FileDiff } from "lucide-react";
import { Select } from "../../../../../src/components/Select.tsx";
import type { UiProgram } from "../../../../../shared/intelligent-ui.ts";
import { pageOf, type Query, type Sort } from "./data.ts";
import { session } from "./session.ts";
import { Chart, Diff, RangeBar, Tabs, timeline } from "./visuals.tsx";
import type { Control, Frame, Value, View } from "./validate.ts";

const format = new Intl.NumberFormat("zh-CN", {maximumFractionDigits: 6});
const columns = {region: "地区", product: "产品", customer: "模拟客户", sales: "金额（元）"} as const;

function Table({query, grant}: {query: Query; grant: UiProgram["binding"]}) {
  const [sort, setSort] = useState(query.sort);
  const [page, setPage] = useState(0);
  const {total, rows} = useMemo(() => pageOf({...query, sort}, page, grant), [page, sort, query, grant]);
  const pages = Math.max(1, Math.ceil(total / query.pageSize));
  return <section className="details">
    <div className="between"><strong>订单明细</strong><small>合成数据 · 共 {format.format(total)} 单</small></div>
    <div className="table-scroll"><table aria-label="订单明细">
      <thead><tr><th>订单号</th>{(Object.keys(columns) as Sort["column"][]).map(key => {
        const direction = sort?.column === key ? sort.direction : undefined;
        const Icon = direction === "desc" ? ArrowDown : direction === "asc" ? ArrowUp : ArrowUpDown;
        return <th key={key} aria-sort={direction === "asc" ? "ascending" : direction ? "descending" : "none"}>
          <button onClick={() => {
            setSort({column: key, direction: direction === "desc" ? "asc" : "desc"});
            setPage(0);
          }}>{columns[key]} <Icon size={13}/></button>
        </th>;
      })}</tr></thead>
      <tbody>{rows.map(r => <tr key={r.id}>
        <td>#{String(r.id).padStart(4,"0")}</td><td>{r.region}</td><td>{r.product}</td><td>{r.customer}</td><td>{r.sales.toFixed(2)}</td>
      </tr>)}</tbody>
    </table></div>
    {!rows.length && <p>没有符合条件的订单</p>}
    <div className="pagination"><button aria-label="上一页" disabled={!page} onClick={() => setPage(page - 1)}><ChevronLeft/></button>
      <span>{page + 1} / {pages}</span>
      <button aria-label="下一页" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}><ChevronRight/></button>
    </div>
  </section>;
}

type Events = {
  axis: ReturnType<typeof timeline>;
  slider?: Extract<View,{type:"Slider"}>["p"];
  grant: UiProgram["binding"];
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
    case "Chart": return <Chart chart={node.p} slider={events.slider}/>;
    case "RangeBar": return <RangeBar {...node.p} {...events.axis}/>;
    case "Diff": return <Diff {...node.p}/>;
    case "Button": return <button className="local-action" type="button" onClick={() => events.change(node,"click")}>{children}</button>;
    case "Tabs": return <Tabs {...node.p} value={String(draft ?? node.p.value)} onChange={v => events.change(node,v)}/>;
    case "Metric": return <div className="metric">
      <span>{node.p.label}</span><b>{typeof node.p.value === "number" ? format.format(node.p.value) : node.p.value}
        {node.p.unit && <em>{node.p.unit}</em>}</b></div>;
    case "Progress": {
      const pct = Math.round(node.p.value * 100) + "%";
      return <div className="progress"><span>{node.p.label}</span>
        <progress aria-label={node.p.label || "进度"} max={1} value={node.p.value}/><b>{pct}</b></div>;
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
    case "Table": return <Table key={JSON.stringify(node.p)} query={node.p} grant={events.grant}/>;
  }
}

export function Placeholder({title}: {title: string}) {
  return <div className="card placeholder" role="status"><strong>{title}</strong><div/><div/></div>;
}

type CardProps = {
  program: UiProgram;
  grant: UiProgram["binding"];
  title: string;
  onFrame?: (result?: Frame) => void;
  initial?: Value[];
};

function Body({program, grant, title, onFrame, initial}: CardProps) {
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
    {issue && <div className="notice" role="status">{issue}<button onClick={() => void runner.current?.render()}>重试</button></div>}
    {view && axis ? <div className="surface" aria-busy={!!draft}>
      <Element node={view.tree} events={{grant, draft, axis, slider:control?.type==="Slider" ? control.p : undefined, change(node, value) {
        setDraft({path: node.path, value});
        runner.current?.change(node, value);
      }}}/>
      {program.omittedChart && <small className="omitted">当前版本未显示图表</small>}
    </div> : !issue && <Placeholder title={title}/>}
  </>;
}

export const Card = memo(function Card({program, grant, title, onFrame, initial}: CardProps) {
  const [reset, setReset] = useState(0);
  const ref = program.binding?.ref;
  const Icon = !ref ? TrendingUp : ref === "orders_q3" ? ChartColumn : ref === "offices" ? Globe : FileDiff;
  return <article className="card" aria-label={title}>
    <div className="between card-heading"><h2><Icon/>{title}</h2>
      <button className="reset" onClick={() => setReset(x => x + 1)}><RotateCcw/>重置</button></div>
    <Body key={reset} title={title} program={program} grant={grant} onFrame={onFrame} initial={reset ? undefined : initial}/>
  </article>;
});
