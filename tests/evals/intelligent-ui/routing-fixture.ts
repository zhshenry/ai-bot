import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { launchVerificationServer, runControlAiBot } from "../../../scripts/control-ai-bot.ts";
import type { RoutingCase } from "./routing-cases.ts";

const seed = "用 Data 展示订单表，字段为 region 和 amount。";
const sql = "SELECT * FROM (VALUES ('华东',59.52), ('华东',59.76), ('华东一区',81.00)) AS t(region,amount)";
const dataStep = { server: "mcp", tool: "call_tool", arguments: { name: "data_data_show", arguments: { kind: "table", title: "订单", sql } } };

export type Capture = {messages: {role: string; content: string | {type: string; text:string}[]}[];
  tools: {type: string; function: {name: string; description: string; parameters: object}}[]};

function clean(input: Capture, home: string): Capture {
  const { messages, tools } = input;
  const payload = JSON.stringify({messages, tools})
    .replaceAll(JSON.stringify(home).slice(1,-1).replaceAll("\\","\\\\"), "/fixture")
    .replaceAll(JSON.stringify(process.cwd()).slice(1,-1).replaceAll("\\","\\\\"), "/app")
    .replaceAll("C:\\\\Users\\\\…", "/example")
    .replaceAll(JSON.stringify(home).slice(1,-1), "/fixture")
    .replaceAll(home.replaceAll("\\", "/"), "/fixture")
    .replaceAll(JSON.stringify(process.cwd()).slice(1,-1), "/app")
    .replaceAll(process.cwd().replaceAll("\\", "/"), "/app");
  if (/sk-[a-z0-9]{20}|bearer [a-z0-9]{12}|fixture-pi-key|[a-z]:[\\/]+(?:Users|Myself)|@[^ @]+\.(?:cn|com)\b|https?:\/\/127\.0\.0\.1:\d+/i.test(payload))
    throw Error("Fixture contained a private path, local endpoint or credential");
  return JSON.parse(payload);
}

export async function capture(cases: RoutingCase[], dir: string) {
  mkdirSync(dir, {recursive: true});
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, {scripted:true, models:["deepseek-flash"]});
  const {url, dataDir} = fixture.info;
  const requestFile = join(dataDir, "fake-pi-requests.jsonl");
  const requests = (): Capture[] => !existsSync(requestFile) ? [] :
    readFileSync(requestFile, "utf8").trim().split("\n").filter(Boolean).map(line=>JSON.parse(line));
  async function api(method:string,path:string,body:object) {
    const r = await fetch(url+path,{method, headers:{origin:url,"content-type":"application/json"},body:JSON.stringify(body)});
    if(!r.ok) throw Error(method+" "+path+" "+r.status+" "+(await r.text()).slice(0,140));
    return r.json();
  }
  try {
    await api("PATCH","/api/config",{features:{intelligentUi:true,llmThreadTitles:false}});
    const send = async (botId:string, threadId:string, text:string, plan:object) => {
      writeFileSync(join(dataDir,"room-plan.json"),JSON.stringify({[botId]:plan}));
      const count = requests().length;
      await api("POST","/api/bots/"+botId+"/messages",{threadId,text});
      const result = await runControlAiBot(["wait","--url",url,"--bot",botId,"--task",threadId,"--timeout","45"]);
      if ((result as {status:string}).status!=="settled") throw Error("Unsettled fixture");
      return requests().slice(count).filter(r=>r.tools?.length && JSON.stringify(r.messages).includes(JSON.stringify(text).slice(1,-1)));
    };
    for (const item of cases) {
      const created: unknown = await api("POST","/api/bots",{name:"Evaluator "+(cases.indexOf(item)+1),settings:{approvalMode:"full"}});
      if (!created || typeof created !== "object" || !("bot" in created)) throw Error("Missing fixture bot");
      const {bot} = created;
      if (!bot || typeof bot !== "object" || !("id" in bot) || typeof bot.id !== "string" ||
          !("threadId" in bot) || typeof bot.threadId !== "string") throw Error("Invalid fixture bot");
      if (item.binding==="result") {
        const chain = await send(bot.id,bot.threadId,seed,{steps:[dataStep],reply:"已显示订单表。"});
        if(chain.length<2) throw Error("Missing fixture Data tool response");
      }
      const [initial] = await send(bot.id,bot.threadId,item.question,{reply:"已收到。"});
      if(!initial) throw Error("Missing Pi input "+item.id);
      const payload = clean(initial,dataDir);
      const msg = JSON.stringify(payload.messages);
      if((item.route==="ui" && !msg.includes("aibot-ui")) || (item.binding && !msg.includes(JSON.stringify('data="'+item.binding+'"').slice(1,-1))))
        throw Error("Missing production context "+item.id);
      writeFileSync(join(dir,item.id+".input.json"),JSON.stringify(payload));
      console.log(item.id,payload.tools.length,msg.length);
    }
  } finally { await fixture.close(); }
}
