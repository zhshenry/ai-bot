import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basic, compile, parseAnswer } from "./compile.ts";
import { dataFor, dataset, orders, pageOf, serialized, summary } from "./data.ts";
import { evaluate } from "./runtime.ts";
import { answer, examples, holdoutExamples } from "./samples.ts";
import { fromMarkdown } from "mdast-util-from-markdown";
import { presentMarkdown, trialOverview } from "./presentation.ts";
import { clock } from "./time.ts";
import { pilot, remaining } from "../../../../../tests/evals/intelligent-ui/cases.ts";
import { session } from "./session.ts";
import { frame } from "./validate.ts";

const guest = readFileSync(new URL("guest.txt", import.meta.url), "utf8");
const run = task => evaluate(guest, task);
const samples = examples();
const block = a => a.blocks.find(b => b.kind === "interactive");
const programOf = (id, mode = "standard") => block(samples.find(s => s.id === id)[mode]).program;
const render = async (program, state, json = dataFor(program.binding, program.binding)) =>
  frame(await run({program, state, json}), program, program.binding, state);
const nodes = tree => typeof tree === "string" ? [] : [tree, ...tree.children.flatMap(nodes)];
const values = view => nodes(view.tree).filter(n => n.type === "Metric").map(n => n.p.value);
const query = view => nodes(view.tree).find(n => n.type === "Table").p;

test("only completed top-level blocks run and unsupported versions stop", async () => {
  const code = '```aibot-ui title="测试"\nfunction Test(){return <Text>ok</Text>}\n```';
  const a = parseAnswer("开头\n\n" + code + "\n\n结尾");
  assert.deepEqual(a.blocks.map(b => b.kind), ["markdown", "interactive", "markdown"]);
  assert.equal(a.text, "开头\n\n结尾");
  assert.equal(block(a).program.version, 1);
  assert.equal(block(parseAnswer(code.slice(0,-2))).program, undefined);
  assert.equal(block(parseAnswer("`" + code)).program, undefined);
  assert.equal(block(parseAnswer("`" + code + "`")).program.version, 1);
  assert.equal(block(parseAnswer("````markdown\n" + code + "\n````")), undefined);
  assert.equal(block(parseAnswer(code.replace(/^/gm, "> "))), undefined);
  assert.equal(block(parseAnswer(code.replace('title=', 'data="orders_q3" title='))).program, undefined);
  await assert.rejects(run({program: {...block(a).program, version: 2}}), /版本/);
});

test("root slots, child components, list keys and React aliases", async () => {
  const decl = "const [n,setN]=useState(1)";
  for (const bad of [`if (1) {${decl}}`, `for(let i=0;i<2;i++){${decl}}`, `if(false)return null; ${decl}`,
    `function Child(){${decl};return <Text/>}`, `const v=()=>useState(1)`, `const hook=useState`,
    "const n=Math.random()", "const n=new Date()", "fetch('')", "import('react')"]) {
    assert.throws(() => compile(`function Root(){${bad};return <Box/>}`), bad);
  }
  const program = compile(`import React,{useMemo} from "react"
    export default function Root(){
      const [n,setN]=React.useState(1)
      function times(x){ return x*2 }
      function Item({x}){return <span>{times(x)}</span>}
      const rows=useMemo(()=>n===1?[3,1]:[1,3],[n])
      return <div>{rows.map(x=><Item key={x} x={x}/>)}</div>
    }`);
  const before = await render(program), after = await render(program,[2]);
  assert.equal(before.tree.children[0].path, after.tree.children[1].path);
  assert.deepEqual(before.tree.children[0].children, ["6"]);
  assert.deepEqual(before.tree, (await render(program)).tree);
});

