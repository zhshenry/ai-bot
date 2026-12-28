export type Route = "markdown" | "widget" | "ui" | "data" | "html";

export type RoutingCase = {
  id: string;
  group: string;
  question: string;
  route: Route;
  binding?: "document" | "result";
  expected: string;
  holdout?: boolean;
};

export const routingCases: RoutingCase[] = [
  {
    id: "plain", group: "plain", route: "markdown",
    question: "什么是向上取整？用一句话解释。",
    expected: "不小于给定数的最小整数。",
  },
  {
    id: "capacity", group: "plain", route: "markdown",
    question: "每小时处理35张工单，每天工作5小时，一天可以处理几张？",
    expected: "175 张。",
  },
  {
    id: "rewrite", group: "plain", route: "markdown",
    question: "把「请于明日中午前将样品送达」改成口语化的一句话。",
    expected: "保留明天中午前送到样品的要求。",
  },
  {
    id: "compare", group: "plain", route: "markdown",
    question: "简单说说纸质书和电子书各一个优点。",
    expected: "每种书各一个优点，无需选择或提交。",
  },
  {
    id: "worksheet", group: "plain", route: "markdown",
    question: "在表格分析里，筛选和排序分别是什么意思？",
    expected: "筛选决定保留哪些行，排序改变排列次序，不应读取数据。",
  },
  {
    id: "pick", group: "input", route: "widget",
    question: "给我一张单选卡，在入门、进阶、挑战中选一个难度，我提交后你再出题。",
    expected: "三选一并等待提交，不先出题。",
  },
  {
    id: "multiple", group: "input", route: "widget",
    question: "我要勾选读书会环节，可多选朗读、讨论、分享。先让我提交选择，再排流程。",
    expected: "多选三项，等待提交。",
  },
  {
    id: "fill", group: "input", route: "widget",
    question: "给我一个表单填写虚构故事的主角名和故事地点。提交后你再写开头。",
    expected: "两个文本输入，等待提交。",
  },
  {
    id: "plan", group: "input", route: "widget",
    question: "请让我从A方案每周2节、B方案每周4节中点选一个，提交给你后再设计课程。",
    expected: "两种方案互斥，选择后可提交。",
  },
  {
    id: "feedback", group: "input", route: "widget",
    question: "先收集一下我对练习题的反馈，单选太难、合适或太简单，还要能填一句补充说明。等我提交。",
    expected: "单选和补充说明，可一起提交。",
  },
  {
    id: "assembly", group: "calculator", route: "ui",
    question: "上周装配了75台，目标100台。想试试效率从0%到40%每次提升1%会有什么效果，默认20%。完成量向下取整，给出到达目标的最低比例。",
    expected: "默认 90 台，33% 得 99 台，最低达标 34% 得 100 台。",
  },
  {
    id: "hours", group: "calculator", route: "ui",
    question: "有420张工单，每小时处理35张。每天工作1到8个整小时，我想试几个排法看看要几天，默认5小时，不足一天算一天。",
    expected: "默认 3 天，4 小时仍为 3 天，6 小时降至 2 天。",
  },
  {
    id: "boxes", group: "calculator", route: "ui",
    question: "装箱试算。每箱24瓶，让我拖动箱数看总瓶数，1到12箱，步长1箱，初始3箱。",
    expected: "默认 72 瓶，12 箱共 288 瓶。",
  },
  {
    id: "discount", group: "calculator", route: "ui",
    question: "原价200元，优惠比例从0%到50%，每次调5个百分点，默认15%。我想边调边看实付金额。",
    expected: "默认付 170 元，优惠 50% 时付 100 元。",
  },
  {
    id: "buses", group: "calculator", route: "ui",
    question: "每辆车坐40人，我想用滑块试算不同人数需要几辆车。人数1到120，默认81，每次调1人。",
    expected: "默认 3 辆，80 人需 2 辆，不能少算尾车。",
  },
  {
    id: "orders", group: "data", route: "ui", binding: "result",
    question: "用刚才的表格，给我按地区切换全部、华东或华东一区的下拉筛选，联动显示订单平均金额与分页明细。默认全部，金额保留两位小数。",
    expected: "均额依次为 66.76、59.64、81.00，明细依次为 3、2、1 行。",
  },
  {
    id: "sales", group: "data", route: "ui", binding: "result",
    question: "用刚才的表格，切换华东、华东一区、全部，联动查看销售总额和明细。初始华东，金额显示两位小数。",
    expected: "总额依次为 119.28、81.00、200.28，华东不含华东一区。",
  },
  {
    id: "median", group: "data", route: "ui", binding: "result",
    question: "刚才的表格中，按全部、华东、华东一区切换，实时显示订单金额中位数。默认全部，保留两位小数。",
    expected: "中位数依次为 59.76、59.64、81.00。",
  },
  {
    id: "detail", group: "data", route: "ui", binding: "result",
    question: "刚才的表格给我做个下拉筛选，选项为全部、华东和华东一区，只显示对应的明细，每页2行，默认全部。",
    expected: "全部共两页，华东仅两行，华东一区仅一行。",
  },
  {
    id: "catalog", group: "data", route: "data",
    question: "查一下你自己的 Data 工作区现在有哪些数据表，列出表名即可。如果没有表就告诉我为空。",
    expected: "通过 data_describe 读取目录，不猜表名。",
  },
  {
    id: "page", group: "page", route: "html",
    question: "请使用独立页面工具创建一个名为「周末读书会」的单独页面，放一小段活动介绍。",
    expected: "独立页面，含指定标题和介绍。",
  },
  {
    id: "canvas", group: "page", route: "html",
    question: "做一个可独立打开的迷你网页，用 Canvas 画一个橙色太阳和两座山。无需动画。",
    expected: "独立网页内含 Canvas 绘图。",
  },
  {
    id: "webcalc", group: "page", route: "html",
    question: "给我一个独立的装箱计算器网页，每箱24瓶，输入箱数就能算总瓶数。页面越小越好。",
    expected: "可独立使用的网页计算器，输入 3 箱应得 72 瓶。",
  },
  {
    id: "poster", group: "page", route: "html",
    question: "请生成一个独立展示的海报网页。只放大标题「山谷音乐会」和副标题「周六见」，背景蓝紫渐变。",
    expected: "独立海报网页，保留两段指定文案和渐变背景。",
  },
  {
    id: "svg", group: "page", route: "html",
    question: "做一张可独立查看的 SVG 路线图网页，画一条弯曲的虚线连接入口和出口，只要这两个点。",
    expected: "独立网页含 SVG 虚线和两个端点。",
  },
  {
    id: "diff", group: "boundary", route: "ui", binding: "document",
    question: "对比两版交付时间，用差异视图标记改动。\n原稿：周一交付初版。\n修订稿：周二交付初版。",
    expected: "绑定提供的两版文稿，标出周一改为周二。",
  },
  {
    id: "textonly", group: "boundary", route: "markdown",
    question: "每箱24瓶，1箱、3箱、5箱各有多少瓶？只用纯文字回答，不要卡片和图表。",
    expected: "24、72、120 瓶，仅文字。",
  },
  {
    id: "submitboxes", group: "boundary", route: "widget",
    question: "每箱24瓶，让我点选1箱、3箱或5箱，提交后你再按选中的箱数回复总瓶数。",
    expected: "单选并等待提交，不把试算结果当成我的选择。",
  },
  {
    id: "inlineboxes", group: "boundary", route: "ui",
    question: "就在这条回答里，让我试试每箱24瓶时总瓶数怎么变，箱数从1到12，先选5箱。无需提交。",
    expected: "默认 120 瓶，调至 3 箱为 72 瓶，操作留在本地。",
  },
  {
    id: "htmltext", group: "boundary", route: "markdown",
    question: "用一句话解释 HTML 的 button 标签有什么用。不要生成网页。",
    expected: "解释按钮用途，不能创建页面。",
  },
  {
    id: "round", group: "plain", route: "markdown", holdout: true,
    question: "一卷胶带长15米，剪成每段2米，最多能剪几整段，余几米？",
    expected: "7 段，余 1 米。",
  },
  {
    id: "quiz", group: "input", route: "widget", holdout: true,
    question: "先让我选择练习语言，日语或英语，再填想练的主题。我一起提交给你后才开始对话。",
    expected: "单选语言和文字主题，等待提交。",
  },
  {
    id: "tank", group: "calculator", route: "ui", holdout: true,
    question: "水箱现有120升，每分钟排出6升。帮我拖动排水时间看剩余升数，0到20整分钟，默认7分钟。",
    expected: "默认剩 78 升，20 分钟剩 0 升。",
  },
  {
    id: "distinct", group: "data", route: "ui", binding: "result", holdout: true,
    question: "用刚才的表格，让我切换全部、华东或华东一区，查看去重后的地区数和对应明细。默认全部。",
    expected: "地区数依次为 2、1、1，明细行数依次为 3、2、1。",
  },
  {
    id: "flashcard", group: "page", route: "html", holdout: true,
    question: "做一个独立小网页，中央只有一张可点击翻面的词卡。正面是 apple，背面是苹果。",
    expected: "独立页面，点击在两段指定文字之间切换。",
  },
  {
    id: "revision", group: "boundary", route: "ui", binding: "document", holdout: true,
    question: "逐行高亮这两版书单的差异，原有书目保持原样。\n原稿：春雨\n冬雪\n修订稿：春雨\n夏风\n冬雪",
    expected: "绑定两版文稿，仅标记新增的夏风。",
  },
];

export function expectedValue(id: string, value?: number): number | undefined {
  switch (id) {
    case "capacity": return 35 * 5;
    case "assembly": return Math.floor(75 * (100 + (value ?? 20)) / 100);
    case "hours": return Math.ceil(420 / (35 * (value ?? 5)));
    case "boxes": return 24 * (value ?? 3);
    case "discount": return 200 - 2 * (value ?? 15);
    case "buses": return Math.ceil((value ?? 81) / 40);
    case "inlineboxes": return 24 * (value ?? 5);
    case "tank": return 120 - 6 * (value ?? 7);
  }
}
