import { useId } from "react";
import { t } from "../lib/i18n";
import { lineDiff } from "../../shared/line-diff.ts";
import type { ChartSpec } from "../../shared/data-surface.ts";
import type { ChartProps, View } from "./validate.ts";

const number = new Intl.NumberFormat("zh-CN", {maximumFractionDigits: 6});
const palette = ["var(--blue)", "#0e998c", "#d58a29", "#9168cd", "#de6179", "#629841"];
const kinds = {bar:"intelligentUi.chart.bar", line:"intelligentUi.chart.line", pie:"intelligentUi.chart.pie", scatter:"intelligentUi.chart.scatter"} as const;

export function Chart({chart, slider}: {chart: ChartProps; slider?: Extract<View,{type:"Slider"}>["p"]}) {
  const {type, data, xKey, yKey, unit = ""} = chart;
  const spec = {type, x:xKey, y:yKey} satisfies ChartSpec;
  const rows = data.map(r => ({name:String(r[spec.x]), value:Number(r[spec.y])}));
  if (!rows.length) return <small>{t("intelligentUi.chart.empty")}</small>;
  const kind = t(kinds[type]);
  const unitLabel = slider?.unit?.split("/")[0] ?? "";
  const linked = slider && slider.min + slider.step * (rows.length-1) === slider.max &&
    rows.every((r,i) => r.name.replace(/\s/g, "") === (slider.min + slider.step * i) + unitLabel);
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
    <figcaption>{linked ? t("intelligentUi.chart.axes", {x: unitLabel, y: yKey}) : kind}{unit && " · " + unit}</figcaption>
    {slices ? <div className="pie">
      <div aria-hidden="true" style={{background:"conic-gradient(" + slices.join(",") + ")"}}/>
      <ul>{rows.map(({name,value},i) => <li key={i}>
        <i style={{background:palette[i % palette.length]}}/>{name}
        <b>{number.format(value)}{unit} · {number.format(Math.round(value / total * 1000) / 10)}%</b>
      </li>)}</ul>
    </div> : <div className="plot-scroll" tabIndex={0} role="group" aria-label={t("intelligentUi.chart.data")}>
      <div className="series" style={{minWidth: rows.length * (rows.some(r=>r.name.length>6) ? 116 : 57)}}>
        <svg aria-hidden="true" viewBox={`0 0 ${rows.length * 80} 124`} preserveAspectRatio="none">
          {[8,58,108].map(n=><line key={n} x1="0" x2="100%" y1={n} y2={n} stroke="var(--line)" strokeDasharray="4 4"/>)}
          <line x1="0" x2="100%" y1={y(0)} y2={y(0)} stroke="var(--border)"/>
          {type === "line" && <polyline fill="none" stroke="var(--blue)" strokeWidth={2.5} vectorEffect="non-scaling-stroke"
            points={values.map((v,i) => (i*80+40)+","+y(v)).join(" ")}/>}
        </svg>
        {rows.map(({name,value},i) => <div className="point" key={i} title={name+" · "+value+unit}
          aria-current={linked ? slider.value === slider.min + slider.step * i : undefined}>
          <div className="mark">
            {type === "bar" ? <i style={{top:Math.min(y(value),y(0)),height:Math.abs(y(0)-y(value))}}/> :
              <i className="dot" style={{top:y(value)-4}}/>}
            <b style={{top:y(value)+(value<0 ? 2 : -23)}}>{number.format(value)}</b>
          </div>
          <span>{name}</span>
        </div>)}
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
