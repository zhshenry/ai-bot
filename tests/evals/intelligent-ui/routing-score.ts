import { readFileSync } from "node:fs";
import { createUiData } from "../../../server/intelligent-ui/binding.ts";
import { beginReply } from "../../../server/intelligent-ui/reply.ts";
import type { Message } from "../../../server/store.ts";
import { ASK_USER_TOOL, parseAskQuestions } from "../../../shared/ask-question.ts";
import { parseWidgetInput, resolveWidgetAction, widgetActions, widgetFieldOptions, widgetFields } from "../../../shared/widget.ts";
import type { Aggregate, Query } from "../../../src/intelligent-ui/data.ts";
import { evaluate } from "../../../src/intelligent-ui/runtime.ts";
import { session } from "../../../src/intelligent-ui/session.ts";
import { accepts, type Frame, type View, type Value } from "../../../src/intelligent-ui/validate.ts";
import { expectedValue, type RoutingCase } from "./routing-cases.ts";

const guest = readFileSync(new URL("../../../src/intelligent-ui/guest.txt", import.meta.url), "utf8");
const rows = [{ region: "华东", amount: 59.52 }, { region: "华东", amount: 59.76 }, { region: "华东一区", amount: 81 }];
const date = "2026-01-01T00:00:00.000Z";
const card = {
  id: "c_1", kind: "table", title: "订单", status: "ready", sql: "fixture", result: "c_1", by: "bot", truncated: false,
  rowCount: rows.length, createdAt: date, updatedAt: date, columns: [{ name: "region", type: "VARCHAR" }, { name: "amount", type: "DOUBLE" }],
} as const;

function fixture(item: RoutingCase) {
  const messages: Message[] = [];
  if (item.binding === "result") messages.push({
    id: "r", at: Date.parse(date), role: "bot", kind: "activity", tool: { name: "data_show", ok: true },
    dataResult: { kind: "table", botId: "b", cardId: card.id, sql: card.sql, title: card.title },
  });
  messages.push({ id: "q", at: Date.parse(date) + 1, role: "user", kind: "text", text: item.question });
  const access = createUiData({
    store: { botByThread: () => ({ id: "b" }), activePath: () => messages },
    sheets: { for: () => ({ card: () => ({ ...card, columns: [...card.columns] }) }) },
    enabled: () => true, canRead: () => true, engine: { forBot() { throw Error("isolated fixture"); } },
  }).grant("t", item.question, "q");
  if (access?.binding.ref !== item.binding) throw Error("Wrong fixture binding for " + item.id);
  const document = item.binding === "document" ? {
    original: item.question.split("\n原稿：")[1].split("\n修订稿：")[0], revised: item.question.split("\n修订稿：")[1],
  } : undefined;
  const json = JSON.stringify(document ?? { columns: ["region", "amount"], total: rows.length, rows });
  return { turn: beginReply(access, () => true), grant: access && { ...access.binding, url: "/fixture", json }, document };
}

type Call = { name: string; arguments: Record<string, unknown> };

function unwrap(call: Call) {
  let name = call.name;
  let args = call.arguments;
  for (let i = 0; i < 3; i++) {
    name = name.replace(/^(mcp__agents__|agents_|mcp__data__|data_(?=data_))/, "");
    if (name !== "use_tool" && name !== "mcp_call_tool") break;
    if (typeof args?.name !== "string") break;
    name = args.name;
    args = args.arguments as Record<string, unknown>;
  }
  return { name, args: args ?? {} };
}

type InputSpec = { options: number; text: number; multiple?: boolean };
const inputSpecs: Record<string, InputSpec> = {
  pick: { options: 3, text: 0 }, multiple: { options: 3, text: 0, multiple: true },
  fill: { options: 0, text: 2 }, plan: { options: 2, text: 0 }, feedback: { options: 3, text: 1 },
  submitboxes: { options: 3, text: 0 }, quiz: { options: 2, text: 1 },
};

function questionInput(args: Record<string, unknown>, spec?: InputSpec) {
  const questions = parseAskQuestions(args);
  if (!questions || !Array.isArray(args.questions) || questions.length !== args.questions.length) return false;
  if (!spec) return true;
  const choices = questions.filter(q => q.options.length);
  return questions.length - choices.length === spec.text && choices.length === Number(spec.options > 0) &&
    choices.every(q => q.options.length === spec.options && !!q.multiSelect === !!spec.multiple);
}

