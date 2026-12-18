import { afterEach, expect, it, vi } from "vitest";
import { parseTable } from "./feishu-base.ts";
import { tableRunner } from "./feishu-base-tool.ts";

const link = "https://test.feishu.cn/base/fixtureBase?table=tblDemo&view=vewA";
const credentials = { appId: "cli_0123456789abcdef", appSecret: "private-secret" };
const input = { url: link, name: "项目", appId: credentials.appId, botId: "main", writable: true };
const one = { record_id: "recOne", fields: { status: "open", value: 1 } };
const two = { record_id: "recTwo", fields: { status: "open", value: 2 } };
const batch = [{ record_id: one.record_id, fields: { status: "done" } }, { record_id: two.record_id, fields: { value: 0 } }];

function setup(writable = true) {
  const grant = parseTable({ ...input, writable });
  const approve = vi.fn(async (_text: string) => true);
  const calls: { path: string; body: any }[] = [];
  const active = vi.fn(() => true);
  const next: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { origin, pathname, search } = new URL(url);
    expect(origin).toBe("https://open.feishu.cn");
    expect(init.redirect).toBe("error");
    if (pathname.endsWith("/internal")) return Response.json({ code: 0, tenant_access_token: "tenant-secret" });
    expect(init.headers).toMatchObject({ Authorization: "Bearer tenant-secret" });
    expect(pathname).toContain("/apps/fixtureBase/tables/tblDemo/records");
    calls.push({ path: pathname + search, body: JSON.parse(String(init.body)) });
    const data = next.shift();
    if (data instanceof Error) throw data;
    return Response.json({ code: 0, data });
  });
  const runner = tableRunner([grant], active, () => credentials, "zh");
  const run = (action: string, params = {}) => runner({ action, table: grant.id, ...params }, new AbortController().signal, approve);
  return { run, calls, next, approve, active };
}
afterEach(() => vi.unstubAllGlobals());

it.each(["http://x.feishu.cn/base/fixtureBase?table=tblA22", link.replace("feishu.cn", "feishu.cn.example.net"),
  link.replace("/base/", "/wiki/"), link.replace("tblDemo", "../tbl"), link + "&table=tblB22", link.split("?")[0]!])("rejects ambiguous or non-Base links %s", url => {
  expect(() => parseTable({ ...input, url })).toThrow();
});

it("queries selected fields with a filter and returns the next cursor without disclosing other pages", async () => {
  const { run, calls, next, approve } = setup(false);
  next.push({ items: [one], has_more: true, page_token: "next" }, { items: [], has_more: false });
  const result = await run("query", { filter: { field: "status", operator: "is", value: "open" }, columns: ["status"], limit: 1 });
  expect(JSON.parse(result.text)).toEqual({ records: [one], nextPage: "next", hasMore: true });
  expect(calls[0]!.body).toEqual({ field_names: ["status"], filter: { conjunction: "and", conditions: [{ field_name: "status", operator: "is", value: ["open"] }] } });
  await run("query", { page: "next" });
  expect(calls[1]!.path).toContain("page_token=next");
  expect((await run("create", { fields: { name: "forbidden" } })).ok).toBe(false);
  expect(approve).not.toHaveBeenCalled();
  expect(calls).toHaveLength(2);
});

it("updates only reviewed fields, matches reversed IDs and verifies the readback", async () => {
  const { run, next, approve, calls } = setup();
  next.push({ records: [one, two] }, { records: [two, one] }, { records: [two, one] }, { records: [batch[1], batch[0]] });
  const result = await run("batch_update", { records: batch });
  expect(JSON.parse(result.text)).toEqual({ verified: true, records: batch });
  expect(approve).toHaveBeenCalledOnce();
  expect(approve.mock.calls[0]![0]).toContain('"before":{"status":"open"}');
  expect(calls[2]!.body).toEqual({ records: batch });
  expect(calls[2]!.path).toContain("/batch_update?client_token=");
});

it("creates once and checks the returned record with rich text normalized", async () => {
  const { run, next, calls } = setup();
  next.push({ record: one }, { records: [{ record_id: one.record_id, fields: { status: [{ type: "text", text: "open" }] } }] });
  expect((await run("create", { fields: { status: "open" } })).ok).toBe(true);
  expect(calls[0]!.body).toEqual({ fields: { status: "open" } });
  expect(calls[1]!.body).toEqual({ record_ids: ["recOne"] });
});

it.each(["refused", "revoked", "conflict", "missing"])("does not write when %s", async scenario => {
  const { run, next, calls, approve, active } = setup();
  next.push({ records: scenario === "missing" ? [two] : [one] }, { records: [batch[0]] });
  approve.mockImplementation(async () => {
    if (scenario === "revoked") active.mockReturnValue(false);
    return scenario !== "refused";
  });
  expect((await run("update", batch[0])).ok).toBe(false);
  expect(calls.every(call => call.path.endsWith("/batch_get"))).toBe(true);
  expect(calls.length).toBe(scenario === "conflict" ? 2 : 1);
});

it.each(["timeout", "wrong values", "wrong receipt"])("does not repeat an uncertain write on %s", async reason => {
  const { run, calls, next } = setup();
  next.push({ records: [one] }, { records: [one] }, reason === "timeout" ? Error("private-secret") : { records: [reason === "wrong receipt" ? two : one] }, { records: [one] });
  expect((await run("update", batch[0])).text).toContain("unverified");
  expect((await run("update", batch[0])).ok).toBe(false);
  expect(calls.filter(call => call.path.includes("batch_update"))).toHaveLength(1);
});

it("does not execute deletes, unknown tables, duplicate ids or incomplete previews", async () => {
  const { run, calls, approve } = setup();
  for (const result of [await run("delete"), await run("query", { table: "fake" }), await run("batch_update", { records: [one, one] }),
    await run("create", { fields: { x: "x".repeat(1000), y: "y".repeat(1000) } })]) expect(result.ok).toBe(false);
  expect(calls).toHaveLength(0);
  expect(approve).not.toHaveBeenCalled();
});
