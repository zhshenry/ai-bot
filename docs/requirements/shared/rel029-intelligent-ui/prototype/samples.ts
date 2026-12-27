import { readFileSync } from "node:fs";
import { names, parseAnswer } from "./compile.ts";
import { dataset } from "./data.ts";
import { heldOut, pilot, remaining } from "../../../../../tests/evals/intelligent-ui/cases.ts";
import { bindingCases } from "../../../../../tests/evals/intelligent-ui/binding-cases.ts";
import { labels as bindingLabels } from "./desktop-cases.ts";

const work = [
  ["工单试算", "上周完成了 75 件工单，目标是 100 件。效率提升多少才能达标？",
    "按效率提升 **20%** 试算，预计完成 **90 件**，还差 **10 件**。", "工单效率试算",
    `function Estimate() {
  const [rate, setRate] = useState(20)
  const done = Math.floor(75 * (100 + rate) / 100)
  return <Box>
    <Slider label="效率提升" min={0} max={60} step={1} value={rate} unit="%" onChange={setRate} />
    <Row>
      <Metric label="预计完成" value={done} unit="件" />
      <Metric label={done > 100 ? "超出目标" : "距目标还差"} value={Math.abs(100 - done)} unit="件" />
    </Row>
    <Progress label="目标完成率" value={Math.min(done / 100, 1)} />
  </Box>
}`, "按整件向下取整，效率至少提升 **34%** 才能达标。"],
  ["人员配置", "每人每天能完成 12 件，今天要做 75 件。派几个人合适？",
    "先派 **5 人**，一天能完成 **60 件**，还差 **15 件**。", "人员与产量",
    `function Staffing() {
  const [people, setPeople] = useState(5)
  const done = people * 12
  return <Box>
    <Slider label="派工人数" min={1} max={10} step={1} value={people} unit="人" onChange={v => setPeople(v)} />
    <Row>
      <Metric label="预计完成" value={done} unit="件" />
      <Metric label={done > 75 ? "超出目标" : "距目标还差"} value={Math.abs(done - 75)} unit="件" />
    </Row>
    <Progress label="目标完成率" value={Math.min(done / 75, 1)} />
  </Box>
}`, "派 6 人还差 3 件，派 **7 人** 可以多做 9 件。"],
  ["工时计算", "420 张工单，每小时处理 35 张。每天安排几小时，几天能清完？",
    "按每天 **5 小时** 计算，需要 **3 天**，最后一天工作 2 小时。", "工时与天数",
    `function Schedule() {
  const [hours, setHours] = useState(5)
  const days = Math.ceil(420 / (hours * 35))
  return <Box>
    <Slider label="每天工作" min={1} max={8} step={1} value={hours} unit="小时" onChange={v => setHours(Math.round(v))} />
    <Row>
      <Metric label="所需天数" value={days} unit="天" />
      <Metric label="最后一天工作" value={12 - (days - 1) * hours} unit="小时" />
    </Row>
    <Progress label="首日完成率" value={hours / 12} />
    <Chart type="bar" data={[1,2,3,4,5,6,7,8].map(h => ({小时:h + " 小时", 天数:Math.ceil(12 / h)}))} xKey="小时" yKey="天数" unit="天"/>
  </Box>
}`, "总共需要 **12 小时**。每天安排 6 小时，就能在 2 天内完成。"],
];

const sales = [
  ["订单分析", "按地区和产品查看销售额和对应订单，先看华东的手机。",
    "华东手机共 **1,200 单**，销售额 **72,000 元**。", "销售额与订单", "华东", "手机",
    "切回全部地区和产品，可核对全部 **5,000 单**。"],
  ["地区筛选", "先看华东一区的平均客单价和订单，按金额从高到低排列。",
    "华东一区共有 **500 单**，平均每单 **52 元**。", "地区与客单价", "华东一区", "",
    "华东和华东一区分别统计。平均客单价按销售总额除以订单总数计算。"],
  ["客户去重", "切换地区和产品，核对销售额、去重客户数和对应订单。",
    "全部订单销售额为 **310,000 元**。汇总数据没有提供去重客户数。", "客户与订单", "", "",
    "同一客户可能下多笔订单，不能把订单数当作去重客户数。"],
];

