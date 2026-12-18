import { randomUUID } from "node:crypto";
import { z } from "zod";
import { loopbackOrigin, type AppCredentials } from "./transport.ts";

const tableId = z.string().regex(/^tbl[a-zA-Z0-9]{2,80}$/);
const recordId = z.string().regex(/^rec[a-zA-Z0-9]{2,80}$/);
const label = z.string().trim().min(1).max(64).regex(/^[^\p{Cc}\p{Cf}]+$/u);
const access = { name: label, botId: z.string().min(1).max(200), accountId: z.string().uuid().optional(), writable: z.boolean() };
export const tableRequest = z.object({ ...access, url: z.string().max(2048), appId: z.string() }).strict();
export const tableGrant = z.object({ ...access, id: z.string().uuid(), base: z.string().regex(/^[A-Za-z0-9]{5,80}$/), tableId });
export type TableGrant = z.infer<typeof tableGrant>;
export function parseTable(input: z.infer<typeof tableRequest>): TableGrant {
  const url = new URL(input.url);
  const match = /^\/base\/([A-Za-z0-9]+)\/?$/.exec(url.pathname);
  if (url.protocol !== "https:" || url.port || url.username || url.password || !/^(?:[a-z0-9-]+\.)*feishu\.cn$/.test(url.hostname)
    || !match || url.searchParams.getAll("table").length !== 1) throw Error("Invalid Feishu Base link");
  return tableGrant.parse({ ...input, id: randomUUID(), base: match[1], tableId: url.searchParams.get("table") });
}

const column = z.string().min(1).max(100).regex(/^[^\p{Cc}\p{Cf}]+$/u).refine(name => !["__proto__", "constructor", "prototype"].includes(name));
const fields = z.record(column, z.union([z.string().max(1000), z.number().finite(), z.boolean()]))
  .refine(value => Object.keys(value).length > 0 && Object.keys(value).length <= 20);
const target = { table: z.string().uuid() };
const update = z.object({ record_id: recordId, fields }).strict();
const query = z.object({ action: z.literal("query"), ...target, page: z.string().min(1).max(1024).optional(),
  limit: z.number().int().min(1).max(20).default(10), columns: z.array(column).min(1).max(15).optional(),
  filter: z.object({ field: column, operator: z.enum(["is", "contains", "isNot"]), value: z.string().max(500) }).strict().optional(),
}).strict();
export const tableCall = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }).strict(), query,
  z.object({ action: z.literal("create"), ...target, fields }).strict(),
  z.object({ action: z.literal("update"), ...target, ...update.shape }).strict(),
  z.object({ action: z.literal("batch_update"), ...target, records: z.array(update).min(1).max(20) }).strict(),
]);

const record = z.object({ record_id: recordId, fields: z.record(z.string(), z.unknown()) });
const page = z.object({ items: z.array(record).optional(), has_more: z.boolean(), page_token: z.string().optional() });
const result = z.object({ code: z.number(), data: z.unknown().optional(), tenant_access_token: z.string().optional() });
export class TableError extends Error {}

export function feishuTableApi(credentials: AppCredentials, grant: TableGrant, signal: AbortSignal, active: () => boolean) {
  const origin = loopbackOrigin(process.env.AI_BOT_TEST_FEISHU_ORIGIN) ?? "https://open.feishu.cn";
  const path = "/bitable/v1/apps/" + grant.base + "/tables/" + grant.tableId + "/records";
  let token: string | undefined;
  async function post(route: string, body: unknown) {
    if (signal.aborted || !active()) throw new TableError("Access revoked or request cancelled.");
    const response = await fetch(origin + "/open-apis" + route, {
      method: "POST", redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
      body: JSON.stringify(body),
    });
    const value = result.parse(await response.json());
    if (!response.ok || value.code !== 0) throw new TableError("Feishu API error " + value.code + ". Check app permissions, table access and field types.");
    if (!active() || signal.aborted) throw new TableError("Access revoked or request cancelled.");
    return value;
  }
  return {
    async connect() {
      const auth = await post("/auth/v3/tenant_access_token/internal", { app_id: credentials.appId, app_secret: credentials.appSecret });
      token = z.string().min(1).parse(auth.tenant_access_token);
    },
    async query({ filter, columns, limit, page: cursor }: Pick<z.infer<typeof query>, "filter" | "columns" | "limit" | "page">) {
      const params = new URLSearchParams({ page_size: String(limit) });
      if (cursor) params.set("page_token", cursor);
      const data = page.parse((await post(path + "/search?" + params, {
        field_names: columns,
        filter: filter && { conjunction: "and", conditions: [{ field_name: filter.field, operator: filter.operator, value: [filter.value] }] },
      })).data);
      if (data.has_more && !data.page_token) throw new TableError("Incomplete page, narrow the query.");
      return { records: data.items ?? [], hasMore: data.has_more, nextPage: data.has_more ? data.page_token : undefined };
    },
    async write(rows: z.infer<typeof update>[] | undefined, values?: z.infer<typeof fields>) {
      const data = (await post(path + (rows ? "/batch_update" : "") + "?client_token=" + randomUUID(), rows ? { records: rows } : { fields: values })).data;
      if (!rows) return [z.object({ record: z.object({ record_id: recordId }) }).parse(data).record.record_id];
      const ids = z.object({ records: z.array(z.object({ record_id: recordId })) }).parse(data).records.map(row => row.record_id);
      if (ids.length !== rows.length || rows.some(row => !ids.includes(row.record_id))) throw new TableError("Incomplete receipt.");
      return ids;
    },
    async read(ids: string[]) {
      const data = (await post(path + "/batch_get", { record_ids: ids })).data;
      const rows = z.object({ records: z.array(record) }).parse(data).records;
      if (rows.length !== ids.length || ids.some(id => !rows.some(row => row.record_id === id))) throw new TableError("Missing or inaccessible record.");
      return rows;
    },
  };
}