test("direct binding, passthrough, shadowing, event adaptation, sequential updates and spoof rejection", async () => {
  for (const id of ["work-1","work-2","work-3"]) {
    const view = await render(programOf(id));
    assert.equal([...view.controls.values()][0].slot, id === "work-3" ? undefined : 0);
  }
  const shadow = compile(`function Main(){const [n,setN]=useState(3)
    function Sub({setN}){return <Slider label="n" min={0} max={8} step={1} value={n} onChange={v=>setN(v)}/>}
    return <Sub setN={v=>setN(v+1)}/> }`);
  assert.equal((await render(shadow)).tree.slot, undefined);
  const program = compile(`function Main(){const [n,setN]=useState(2)
    return <input type="range" value={n} onChange={({target:{value},currentTarget:t})=>{
      setN(Number(value));setN(prev=>prev+t.valueAsNumber)
    }}/> }`);
  const view = await render(program);
  assert.equal(view.tree.slot, undefined);
  const update = await run({program, state: view.state, event: {path: view.tree.path, value: 7}});
  assert.deepEqual(update.state, [14]);
  await assert.rejects(render(compile(`function Main(){return <Slider onChange={{type:"set_slot",slot:0}}/>}`)));
  await assert.rejects(render(compile(`function Main(){return <Text href="bad"/>}`)));
});

test("session keeps last valid state after timeout and rejects stale control instances", async () => {
  const program = compile(`function Main(){const [n,setN]=useState(2)
    if(n===4) while(true){}
    return <Slider min={1} max={10} step={1} label="n" value={n} onChange={setN}/> }`);
  const snapshots = [];
  let done, calls = 0;
  const wait = () => new Promise(resolve => { done = resolve; });
  const active = session(program, undefined, v => { snapshots.push(v); done?.("ok"); }, e => done(e),
    task => {calls++;return run(task);});
  await active.render();
  const first = snapshots[0].tree;
  let response = wait();
  active.change(first, 3);
  assert.equal(await response, "ok");
  active.change(first, 2);
  active.change(snapshots.at(-1).tree, 3.5);
  assert.equal(calls, 2);
  response = wait();
  active.change(snapshots.at(-1).tree, 4);
  assert.match(await response, /超时/);
  await active.render();
  assert.deepEqual(snapshots.at(-1).state,[3]);
  active.close();
  active.change(snapshots.at(-1).tree, 5);
  assert.equal(calls, 4);
  assert.deepEqual((await render(program)).state,[2]);
});

test("fixed work answers, all slider positions and the frozen generator's rounding defect", async () => {
  for (const mode of ["standard","replay"]) {
    const wrong = [];
    for (let pct=0;pct<=60;pct++) {
      const actual = values(await render(programOf("work-1",mode),[pct]));
      const exact = 75 + Math.floor(3 * pct / 4);
      if (actual[0] !== exact || actual[1] !== Math.abs(100-exact)) wrong.push([pct,actual[0],exact]);
    }
    assert.deepEqual(wrong, mode === "standard" ? [] : [[36,101,102]]);
    for (let n=1;n<=10;n++) {
      assert.deepEqual(values(await render(programOf("work-2",mode),[n])),
        [12*n, mode === "standard" ? Math.abs(12*n-75) : 12*n-75]);
    }
  }
  for (let n=1;n<=8;n++) {
    const days = [12,6,4,3,3,2,2,2][n-1];
    assert.deepEqual(values(await render(programOf("work-3"),[n])),[days,12-(days-1)*n]);
  }
});

test("detail rows independently reproduce each summary and all combinations", async () => {
  const all = [];
  for (let page=0;page<100;page++) all.push(...pageOf({datasetRef: orders.ref, filters: [], pageSize:50}, page, orders).rows);
  assert.equal(new Set(all.map(r=>r.id)).size,5000);
  for (const row of summary.summary) {
    const group = all.filter(r=>r.product===row.product && r.region===row.region);
    assert.equal(group.length,row.n);
    assert.equal(group.reduce((s,r)=>s+r.sales,0),row.sales);
  }
  for (const region of ["","华东","华东一区","华南"]) for (const product of ["","手机","电脑"]) {
    const filtered = all.filter(r=>(!region || r.region===region) && (!product || r.product===product));
    const count = filtered.length, sales = filtered.reduce((s,r)=>s+r.sales,0);
    for (const id of ["order-1","order-2","order-3"]) {
      const view = await render(programOf(id), [region,product]);
      const vals = values(view);
      assert.deepEqual(vals.slice(0,2),[sales,count]);
      if (id==="order-2") assert.equal(vals[2],(sales/count).toFixed(2));
      if (id==="order-3") assert.equal(vals[2],"未提供");
      const p = pageOf(query(view),0,orders);
      assert.equal(p.total,count);
      const sorted = id==="order-2" ? filtered.toSorted((a,b)=>b.sales-a.sales || a.id-b.id) : filtered;
      assert.deepEqual(p.rows,sorted.slice(0,5));
    }
    const original = await render(programOf("order-3","replay"),[region||"all",product||"all"]);
    assert.deepEqual(values(original),[sales,count,"未提供"]);
    assert.ok(!nodes(original.tree).some(n=>n.type==="Table"));
  }
});

