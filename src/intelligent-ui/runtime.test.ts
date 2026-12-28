import { describe, expect, it, vi } from "vitest";
import { compile } from "../../server/intelligent-ui/compile.ts";
import type { UiProgram } from "../../shared/intelligent-ui.ts";
import { dataFor, type Grant } from "./data.ts";
import guest from "./guest.txt?raw";
import { evaluate, type Task } from "./runtime.ts";
import { session } from "./session.ts";
import { frame, type Frame, type Value } from "./validate.ts";

const binding = { ref: "result", revision: "v1", sourceMessageId: "msg-1" };
const grant: Grant = { ...binding, url: "/fixture", json: JSON.stringify({
  columns: ["region", "product", "sales"], total: 3,
  rows: [{ region: "华东", product: "手机", sales: 30 }, { region: "华东一区", product: "手机", sales: 90 },
    { region: "华东", product: "配件", sales: 50 }],
}) };
const slider = compile('function Estimate(){const [rate,setRate]=useState(20);return <Box>' +
  '<Slider label="提升" min={0} max={40} step={1} value={rate} onChange={v=>setRate(v)}/>' +
  '<Metric label="件数" value={Math.floor(75*(100+rate)/100)}/></Box>}');

async function live(program: UiProgram, data?: Grant, initial?: Value[]) {
  const shown: Frame[] = [];
  const errors: string[] = [];
  const tasks: Task[] = [];
  const runner = session(program, data, f => shown.push(f), e => errors.push(e), task => {
    tasks.push(task);
    return evaluate(guest, task);
  }, initial);
  await runner.render();
  return { ...runner, shown, errors, tasks, current: () => shown.at(-1)! };
}

