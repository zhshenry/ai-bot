import { useId, useLayoutEffect, useRef, useState } from "react";
import { t } from "../lib/i18n";
import { lineDiff } from "../../shared/line-diff.ts";
import type { ChartSpec } from "../../shared/data-surface.ts";
import type { ChartProps, View } from "./validate.ts";
import "./plot.css";

const number = new Intl.NumberFormat("zh-CN", {maximumFractionDigits: 6});
const palette = ["var(--blue)", "#0e998c", "#d58a29", "#9168cd", "#de6179", "#629841"];
const kinds = {bar:"intelligentUi.chart.bar", line:"intelligentUi.chart.line", pie:"intelligentUi.chart.pie", scatter:"intelligentUi.chart.scatter"} as const;

type Slider = Extract<View,{type:"Slider"}>["p"];

function sliderAxis(rows: {name:string}[], slider: Slider) {
  const { min, max, step } = slider;
  const full = slider.unit?.trim() ?? "";
  const unit = rows[0].name.trim().endsWith(full) ? full : full.split("/")[0].trim() || full;
  const axis = rows.map(({name}) => {
    const label = name.trim();
    if (!label.endsWith(unit)) return NaN;
    const raw = label.slice(0, label.length-unit.length).trim();
    return /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(raw) ? Number(raw) : NaN;
  });
  if (axis[0] !== min || axis.at(-1) !== max || !axis.every((v,i) => Math.abs((v-min)/step-i) < 1e-7)) return;
  return {axis, unit};
}

export function Chart({chart, slider, onSelect}: {chart: ChartProps; slider?: Slider; onSelect?: (value:number)=>void}) {
  const {type, data, xKey, yKey, unit = ""} = chart;
  const [hover, setHover] = useState<number>();
  const [focus, setFocus] = useState<number>();
  const spec = {type, x:xKey, y:yKey} satisfies ChartSpec;
  const rows = data.map(r => ({name:String(r[spec.x]), value:Number(r[spec.y])}));
  const kind = t(kinds[type]);
  const linked = rows.length && slider && (type === "bar" || type === "line") ? sliderAxis(rows, slider) : undefined;
  const axis = linked?.axis;
  const selected = axis && slider ? Math.round((slider.value - slider.min) / slider.step) : undefined;
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const viewport = scroll.current;
    if (!viewport || selected === undefined) return;
    const reveal = () => {
      const target = viewport.querySelector<HTMLElement>('.point[aria-current="true"]');
      if (!target) return;
      const point = target.getBoundingClientRect(), clip = viewport.getBoundingClientRect();
      if (point.right > clip.right) viewport.scrollLeft += Math.ceil(point.right - clip.right);
      else if (point.left < clip.left) viewport.scrollLeft -= Math.ceil(clip.left - point.left);
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(viewport);
    return () => observer.disconnect();
  }, [selected, rows.length]);
  if (!rows.length) return <small>{t("intelligentUi.chart.empty")}</small>;
  const cursor = focus !== undefined && rows[focus] ? focus : selected;
  const active = hover !== undefined && rows[hover] ? hover : cursor;
  const label = (i:number) => rows[i].name + " · " + number.format(rows[i].value) + unit;
  const values = rows.map(r => r.value);
  const high = Math.max(0,...values), low = Math.min(0,...values);
  const y = (value: number) => 108 - (value - low) * 100 / (high - low || 1);
  if (type === "scatter") {
    const xs = data.map(row => Number(row[xKey]));
    const left = Math.min(...xs), right = Math.max(...xs);
    return <figure className="plot" aria-label={kind}>
      <figcaption>{xKey} × {yKey} {unit}</figcaption>
      <svg viewBox="0 0 380 146" style={{width:"100%", height:"auto", maxHeight:260}} role="img"
        aria-label={rows.map(r => r.name + ", " + r.value).join(" / ")}>
        <path d="M44 8V114H370" stroke="var(--border)" fill="none"/>
        <g fill="currentColor" textAnchor="end" fontSize="11">
          <text x={39} y={12}>{high}</text><text x={39} y={112}>{low}</text>
          <text x={48} y={134} textAnchor="start">{left}</text><text x={364} y={134}>{right}</text>
        </g>
        {values.map((v,i) => <circle key={i} fill="var(--blue)" opacity=".75" r={3} cy={y(v)}
          cx={left === right ? 205 : 48 + (xs[i]-left)*316/(right-left)}/>)}
      </svg>
    </figure>;
  }
  const total = values.reduce((a,b) => a+b,0);
  const pie = type === "pie";
  if (pie && !total) return <small>{t("intelligentUi.chart.zero")}</small>;
  let sum = 0;
  const slices = pie && rows.map(({value}, i) => {
    const start = sum / total * 100;
    sum += value;
    return palette[i % palette.length] + " " + start + "% " + sum / total * 100 + "%";
  });
  return <figure className="plot" aria-label={kind}>
    <figcaption>
      <span>{linked ? t("intelligentUi.chart.axes", {x: linked.unit || xKey, y: yKey}) : kind}{unit && " · " + unit}</span>
      {!pie && active !== undefined && rows[active] && <strong className="plot-value">{label(active)}</strong>}
    </figcaption>
    {slices ? <div className="pie">
      <div aria-hidden="true" style={{background:"conic-gradient(" + slices.join(",") + ")"}}/>
      <ul>{rows.map(({name,value},i) => <li key={i}>
        <i style={{background:palette[i % palette.length]}}/>{name}
        <b>{number.format(value)}{unit} · {number.format(Math.round(value / total * 1000) / 10)}%</b>
      </li>)}</ul>
    </div> : <div className="plot-scroll" ref={scroll} role="group" aria-label={t("intelligentUi.chart.data")}>
      <div className="series" style={{minWidth: rows.length * (rows.some(r=>r.name.length>6) ? 116 : 57)}}>
        <svg aria-hidden="true" viewBox={`0 0 ${rows.length * 80} 124`} preserveAspectRatio="none">
          {[8,58,108].map(n=><line key={n} x1="0" x2="100%" y1={n} y2={n} stroke="var(--line)" strokeDasharray="4 4"/>)}
          <line x1="0" x2="100%" y1={y(0)} y2={y(0)} stroke="var(--border)"/>
          {type === "line" && <polyline fill="none" stroke="var(--blue)" strokeWidth={2.5} vectorEffect="non-scaling-stroke"
            points={values.map((v,i) => (i*80+40)+","+y(v)).join(" ")}/>}
        </svg>
        {rows.map(({name,value},i) => {
          const Point = axis && onSelect ? "button" : "div";
          return <Point className="point" key={i}
            {...(axis && onSelect ? {type:"button" as const, onClick:() => onSelect(axis[i])} : {role:"group"})}
            aria-label={label(i)} aria-current={axis ? selected === i : undefined}
            tabIndex={(cursor ?? 0) === i ? 0 : -1}
            onFocus={() => setFocus(i)} onBlur={() => setFocus(undefined)}
            onPointerEnter={e => {if (e.pointerType !== "touch") setHover(i);}}
            onPointerLeave={() => setHover(undefined)}
            onKeyDown={event => {
              const index = {ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:rows.length-1}[event.key];
              if (typeof index !== "number") return;
              event.preventDefault();
              setHover(undefined);
              event.currentTarget.parentElement?.querySelectorAll<HTMLElement>(".point")[index]?.focus();
            }}>
            <span className="mark">
              {type === "bar" ? <i style={{top:Math.min(y(value),y(0)),height:Math.abs(y(0)-y(value))}}/> :
                <i className="dot" style={{top:y(value)-4}}/>}
              <b style={{top:y(value)+(value<0 ? 2 : -23)}}>{number.format(value)}</b>
            </span>
            <span>{name}</span>
          </Point>;
        })}
      </div>
    </div>}
  </figure>;
}

