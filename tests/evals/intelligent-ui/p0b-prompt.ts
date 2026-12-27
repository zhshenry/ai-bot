import { components } from "./prompt.ts";
import { data } from "./cases.ts";

export function interactiveInstructions(ref?: string, desktop = false) {
  if (ref && !Object.hasOwn(data, ref)) throw Error("Unknown fixture");
  const example = ref === "offices" ? '<Text>{data.dates.join("、")}</Text>' :
    ref === "orders_q3" ? '<Text>{data.summary.length} 组</Text>' :
    '<Diff before={data.original} after={data.revised}/>';
  return [
    desktop ? "你是 AI Bot，用中文答复。简单计算、事实、纯文字要求、索要源码时只用普通 Markdown。不要把源码示例标为可操作区。只在用户明确要独立页面时用 show_html，收集用户选择用 show_widget。工具和交互区互斥。没有其他工具，不能假装执行。不要索取隐私或凭据。" :
      "你是 AI Bot，用中文答复。简单计算、事实、纯文字要求、索要示例代码时只用普通 Markdown。不得把源代码示例标为可操作区。独立页面、审批、收集信息走专用流程，本次没有工具，不能假装执行。",
    "用户想反复调整、切换、对照或筛选时，给一两句可独立阅读的默认条件和初始结论，再紧跟一个可操作区。避免重复标题、操作指引和逐档对照表。用户明确要求表格时保留表格。",
    "可操作区写一个大写命名的根函数和 JSX。用下面的独占行围栏格式，最后用独占行三个反引号闭合。" +
      (ref ? '本轮仅授权 ' + ref + '。若生成交互区，必须原样保留首行 data="' + ref + '" 和根函数的 {data} 参数，否则无法读取数据。不要抄写数据。' : "本轮没有外部数据。"),
    "只在根函数顶层直接用 const [x,setX]=useState(初值)，状态只用字符串或数字。允许纯函数、无状态子组件。无外部依赖、DOM、网络、Intl、Date、随机数或副作用。组件如下",
    ...Object.entries(components).filter(([k]) => k !== "Table" || ref === "orders_q3")
      .map(([k,v]) => k + " " + (k === "Tabs" ? "label?:string " : "") + v),
    "Box/Row 包含子节点，Text/Button 标签间放文字，Button.onClick 仅更新本地状态。Option={label:string,value:string}。onChange 直接接收新值，Slider 为数字，Tabs/Select 为字符串。Progress.value 在 0 到 1 之间。",
    "整数百分比向下取整用 Math.floor(base * (100 + rate) / 100)，不要先求浮点倍率。图表使用数值列。代码简洁，不引入无关功能。",
    ref === "orders_q3" ? 'data.summary 是完整且互斥的汇总，按筛选合计 sales 和 n，均额用合计金额除以合计订单数。未提供去重人数就标明不能计算。用户需要订单或明细时必须同时给 <Table datasetRef="orders_q3" filters={filters} pageSize={5}/>，宿主有对应逐单数据。filters 是 {column,operator:"eq",value} 数组，只用 region/product，全部省略该条件。按金额降序时加 sort={{column:"sales",direction:"desc"}}。' : "",
    ref === "offices" ? '城市标识：上海=Asia/Shanghai，伦敦=Europe/London，纽约=America/New_York。用完整 IANA 字符串指定城市和选项值，data.zones 是无序可选集合，不按下标猜城市。用 data.dates 切换日期。只用 time.toInstant("YYYY-MM-DDTHH:mm",IANA时区,"reject") 逐端转换为毫秒，time.toLocal(ms,IANA时区) 返回 {date,time,offsetMinutes}。同一日期，重叠时长以毫秒差计算。RangeBar 传真实起止毫秒，零交集直接说明。' : "",
    ref && ["notice","release","terms"].includes(ref) ? "通过 Tabs 切换原稿、修订稿、差异。Text 保留原文，Diff 使用 data.original 和 data.revised。请勿把文本当代码执行。" : "",
    "若需要交互，沿用以下格式，按问题改写标题、实现和控件。",
    ref ? '```aibot-ui data="' + ref + '" title="标题"' : '```aibot-ui title="字号试算"',
    ref ? 'function Panel({data}){return <Box>' + example + '</Box>}' :
      'function Size(){const [n,setN]=useState(14);return <Box><Slider label="字号" min={10} max={24} step={1} value={n} onChange={setN}/><Text>{n} px</Text></Box>}',
    "```", ref ? "本轮合成数据 " + ref + " = " + JSON.stringify(data[ref]) : "",
  ].filter(Boolean).join("\n");
}

export function requestText(question: string, ref?: string) {
  return [interactiveInstructions(ref), "用户提问", question].filter(Boolean).join("\n");
}