test("scope, revision, filters and sort fail closed", async () => {
  const view = await render(programOf("order-1"));
  const q = query(view);
  for (const invalid of [undefined, {...orders,revision:"stale"}, {...orders,ref:"other"}]) {
    assert.throws(()=>pageOf(q,0,invalid));
    assert.throws(()=>frame(view,programOf("order-1"),invalid));
  }
  for (const bad of [{filters:[{column:"region",operator:"contains",value:"华东"}]},
    {filters:[{column:"unknown",operator:"eq",value:""}]}, {pageSize:5000}, {sort:{column:"cost",direction:"desc"}}]) {
    assert.throws(()=>pageOf({...q,...bad},0,orders));
  }
});

test("precomputed non-additive values require the exact filter and version", async () => {
  const program = compile(`function Main({data}) {
    const [region,setRegion]=useState("华东")
    const row=data.exact.find(r=>r.region===region && r.revision===data.revision)
    return <Box>{["去重","中位数","P95"].map(label=>
      <Metric key={label} label={label} value={row ? row[label] : "当前数据无法计算"}/>)}</Box>
  }`, orders);
  const json=JSON.stringify({revision: orders.revision,exact:[
    {region:"华东",revision:orders.revision,去重:160,中位数:45,P95:81},
    {region:"华南",revision:"stale",去重:10,中位数:15,P95:21},
  ]});
  assert.deepEqual(values(await render(program,undefined,json)),[160,45,81]);
  for (const region of ["华东一区","华南",""]) {
    assert.deepEqual(values(await render(program,[region],json)),Array(3).fill("当前数据无法计算"));
  }
});