function orderSource(i: number, region: string, product: string) {
  return `function Orders({ data }) {
  const [region, setRegion] = useState("${region}")
  const [product, setProduct] = useState("${product}")
  function options(key) {
    return ["", ...new Set(data.summary.map(row => row[key]))]
      .map(value => ({ value, label: value || "全部" }))
  }
  const filters = []
  if (region) filters.push({column: "region", operator: "eq", value: region})
  if (product) filters.push({column: "product", operator: "eq", value: product})
  const rows = data.summary.filter(row => filters.every(f => row[f.column] === f.value))
  const total = rows.reduce((sum, row) => sum + row.sales, 0)
  const count = rows.reduce((sum, row) => sum + row.n, 0)
  return <Box gap={20}>
    <Row>
      <Select label="地区" options={options("region")} value={region} onChange={setRegion} />
      <Select label="产品" options={options("product")} value={product} onChange={setProduct} />
    </Row>
    <Row>
      <Metric label="销售额" value={total} unit="元" />
      <Metric label="订单数" value={count} unit="单" />${i === 1 ? '\n      <Metric label="平均每单" value={count ? (total / count).toFixed(2) : "—"} unit="元" />' : i === 2 ? '\n      <Metric label="去重客户数" value="未提供" />' : ""}
    </Row>${i === 2 ? '\n    <Text variant="muted">当前数据无法计算去重客户数。</Text>' : ""}
    ${i === 0 ? `<Row>
      <Button onClick={() => {setRegion("");setProduct("")}}>看全部组合</Button>
      <Button onClick={() => setProduct("")}>清除产品</Button>
    </Row>
    <Chart type="bar" data={rows.map(r => ({分组:r.region + " · " + r.product, 销售额:r.sales}))} xKey="分组" yKey="销售额" unit="元"/>
    ` : ""}<Table datasetRef="orders_q3" filters={filters} pageSize={5}${i === 1 ? ' sort={{column: "sales", direction: "desc"}}' : ""} />
  </Box>
}`;
}

const compare = `function Compare({data}) {
  const [view, setView] = useState("diff")
  return <Box>
    <Tabs label="文稿视图" options={[{label:"原稿",value:"original"},{label:"修订稿",value:"revised"},{label:"差异",value:"diff"}]} value={view} onChange={setView}/>
    {view === "diff" ? <Diff before={data.original} after={data.revised}/> : <Text>{data[view]}</Text>}
  </Box>
}`;

function offices(date: string, city: string, other: string, start: string, end: string) {
  return `function Offices({data}) {
  const [date,setDate] = useState("${date}")
  const [a,setA] = useState("${city}")
  const [b,setB] = useState("${other}")
  const [shift,setShift] = useState("day")
  const cities = {"Europe/London":"伦敦","America/New_York":"纽约","Asia/Shanghai":"上海"}
  const zones = data.zones.map(value => ({value,label:cities[value]}))
  const dates = data.dates.map(value => ({value,label:value}))
  const night = shift === "night"
  const tomorrow = time.toLocal(time.toInstant(date+"T12:00","UTC")+86400000,"UTC").date
  function hours(zone) {
    return [time.toInstant(date+(night?"T22:00":"T${start}"),zone),
      time.toInstant(night?tomorrow+"T06:00":date+"T${end}",zone)]
  }
  const [s1,e1]=hours(a), [s2,e2]=hours(b)
  const from=Math.max(s1,s2), until=Math.min(e1,e2)
  function local(zone) {
    const s=time.toLocal(from,zone), e=time.toLocal(until,zone)
    return cities[zone]+" "+s.time+" – "+(s.date===e.date?"":"次日 ")+e.time
  }
  return <Box gap={16}>
    <Row>
      <Select label="日期" value={date} options={dates} onChange={setDate}/>
      <Select label="办公室 A" value={a} options={zones} onChange={setA}/>
      <Select label="办公室 B" value={b} options={zones} onChange={setB}/>
    </Row>
    <Tabs label="当地班次" options={[{label:"${start} – ${end}",value:"day"},{label:"22:00 – 次日 06:00",value:"night"}]} value={shift} onChange={setShift}/>
    <Metric label="共同工作时间" value={Math.max(0,until-from)/3600000} unit="小时"/>
    <Text>{until>from ? local(a)+"　·　"+local(b) : "两个办公室没有共同工作时间"}</Text>
    <RangeBar label={cities[a]} start={s1} end={e1}/>
    <RangeBar label={cities[b]} start={s2} end={e2}/>
    {until>from && <RangeBar label="共同时间" start={from} end={until}/>}
  </Box>
}`;
}