export function Diff({before, after}: {before: string; after: string}) {
  const lines = lineDiff(before, after);
  if (!lines.length) return <p>{t("intelligentUi.diff.same")}</p>;
  return <div className="changes" role="group" aria-label={t("intelligentUi.diff.lines")}>
    {lines.map((line,i) => {
      const op = line[0], value = line.slice(1);
      const Tag = op === "-" ? "del" : op === "+" ? "ins" : "span";
      return <Tag key={i}><b aria-label={op === "-" ? t("intelligentUi.diff.removed") : op === "+" ? t("intelligentUi.diff.added") : undefined}>{op}</b>{value}</Tag>;
    })}
  </div>;
}

export function Tabs({options,value,label,onChange}: Extract<View,{type:"Tabs"}>["p"] & {onChange:(value:string)=>void}) {
  const name = useId();
  return <div className="choices" role="radiogroup" aria-label={label || t("intelligentUi.switchView")}>
    {options.map(o => <label key={o.value}>
      <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)}/>
      {o.label}
    </label>)}
  </div>;
}

export function timeline(tree: View) {
  let min = Infinity, max = -Infinity;
  function visit(node: View | string) {
    if (typeof node === "string") return;
    if (node.type === "RangeBar") {
      min = Math.min(min, node.p.start);
      max = Math.max(max, node.p.end);
    }
    node.children.forEach(visit);
  }
  visit(tree);
  return {min, max};
}

export function RangeBar({label,start,end,min,max}: Extract<View,{type:"RangeBar"}>["p"] & ReturnType<typeof timeline>) {
  const scale = 100 / (max-min || 1);
  const a = new Date(start).toISOString(), b = new Date(end).toISOString();
  const format = (s:string) => (a.slice(0,10) === b.slice(0,10) && Math.floor(min/86400000)===Math.floor(max/86400000)
    ? "" : s.slice(5,10)+" ") + s.slice(11,16);
  return <div className="interval">
    <div className="between"><strong>{label}</strong><small>{format(a)} – {format(b)} UTC</small></div>
    <div><i style={{left:(start-min)*scale+"%",width:(end-start)*scale+"%"}}/></div>
  </div>;
}
