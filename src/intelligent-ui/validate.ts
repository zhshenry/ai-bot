import { assert, authorize, validateQuery, type Grant, type Query, type Aggregate } from "./data.ts";
import type { ChartSpec } from "../../shared/data-surface.ts";
import type { UiProgram } from "../../shared/intelligent-ui.ts";

export type Value = string | number;
export type Action = {path: string; value: Value};
type Choice = {value: string; options: {label: string; value: string}[]};
export type ChartProps = {type: Extract<ChartSpec["type"], "bar" | "line" | "pie" | "scatter">;
  xKey: string; yKey: string; unit?: string; data: Record<string, Value>[]};
type Props = {
  Box: {gap?: number};
  Row: {gap?: number};
  Text: {variant?: "body" | "heading" | "muted"};
  Metric: {label: string; unit?: string; decimals?: number} & ({value: Value} | Aggregate);
  Select: Choice & {label: string};
  Tabs: Choice & {label?: string};
  Button: {label?: never};
  Chart: ChartProps;
  Diff: {before: string; after: string};
  RangeBar: {label?: string; start: number; end: number};
  Slider: {label: string; value: number; min: number; max: number; step: number; unit?: string};
  Progress: {label?: string; value: number};
  Table: Query & {decimals?: Record<string, number>};
};
export type View = {[K in keyof Props]: {
  type: K; p: Props[K]; children: (View | string)[]; path: string; slot?: number; bound: boolean;
}}[keyof Props];
export type Control = Extract<View, {type: "Slider" | "Select" | "Tabs" | "Button"}>;
export type Frame = {state: Value[]; tree: View; controls: Map<string, Control>};
const attrs: Record<keyof Props, string[]> = {
  Box: ["gap"], Row: ["gap"], Text: ["variant"], Metric: ["label", "value", "unit", "datasetRef", "filters", "aggregate", "decimals"],
  Slider: ["label", "min", "max", "step", "value", "unit"], Select: ["label", "value", "options"],
  Progress: ["label", "value"], Table: ["datasetRef", "filters", "sort", "pageSize", "decimals"],
  Button: [], Tabs: ["label", "value", "options"], Chart: ["type", "data", "xKey", "yKey", "unit"],
  Diff: ["before", "after"], RangeBar: ["label", "start", "end"],
};
const text = (v: unknown) => typeof v === "string" && v.length <= 512;
const value = (v: unknown) => text(v) || Number.isFinite(v);
const precision = (v: number) => Number.isInteger(v) && v >= 0 && v <= 6;

export function validateState(state: Value[], program: UiProgram, previous?: Value[]) {
  assert(Array.isArray(state) && state.length === program.slots && state.every((v, i) =>
    value(v) && (!previous || typeof v === typeof previous[i])), "状态槽或值类型不一致");
  return state;
}

export function accepts(node: Control, v: Value) {
  if (node.type === "Button") return v === "click";
  if (node.type === "Select" || node.type === "Tabs") return node.p.options.some(o => o.value === v);
  const {min, max, step} = node.p;
  if (typeof v !== "number" || v < min || v > max) return false;
  const n = (v - min) / step;
  return Math.abs(n - Math.round(n)) < 1e-7;
}