const extra = [
  ["doc-1","合同对比","交货期从 **10 天** 改为 **15 天**，退款新增保留发票的条件。",compare],
  ["doc-2","部署说明","启动命令改为 `pnpm start`，并新增 **Node 24** 的要求。",compare],
  ["doc-3","通知修订","周报从周一改成周三发布，新增风险清单，联系人不变。",compare],
  ["time-1","共同工作时间","3 月 6 日两地按当地 9 点到 17 点上班，伦敦与纽约有 **3 小时**重叠。",
    offices("2026-03-06","Europe/London","America/New_York","09:00","17:00")],
  ["time-2","跨城排班","3 月 30 日上海和伦敦当地 9 点到 16 点的班次**没有重叠**。",
    offices("2026-03-30","Asia/Shanghai","Europe/London","09:00","16:00")],
  ["time-3","夏令时对比","10 月 30 日两地按当地 10 点到 18 点上班，伦敦与纽约有 **4 小时**重叠。",
    offices("2026-10-30","Europe/London","America/New_York","10:00","18:00")],
];

export function answer(question: string, raw: string, ref?: string, supported = names) {
  const grant = ref ? dataset(ref) : undefined;
  return {question, raw, ...parseAnswer(raw, grant, supported), grant};
}

export function holdoutExamples(suite: "holdout" | "binding" = "holdout") {
  const rows = JSON.parse(readFileSync(new URL(`../evidence/p0b-${suite}-20261226.json`, import.meta.url), "utf8")).rows;
  const labels = ["单量增幅","任务天数","区域与产品","产品均额","合同改动","两地排班","简单计算","纯文字汇总","代码示例","独立页面"];
  return (suite === "binding" ? bindingCases : heldOut).map(({id,question,ref},index) => {
    const row = rows.find((r: {id:string}) => r.id === id);
    return {id, label:bindingLabels[id] ?? labels[index], replay:{...answer(question,row.answer,ref), usage:row.usage,
      review:id === "b-release" ? "原回答只有交互卡片，缺少可供复制和导出的文字结论。" :
        id === "h-time" ? "原回答还把时区列表前两项当成伦敦和纽约，实际是上海和伦敦。此题未通过。" : undefined}};
  });
}

export function examples(supported = names) {
  const baseline = JSON.parse(readFileSync(new URL("../evidence/p0-generation-20261226.json", import.meta.url), "utf8")).baseline;
  function scene(id: string, label: string, before: string, title: string, code: string, after = "", question?: string) {
    const item = [...pilot,...remaining].find(t => t.id === id)!;
    const original = baseline.rows.find((r: {id: string}) => r.id === id);
    const fence = '```aibot-ui title="' + title + '"' + (item.ref ? ' data="' + item.ref + '"' : "");
    const review = id === "work-1" ? "核对发现，提升 36% 时原公式向下取整得到 101 件，准确值为 102 件。回放保留原公式。" :
      id === "order-2" ? "原回答按产品排名，未生成用户要求的逐笔订单。" :
      id === "order-3" ? "这份原始回答只展示了汇总，未生成订单明细。" : undefined;
    return {id, label, standard: answer(question ?? item.question, [before, "", fence, code, "```", "", after].join("\n"), item.ref, supported),
      replay: {...answer(original.question, original.answer, item.ref, supported), review}};
  }
  return [
    ...work.map(([label, q, pre, title, code, post], i) => scene("work-"+(i+1),label,pre,title,code,post,q)),
    ...sales.map(([label, q, pre, title, region, product, post], i) =>
      scene("order-"+(i+1),label,pre,title,orderSource(i,region,product),post,q)),
    ...extra.map(([id,label,pre,code]) => scene(id,label,pre,label,code)),
  ];
}
