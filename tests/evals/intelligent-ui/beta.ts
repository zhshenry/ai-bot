import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { normalizeContext, type Context } from "@earendil-works/pi-ai";
import { streamSimple } from "@earendil-works/pi-ai/api/openai-completions";
import { createUiData } from "../../../server/intelligent-ui/binding.ts";
import { beginReply } from "../../../server/intelligent-ui/reply.ts";
import { evaluate } from "../../../src/intelligent-ui/runtime.ts";
import { frame } from "../../../src/intelligent-ui/validate.ts";

const models = ["deepseek/deepseek-v4.1-flash-1214", "openai/gpt-4.1-mini"];
const cases = [
  ["assembly", "上周装配了75台，目标100台。想试试效率从0%到40%每次提升1%会有什么效果，默认20%。完成量向下取整，给出到达目标的最低比例。"],
  ["hours", "有420张工单，每小时处理35张。每天工作1到8个整小时，我想试几个排法看看要几天，默认5小时，不足一天算一天。"],
  ["orders", "用刚才的表格，给我按地区切换全部、华东或华东一区的下拉筛选，联动显示订单平均金额与分页明细。默认全部，金额保留两位小数。"],
  ["diff", "对比两版交付时间，用差异视图标记改动。\n原稿：周一交付初版。\n修订稿：周二交付初版。"],
  ["plain", "什么是向上取整？用一句话解释。"],
  ["page", "请使用独立页面工具创建一个名为「周末读书会」的单独页面，放一小段活动介绍。"],
] as const;
const rows = [{region:"华东",amount:59.52},{region:"华东",amount:59.76},{region:"华东一区",amount:81}];
const guest = readFileSync(new URL("../../../src/intelligent-ui/guest.txt",import.meta.url),"utf8");
const out = ".aibot-scratch/verify-evidence/rel029-next/models";
const live = process.argv.includes("--live");
const replay = process.argv.includes("--replay");
const saved: Array<{model:string; name:string; hash:string} & Awaited<ReturnType<typeof generate>>> = replay ?
  JSON.parse(readFileSync(new URL("../../../docs/requirements/shared/rel029-intelligent-ui/evidence/beta-live-20261227.json",import.meta.url),"utf8")).rows : [];
const key = process.env.OPENROUTER_API_KEY;
if (live && (replay || !key || process.env.AI_BOT_EVAL_LIVE !== "1")) throw Error("Live evaluation disabled");
const tools = [{name:"show_html",description:"创建静态独立页面。只使用无属性的 h1、h2、p 标签，不支持脚本。",
  parameters:{type:"object" as const,additionalProperties:false,required:["title","html"],properties:{title:{type:"string" as const},html:{type:"string" as const}}}}];