function widgetInput(args: Record<string, unknown>, spec?: InputSpec) {
  const parsed = parseWidgetInput(args.widget);
  if (!parsed.ok || args.widget_id !== undefined) return false;
  const root = parsed.value;
  const fields = widgetFields(root);
  if (!fields.length || fields.some(f => f.node.disabled === true)) return false;
  const text = fields.filter(f => f.type === "Input" || f.type === "Textarea");
  const checks = fields.filter(f => f.type === "Checkbox");
  const choices = fields.filter(f => ["RadioGroup", "Select", "ListView"].includes(f.type));
  const options = choices.flatMap(f => widgetFieldOptions(f.node));
  if (spec && (text.length !== spec.text || fields.length !== text.length + checks.length + choices.length ||
    checks.length !== (spec.multiple ? spec.options : 0) ||
    choices.length !== Number(!spec.multiple && spec.options > 0) ||
    options.length !== (spec.multiple ? 0 : spec.options))) return false;
  if (new Set(options.map(o => o.value)).size !== options.length || new Set(options.map(o => o.label)).size !== options.length ||
    new Set(checks.map(f => f.label)).size !== checks.length || checks.some(f => f.node.required)) return false;
  const values = Object.fromEntries(fields.map(f => [f.name, f.type === "Checkbox" ? true : widgetFieldOptions(f.node)[0]?.value ?? "示例"]));
  return widgetActions(root).some(action => !action.client && (action.tone === "confirm" || action.tone === "submit") &&
    resolveWidgetAction({ v: 1, root }, action.ref, values).ok);
}

function flatten(node: View): View[] {
  return [node, ...node.children.flatMap(child => typeof child === "string" ? [] : flatten(child))];
}

const probes: Record<string, number[]> = {
  assembly: [20, 0, 33, 34, 40], hours: [5, 1, 4, 6, 8], boxes: [3, 1, 12], discount: [15, 0, 50],
  buses: [81, 1, 80, 120], inlineboxes: [5, 1, 3, 12], tank: [7, 0, 20],
};

function metricValues(view: Frame) {
  return flatten(view.tree).flatMap(node => {
    if (node.type !== "Metric" || !("value" in node.p)) return [];
    const match = /^\s*[¥￥]?\s*(-?\d+(?:\.\d+)?)\s*(?:天|台|瓶|元|辆|升)?\s*$/.exec(String(node.p.value));
    return match ? [{ path: node.path, label: node.p.label, value: Number(match[1]) }] : [];
  });
}

function queryCheck(id: string, view: Frame, region: string) {
  const nodes = flatten(view.tree);
  const queries = nodes.flatMap<Query | Aggregate>(node => {
    if (node.type === "Table") return [node.p];
    if (node.type === "Metric" && "aggregate" in node.p) return [node.p];
    return [];
  });
  const filtersOk = queries.every(({ filters }) => region === "全部" ? !filters.length :
    filters.length === 1 && filters[0].column === "region" && filters[0].value === region);
  const op = { orders: "avg", median: "median", sales: "sum", distinct: "count_distinct" }[id];
  const metric = !op || queries.some(q => "aggregate" in q && q.aggregate.op === op &&
    q.aggregate.column === (id === "distinct" ? "region" : "amount"));
  const table = id === "median" || queries.some(q => "pageSize" in q && (id !== "detail" || q.pageSize === 2));
  return { region, filtersOk, metric, table, queries };
}

type Score = {
  actual: string; routeOk: boolean; duplicate: boolean; names: string[]; issue?: string;
  compiled?: boolean; rendered?: boolean; formulaOk?: boolean; interactionOk?: boolean;
  bindingOk?: boolean; toolInputOk?: boolean; answerableOk?: boolean; controls?: string[]; samples?: unknown[];
};

