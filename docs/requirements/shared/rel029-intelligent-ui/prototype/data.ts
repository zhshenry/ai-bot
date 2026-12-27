import { data } from "../../../../../tests/evals/intelligent-ui/cases.ts";
import type { UiProgram } from "../../../../../shared/intelligent-ui.ts";

export const orders = { ref: "orders_q3", revision: "synthetic-1" };
export const summary = data.orders_q3 as {
  summary: { region: string; product: string; sales: number; n: number }[];
};
export const serialized = JSON.stringify(summary);
const inputs = new Map(Object.entries(data).map(([ref, value]) => [ref, JSON.stringify(value)]));
export function dataset(ref: string) {
  assert(inputs.has(ref), "没有这个样例数据");
  return {ref, revision: orders.revision};
}
export function dataFor(binding: UiProgram["binding"], grant: UiProgram["binding"]) {
  if (!binding) return;
  authorize(binding, grant);
  return inputs.get(binding.ref);
}
export type Filter = { column: "region" | "product"; operator: "eq"; value: string };
export type Sort = { column: "sales" | "region" | "product" | "customer"; direction: "asc" | "desc" };
export type Query = { datasetRef: string; filters: Filter[]; pageSize: number; sort?: Sort };

export function assert(condition: unknown, message = "组件参数不符合约定"): asserts condition {
  if (!condition) throw new Error(message);
}

export function authorize(binding: UiProgram["binding"], grant?: UiProgram["binding"]) {
  assert(binding && inputs.has(binding.ref) && binding.revision === orders.revision &&
    grant?.ref === binding.ref && grant.revision === binding.revision, "数据授权或版本已失效");
}

export function validateQuery(q: Query) {
  assert(q.datasetRef === orders.ref && Number.isInteger(q.pageSize) && q.pageSize > 0 && q.pageSize <= 50);
  assert(Array.isArray(q.filters) && q.filters.length <= 2 && q.filters.every(f => f &&
    (f.column === "region" || f.column === "product") && f.operator === "eq" && typeof f.value === "string" &&
    Object.keys(f).every(k => ["column", "operator", "value"].includes(k))), "不支持该筛选条件");
  assert(q.sort === undefined || (q.sort && ["asc", "desc"].includes(q.sort.direction) &&
    ["sales", "region", "product", "customer"].includes(q.sort.column)), "不支持该排序");
}

function syntheticDetails() {
  let id = 0;
  return summary.summary.flatMap(({region, product, sales, n}) => Array.from({length: n}, (_, i) => {
    const base = Math.floor(sales / n);
    const offset = Math.floor(i / 2) % 17;
    return { id: ++id, region, product, customer: "C" + String((id * 83) % 3000 + 1).padStart(4, "0"),
      sales: base + (i < sales % n ? 1 : 0) + (i % 2 ? offset : -offset) };
  }));
}

let details: ReturnType<typeof syntheticDetails> | undefined;

export function pageOf(q: Query, page: number, grant: UiProgram["binding"]) {
  authorize(orders, grant);
  validateQuery(q);
  assert(Number.isSafeInteger(page) && page >= 0);
  details ??= syntheticDetails();
  const rows = details.filter(row => q.filters.every(f => row[f.column] === f.value));
  if (q.sort) {
    const {column, direction} = q.sort;
    rows.sort((a, b) => a[column] === b[column] ? a.id - b.id :
      (a[column] < b[column] ? -1 : 1) * (direction === "asc" ? 1 : -1));
  }
  return { total: rows.length, rows: rows.slice(page * q.pageSize, (page + 1) * q.pageSize) };
}
