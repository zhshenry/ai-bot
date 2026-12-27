import { z } from "zod";

export type UiDataBinding = { ref: "result" | "document"; revision: string; sourceMessageId: string };
export type UiDocument = { original: string; revised: string };
export type UiDataCell = string | number | boolean | null;

/** GET returns all rows or none. POST returns a detail page or a single aggregate over all matching rows. */
export type UiDataPage = {
  columns: string[];
  rows: Record<string, UiDataCell>[];
  total: number;
  value?: UiDataCell;
};

export function isUiDataColumnName(name: string): boolean {
  return typeof name === "string" && name.length > 0 && name.length <= 300 && ![...name].some(char => char < " " || char === "\x7f");
}

const column = z.string().refine(isUiDataColumnName);
const query = z.strictObject({
  filters: z.array(z.strictObject({
    column,
    operator: z.literal("eq"),
    value: z.string().max(300).refine(value => !value.includes("\x00")),
  })).max(4),
  sort: z.strictObject({ column, direction: z.enum(["asc", "desc"]) }).optional(),
  offset: z.number().int().min(0).max(1_000_000),
  limit: z.number().int().min(1).max(50),
  aggregate: z.strictObject({ column, op: z.enum(["sum", "avg", "count_distinct", "median", "p95"]) }).optional(),
});

export type UiDataQuery = z.infer<typeof query>;

export function validateUiDataQuery(input: unknown): input is UiDataQuery {
  return query.safeParse(input).success;
}
