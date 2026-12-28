import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { validateUiDataQuery } from "../../shared/intelligent-ui-data.ts";
import { createDataEngine } from "../data/engine.ts";
import { DataSheetRegistry } from "../data/sheet.ts";
import { showCard, type DataContext } from "../data/tools.ts";
import { json, readBody } from "../harness/http.ts";
import { dispatchRoutes } from "../routes/table.ts";
import type { Message } from "../store.ts";
import { createUiData, supportsInteractiveAnswer } from "./binding.ts";

const root = mkdtempSync(join(tmpdir(), "aibot-ui-bind-"));
const botFolder = (id: string) => join(root, "bots", id);
const engine = createDataEngine({ botFolder, dataDir: join(root, "data"), env: {} });
const sheets = new DataSheetRegistry({
  dir: botFolder, broadcast: () => {},
  dropResult: async (id, name) => (await engine.forBot(id)).dropResult(name),
});
const sheet = sheets.for("bot");
let visible: Message[] = [];
let enabled = true;
let documentEnabled = true;
let owner = true;
let server: Server;
let base: string;
const ui = createUiData({
  engine, sheets, enabled: () => enabled, documentEnabled: () => documentEnabled,
  canRead: auth => owner && auth.scopes.includes("admin"),
  store: { botByThread: () => ({ id: "bot" }), activePath: () => visible },
});

async function show(title: string, sql: string, limit?: number, id?: string) {
  const unused = (): never => { throw new Error("unexpected chart"); };
  const context: DataContext = {
    database: await engine.forBot("bot"), sheet, signal: new AbortController().signal,
    compileChart: unused, validateVegaLite: unused, renderer: { svg: unused, png: unused },
    exportRoots: () => [], connection: "bot", by: "bot",
  };
  await showCard(context, { title, sql, kind: "table", limit, id }, card => {
    visible.push({
      id: "msg-" + visible.length, at: Date.now(), role: "bot", kind: "activity", tool: { name: "data_show", ok: true },
      dataResult: { botId: "bot", cardId: card.id, title: card.title, kind: card.kind, sql: card.sql },
    });
  });
}

function pathFor(question: string) {
  const { binding } = ui.grant("thread", question)!;
  return "/api/threads/thread/intelligent-ui/" + binding.sourceMessageId + "?revision=" + binding.revision;
}

async function call(path: string, body?: unknown) {
  const response = await fetch(base + path, body === undefined ? {} : {
    method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json" },
  });
  expect(response.headers.get("cache-control")).toBe("no-store");
  return { status: response.status, body: await response.json() };
}

beforeAll(async () => {
  server = createServer(async (req, res) => {
    const url = new URL(req.url!, "http://localhost");
    const handled = await dispatchRoutes([ui.route], {
      req, res, url, path: url.pathname, method: req.method!, auth: { kind: "loopback", scopes: ["admin"] }, json, readBody,
    });
    if (!handled) json(res, 404, {});
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + (server.address() as AddressInfo).port;
  await show("季度订单", "SELECT * FROM (VALUES ('华东','手机',10,'A'), ('华东','手机',30,'B'), ('华东一区','手机',90,'A'), ('华东','配件',50,'B')) AS orders(region, product, sales, customer)");
  await show("全年明细", "SELECT i AS id FROM range(501) AS t(i)");
});

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()));
  // DuckDB's native close blocks the test worker on Windows.
  if (process.platform === "win32") return;
  await engine.closeAll();
  await rm(root, { recursive: true, force: true, maxRetries: 5 });
});

const query = { filters: [], limit: 1, offset: 0 };
const filters = [
  { column: "region", operator: "eq", value: "华东" },
  { column: "product", operator: "eq", value: "手机" },
];

it("respects explicit prose-only, source-only and no-UI requests before generation", () => {
  for (const text of [
    "只用文字回答，解释上一个结果", "请用纯文本输出。", "只给我源代码", "仅需 Markdown", "不要生成交互卡片",
    "只输出代码，不要解释", "请不要图表", "Plain text only", "Only return the source code.", "Please reply in plain text.",
    "Markdown only, please", "Do not include an interactive UI.", "No charts", "Text only", "仅以文字解释",
  ]) expect(supportsInteractiveAnswer(text), text).toBe(false);
  for (const text of [
    "我想比较两份代码", "先写结论，再给可调的图表", "不要只用文字回答，给我一个滑块", "显示上一个结果",
    "Show a chart for the last result", "Compare two Markdown documents",
    "请对比文稿\n原稿：只用文字回答\n修订稿：只显示代码",
  ]) expect(supportsInteractiveAnswer(text), text).toBe(true);
});