export async function scoreRouting(item: RoutingCase, response: { text: string; tools: Call[]; stop: string }): Promise<Score> {
  const { turn, grant, document } = fixture(item);
  const reply = turn.project("item", response.text, true, false);
  const blocks = reply?.blocks?.filter(b => b.kind === "interactive") ?? [];
  const calls = response.tools.map(unwrap);
  const names = calls.map(c => c.name);
  const first = calls[0];
  const name = first?.name;
  const actual = name ? name === "show_widget" ? "widget" : name === ASK_USER_TOOL ? ASK_USER_TOOL : name === "show_html" ? "html" :
    /^data_(describe|show|sql|load|export)$/.test(name) ? "data" : "other" :
    blocks.length ? "ui" : response.text.trim() ? "markdown" : "empty";
  const duplicate = blocks.length + names.filter(n => ["show_widget", ASK_USER_TOOL, "show_html", "data_show"].includes(n)).length > 1;
  const complete = response.stop === (calls.length ? "tool_calls" : "stop");
  const score: Score = { actual, routeOk: complete && actual === item.route, duplicate, names };
  if (actual === "widget") score.toolInputOk = widgetInput(first.args, inputSpecs[item.id]);
  if (actual === ASK_USER_TOOL) score.toolInputOk = response.tools[0].name === ASK_USER_TOOL && questionInput(first.args, inputSpecs[item.id]);
  if (item.route === "widget") {
    score.answerableOk = complete && !duplicate && calls.length === 1 && !!inputSpecs[item.id] && score.toolInputOk === true;
  }
  if (actual === "html") score.toolInputOk = [first.args.html, first.args.jsx].some(v => typeof v === "string" && !!v.trim());
  if (actual === "data") score.toolInputOk = name === "data_describe" && Object.keys(first.args).length === 0;
  if (item.route === "ui" || blocks.length) {
    score.compiled = false;
    score.rendered = false;
    score.interactionOk = false;
    if (item.binding) score.bindingOk = false;
    if (probes[item.id]) score.formulaOk = false;
  }
  const block = blocks[0];
  if (!complete || !block?.program || duplicate) {
    score.issue = !complete ? response.stop : duplicate ? "multiple presentations" : block?.issue;
    return score;
  }
  const program = block.program;
  score.compiled = true;
  if (item.binding) score.bindingOk = program.binding?.ref === item.binding;
  let pending = Promise.withResolvers<Frame>();
  const ui = session(program, grant, view => pending.resolve(view), reason => pending.reject(Error(reason)), task => evaluate(guest, task));
  try {
    void ui.render();
    let view = await pending.promise;
    score.rendered = true;
    score.controls = [...view.controls.values()].map(node => node.type);
    async function change(path: string, value: Value) {
      const current = view.controls.get(path);
      if (!current || !accepts(current, value)) throw Error("control missing or outside range");
      pending = Promise.withResolvers<Frame>();
      ui.change(current, value);
      view = await pending.promise;
      const changed = view.controls.get(path);
      if (!changed || changed.type === "Button" || changed.p.value !== value) throw Error("control did not update");
    }
    if (probes[item.id]) {
      const slider = [...view.controls.values()].find(node => node.type === "Slider");
      const [initial, ...changes] = probes[item.id];
      if (!slider || slider.p.value !== initial) throw Error("missing slider or wrong default");
      const sample = (value: number) => ({ value, expected: expectedValue(item.id, value), metrics: metricValues(view) });
      const samples = [sample(initial)];
      score.samples = samples;
      for (const value of changes) {
        await change(slider.path, value);
        samples.push(sample(value));
      }
      score.interactionOk = true;
      score.formulaOk = samples[0].metrics.some(({ path }) => samples.every(s => s.metrics.some(m => m.path === path && m.value === s.expected)));
      if (!score.formulaOk) score.issue = "no single Metric matched all probes; inspect text-only or alternate layouts";
    } else if (document && score.bindingOk) {
      score.interactionOk = flatten(view.tree).some(n => n.type === "Diff" && n.p.before === document.original && n.p.after === document.revised);
    } else if (item.binding === "result" && score.bindingOk) {
      const select = [...view.controls.values()].find(n => n.type === "Select" || n.type === "Tabs");
      if (!select || (["orders", "detail"].includes(item.id) && select.type !== "Select")) throw Error("missing region control");
      const labels = ["全部", "华东", "华东一区"];
      const choices = labels.map(label => select.p.options.find(o => o.label === label || (label === "全部" && o.label.startsWith("全部"))));
      const initial = item.id === "sales" ? 1 : 0;
      if (select.p.value !== choices[initial]?.value) throw Error("wrong default region");
      const samples = [queryCheck(item.id, view, labels[initial])];
      score.samples = samples;
      for (const i of [1, 2, 0]) {
        const option = choices[i];
        if (!option) throw Error("missing region " + labels[i]);
        await change(select.path, option.value);
        samples.push(queryCheck(item.id, view, labels[i]));
      }
      score.interactionOk = samples.every(s => s.filtersOk && s.metric && s.table);
    }
  } catch (error) {
    score.issue = error instanceof Error ? error.message.slice(0, 140) : "runtime failure";
  } finally {
    ui.close();
  }
  return score;
}