export function frame(output: {tree: View; state: Value[]}, program: UiProgram,
  grant?: Grant, expected?: Value[]): Frame {
  assert(program.version === 1, "版本不兼容");
  if (program.binding) authorize(program.binding, grant);
  const state = validateState(output.state, program, expected);
  assert(!expected || state.every((v, i) => v === expected[i]), "渲染不能修改状态");
  const paths = new Set<string>();
  const controls = new Map<string, Control>();
  let hasResult = false;
  let queries = 0;
  let columns: string[] | undefined;
  function check(node: View | string, depth: number) {
    if (typeof node === "string") return;
    assert(node && typeof node.type === "string" && Object.hasOwn(attrs, node.type) && typeof node.path === "string" &&
      !paths.has(node.path) && paths.size < 256 && depth < 16 && Array.isArray(node.children), "节点或标识无效");
    paths.add(node.path);
    if (node.type === "Metric" || node.type === "Progress") hasResult = true;
    assert(node.p && Object.keys(node.p).every(k => attrs[node.type].includes(k)), "存在不支持的组件属性");
    if ("label" in node.p) assert(text(node.p.label));
    if ("unit" in node.p) assert(text(node.p.unit));
    if (node.type === "Button") {
      assert(node.bound === true && node.slot === undefined && node.children.every(text) &&
        node.children.join("").trim().length > 0 && node.children.join("").length <= 80, "按钮需要文字和本地操作");
      controls.set(node.path, node);
    } else if (node.type === "Select" || node.type === "Slider" || node.type === "Tabs") {
      assert(node.bound === true && (node.type === "Tabs" || text(node.p.label)));
      if (node.type === "Slider") {
        const {min, max, step, value} = node.p;
        assert([min, max, step, value].every(Number.isFinite) && max > min && step > 0 && (max - min) / step <= 100000);
      } else {
        assert(Array.isArray(node.p.options) && node.p.options.length <= 100 &&
          node.p.options.every(o => o && text(o.value) && text(o.label)) &&
          new Set(node.p.options.map(o => o.value)).size === node.p.options.length);
      }
      assert(accepts(node, node.p.value), "控件值不在允许范围内");
      if (node.slot !== undefined) assert(Number.isInteger(node.slot) && state[node.slot] === node.p.value,
        "控件与状态绑定不一致");
      controls.set(node.path, node);
    } else assert(!node.bound && node.slot === undefined);
    switch (node.type) {
      case "Text": assert(["heading", "body", "muted", undefined].includes(node.p.variant)); break;
      case "Box": case "Row":
        assert(node.p.gap === undefined || (Number.isFinite(node.p.gap) && node.p.gap >= 0 && node.p.gap <= 64));
        break;
      case "Metric":
        assert(text(node.p.label) && (node.p.decimals === undefined || precision(node.p.decimals)));
        if ("value" in node.p) {
          assert(value(node.p.value) && !("aggregate" in node.p || "datasetRef" in node.p || "filters" in node.p));
        } else {
          assert(++queries <= 6 && "aggregate" in node.p && program.binding?.ref === "result");
          validateQuery(node.p);
        }
        break;
      case "Progress": assert(Number.isFinite(node.p.value) && node.p.value >= 0 && node.p.value <= 1); break;
      case "Table": {
        assert(++queries <= 6 && program.binding?.ref === "result" && grant);
        validateQuery(node.p);
        const {decimals} = node.p;
        if (decimals !== undefined) {
          const allowed = columns ??= JSON.parse(grant.json).columns;
          assert(Array.isArray(allowed) && decimals && typeof decimals === "object" && !Array.isArray(decimals) &&
            Object.entries(decimals).every(([name, digits]) => allowed.includes(name) && precision(digits)));
        }
        break;
      }
      case "Chart": {
        const {type, data, xKey, yKey} = node.p;
        assert(["bar", "line", "pie", "scatter"].includes(type) && text(xKey) && text(yKey) && xKey !== yKey);
        assert(Array.isArray(data) && data.length <= 500 && data.every(row =>
          row && Object.hasOwn(row, xKey) && Object.hasOwn(row, yKey) && value(row[xKey]) &&
          Number.isFinite(row[yKey]) && Math.abs(Number(row[yKey])) <= Number.MAX_SAFE_INTEGER &&
          (type !== "scatter" || (Number.isSafeInteger(Math.trunc(Number(row[xKey]))) && Number.isFinite(row[xKey]))) &&
          (type !== "pie" || Number(row[yKey]) >= 0)), "图表数据无效");
        break;
      }
      case "Diff":
        assert([node.p.before, node.p.after].every(v => typeof v === "string" && v.length <= 16000 &&
          v.split("\n").length <= 400), "对比内容过长或格式不正确");
        break;
      case "RangeBar":
        assert([node.p.start, node.p.end].every(n => Number.isSafeInteger(n) && Math.abs(n) <= 8640000000000000) &&
          node.p.end >= node.p.start, "时间区间无效");
        break;
    }
    assert(["Box", "Row", "Text", "Button"].includes(node.type) || !node.children.length);
    node.children.forEach(child => check(child, depth + 1));
  }
  assert(output.tree && typeof output.tree === "object");
  check(output.tree, 0);
  assert(!program.omittedChart || (controls.size && hasResult), "缺少图表后无法完成试算");
  return {state, tree: output.tree, controls};
}
