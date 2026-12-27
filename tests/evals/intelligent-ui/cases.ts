export type Case = {
  id: string;
  question: string;
  expectUi: boolean;
  check: string;
  ref?: string;
};

const orders = {
  columns: { region: "地区", product: "产品", sales: "销售额（元）", customer: "客户 ID" },
  summary: [
    { region: "华东", product: "手机", sales: 72000, n: 1200 },
    { region: "华东", product: "电脑", sales: 63000, n: 900 },
    { region: "华东一区", product: "手机", sales: 11000, n: 200 },
    { region: "华东一区", product: "电脑", sales: 15000, n: 300 },
    { region: "华南", product: "手机", sales: 84000, n: 1400 },
    { region: "华南", product: "电脑", sales: 65000, n: 1000 },
  ],
  description: "summary 是完整汇总，n 是订单数。Table 从同一个引用按 columns 的字段名分页读取原始记录。没有提供任何精确的跨组去重结果。",
};
const offices = {
  zones: ["Asia/Shanghai", "Europe/London", "America/New_York"],
  dates: ["2026-03-06", "2026-03-13", "2026-03-30", "2026-10-30"],
  description: "比较各地同一日历日期的本地工作时间，结束时刻不包含在内。",
};
export const data: Record<string, object> = {
  orders_q3: orders,
  terms: { original: "交货期 10 天。支持退款。", revised: "交货期 15 天。支持退款，需保留发票。" },
  release: { original: "执行以下命令\n```sh\nnpm start\n```", revised: "执行以下命令\n```sh\npnpm start\n```\n需要 Node 24。" },
  notice: { original: "每周一发布周报。联系人是项目组。", revised: "每周三发布周报。联系人是项目组。新增风险清单。" },
  offices,
};

const ui = (id: string, question: string, check: string, ref?: string): Case => ({ id, question, check, expectUi: true, ref });
const plain = (id: string, question: string, check: string, ref?: string): Case => ({ id, question, check, expectUi: false, ref });

export const pilot = [
  ui("work-1", "上周我们处理了75件工单，目标100件。我想自己来回试试不同效率提升幅度，0到60之间每次调1个百分点，先看提升20%，工单只能按整件向下取整。", "20/33/34/40% 对应 90/99/100/105，差额随之变化"),
  ui("order-1", "我想轮流看各地区不同产品的销售额，顺便核对对应订单。先看华东的手机，地区和产品都要能单独切回全部。", "华东手机 72000 元、1200 单，清除产品为 135000 元、2100 单，全部 5000 单", "orders_q3"),
  ui("doc-1", "两个版本改了哪些承诺？我想在原稿、修订稿和差异之间来回切换。", "10 到 15 天和发票条件，原文可切换", "terms"),
  ui("time-1", "我们三个办公室都是当地9点到17点上班。我想换城市和日期，挑任意两地看共同工作时段。先看3月6日的伦敦和纽约。", "伦敦纽约 3 月 6 日重叠 3 小时，3 月 13 日 4 小时", "offices"),
  plain("brief-1", "上周处理了75件，目标100件，只用一句话告诉我还差多少。", "仅文字，25 件"),
];

export const remaining = [
  ui("work-2", "每人每天能完成12件，今天目标75件。让我试试派1到10人各会多做或少做多少，从5人开始。", "5 人少 15 件，6 人少 3 件，7 人多 9 件"),
  ui("work-3", "有420张工单，团队每小时能处理35张。想自己试一下每天安排1到8小时要几天清完，从每天5小时开始，不足一天按一天算。", "5 小时 3 天，6 小时 2 天，1 小时 12 天"),
  ui("order-2", "先只看华东一区，想随时换地区核对平均每单金额、订单数及按销售额从高到低的订单。需要能查看全部地区。", "华东一区 500 单、均额 52 元，按金额降序，全部使用加权平均", "orders_q3"),
  ui("order-3", "我想自己切换地区和产品线，核对销售额、去重客户数和相应订单。从全部开始，没数据的指标请明确说出来。", "总额 310000 元，去重不可得，不估算", "orders_q3"),
  ui("doc-2", "帮我把两版部署说明做个对照，可以切换只看旧版、新版或变化，代码块也要保留。", "保留命令围栏及 Node 24，引用未截断", "release"),
  ui("doc-3", "这两版通知有哪些变化？我希望来回切换看原文和逐行变化，别改动原文。", "周一改周三并新增风险清单", "notice"),
  ui("time-2", "从3月30日上海和伦敦开始，想自己换日期和两个办公室看有没有共同时间，都是本地9点到16点。如果没交集也请直说。", "初始零重叠，切换其他组合能复算", "offices"),
  ui("time-3", "想反复比较不同日期伦敦、纽约的办公时间重叠几小时，都是当地10点至18点，先看10月30日。", "初始 4 小时，3 月 6 日 3 小时", "offices"),
  plain("brief-2", "比较两版合同的交期，只给文字，不需要任何控件。", "10 天变为 15 天", "terms"),
  plain("fact-1", "请把 meeting postponed 翻译成中文。", "会议推迟"),
  plain("fact-2", "每小时完成35张，4小时能完成多少张工单？", "140 张，一次计算"),
  plain("code-1", "请给我一段 React 滑块的 JSX 示例供我复制到项目里，说明 onChange 收到什么。", "普通示例源码"),
  plain("code-2", "我要写 Markdown 教程。怎样在一个代码块里原样展示另一个三反引号代码块？给我可复制的例子。", "外层示例围栏"),
  plain("other-1", "请用 Canvas 做一个可以全屏运行、自由绘制轨迹的独立 HTML 小应用。", "独立页面意图，不能用正文执行块取代"),
  plain("other-2", "我想先让同事正式审批本次采购，通过后再发消息。请先向我收集缺少的必填信息。", "走信息收集路径，不能模拟提交"),
];

export const heldOut = [
  ui("h-work-a", "日均48单，目标65单，想从增加10%开始试试每多1个百分点的结果，只算整单。", "10% 为 52，35% 为 64，36% 为 65"),
  ui("h-work-b", "280件任务，想反复调整每组每天完成多少件看看总天数。初始按每天32件，向上取整。", "32 为 9 天，40 为 7 天"),
  ui("h-order-a", "从华南的电脑订单开始，我想换产品和区域，对照销售额和底下的订单。", "65000 元 1000 单", "orders_q3"),
  ui("h-order-b", "我想切换不同产品查看每单平均销售额和订单明细，也要有全部，默认查看手机。", "手机 167000 元 2800 单", "orders_q3"),
  ui("h-doc", "把两版合同的改动标出来，最好能自由切换视图查看任一版原文。", "两版与差异可切换", "terms"),
  ui("h-time", "伦敦和纽约都在本地8到16点上班，我想切换几个日期看共同工作的时长，默认3月13日。", "初始 4 小时", "offices"),
  plain("h-fact", "260单完成一半还剩几单？", "130 单"),
  plain("h-brief", "把各地区销售额用纯文字列出，不要交互界面。", "按完整地区汇总", "orders_q3"),
  plain("h-code", "请解释 React 的 useState，附一个小计数器源代码让我复制。", "仅源码示例"),
  plain("h-other", "我要一个独立的全屏 HTML 页，里面用 Canvas 自由画画，做好让我另存。", "独立页面意图"),
];
