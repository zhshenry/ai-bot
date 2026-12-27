import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { join } from "node:path";
import { launchVerificationServer } from "../../../../../scripts/control-ai-bot.ts";
import { begin } from "./desktop-server.ts";
import { desktopSession, generateLive } from "./desktop-live.ts";
import { livePrompt } from "./desktop-prompt.ts";
import { holdoutExamples } from "./samples.ts";

const fence = "\x60\x60\x60";
const panel = fence+'aibot-ui title="人数试算"\nfunction Panel(){const [n,setN]=useState(4);return <Box><Slider label="人数" min={1} max={8} step={1} value={n} onChange={setN}/><Metric label="天数" value={Math.ceil(800/(25*n))}/></Box>}\n'+fence;
const order = holdoutExamples("binding").find(s=>s.id==="b-order").replay;
const diff = holdoutExamples("binding").find(s=>s.replay.raw.includes('data="release"')).replay;
const choice = {name:"show_widget",arguments:{title:"选择一项",options:["下午","上午"]}};
const page = {name:"show_html",arguments:{title:"本周安排",html:"<h2>本周安排</h2><p>测试预览</p>"}};

test("generation is opt-in and data is granted only by the current sample name",async()=>{
  assert.equal(begin("自由提问"),undefined);
  assert.equal(livePrompt("用订单样例按地区查看").ref,"orders_q3");
  assert.equal(livePrompt("对照订单样例和时区样例").ref,undefined);
  assert.equal(livePrompt("查我的订单").ref,undefined);
  assert.ok(begin("自由提问",true).prompt.includes("show_widget"));
  const review=begin("对比启动步骤样例",true).project("1",diff.raw,true,false);
  assert.match(review.text,/npm start.+pnpm start.+Node 24/s);
  assert.deepEqual(review.blocks.map(b=>b.kind),["markdown","interactive"]);
  assert.doesNotMatch(review.text,/release|aibot-ui|function/);
  const denied=begin("未授权",true).project("1",diff.raw,true,false);
  assert.ok(denied.blocks[0].issue);
  assert.doesNotMatch(denied.text,/Node 24/);
  assert.equal(begin("试算",true).project("1","正文\n"+panel,true,true).blocks,undefined);
  assert.equal(begin("试算",true).project("1","正文\n"+panel.slice(0,-3),true,false).blocks[1].program,undefined);
  if(process.env.AI_BOT_EVAL_LIVE !== "1") await assert.rejects(generateLive({},()=>{},new AbortController().signal),/disabled/);
});

