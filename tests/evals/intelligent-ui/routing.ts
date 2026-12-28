import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dshCredential } from "../../../server/deepseek-credentials.ts";
import { createToolBridge } from "../../../server/drivers/agents-bridge.ts";
import { availableTools } from "../../../server/drivers/agents-catalog.ts";
import { DATA_TOOLS } from "../../../server/data/tools.ts";
import { ToolDirectory } from "../../../server/mcp-directory.ts";
import { routingCases } from "./routing-cases.ts";
import { capture, type Capture } from "./routing-fixture.ts";
import { scoreRouting } from "./routing-score.ts";

const [batch, mode, approved] = process.argv.slice(2);
if (!["before","after","holdout","targeted"].includes(batch) || !["capture","inspect","live","score"].includes(mode)) throw Error("Expected before|after|holdout|targeted capture|inspect|live|score");
const dir = join(".aibot-scratch/verify-evidence/rel029-routing",batch);
const cases = routingCases.filter(x=>batch==="targeted" ? x.binding || x.route==="widget" : !!x.holdout===(batch==="holdout")).sort((a,b)=>Number(!!b.binding)-Number(!!a.binding));
if (mode==="capture") {
  if (cases.some(item=>existsSync(join(dir,item.id+".started-0")) || existsSync(join(dir,item.id+".json"))))
    throw Error("Preserve existing evaluation inputs. Use a clean isolated workspace for a new run.");
  await capture(cases,dir);
}
const hash = (input: unknown)=>createHash("sha256").update(JSON.stringify(input)).digest("hex");
const model = "deepseek-flash";
const data = DATA_TOOLS.map(t=>({...t,name:"data_"+t.name}));
const directory = new ToolDirectory(data,{searchDefinitions:data.map(t=>t.name)});
const discoverable = new Set(["agents_find_tool","mcp_search_tools","mcp_describe_tool"]);
const plans = cases.map(item=>{
  const request:Capture = JSON.parse(readFileSync(join(dir,item.id+".input.json"),"utf8"));
  const names = request.tools.map(t=>t.function.name);
  const intelligentUi = request.messages.some(m=>m.role==="system" && String(m.content).includes("Use show_widget for a submitted answer"));
  if (item.route==="ui" && intelligentUi !== (batch!=="before"))
    throw Error("Unexpected production prompt "+item.id);
  const catalog = availableTools({skillAuthoring:true,sharedComputers:false,voiceNotes:false,cloudHome:false,chief:false,botId:"fixture",computerSelection:true,intelligentUi});
  const list = request.tools.find(t=>t.function.name==="agents_find_tool")!.function.description.split("Available: ")[1].replace(/\.$/,"").split(", ");
  const hidden = list.map(name=>{
    const found = catalog.find(t=>t.name===name);
    if (!found) throw Error("Unknown hidden tool "+name);
    return found;
  });
  const bridge = createToolBridge(hidden);
  const text = JSON.stringify(request);
  if(!names.includes("mcp_search_tools") || !list.includes("show_html") || !list.includes("show_widget") ||
     request.messages.filter(m=>m.role==="user").length!==(item.binding==="result"?2:1) ||
     !String(request.messages.at(-1)?.content).endsWith(item.question) ||
     /[a-z]:[\\/]+(?:Users|Myself)|fixture-pi-key|sk-[a-z0-9]{20}|bearer [a-z0-9]{12}|127\.0\.0\.1:\d+|data:image|file:\/\//i.test(text))
    throw Error("Unexpected request "+item.id);
  return {item,request,bridge,file:join(dir,item.id),digest:hash([model,request,hidden,data])};
});
const fingerprint = hash(plans.map(p=>p.digest));
console.log(batch,plans.length,"overall digest",fingerprint,"visible",plans[0].request.tools.length,"deferred",plans[0].bridge.hidden.length,data.length);
type Answer = {content:string|null;tool_calls?:{id:string;function:{name:string;arguments:string}}[]};
type Choice = {finish_reason:string;message:Answer};
type Usage = {prompt_tokens:number;completion_tokens:number;total_tokens:number;prompt_cache_hit_tokens?:number};
async function ask(plan:typeof plans[number],key:string) {
  const {item,file,digest,request,bridge} = plan;
  const messages:unknown[] = [...request.messages];
  const usage:Usage[] = [], discovery:string[] = [];
  let text = "";
  for(let step=0;step<3;step++) {
    writeFileSync(file+".started-"+step,JSON.stringify({model,digest,at:new Date().toISOString()}),{flag:"wx"});
    const res = await fetch("https://api.deepseek.com/chat/completions",{
      method:"POST",redirect:"error",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json"},
      body:JSON.stringify({model,tools:request.tools,messages,max_tokens:4096,thinking:{type:"disabled"},stream:false}),
      signal:AbortSignal.timeout(100000),
    });
    if(!res.ok) throw Error(item.id+" HTTP "+res.status);
    const response = await res.json() as {choices:Choice[];usage:Usage};
    const {finish_reason:stop,message} = response.choices[0];
    usage.push(response.usage);
    const tools = (message.tool_calls??[]).map(t=>({name:t.function.name,arguments:JSON.parse(t.function.arguments)}));
    text += message.content??"";
    if(step===2 || !tools.length || stop!=="tool_calls" || !tools.every(t=>discoverable.has(t.name))) {
      const result={id:item.id,model,digest,usage,discovery,stop,text,tools};
      writeFileSync(file+".json",JSON.stringify(result),{flag:"wx"});
      console.log(item.id,stop,tools.map(t=>t.arguments?.name??t.name),usage.map(u=>u.total_tokens));
      return;
    }
    messages.push({role:"assistant",content:message.content,tool_calls:message.tool_calls});
    for (const [i,call] of tools.entries()) {
      const {name,arguments:args} = call;
      discovery.push(name);
      const content = name==="agents_find_tool" ? (await bridge.find(args)).text :
        (name==="mcp_search_tools" ? await directory.search(args):directory.describe(args)).content.map(p=>p.text).join("\n");
      messages.push({role:"tool",tool_call_id:message.tool_calls![i].id,content});
    }
  }
}

if(mode==="live") {
  if(approved!==fingerprint) throw Error("Inspect this exact batch first");
  const key = dshCredential(process.env).key;
  if(!key) throw Error("No DeepSeek credentials");
  for(const plan of plans) {
    if(existsSync(plan.file+".json")) continue;
    await ask(plan,key);
  }
}
if(mode==="score" || mode==="live") {
  const rows=[];
  for(const {file,item,digest} of plans) {
    if(!existsSync(file+".json")) { rows.push({id:item.id,routeOk:false,actual:"missing"}); continue; }
    const result=JSON.parse(readFileSync(file+".json","utf8"));
    if(result.digest!==digest) throw Error("Unexpected run "+item.id);
    const {usage,discovery,stop}=result;
    const score=await scoreRouting(item,result);
    rows.push({id:item.id,group:item.group,expected:item.route,stop,discovery,usage,...score});
    console.log(item.id,score.actual,score.routeOk,score.compiled,score.rendered,score.formulaOk);
  }
  writeFileSync(join(dir,"results.json"),JSON.stringify({batch,model,fingerprint,rows},null,2));
}
