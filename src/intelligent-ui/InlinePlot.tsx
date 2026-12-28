import { Chart } from "./visuals";
import type { ChartProps } from "./validate";
import "./card.css";

export default function InlinePlot({title, caption, chart}: {title?: string; caption?: string; chart: ChartProps}) {
  return <div className="intelligent-reply w-full max-w-[600px]">
    <article className="card" aria-label={title || chart.yKey}>
      {title && <h2 dir="auto">{title}</h2>}
      {caption && <p className="muted" dir="auto">{caption}</p>}
      <Chart chart={chart}/>
    </article>
  </div>;
}