test("all six unmodified responses account for all three unsupported component combinations", async () => {
  const original=examples(basic).slice(0,6);
  const failures=original.filter(s=>block(s.replay).issue).map(s=>[s.id,block(s.replay).issue.split(" ").at(-1)]);
  assert.deepEqual(failures,[["order-1","Button、Chart"],["order-2","Tabs、Chart"]]);
  assert.deepEqual(original.filter(s=>block(s.replay).program?.omittedChart).map(s=>s.id),["work-3"]);
  const program=block(original[2].replay).program;
  assert.match(samples[2].replay.raw, /<Chart type="bar"/);
  assert.doesNotMatch(program.source, /Chart|\.map\(/);
  assert.deepEqual(values(await render(program)),[175,3,70]);
  for (const [i,days] of [12,6,4,3,3,2,2,2].entries()) {
    const daily=35*(i+1);
    assert.deepEqual(values(await render(program,[i+1])),[daily,days,420-(days-1)*daily]);
  }
});

test("a display omission cannot hide callbacks, unsupported controls, missing bindings or an empty result",async()=>{
  const limited=source=>compile(source,undefined,basic);
  const chart='<Chart type="line" data={[]} xKey="x" yKey="y" />';
  const wrap=child=>`function Main(){const [n,setN]=useState(2)
    return <Box><Slider label="n" min={1} max={3} step={1} value={n} onChange={setN}/>
      <Metric label="n" value={n}/>${child}</Box>}`;
  assert.deepEqual(values(await render(limited(wrap(chart)))),[2]);
  for (const other of [chart.replace('/>', 'onClick={setN}/>'), chart.replace('/>', 'formatter={v=>v}/>'),
    chart.replace('[]','setN(3)'),chart.replace('[]','fetch("test")'),chart.replace('[]','useState(0)'),
    chart.replace('/>','>danger</Chart>'), chart+'<Button/>', chart+'<Mystery/>', chart+'<Table/>',
    chart.replace('/>', '{...props}/>')]) assert.throws(()=>limited(wrap(other)));
  assert.throws(()=>limited(`function Main(){return <Box>${chart}</Box>}`));
  await assert.rejects(render(limited(wrap(chart).replace('<Metric label="n" value={n}/>','{n===3 && <Metric label="n" value={n}/>}'))),/缺少图表/);
});

test("compact views keep the original answer and never summarize a requested or fenced table",()=>{
  const item=samples[2].replay;
  const overview=trialOverview(item.text,item.question);
  assert.deepEqual(overview.steps,[1,2,3,4,5,6,7,8]);
  assert.match(overview.lead,/共需 3 天/);
  assert.ok(!overview.lead.includes("|"));
  assert.equal(trialOverview(samples[1].replay.text,samples[1].replay.question).steps.length,10);
  assert.equal(trialOverview(item.text,"请给对照表"),undefined);
  assert.equal(trialOverview(item.text,"请整理成一张表"),undefined);
  assert.equal(trialOverview(item.text+"\n\n| A | B |\n|---|---|\n| 1 | 5 |",""),undefined);
  assert.equal(trialOverview("注意事项不能省略\n\n"+item.text,""),undefined);
  assert.equal(trialOverview("```md\n"+item.text+"\n```",""),undefined);
  assert.equal(trialOverview(item.text.replace("| 4 | 140","| 6 | 140"),""),undefined);
  assert.match(item.text,/\| 8 \| 280/);
  assert.doesNotMatch(item.text,/DaysCalc/);
});

test("CJK emphasis is repaired in prose only and streams without raw formatting marks",()=>{
  function show(value,limit) {
    const tree=fromMarkdown(value);
    presentMarkdown(limit)(tree,{value});
    return tree.children[0].children;
  }
  const original=trialOverview(samples[2].replay.text,"").lead;
  const parts=show(original);
  assert.equal(parts[0].type,"strong");
  assert.match(parts[0].children[0].value,/共需 3 天。$/);
  assert.match(parts[1].value,/^其中/);
  assert.equal(show(original,2)[0].children[0].value,"初始");
  assert.equal(show("`**示例。**中文`")[0].type,"inlineCode");
  assert.equal(show("\\*\\*示例。\\*\\*中文")[0].type,"text");
  assert.equal(show("**普通加粗**。")[0].type,"strong");
  assert.equal(show("**未闭合")[0].value,"**未闭合");
});

test("all standard scenes and the six work and sales replays render with the full component set", async () => {
  assert.equal(samples.length,12);
  for (const sample of samples) {
    const view=await render(block(sample.standard).program);
    assert.ok(view.controls.size);
  }
  for (const sample of samples.slice(0,6)) {
    const program=block(sample.replay).program;
    assert.ok(!program.omittedChart);
    assert.ok((await render(program)).controls.size);
  }
  const work=nodes((await render(programOf("work-3","replay"))).tree);
  assert.deepEqual(work.find(n=>n.type==="Chart").p.data.map(r=>r.天数),[12,6,4,3,3,2,2,2]);
});

test("real local button updates both filters and chart, metric and table agree on every selection", async () => {
  const program=programOf("order-1","replay"), view=await render(program);
  const buttons=[...view.controls.values()].filter(n=>n.type==="Button");
  assert.equal(buttons.length,2);
  for(const [i, expected] of [["华东","电脑"],["__all__","__all__"]].entries()){
    assert.equal(buttons[i].slot,undefined);
    const next=await run({program,state:view.state,json:serialized,event:{path:buttons[i].path,value:"click"}});
    assert.deepEqual(next.state,expected);
  }
  for(const region of ["__all__","华东","华东一区","华南"]) for(const product of ["__all__","手机","电脑"]){
    const v=await render(program,[region,product]);
    const chart=nodes(v.tree).find(n=>n.type==="Chart").p;
    const filtered=summary.summary.filter(r=>(region==="__all__"||region===r.region)&&(product==="__all__"||product===r.product));
    assert.deepEqual(chart.data.map(r=>r[chart.yKey]),filtered.map(r=>r.sales));
    assert.deepEqual(values(v),[filtered.reduce((total,r)=>total+r.sales,0),pageOf(query(v),0,orders).total]);
  }
  for (const [region,sales,count] of [["华东",135000,2100],["华东一区",26000,500],["华南",149000,2400],["__all__",310000,5000]]) {
    const regionView=await render(programOf("order-2","replay"),[region]);
    assert.deepEqual(values(regionView),[sales,count,(sales/count).toFixed(2)]);
    assert.equal(nodes(regionView.tree).some(n=>n.type==="Table"),false);
  }
});

test("only typed charts and local controls render, bindings do not cross datasets",async()=>{
  const code=component=>`function Test(){return ${component}}`;
  const chart=type=>`<Chart type="${type}" xKey="name" yKey="amount" data={[{name:"A",amount:42}]}/>`;
  for (const type of ["line","pie","bar"]) assert.equal((await render(compile(code(chart(type))))).tree.p.type,type);
  for (const item of [chart("pie").replace("42","-1"),chart("bar").replace("42","NaN"),chart("custom"),
    chart("line").replace("/>",'formatter={fn}/>'),'<Button onClick={()=>{}} href="x">Go</Button>',
    '<Button onChange={()=>{}}>Go</Button>', '<Tabs options={[]} value="" onChange={()=>{}}/>',
    '<RangeBar start={10} end={2}/>', '<Diff before={0} after="ok"/>']) {
    await assert.rejects(async()=>render(compile(code(item))));
  }
  assert.throws(()=>compile(code("<Table/>"),dataset("terms")));
  assert.throws(()=>dataFor(dataset("terms"),dataset("release")));
  assert.throws(()=>dataFor({...orders,ref:"__proto__"},{...orders,ref:"__proto__"}));
  assert.equal(block(parseAnswer('```aibot-ui data="terms"\nfunction T(){return <Text/>}\n```',orders)).program,undefined);
});

test("documents preserve both original texts, code fences and the difference",async()=>{
  for(const sample of samples.slice(6,9)){
    const program=block(sample.standard).program;
    const source=JSON.parse(dataFor(program.binding,program.binding));
    const diff=nodes((await render(program)).tree).find(n=>n.type==="Diff");
    assert.deepEqual(diff.p,{before:source.original,after:source.revised});
    for (const key of ["original","revised"]) {
      const only=nodes((await render(program,[key])).tree);
      assert.deepEqual(only.find(n=>n.type==="Text").children,[source[key]]);
      assert.ok(!only.some(n=>n.type==="Diff"));
    }
  }
});

test("overlap, disjoint offices, date rollover, local gaps and repeated times agree with UTC",async()=>{
  const point=clock(), ny="America/New_York", lon="Europe/London", sha="Asia/Shanghai";
  for(const [date,hour,early,late] of [["2026-03-08","02:30","06:30","07:30"],["2026-11-01","01:30","05:30","06:30"]]) {
    const local=date+"T"+hour;
    assert.throws(()=>point.toInstant(local,ny),/当地时间/);
    assert.equal(point.toInstant(local,ny,"earlier"),Date.parse(date+"T"+early+"Z"));
    assert.equal(point.toInstant(local,ny,"later"),Date.parse(date+"T"+late+"Z"));
    await assert.rejects(render(compile(`function T(){return <Text>{time.toInstant("${local}","America/New_York")}</Text>}`)),/当地时间/);
  }
  assert.throws(()=>point.toInstant("2026-02-30T12:00",lon));
  assert.throws(()=>point.toInstant("2026-03-30T12:00","Bad/Zone"));
  assert.deepEqual(point.toLocal(Date.parse("2026-03-13T13:00Z"),ny),{date:"2026-03-13",time:"09:00",offsetMinutes:-240});
  for (const [id, date, a, b, shift, expected] of [
    ["time-1","2026-03-06",lon,ny,"day",3],["time-1","2026-03-13",lon,ny,"day",4],
    ["time-2","2026-03-30",sha,lon,"day",0],["time-3","2026-10-30",lon,ny,"day",4],
    ["time-3","2026-03-06",lon,ny,"day",3],["time-1","2026-03-13",lon,ny,"night",4]]) {
    const view=await render(programOf(id),[date,a,b,shift]);
    const bars=nodes(view.tree).filter(n=>n.type==="RangeBar").map(n=>n.p);
    assert.deepEqual(values(view),[expected]);
    assert.equal(bars.length,expected?3:2);
    if (expected) {
      assert.equal(bars[2].start,Math.max(bars[0].start,bars[1].start));
      assert.equal(bars[2].end,Math.min(bars[0].end,bars[1].end));
      assert.equal(bars[2].end-bars[2].start,expected*3600000);
    }
    if (shift==="night") assert.equal(bars[0].end,Date.parse("2026-03-14T06:00Z"));
  }
});

test("all 20 first answers and the four controls keep separate denominators",async()=>{
  const saved=JSON.parse(readFileSync(new URL("../evidence/p0-generation-20261226.json",import.meta.url),"utf8"));
  const cases=[...pilot,...remaining];
  assert.deepEqual(saved.baseline.rows.map(r=>r.id),cases.map(t=>t.id));
  for(const [batch,count,passed] of [[saved.baseline,9,8],[saved.control,3,3]]) {
    let attempts=0,ok=0;
    for (const row of batch.rows) {
      const testCase=cases.find(t=>t.id===row.id);
      const ui=block(answer(testCase.question,row.answer,testCase.ref));
      if (!ui) continue;
      assert.ok(testCase.expectUi);
      attempts++;
      if (!ui.program) { assert.equal(row.id,"time-2"); assert.match(ui.issue,/未完成/); continue; }
      const v=await render(ui.program);
      assert.ok(v.controls.size);
      if (row.id.startsWith("doc-")) {
        const source=JSON.parse(dataFor(ui.program.binding,ui.program.binding));
        const diff=nodes((await render(ui.program,["diff"])).tree).find(n=>n.type==="Diff");
        assert.deepEqual(diff.p,{before:source.original,after:source.revised});
        for (const option of [...v.controls.values()][0].p.options.filter(o=>o.value!=="diff")) {
          const tree=(await render(ui.program,[option.value])).tree;
          const text=nodes(tree).filter(n=>n.type==="Text").flatMap(n=>n.children);
          assert.ok(text.includes(["original","old"].includes(option.value)?source.original:source.revised));
        }
      }
      if (row.id==="time-2") {
        assert.deepEqual(values(v),[0]);
        assert.deepEqual(values(await render(ui.program,["2026-03-13","Europe/London","America/New_York"])),[180]);
      }
      if (row.id==="time-3") {
        assert.deepEqual(values(v),[4]);
        assert.deepEqual(values(await render(ui.program,["2026-03-06"])),[3]);
      }
      ok++;
    }
    assert.deepEqual([attempts,ok],[count,passed]);
  }
});

test("frozen holdout: all 10 outputs are accounted for without implicit grants or guessing zone order",async()=>{
  const items=holdoutExamples();
  const attempts=items.filter(t=>block(t.replay));
  assert.equal(items.length,10);
  assert.deepEqual(attempts.map(t=>t.id),["h-work-a","h-work-b","h-order-a","h-order-b","h-doc","h-time"]);
  assert.deepEqual(attempts.filter(t=>block(t.replay).program).map(t=>t.id),["h-work-a","h-work-b","h-order-a","h-order-b"]);
  for(const t of attempts.slice(4)) assert.match(block(t.replay).issue,/没有声明数据引用/);
  assert.match(items[5].replay.raw,/london = data\.zones\[0\]/);
  assert.equal(JSON.parse(dataFor(dataset("offices"),dataset("offices"))).zones[0],"Asia/Shanghai");
  assert.match(items[6].replay.text,/130/);
  for (const n of [135000,26000,149000]) assert.ok(items[7].replay.text.includes(String(n)));
  assert.match(items[8].replay.text,/useState/);
  assert.match(items[9].replay.text,/```html/);
});

test("desktop stream: partial headers, real closing lines, final revisions and duplicate pages",async()=>{
  const {begin}=await import("./desktop-server.ts");
  assert.equal(begin("普通提问"),undefined);
  const turn=begin("装配效率");
  const src="正文。\n\n````aibot-ui title=\"效率\"\nfunction Trial(){return <Text>完成</Text>}\n````";
  for(const ch of src) {
    const snap=turn.project("a",ch,false,false);
    if (snap) {
      assert.doesNotMatch(snap.text,/function Trial|aibot-ui/);
      assert.equal(snap.blocks?.find(b=>b.kind==="interactive")?.program,undefined);
    }
  }
  const first=block(turn.project("a","\n",false,false));
  assert.ok(first.program);
  assert.equal(block(turn.project("a","结尾。",false,false)).program,first.program);
  const stored=turn.project("a",src+"\n结尾。",true,false);
  assert.equal(block(stored).program,first.program);
  assert.equal(stored.text,"正文。\n\n结尾。");
  assert.deepEqual(turn.project("b",src,true,true),{text:"正文。"});
  assert.equal(block(turn.project("c",src.slice(0,-1),true,false)).program,undefined);
  assert.equal(block(turn.project("d",src.replace("title=",'data="terms" title='),true,false)).program,undefined);
  assert.equal(turn.project("e","普通正文",true,false),undefined);
  assert.equal(turn.project("f","`````md\n"+src+"\n`````",true,false).blocks,undefined);
});

test("binding retest: declarations, independent prose, denial and ordinary answers",async()=>{
  const rows=holdoutExamples("binding").map(item=>item.replay);
  assert.equal(rows.length,10);
  assert.deepEqual(rows.filter(block).map(t=>block(t).program.binding?.ref),
    ["release","notice","offices","offices","orders_q3",undefined]);
  assert.equal(rows.filter(t=>block(t)&&t.blocks.some(b=>b.kind==="markdown")).length,5);
  assert.equal(rows[0].text,"此回答缺少可用的文字结论。");
  assert.match(rows[6].text,/^24$/);
  assert.match(rows[7].text,/上海、伦敦、纽约/);
  assert.match(rows[8].text,/```html/);
  assert.match(rows[9].text,/18/);
  for(const t of rows.slice(0,5)) {
    assert.equal(block(parseAnswer(t.raw)).program,undefined);
    assert.equal(block(parseAnswer(t.raw.replace(/ data="\w+"/,""),t.grant)).program,undefined);
    assert.equal(block(parseAnswer(t.raw,dataset("terms"))).program,undefined);
    assert.doesNotMatch(t.text,/aibot-ui|function |<Box/);
  }
});

test("binding retest: both documents preserve exact originals, revisions and diffs",async()=>{
  for(const t of holdoutExamples("binding").slice(0,2)){
    const program=block(t.replay).program;
    const input=JSON.parse(dataFor(program.binding,t.replay.grant));
    const tabs=[...(await render(program)).controls.values()][0];
    assert.deepEqual(tabs.p.options.map(o=>o.value),["original","revised","diff"]);
    for(const {value} of tabs.p.options){
      const tree=nodes((await render(program,[value])).tree);
      if(value==="diff") assert.deepEqual(tree.find(n=>n.type==="Diff").p,{before:input.original,after:input.revised});
      else assert.ok(tree.some(n=>n.type==="Text" && n.children.join("")===input[value]));
    }
  }
});

test("binding retest: four dates for each pair in all six city orders",async()=>{
  const rows=holdoutExamples("binding");
  for(const [index,start,expected] of [[2,"2026-03-30",[4,5,4,5]],[3,"2026-10-30",[2,2,3,2]]]){
    const program=block(rows[index].replay).program;
    const input=JSON.parse(dataFor(program.binding,rows[index].replay.grant));
    const zones=input.zones;
    for(const a of zones) for(const b of zones) if(a!==b){
      const json=JSON.stringify({...input,zones:[a,b,zones.find(z=>z!==a&&z!==b)]});
      const initial=await render(program,undefined,json);
      assert.deepEqual(initial.state,[start]);
      assert.deepEqual([...initial.controls.values()][0].p.options.map(o=>o.value),input.dates);
      for(const [i,date] of input.dates.entries()){
        const view=await render(program,[date],json);
        assert.equal(parseFloat(values(view)[0]),expected[i]);
        const {start,end}=nodes(view.tree).find(n=>n.type==="RangeBar").p;
        assert.equal(end-start,expected[i]*3600000);
        assert.equal(new Date(start).toISOString().slice(0,10),date);
      }
    }
  }
});

test("binding retest: four exact detail sets and all 41 integer rates",async()=>{
  const rows=holdoutExamples("binding");
  const order=block(rows[4].replay).program, work=block(rows[5].replay).program;
  assert.deepEqual((await render(order)).state,["华东一区"]);
  assert.deepEqual((await render(work)).state,[36]);
  for(const [region,sales,n] of [["华东一区",26000,500],["华东",135000,2100],["华南",149000,2400],["全部地区",310000,5000]]){
    const view=await render(order,[region]);
    assert.deepEqual(values(view).slice(0,2),[sales,n]);
    const q=query(view);
    assert.deepEqual(q.filters,region==="全部地区"?[]:[{column:"region",operator:"eq",value:region}]);
    assert.equal(pageOf(q,0,orders).total,n);
  }
  for(let rate=0;rate<=40;rate++)assert.deepEqual(values(await render(work,[rate])),[125+Math.floor(5*rate/4)]);
});

test("holdout: check the initial states, 171 selectable values and all nine order filters",async()=>{
  const [a,b,c,d]=holdoutExamples().slice(0,4).map(t=>block(t.replay).program);
  for (const [program,initial] of [[a,[10]],[b,[32]],[c,["华南","电脑"]],[d,["手机"]]]) {
    assert.deepEqual((await render(program)).state,initial);
  }
  for (let n=10;n<=40;n++) {
    const count=48+Math.floor(12*n/25);
    assert.deepEqual(values(await render(a,[n])),[count,Math.max(65-count,0)]);
  }
  for(let n=1;n<=140;n++) {
    const days=Math.floor(279/n)+1;
    assert.deepEqual(values(await render(b,[n])),[days,280-(days-1)*n]);
  }
  const all=Array.from({length:100},(_,i)=>pageOf({datasetRef:orders.ref,filters:[],pageSize:50},i,orders).rows).flat();
  for(const [region,product] of [...summary.summary.map(r=>[r.region,r.product]),["","手机"],["","电脑"],["","全部"]]) {
    const rows=all.filter(r=>(!region || region===r.region)&&(product==="全部" || product===r.product));
    const total=rows.reduce((s,r)=>s+r.sales,0);
    const v=region?await render(c,[region,product]):await render(d,[product]);
    assert.deepEqual(values(v),region?[total,rows.length,total/rows.length]:[(total/rows.length).toFixed(2),total,rows.length]);
    const page=pageOf(query(v),0,orders);
    assert.deepEqual(page,{total:rows.length,rows:rows.slice(0,5)});
  }
});

test("the real text driver accepts a stub stream without exposing tools or chat history", async t => {
  const {generate,model} = await import("./live.ts");
  const key = process.env.OPENROUTER_API_KEY;
  const home = process.env.AI_BOT_DATA_DIR;
  process.env.OPENROUTER_API_KEY = "fixture";
  t.after(() => {
    if (key === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = key;
    if (home === undefined) delete process.env.AI_BOT_DATA_DIR;
    else process.env.AI_BOT_DATA_DIR = home;
  });
  const calls = [];
  t.mock.method(globalThis,"fetch",async (_url, init) => {
    calls.push(JSON.parse(init.body));
    const data = {id:"fixture",object:"chat.completion.chunk",created:1,model,
      choices:[{index:0,delta:{role:"assistant",content:samples[0].standard.raw},finish_reason:"stop"}],
      usage:{prompt_tokens:42,completion_tokens:19,total_tokens:61}};
    return new Response("data: " + JSON.stringify(data) + "\n\ndata: [DONE]\n\n",
      {headers:{"content-type":"text/event-stream"}});
  });
  const result=await generate("离线验证试算",undefined,AbortSignal.timeout(10000));
  assert.equal(calls.length,1);
  assert.ok(!calls[0].tools?.length);
  assert.equal(calls[0].model,model);
  assert.ok(!JSON.stringify(calls[0].messages).includes("orders_q3"));
  assert.equal(calls[0].messages.filter(m=>m.role==="user").length,1);
  assert.match(JSON.stringify(calls[0].messages),/用户明确要求表格时保留表格/);
  assert.equal(result.usage.output,19);
  assert.deepEqual(values(await render(block(result).program)),[90,10]);
  await assert.rejects(generate("停止",undefined,AbortSignal.abort()));
  assert.equal(calls.length,1);
});
