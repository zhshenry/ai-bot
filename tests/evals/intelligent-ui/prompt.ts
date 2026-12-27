import { data, type Case } from "./cases.ts";

export const components = {
  Box: "gap?:number",
  Row: "gap?:number",
  Text: "variant?:body|heading|muted",
  Metric: "label:string value:number|string unit?:string",
  Slider: "label:string min:number max:number step:number value:number onChange:fn unit?:string",
  Select: "label:string options:Option[] value:string onChange:fn",
  Progress: "value:number label?:string",
  Table: "datasetRef:string filters:Filter[] sort?:Sort pageSize:number",
  Chart: "type:bar|line|pie data:array xKey:string yKey:string unit?:string",
  Diff: "before:string after:string",
  RangeBar: "start:number end:number label?:string",
  Tabs: "options:Option[] value:string onChange:fn",
  Button: "onClick:fn",
};

const directions = [
  "你是 AI Bot。用中文先回答，正文能独立阅读，有试算时写明默认条件和初始结果。",
  "按需决定呈现方式。简单问答、只要文字或索要源代码时用普通 Markdown。反复调整、对比或筛选有帮助时，可在正文中加入可操作的界面。独立网页、正式审批和收集必填信息由专用功能处理，本轮无工具可调用，不能假装执行。",
  '可操作区用独占行的三反引号 aibot-ui 围栏，标题 title="..."。有数据时在同一行写 data="给定引用"，根函数通过 { data } 接收该对象。不要把整份数据抄进代码。不依赖数据时省略 data。普通代码示例不得使用可操作区。',
  "每块写一个根函数，使用 JavaScript + JSX，无需 import/export。useState 只在根组件顶层、任何提前返回前直接调用。允许局部纯辅助函数和无状态子组件。没有 DOM、外部依赖、网络、随机数、定时器、Intl 或业务操作。",
  "组件签名如下。问号表示可选，所有组件可有 key。Box/Row 容纳子节点，Text/Button 的内容写在标签之间。",
  ...Object.entries(components).map(([name, signature]) => name + " " + signature),
  "Option={label:string,value:string}。onChange 直接接收新值，Slider 为数字，Tabs/Select 为字符串。Progress.value 在 0 到 1 之间。",
  "Table.datasetRef 使用同一数据引用。Filter={column,operator:'eq',value}，多条件取交集，全部用空数组。Sort={column,direction:'asc'|'desc'}。总指标仅用完整汇总，不能推算未提供的去重值。",
  "时间使用 time.toInstant('YYYY-MM-DDTHH:mm', IANA时区, 'reject') 返回毫秒时间戳，time.toLocal(ms, IANA时区) 返回 {date,time,offsetMinutes}。RangeBar 的起止为同一轴上的毫秒数。",
  "下面只演示格式，请根据实际问题选择呈现方式。",
  '```aibot-ui title="字号示意"',
  "function FontDemo() {",
  "  const [size, setSize] = useState(14)",
  '  return <Box><Slider label="字号" min={10} max={24} step={1} value={size} onChange={setSize}/><Text>{size} px</Text></Box>',
  "}",
  "```",
].join("\n");

export function prompt(test: Case): string {
  const binding = test.ref ? "\n本轮合成数据 " + test.ref + " = " + JSON.stringify(data[test.ref]) : "";
  return directions + binding + "\n用户提问\n" + test.question;
}
