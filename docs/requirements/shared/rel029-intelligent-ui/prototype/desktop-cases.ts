import type { PiBotPlan } from "../../../../../scripts/testing/pi-fixture-plan.ts";
import { bindingCases } from "../../../../../tests/evals/intelligent-ui/binding-cases.ts";

export const labels: Record<string, string> = {
  "b-release":"启动步骤", "b-notice":"周报变更", "b-ny":"纽约与伦敦", "b-sh":"伦敦与上海",
  "b-order":"地区明细", "b-work":"装配效率", "b-summary":"版本查询", "b-fact":"办公室名单",
  "b-code":"下拉框源码", "b-once":"装箱计算",
};

export const desktopCases: Array<{id:string; text:string; expectUi:boolean; ref?:string}> = [
  {id:"hours",text:"工时计算",expectUi:true},
  {id:"progress",text:labels["b-work"],expectUi:true},
  {id:"interrupted",text:"中断样例",expectUi:true},
  ...bindingCases.flatMap(({id,question,ref,expectUi}) =>
    (id==="b-work"?[question]:[question,labels[id]]).map(text=>({id,text,ref,expectUi}))),
];

export function desktopPlan(rows: Array<{id:string;answer:string}>, hours:string): PiBotPlan {
  const answer = (id:string) => rows.find(row=>row.id===id)!.answer;
  const work = answer("b-work");
  const script: NonNullable<PiBotPlan["script"]> = desktopCases.map(({id,text,expectUi})=>{
    const entry = {key:text,match:[text],repeat:true,expectSystemIncludes:expectUi?["aibot-ui"]:[]};
    if (id==="progress") return {...entry,progress:work+"\n\n",delayMs:4500,reply:"以上为离线回放。你可以继续调整提升比例。"};
    if (id==="interrupted") return {...entry,reply:work.slice(0,work.lastIndexOf("```"))};
    return {...entry,reply:id==="hours"?hours:answer(id)};
  });
  script.push({key:"help",match:[],repeat:true,
    reply:"这是隔离的智能 UI 回放。发送「工时计算」看标准样例，发送「装配效率」「纽约与伦敦」「周报变更」或「地区明细」看模型回放，发送「中断样例」查看未完成的回答。"});
  return {script};
}
