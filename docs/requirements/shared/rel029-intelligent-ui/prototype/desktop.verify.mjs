import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { launchVerificationServer } from "../../../../../scripts/control-ai-bot.ts";
import { begin } from "./desktop-server.ts";
import { desktopPlan } from "./desktop-cases.ts";
import { examples, holdoutExamples } from "./samples.ts";

test("desktop replay enables cards for the suggested sentences, including a copied list item",()=>{
  for(const question of ["帮我做个工时计算","我想看看装配效率提升后的效果","- 我想看看装配效率提升后的效果",
      "帮我分析一下地区明细","纽约与伦敦有哪些共同工作时间？","帮我对比一下周报变更"]) {
    assert.ok(begin(question)?.prompt.includes("aibot-ui"),question);
  }
  assert.equal(begin("请告诉我办公室名单"),undefined);
  assert.equal(begin("天气怎么样"),undefined);
});

for (const enabled of [false,true]) test("isolated Pi desktop replies with preview "+(enabled?"on":"off"),{timeout:100000},async t=>{
  const env = {...process.env,AI_BOT_TEST_INTELLIGENT_UI:enabled?"1":"0"};
  const fixture = await launchVerificationServer(env,undefined,undefined,undefined,undefined,{scripted:true},[],undefined,
    join(import.meta.dirname,"../../../../../public"));
  t.after(()=>fixture.close());
  const {url,dataDir}=fixture.info;
  async function request(path,body) {
    const response=await fetch(url+path,{method:body?"POST":"GET",headers:{origin:url,"content-type":"application/json"},
      body:body && JSON.stringify(body)});
    assert.ok(response.ok,path+" "+response.status);
    return response;
  }
  const {bots:[bot]}=await (await request("/api/bots?messages=0")).json();
  const {id,threadId}=bot;
  const path="/api/threads/"+threadId;
  const samples=holdoutExamples("binding");
  const item=samples.find(t=>t.id==="b-order").replay;
  const plan=enabled?desktopPlan(samples.map(s=>({id:s.id,answer:s.replay.raw})),
    examples().find(t=>t.id==="work-3").standard.raw):{reply:item.raw};
  writeFileSync(join(dataDir,"room-plan.json"),JSON.stringify({[id]:plan}));
  async function ask(text,editedId){
    const endpoint="/api/bots/"+id+"/messages"+(editedId?"/"+editedId+"/edit":"");
    const {message}=await (await request(endpoint,{threadId,text,sendId:randomUUID()})).json();
    assert.ok(message?.id,text);
    for(let i=0;i<120;i++){
      const {messages}=await (await request(path+"/messages")).json();
      const reply=messages.find(m=>m.role==="bot"&&m.kind==="text"&&m.requestMessageId===message.id);
      if(reply){
        const {bots}=await (await request("/api/bots?messages=0")).json();
        if(!bots.find(b=>b.id===id).tasks.some(task=>task.busy))return reply;
      }
      await pause(200);
    }
    assert.fail("No reply for "+text);
  }
  const reply=await ask("地区明细");
  if(!enabled) {
    assert.equal(reply.blocks,undefined);
    assert.equal(reply.text,item.raw);
    assert.equal((await ask("地区明细",reply.requestMessageId)).blocks,undefined);
    return;
  }
  assert.equal(reply.text,item.text);
  assert.deepEqual(reply.blocks.map(b=>b.kind),["markdown","interactive"]);
  assert.equal(reply.blocks[1].program.binding.ref,"orders_q3");
  const order=await ask("帮我分析一下地区明细");
  assert.equal(order.blocks[1].program.binding.ref,"orders_q3");
  const retry=await ask("帮我分析一下地区明细",order.requestMessageId);
  assert.notEqual(retry.requestMessageId,order.requestMessageId);
  assert.equal(retry.blocks[1].program.binding.ref,"orders_q3");
  const changed=await ask("纽约与伦敦有哪些共同工作时间？",retry.requestMessageId);
  assert.equal(changed.blocks.find(b=>b.kind==="interactive").program.binding.ref,"offices");
  for(const question of ["我想看看装配效率提升后的效果","- 我想看看装配效率提升后的效果"]){
    const work=await ask(question);
    assert.match(work.text,/170 台/);
    assert.ok(work.blocks.some(b=>b.kind==="interactive"&&b.program&&!b.program.binding));
  }
  const unknown=await ask("今天天气怎么样？");
  assert.match(unknown.text,/隔离的智能 UI 回放/);
  assert.equal(unknown.blocks,undefined);
  for(const format of ["json","markdown"]){
    const exported=await (await request(path+"/export?format="+format)).text();
    assert.match(exported,/26000/);
    assert.doesNotMatch(exported,/orders_q3|aibot-ui|function Panel|"blocks"|__h\(/);
  }
});