describe("production intelligent UI runtime", () => {
  it("uses the Worker message contract with the real QuickJS guest and recovers after a rejected program", async () => {
    const posts: unknown[] = [];
    const scope = { postMessage: (data: unknown) => posts.push(data), onmessage: undefined as undefined | ((event: { data: Task }) => Promise<void>) };
    vi.stubGlobal("self", scope);
    try {
      await import("./worker.ts");
      const send = (program: UiProgram) => scope.onmessage!({ data: { program } });
      await send(compile('function Panel(){return <Text>{"x".repeat(66000)}</Text>}'));
      expect(posts[0]).toMatchObject({ error: expect.any(String) });
      await send(slider);
      expect(posts[1]).toMatchObject({ output: { state: [20], tree: { type: "Box" } } });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("coalesces direct writes, ignores stale controls and restores committed state in a fresh session", async () => {
    const run = await live(slider);
    const first = run.current().controls.get("root/i0")!;
    expect(first.slot).toBe(0);
    for (const value of [-1, 1.5, 41, "20", NaN]) run.change(first, value);
    expect(run.tasks).toHaveLength(1);
    for (const value of [33, 34, 36]) run.change(first, value);
    await vi.waitFor(() => expect(run.current().state).toEqual([36]));
    expect(run.tasks.map(t => t.state)).toEqual([undefined, [33], [36]]);
    expect(run.tasks.every(t => !t.event)).toBe(true);
    expect(run.current().tree.children[1]).toMatchObject({ p: { value: 102 } });
    run.change(first, 2);
    run.close();
    run.change(run.current().controls.get(first.path)!, 3);
    expect(run.tasks).toHaveLength(3);
    const resumed = await live(slider, undefined, run.current().state);
    expect(resumed.current().tree).toEqual(run.current().tree);
    expect(resumed.errors).toEqual([]);
    resumed.close();
  });

  it("discards an in-flight render on suspension before it can replace the visible frame", async () => {
    const shown = vi.fn(), error = vi.fn();
    const run = session(slider, undefined, shown, error, task => evaluate(guest, task));
    const pending = run.render();
    run.close();
    await pending;
    expect(shown).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });

  it("rebuilds native handlers on dispatch and rejects incompatible state updates", async () => {
    const program = compile('function Hours(){const [n,setN]=useState(5);return <Box>' +
      '<input aria-label="小时" type="range" min={1} max={8} value={n} onChange={e=>setN(e.target.value === "6" ? e.currentTarget.valueAsNumber : 1)}/>' +
      '<Button onClick={()=>setN("bad")}>不兼容</Button><Metric label="天" value={Math.ceil(12/n)}/></Box>}');
    const run = await live(program);
    const control = run.current().controls.get("root/i0")!;
    expect(control.slot).toBeUndefined();
    run.change(control, 6);
    await vi.waitFor(() => expect(run.current().state).toEqual([6]));
    expect(run.tasks).toHaveLength(3);
    expect(run.tasks[1].event).toEqual({ path: control.path, value: 6 });
    expect(run.current().tree.children[2]).toMatchObject({ p: { value: 2 } });
    run.change(run.current().controls.get("root/i1")!, "click");
    await vi.waitFor(() => expect(run.errors[0]).toMatch(/类型/));
    expect(run.current().state).toEqual([6]);
    run.close();
  });

  it("enforces source identity and version before any request reaches a Worker", async () => {
    expect(dataFor(undefined, grant)).toBeUndefined();
    expect(dataFor(binding, grant)).toBe(grant.json);
    for (const wrong of [undefined, { ...grant, ref: "other" }, { ...grant, sourceMessageId: "other" }, { ...grant, revision: "v2" }]) {
      expect(() => dataFor(binding, wrong)).toThrow("数据已失效");
      const run = await live(compile("function Panel(){return <Text>test</Text>}", binding), wrong);
      expect(run.errors).toEqual(["数据已失效"]);
      expect(run.tasks).toEqual([]);
      run.close();
    }
  });

  it("keeps exact filters aligned across local calculations, a paged table and a full-result aggregate", async () => {
    const program = compile('function Orders({data}){const [region,setRegion]=useState("华东");' +
      'const filters=[{column:"region",operator:"eq",value:region},{column:"product",operator:"eq",value:"手机"}];' +
      'const rows=data.rows.filter(r=>filters.every(f=>r[f.column]===f.value));return <Box>' +
      '<Select label="区域" value={region} options={[{label:"华东",value:"华东"},{label:"华东一区",value:"华东一区"}]} onChange={setRegion}/>' +
      '<Metric label="当前小表" value={rows.reduce((sum,r)=>sum+r.sales,0)}/>' +
      '<Metric label="全量" datasetRef="result" filters={filters} aggregate={{op:"sum",column:"sales"}}/>' +
      '<Table datasetRef="result" filters={filters} sort={{column:"sales",direction:"desc"}} pageSize={1}/></Box>}', binding);
    const run = await live(program, grant);
    const check = (region: string, sales: number) => {
      const filters = [{ column: "region", operator: "eq", value: region }, { column: "product", operator: "eq", value: "手机" }];
      const children = run.current().tree.children;
      expect(children[1]).toMatchObject({ p: { value: sales } });
      expect(children[2]).toMatchObject({ p: { filters, aggregate: { op: "sum", column: "sales" } } });
      expect(children[3]).toMatchObject({ p: { filters, pageSize: 1, sort: { direction: "desc" } } });
    };
    check("华东", 30);
    run.change(run.current().controls.get("root/i0")!, "华东一区");
    await vi.waitFor(() => expect(run.current().state).toEqual(["华东一区"]));
    check("华东一区", 90);
    expect(run.errors).toEqual([]);
    run.close();
  });

  it("rejects invalid queries in the host and protects read-only data", async () => {
    const invalid = compile('function Panel(){return <Table datasetRef="result" pageSize={20} filters={[{column:"region",operator:"contains",value:"华东"}]}/>}', binding);
    const output = await evaluate(guest, { program: invalid, json: grant.json });
    expect(() => frame(output, invalid, grant)).toThrow("筛选条件无效");
    const writer = compile('function Panel({data}){data.rows[0].sales=999;return <Text>test</Text>}', binding);
    await expect(evaluate(guest, { program: writer, json: grant.json })).rejects.toThrow();
  });

  it("accepts only bounded decimal settings on metrics and authorized columns", async () => {
    const program = compile('function Panel(){return <Box><Metric label="合计" value={0} decimals={0}/>' +
      '<Table datasetRef="result" pageSize={1} filters={[]} decimals={{sales:6}}/></Box>}', binding);
    const output = await evaluate(guest, {program, json:grant.json});
    expect(frame(output, program, grant).tree.children).toHaveLength(2);
    const [metric, table] = output.tree.children;
    for (const bad of [-1, 7, 0.5, "2", true, null, NaN, Infinity]) {
      metric.p.decimals = bad;
      expect(() => frame(output, program, grant)).toThrow();
      metric.p.decimals = 2;
      table.p.decimals = {sales:bad};
      expect(() => frame(output, program, grant)).toThrow();
      table.p.decimals = {sales:2};
    }
    for (const bad of [null, 2, [], {salary:2}, {sales:2,unknown:1}, {constructor:2}]) {
      table.p.decimals = bad;
      expect(() => frame(output, program, grant)).toThrow();
    }
  });

  it("passes user-provided document text as inert read-only data to Diff", async () => {
    const doc = { ...binding, ref: "document" };
    const text = { original: "原稿\n<Slider/>", revised: "修订稿\n第二行" };
    const program = compile('function Panel({data}){return <Diff before={data.original} after={data.revised}/>}', doc);
    const run = await live(program, { ...doc, json: JSON.stringify(text), url: "/fixture" });
    expect(program.source).not.toContain("第二行");
    expect(run.current().tree).toMatchObject({ type: "Diff", p: { before: text.original, after: text.revised } });
    run.close();
  });
});