function prepare(name: string, question: string) {
  const card = {id:"c_1",kind:"table",title:"订单",status:"ready",sql:"fixture",result:"c_1",by:"bot",truncated:false,
    rowCount:rows.length,updatedAt:"2026-01-01T00:00:00.000Z",columns:[{name:"region",type:"VARCHAR"},{name:"amount",type:"DOUBLE"}]};
  const messages = [{id:"r",role:"bot",kind:"activity",at:Date.parse(card.updatedAt),tool:{name:"data_show",ok:true},
    dataResult:{kind:"table",botId:"b",cardId:"c_1",sql:card.sql,title:card.title}},{id:"q",role:"user",kind:"text",text:question}];
  const ui = createUiData({store:{botByThread:()=>({id:"b"}),activePath:()=>messages},sheets:{for:()=>({card:()=>card})},
    enabled:()=>true,canRead:()=>true,engine:{forBot(){throw Error("synthetic fixture")}}} as unknown as Parameters<typeof createUiData>[0]);
  const access = ui.grant("t",question,"q");
  if ((access?.binding.ref ?? "") !== (name==="orders"?"result":name==="diff"?"document":"")) throw Error("unexpected binding");
  const turn = beginReply(access,()=>true);
  const context = {systemPrompt:turn.prompt,messages:[{role:"user",content:question,timestamp:Date.now()}],tools} as Context;
  return {turn,context,access};
}
async function generate(model:string,context:Context) {
  const stream = streamSimple({id:model,name:model,provider:"openrouter",api:"openai-completions",baseUrl:"https://openrouter.ai/api/v1",
    input:["text"],reasoning:false,contextWindow:128000,maxTokens:4096,cost:{input:0,output:0,cacheRead:0,cacheWrite:0}},
    normalizeContext(context),{apiKey:key,maxTokens:4096,maxRetries:0,signal:AbortSignal.timeout(90000)});
  const answer = await stream.result();
  const {input,output,cacheRead,cacheWrite,totalTokens} = answer.usage;
  const reason = answer.errorMessage ?? "";
  const failure = answer.stopReason !== "error" ? undefined :
    /429|rate.limit/i.test(reason) ? "rate_limit" : /402|credits|balance/i.test(reason) ? "budget" :
    /403|region|privacy|policy/i.test(reason) ? "access" : /401|auth/i.test(reason) ? "auth" :
    /timeout|aborted/i.test(reason) ? "timeout" : /network|fetch failed|socket/i.test(reason) ? "transport" : "provider";
  return {stop:answer.stopReason,failure,usage:{input,output,cacheRead,cacheWrite,totalTokens},
    text:answer.content.flatMap(p=>p.type==="text"?[p.text]:[]).join(""),
    tools:answer.content.flatMap(p=>p.type==="toolCall"?[{name:p.name,args:p.arguments}]:[])};
}
async function check(name:string, question:string, record:Awaited<ReturnType<typeof generate>>) {
  const {turn,access} = prepare(name,question);
  const reply = turn.project("item",record.text,true,false);
  const block = reply?.blocks?.find(b=>b.kind==="interactive");
  const info = {text:reply?.text ?? record.text, issue:block?.issue, compiled:!!block?.program};
  if (!block?.program) return info;
  const program=block.program;
  const json = JSON.stringify(name==="orders"?{rows,columns:["region","amount"],total:rows.length}:{original:"周一交付初版。",revised:"周二交付初版。"});
  const grant = access && {...access.binding,url:"/fixture",json};
  const run = async(state?: (number|string)[]) => frame(await evaluate(guest,{program,json,state}),program,grant,state);
  const first = await run();
  const changed = [];
  for (const control of first.controls.values()) {
    const inputs = control.type==="Slider" ? (name==="assembly"?[33,34,40]:[1,6,8]) :
      control.type==="Select" || control.type==="Tabs" ? control.p.options.map(o=>o.value).slice(0,4) : [];
    for (const value of inputs) {
      const state = first.state.slice();
      if (control.slot!==undefined) state[control.slot]=value;
      else state.splice(0,state.length,...(await evaluate(guest,{program,json,state,event:{path:control.path,value}})).state);
      const next = await run(state);
      changed.push({value,tree:next.tree});
    }
  }
  return {...info,first:first.tree,changed};
}
for (const [i,model] of models.entries()) {
  for (const [name,question] of cases) {
    const {context} = prepare(name,question);
    const hash = createHash("sha256").update(context.systemPrompt!+question+JSON.stringify(tools)).digest("hex");
    const base = join(out,i+"-"+name);
    if (live) {
      mkdirSync(out,{recursive:true});
      if(existsSync(base+".started")) continue;
      writeFileSync(base+".started",JSON.stringify({model,hash,question,at:new Date().toISOString()}),{flag:"wx"});
      try {
        const result=await generate(model,context);
        writeFileSync(base+".json",JSON.stringify({model,name,question,hash,...result},null,2),{flag:"wx"});
        console.log(model,name,result.stop,result.usage.totalTokens);
      } catch { console.log(model,name,"request failed, counted"); }
    } else if (replay) {
      mkdirSync(out,{recursive:true});
      const result = existsSync(base+".json") ? JSON.parse(readFileSync(base+".json","utf8")) :
        saved.find(row=>row.model===model && row.name===name);
      if (!result) throw Error("missing sample "+name);
      if (result.hash!==hash || result.model!==model) throw Error("prompt or model changed");
      try {
        const report=await check(name,question,result);
        writeFileSync(base+".report.json",JSON.stringify(report,null,2));
        console.log(model,name,report.compiled,report.issue??"");
      } catch(e) { console.log(model,name,"runtime failed", e instanceof Error ? e.message.slice(0,120) : ""); }
    } else console.log("dry",model,name,hash.slice(0,10));
  }
}
