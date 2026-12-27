import type { UiProgram } from "../../shared/intelligent-ui.ts";
import { validateUiDataQuery, type UiDataQuery } from "../../shared/intelligent-ui-data.ts";

export type Grant = NonNullable<UiProgram["binding"]> & {json: string; url: string};
export type Query = Pick<UiDataQuery, "filters" | "sort"> & {datasetRef: string; pageSize: number};
export type Aggregate = Pick<Query, "datasetRef" | "filters"> & {aggregate: NonNullable<UiDataQuery["aggregate"]>};

export function assert(condition: unknown, message = "组件参数不符合约定"): asserts condition {
  if (!condition) throw new Error(message);
}

export function authorize(binding: NonNullable<UiProgram["binding"]>, grant: UiProgram["binding"]) {
  assert(binding.sourceMessageId && grant?.sourceMessageId === binding.sourceMessageId &&
    grant.ref === binding.ref && grant.revision === binding.revision, "数据已失效");
}

export function dataFor(binding: UiProgram["binding"], grant?: Grant) {
  if (!binding) return;
  authorize(binding, grant);
  return grant?.json;
}

export function validateQuery(query: Query | Aggregate) {
  const {datasetRef, filters} = query;
  assert(datasetRef === "result" && validateUiDataQuery("aggregate" in query
    ? {filters, aggregate: query.aggregate, limit: 1, offset: 0}
    : {filters, sort: query.sort, limit: query.pageSize, offset: 0}), "筛选条件无效");
}