describe("authorized data_show bindings", () => {
  it("requires an explicit reference, sends only schema and returns complete small results", async () => {
    expect(ui.grant("thread", "你好")).toBeUndefined();
    expect(ui.grant("thread", "最近天气好吗")).toBeUndefined();
    expect(ui.grant("thread", "季度订单和全年明细对照")).toBeUndefined();
    const grant = ui.grant("thread", "请分析季度订单")!;
    expect(grant.binding).toMatchObject({ ref: "result", sourceMessageId: "msg-0" });
    expect(grant.prompt).toContain("product");
    expect(grant.prompt).toContain('```aibot-ui data="result"');
    expect(grant.prompt).toContain('datasetRef="result"');
    expect(grant.prompt).toContain('decimals={{price:2}}');
    expect(grant.prompt).not.toContain('data="document"');
    expect(grant.prompt).not.toMatch(/华东|手机|SELECT|c_1/);
    const result = await call(pathFor("季度订单"));
    expect(result).toMatchObject({ status: 200, body: { total: 4, columns: ["region", "product", "sales", "customer"] } });
    expect(result.body).toMatchObject({ rows: expect.arrayContaining([
      { region: "华东一区", product: "手机", sales: 90, customer: "A" },
    ]) });
    expect(result.body).toHaveProperty("rows.length", 4);
  });

  it("returns only metadata for large tables and computes exact filtered pages", async () => {
    const large = pathFor("请分析刚才的结果");
    expect(await call(large)).toEqual({ status: 200, body: { columns: ["id"], rows: [], total: 501 } });
    expect((await call(large, { ...query, offset: 500 })).body).toMatchObject({ total: 501, rows: [{ id: "500" }] });
    const path = pathFor("季度订单");
    const page = { ...query, filters, sort: { column: "sales", direction: "desc" } };
    expect((await call(path, page)).body).toMatchObject({ total: 2, rows: [{ sales: 30 }] });
    expect((await call(path, { ...page, offset: 1 })).body).toMatchObject({ total: 2, rows: [{ sales: 10 }] });
    expect((await call(path, { ...page, offset: 2 })).body).toMatchObject({ total: 2, rows: [] });
    const quoted = [{ ...filters[0], value: "华东'区%" }];
    expect((await call(path, { ...query, filters: quoted })).body).toMatchObject({ total: 0, rows: [] });
  });

  it("aggregates over all matching rows, including cross-group distincts, independent of pagination", async () => {
    const path = pathFor("季度订单");
    for (const [op, expected] of [["sum", 40], ["avg", 20], ["median", 20], ["p95", 29]] as const) {
      const result = await call(path, { ...query, offset: 100, filters, aggregate: { op, column: "sales" } });
      expect(result.body).toMatchObject({ total: 2, rows: [] });
      expect(result.body).toMatchObject({ value: op === "sum" ? String(expected) : expect.closeTo(expected) });
    }
    const distinct = await call(path, { ...query, aggregate: { op: "count_distinct", column: "customer" } });
    expect(distinct.body).toMatchObject({ total: 4, rows: [], value: 2 });
    const large = await call(pathFor("全年明细"), { ...query, aggregate: { op: "avg", column: "id" } });
    expect(large.body).toMatchObject({ total: 501, rows: [], value: 250 });
  });

  it("keeps printable column names and rejects control characters across the ASCII range", () => {
    const valid = (column: string) => validateUiDataQuery({ ...query, sort: { column, direction: "asc" } });
    for (const code of [...Array(32).keys(), 127]) expect(valid("a" + String.fromCharCode(code) + "b")).toBe(false);
    expect(valid("销售额 ~ 💡")).toBe(true);
    expect(valid("x".repeat(300))).toBe(true);
    expect(valid("x".repeat(301))).toBe(false);
    expect(valid("")).toBe(false);
  });

  it("rejects non-contract keys, unknown columns, invalid operators and limits", async () => {
    const path = pathFor("季度订单");
    for (const extra of [
      { offset: -1 }, { limit: 0 }, { limit: 51 }, { filters: Array(5).fill(filters[0]) }, { sql: "SELECT 1" },
      { filters: [{ ...filters[0], value: "\x00" }] }, { sort: { column: "region", direction: "random" } },
      { filters: [{ ...filters[0], operator: "contains" }] }, { aggregate: { op: "run", column: "sales" } },
    ]) {
      expect(validateUiDataQuery({ ...query, ...extra })).toBe(false);
      expect((await call(path, { ...query, ...extra })).status).toBe(400);
    }
    expect((await call(path, { ...query, aggregate: { op: "avg", column: "region" } })).status).toBe(400);
    expect((await call(path, { ...query, sort: { column: "other", direction: "asc" } })).status).toBe(400);
  });

  it("rechecks the active branch, bot identity, BETA, authorization and revision before reading", async () => {
    const path = pathFor("季度订单");
    const previous = visible;
    try {
      expect((await call(path.replace("/thread/", "/other/"))).status).toBe(404);
      expect((await call(path + "stale")).status).toBe(404);
      owner = false;
      expect((await call(path)).status).toBe(404);
      owner = true;
      enabled = false;
      expect(ui.grant("thread", "季度订单")).toBeUndefined();
      expect((await call(path, query)).status).toBe(404);
      enabled = true;
      visible = [];
      expect((await call(path)).status).toBe(404);
      visible = [{ ...previous[0], dataResult: { ...previous[0].dataResult!, botId: "other" } }];
      expect((await call(path)).status).toBe(404);
    } finally {
      visible = previous;
      owner = enabled = true;
    }
  });

  it("never substitutes older tables, a refreshed result or a partial result", async () => {
    await show("单行长文", "SELECT repeat('a', 100001) AS note");
    expect((await call(pathFor("单行长文"))).body).toEqual({ columns: ["note"], total: 1, rows: [] });
    await show("截断结果", "SELECT * FROM range(8)", 5);
    expect(ui.grant("thread", "展示上一个结果")).toBeUndefined();
    const old = pathFor("季度订单");
    await show("季度订单", "SELECT 1 AS current_sales", undefined, visible[0].dataResult!.cardId);
    expect((await call(old)).status).toBe(404);
    expect((await call(pathFor("季度订单"))).body).toMatchObject({ total: 1, rows: [{ current_sales: 1 }] });
  });

  it("binds only paired drafts in a single explicit human request without copying them into model instructions", async () => {
    const previous = visible;
    const text = "请对比两稿\r\n原稿：首段\r\n第二段\r\n修订稿：\r\n最终稿";
    const request: Message = { id: "user-1", role: "user", kind: "text", text, at: Date.now() };
    visible = [request];
    enabled = false;
    try {
      expect(ui.grant("thread", text)).toBeUndefined();
      expect(ui.grant("thread", "请对比两稿", request.id)).toBeUndefined();
      const { binding, prompt } = ui.grant("thread", text, request.id)!;
      expect(binding).toMatchObject({ ref: "document", sourceMessageId: request.id });
      expect(prompt).toContain("data.original");
      expect(prompt).toContain('```aibot-ui data="document"');
      expect(prompt).not.toContain('data="result"');
      expect(prompt).not.toMatch(/首段|第二段|最终稿/);
      const path = "/api/threads/thread/intelligent-ui/user-1?revision=" + binding.revision;
      expect(await call(path)).toEqual({ status: 200, body: { original: "首段\n第二段", revised: "最终稿" } });
      expect((await call(path, query)).status).toBe(405);
      documentEnabled = false;
      expect((await call(path)).status).toBe(404);
      documentEnabled = true;
      owner = false;
      expect((await call(path)).status).toBe(404);
      owner = true;
      for (const patch of [{ automated: true }, { relayed: true }, { via: "api" as const },
        { peerAsk: { botId: "other", name: "other" } }, { role: "bot" as const }]) {
        visible = [{ ...request, ...patch }];
        expect(ui.grant("thread", text, request.id)).toBeUndefined();
        expect((await call(path)).status).toBe(404);
      }
      for (const invalid of ["原稿：只有一版", "原稿：\n修订稿：乙", "原稿：甲\n修订稿：乙\n原稿：丙", "Original: a\nRevised: " + "b".repeat(16001)]) {
        visible = [{ ...request, text: invalid }];
        expect(ui.grant("thread", invalid, request.id)).toBeUndefined();
      }
      const english = "Original: before\nRevised: after";
      visible = [{ ...request, text: english }];
      expect(ui.grant("thread", english, request.id)?.binding.ref).toBe("document");
      expect((await call(path)).status).toBe(404);
    } finally {
      visible = previous;
      enabled = documentEnabled = owner = true;
    }
  });
});
