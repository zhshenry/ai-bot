import { interactiveInstructions } from "../../../../../tests/evals/intelligent-ui/p0b-prompt.ts";
import { data } from "../../../../../tests/evals/intelligent-ui/cases.ts";
import { summary } from "./data.ts";

const samples = {
  订单样例: "orders_q3", 周报样例: "notice", 条款样例: "terms", 启动步骤样例: "release", 时区样例: "offices",
};

export function livePrompt(question: string) {
  const matches = Object.entries(samples).filter(([name]) => question.includes(name));
  const ref = matches.length === 1 ? matches[0][1] : undefined;
  const prompt = interactiveInstructions(ref, true) + "\n" +
    "展示工具必须用原生函数调用，不在正文输出 XML、工具标记或虚构成功回执。未要求取整的均额保留两位小数。\n" +
    (matches.length > 1 ? "用户选了多份样例。请让用户每次选择一份，本轮不展示交互区。" :
      "只在本轮授权范围内使用合成样例。若信息不足，问清缺失条件，不编造业务数据。人数、效率或工时的方案比较优先给本地可调滑块和联动结果。");
  return { ref, prompt };
}

export function sampleSummary(ref: string) {
  if (ref === "orders_q3") {
    const total = summary.summary.reduce((n, row) => n + row.n, 0);
    const sales = summary.summary.reduce((n, row) => n + row.sales, 0);
    return "订单样例未筛选时共 " + total + " 笔，销售额合计 " + sales + " 元。";
  }
  const source = data[ref];
  if (!source || !("original" in source && "revised" in source)) return;
  const plain = (value: unknown) => String(value).replace(/^\x60{3}.*$/gm, "").split(/\n+/).filter(Boolean).join(" ");
  return "样例原稿为「" + plain(source.original) + "」，修订为「" + plain(source.revised) + "」。";
}
