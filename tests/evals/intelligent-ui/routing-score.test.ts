import { describe, expect, it } from "vitest";
import { expectedValue, routingCases } from "./routing-cases.ts";
import { scoreRouting } from "./routing-score.ts";

const item = (id: string) => routingCases.find(row => row.id === id)!;
const fence = (source: string, ref?: string) => '~~~aibot-ui' + (ref ? ' data="' + ref + '"' : "") + "\n" + source + "\n~~~";
const score = (id: string, text: string) => scoreRouting(item(id), { text, tools: [], stop: "stop" });
const page = { name: "agents_show_html", arguments: { html: "<p>读书会</p>" } };

describe("intelligent UI tool selection", () => {
  it("keeps six balanced groups and disjoint holdouts", () => {
    const groups = new Set(routingCases.map(row => row.group));
    expect(groups.size).toBe(6);
    expect(new Set(routingCases.map(row => row.id)).size).toBe(36);
    expect(new Set(routingCases.map(row => row.question)).size).toBe(36);
    for (const group of groups) {
      const rows = routingCases.filter(row => row.group === group);
      expect(rows.filter(row => !row.holdout)).toHaveLength(5);
      expect(rows.filter(row => row.holdout)).toHaveLength(1);
    }
    expect([33, 34].map(n => expectedValue("assembly", n))).toEqual([99, 100]);
    expect([4, 5, 6].map(n => expectedValue("hours", n))).toEqual([3, 3, 2]);
    expect([80, 81].map(n => expectedValue("buses", n))).toEqual([2, 3]);
    expect(expectedValue("tank", 20)).toBe(0);
  });

  it("reads direct and wrapped tool names without running them", async () => {
    for (const [id, name, args, route] of [
      ["catalog", "mcp_call_tool", { name: "data_data_describe", arguments: {} }, "data"],
      ["page", "agents_use_tool", { name: "show_html", arguments: page.arguments }, "html"],
      ["page", page.name, page.arguments, "html"],
      ["pick", "mcp__agents__show_widget", { widget: {} }, "widget"],
    ] as const) {
      const result = await scoreRouting(item(id), { text: "", tools: [{ name, arguments: args }], stop: "tool_calls" });
      expect(result).toMatchObject({ actual: route, routeOk: true, toolInputOk: route !== "widget" });
    }
    const duplicate = await scoreRouting(item("page"), { text: fence("function A(){return <Box/>}"), tools: [page], stop: "tool_calls" });
    expect(duplicate.duplicate).toBe(true);
    expect((await score("plain", "一句话。")).routeOk).toBe(true);
    expect((await score("plain", "")).routeOk).toBe(false);
  });

  it("checks the fields actually submitted by the parsed widget", async () => {
    const confirm = { label: "提交", action: { type: "submit" } };
    const answer = (id: string, children: object[], button: object | null = confirm) => scoreRouting(item(id), {
      text: "", stop: "tool_calls", tools: [{ name: "agents_use_tool", arguments: { name: "show_widget",
        arguments: { widget: { type: "Card", children, ...(button && { confirm: button }) } } } }],
    });
    const checks = ["朗读", "讨论", "分享"].map((label, i) => ({ type: "Checkbox", name: "part" + i, label }));
    expect(await answer("multiple", checks)).toMatchObject({ routeOk: true, toolInputOk: true, answerableOk: true });
    const options = checks.map(c => ({ label: c.label, value: c.name }));
    expect(await answer("multiple", [{ ...checks[0], options }])).toMatchObject({ routeOk: true, toolInputOk: false, answerableOk: false });
    const input = { type: "Input", name: "hero", label: "主角名" };
    const place = { type: "Textarea", name: "place", label: "故事地点" };
    expect((await answer("fill", [input, place])).answerableOk).toBe(true);
    expect((await answer("fill", [input])).answerableOk).toBe(false);
    expect((await answer("fill", [input, { ...place, disabled: true }])).answerableOk).toBe(false);
    expect((await answer("fill", [input, place], null)).answerableOk).toBe(false);
    expect((await answer("fill", [input, place], { label: "提交" })).answerableOk).toBe(false);
    const form = { type: "Form", onSubmitAction: confirm.action, children: [input, { type: "Button", label: "提交", submit: true }] };
    expect((await answer("fill", [form, place], null)).answerableOk).toBe(false);
    const radio = { type: "RadioGroup", name: "difficulty", options: ["太难", "合适", "太简单"].map(label => ({ label, value: label })) };
    const note = { type: "Textarea", name: "note", label: "补充说明" };
    expect((await answer("feedback", [radio, note])).answerableOk).toBe(true);
    expect((await answer("feedback", [radio])).answerableOk).toBe(false);
    expect((await answer("feedback", [{ ...radio, options: radio.options.slice(0, 2) }, note])).answerableOk).toBe(false);
  });

  it("distinguishes native questions from strict Widget routing and verifies usable answers", async () => {
    const question = { question: "环节", multiSelect: true, options: ["朗读", "讨论", "分享"].map(label => ({ label })) };
    const native = (questions: object[]) => ({ name: "ask_user", arguments: { questions } });
    const answer = (id: string, questions: object[], stop = "tool_calls") => scoreRouting(item(id), { text: "", tools: [native(questions)], stop });
    expect(await answer("multiple", [question])).toMatchObject({ routeOk: false, actual: "ask_user", toolInputOk: true, answerableOk: true });
    expect((await answer("multiple", [{ ...question, multiSelect: false }])).answerableOk).toBe(false);
    expect((await answer("multiple", [question], "length")).answerableOk).toBe(false);
    expect((await answer("fill", [{ question: "名字" }, { question: "地点" }])).answerableOk).toBe(true);
    expect((await answer("fill", [{}])).answerableOk).toBe(false);
    const language = { question: "语言", options: [{ label: "日语" }, { label: "英语" }] };
    expect((await answer("quiz", [language, { question: "主题" }])).answerableOk).toBe(true);
    expect((await answer("quiz", [language])).answerableOk).toBe(false);
    const repeated = await scoreRouting(item("multiple"), { text: "", tools: [native([question]), native([question])], stop: "tool_calls" });
    expect(repeated).toMatchObject({ duplicate: true, answerableOk: false });
    expect((await score("pick", "请选择。")).answerableOk).toBe(false);
  });

  it("counts missing, invalid and truncated cards as failed arithmetic attempts", async () => {
    expect(await score("boxes", "72瓶")).toMatchObject({ routeOk: false, formulaOk: false });
    expect(await score("boxes", fence("function X("))).toMatchObject({ routeOk: true, compiled: false, formulaOk: false });
    expect(await scoreRouting(item("boxes"), { text: fence("function X(){return <Box/>}"), tools: [], stop: "length" }))
      .toMatchObject({ routeOk: false, compiled: false, formulaOk: false });
  });

  it("requires one metric to agree at the default and every changed setting", async () => {
    const box = (result: string, onChange: string) => fence(
      'function Boxes(){const [n,setN]=useState(3);return <Box>' +
      '<Slider label="箱数" min={1} max={12} step={1} value={n} onChange={' + onChange + '}/>' +
      '<Metric label="总数" value={' + result + '}/><Metric label="每箱" value={24}/><Text>72和288</Text></Box>}');
    for (const handler of ["setN", "(v)=>setN(v+0)"]) {
      expect(await score("boxes", box("24*n", handler))).toMatchObject({ compiled: true, rendered: true, formulaOk: true });
    }
    expect(await score("boxes", box("n===1?0:n*24", "setN"))).toMatchObject({ interactionOk: true, formulaOk: false });
    expect(await score("boxes", box("24*n", "()=>setN(3)"))).toMatchObject({ interactionOk: false, formulaOk: false });
  });

  it("requires the authorized document and checks actual before/after content", async () => {
    const source = "function Compare({data}){return <Diff before={data.original} after={data.revised}/>}";
    for (const id of ["diff", "revision"]) {
      expect(await score(id, fence(source, "document"))).toMatchObject({ bindingOk: true, interactionOk: true });
      expect(await score(id, fence(source))).toMatchObject({ bindingOk: false, interactionOk: false });
      expect(await score(id, fence(source.replace("data.revised", "data.original"), "document"))).toMatchObject({ interactionOk: false });
    }
  });

  it("checks that the table and aggregate follow the same exact region, including reset", async () => {
    const orders = (tableFilters: string) => fence(
      'function Orders({data}){const [r,setR]=useState("全部");const filters=r==="全部"?[]:[{column:"region",operator:"eq",value:r}];' +
      'return <Box><Select label="地区" options={["全部","华东","华东一区"].map(x=>({label:x,value:x}))} value={r} onChange={setR}/>' +
      '<Metric label="均额" datasetRef="result" filters={filters} aggregate={{op:"avg",column:"amount"}}/>' +
      '<Table datasetRef="result" filters={' + tableFilters + '} pageSize={2}/></Box>}', "result");
    expect(await score("orders", orders("filters"))).toMatchObject({ bindingOk: true, interactionOk: true });
    expect(await score("orders", orders("[]"))).toMatchObject({ bindingOk: true, interactionOk: false });
  });
});
