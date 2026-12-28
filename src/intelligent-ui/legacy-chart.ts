import type { WidgetNode } from "../../shared/widget";
import type { ChartProps } from "./validate";

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);
const only = (value: object, keys: string[]) => Object.keys(value).every(key => keys.includes(key));

/** Keep form actions, complex series and custom layout in the original widget renderer. */
export function readOnlyChart(root: WidgetNode): {title?: string; caption?: string; chart: ChartProps} | undefined {
  if (root.type !== "Card" || !only(root, ["type", "id", "title", "caption", "children"]) ||
      !Array.isArray(root.children) || root.children.length !== 1) return;
  const node = root.children[0];
  if (!node || node.type !== "Chart" || !only(node, ["type", "id", "data", "series", "xAxis"]) ||
      !Array.isArray(node.series) || node.series.length !== 1 || !record(node.xAxis) || !only(node.xAxis, ["dataKey"])) return;
  const series: unknown = node.series[0];
  if (!record(series) || !only(series, ["type", "dataKey"])) return;
  const {type, dataKey:yKey} = series;
  const xKey = node.xAxis.dataKey;
  if ((type !== "bar" && type !== "line") || typeof xKey !== "string" || !xKey ||
      typeof yKey !== "string" || !yKey || xKey === yKey || !Array.isArray(node.data) ||
      node.data.length < 1 || node.data.length > 500) return;
  const data: ChartProps["data"] = [];
  for (const row of node.data) {
    if (!record(row) || !Object.hasOwn(row,xKey) || !Object.hasOwn(row,yKey)) return;
    const x = row[xKey], y = row[yKey];
    if ((typeof x !== "string" && typeof x !== "number") || typeof y !== "number" ||
        !Number.isFinite(y) || (typeof x === "number" && !Number.isFinite(x))) return;
    data.push({[xKey]:x, [yKey]:y});
  }
  return {title: typeof root.title === "string" ? root.title : undefined,
    caption: typeof root.caption === "string" ? root.caption : undefined, chart:{type, xKey, yKey, data}};
}