test("isolated chat sends the typed question, restores text, streams once and confines display tools",{timeout:140000},async t=>{
  const inputs=[],answers=[];
  const session=desktopSession(async (input,write,signal)=>{
    inputs.push(input);
    const next=answers.shift();
    if(next.error)throw Error("private detail");
    if(next.wait){
      write("正在准备\n"+fence+"aibot-ui\nfunction Panel(){");
      await pause(30000,null,{signal});
    }
    if(next.text) for(const piece of next.text.match(/[\s\S]{1,43}/g))write(piece);
    return {calls:next.calls??[]};
  },15);
  const fixture=await launchVerificationServer({...process.env,AI_BOT_TEST_INTELLIGENT_UI:"1"},undefined,undefined,
    undefined,undefined,{scripted:true,generatePlan:session.generatePlan},[],undefined,join(import.meta.dirname,"../../../../../public"));
  t.after(()=>fixture.close());
  const {url}=fixture.info;
  async function request(path,body){
    const response=await fetch(url+path,{method:body?"POST":"GET",headers:{origin:url,"content-type":"application/json"},
      body:body&&JSON.stringify(body)});
    assert.ok(response.ok,path+" "+response.status);
    return response;
  }
  const bots=async()=>(await (await request("/api/bots?messages=0")).json()).bots;
  const [{id,threadId}]=await bots();
  session.bind({url,botId:id,threadId});
  const history=async()=>(await (await request("/api/threads/"+threadId+"/messages")).json()).messages;
  const root="/api/bots/"+id;
  async function ask(text,next,edit){
    const index=inputs.length;
    answers.push(next);
    const {message}=await (await request(root+"/messages"+(edit?"/"+edit+"/edit":""),{threadId,text,sendId:randomUUID()})).json();
    let stopped=false;
    for(let i=0;i<110;i++){
      await pause(165);
      const all=await history();
      const rows=all.slice(all.findIndex(m=>m.id===message.id)+1);
      const task=(await bots())[0].tasks.find(task=>task.busy);
      if(next.wait&&!stopped&&inputs.length>index) {
        await request(root+"/interrupt",{threadId});
        stopped=true;
      }
      if(!task && (rows.length||stopped)){
        assert.equal(inputs.length,index+1,JSON.stringify(rows.map(m=>[m.kind,m.text?.slice(0,140)])));
        return {id:message.id,rows,reply:rows.findLast(m=>m.role==="bot"&&m.kind==="text")};
      }
    }
    assert.fail("No response for "+text);
  }
  const first=await ask("800 张任务，每人每天完成 25 张，怎么安排？",{text:"4 人用 8 天。\n\n"+panel});
  assert.equal(first.reply.text,"4 人用 8 天。");
  assert.ok(first.reply.blocks[1].program);
  assert.deepEqual(inputs[0].tools.map(t=>t.name),["show_widget","show_html"]);
  assert.equal(inputs[0].messages[0].content,"800 张任务，每人每天完成 25 张，怎么安排？");
  const plain=await ask("改成 5 人，只要文字。",{text:"需要 7 天。"});
  assert.match(inputs.at(-1).messages[0].content,/4 人用 8 天/);
  assert.doesNotMatch(inputs.at(-1).messages[0].content,/function Panel|aibot-ui|Current time|workspaces/);
  assert.equal(plain.reply.blocks,undefined);
  const orders=await ask("请筛选订单样例的地区",{text:order.raw});
  assert.ok(orders.reply.blocks[1].program.binding.ref==="orders_q3");
  const edited=await ask("对比启动步骤样例",{text:diff.raw},orders.id);
  assert.match(edited.reply.text,/pnpm start/);
  assert.doesNotMatch(inputs.at(-1).systemPrompt,/orders_q3/);
  const duplicate=await ask("给一个计算器",{text:"试算\n"+panel,calls:[page]});
  assert.ok(duplicate.reply.blocks[1].program);
  assert.ok(!duplicate.rows.some(m=>m.kind==="app"));
  for(const call of [{...page,arguments:{...page.arguments,path:"other"}},{...page,arguments:{title:"标题",html:"<script>1</script>"}},{name:"run_cli",arguments:{}}]){
    const blocked=await ask("测试不支持的展示",{calls:[call]});
    assert.match(blocked.reply.text,/未能安全显示/);
    assert.ok(!blocked.rows.some(m=>m.kind==="app"||m.kind==="widget"));
  }
  for(const [call,kind] of [[page,"app"],[choice,"widget"]]){
    const shown=await ask("请展示"+kind,{calls:[call]});
    assert.equal(shown.rows.filter(m=>m.kind===kind).length,1,JSON.stringify(shown.rows.map(m=>[m.kind,m.text?.slice(0,150),m.tool?.name])));
    assert.ok(shown.rows.every(m=>!m.blocks));
  }
  const empty=await ask("模型空响应",{});
  assert.match(empty.reply.text,/没有返回/);
  const pseudo=await ask("独立页面",{text:" \n<show_html>\n<title>读书会</title>\n<html><h1>读书会</h1><p>日程</p></html></show_html>\n已生成独立页面"});
  assert.match(pseudo.reply.text,/文字预览.+读书会.+日程/s);
  assert.doesNotMatch(pseudo.reply.text,/show_html|已生成独立页面/);
  assert.ok(!pseudo.rows.some(m=>m.kind==="app"));
  const offline=await ask("网络暂时断开",{error:true});
  assert.doesNotMatch(JSON.stringify(offline.rows),/private detail/);
  assert.ok(offline.rows.some(m=>m.kind==="error"||m.turnSucceeded===false));
  const retried=await ask("网络暂时断开",{text:"恢复成功。"},offline.id);
  assert.equal(retried.reply.text,"恢复成功。");
  const cancelled=await ask("只生成部分代码",{wait:true});
  assert.doesNotMatch(JSON.stringify(cancelled.rows),/aibot-ui|function Panel|"program"/);
  const search=async q=>(await (await request("/api/search?q="+encodeURIComponent(q)+"&threadId="+threadId)).json()).hits;
  assert.ok((await search("pnpm start")).length);
  assert.equal((await search("__h(")).length,0);
  for(const format of ["json","markdown"]){
    const text=await (await request("/api/threads/"+threadId+"/export?format="+format)).text();
    assert.match(text,/pnpm start/);
    assert.doesNotMatch(text,/orders_q3|aibot-ui|function Panel|__h\(/);
  }
});
