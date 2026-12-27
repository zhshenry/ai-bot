import { createRequire } from "node:module";
import { ownTurnText } from "../../../../../server/testing/room-handoff-agent.ts";
import { readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import assert from "node:assert/strict";
import { launchVerificationServer } from "../../../../../scripts/control-ai-bot.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = join(process.cwd(),".aibot-scratch/verify-evidence/rel029-next/browser");
mkdirSync(out,{recursive:true});
const replay = JSON.parse(readFileSync(new URL("../evidence/p1-live-20261227.json",import.meta.url),"utf8")).rows[0];
const doc = "对比下两版文本。\n原稿：周一交付\n修订稿：周二交付";
const comparison = '将交付日从周一改为周二。\n```aibot-ui data="document" title="交付调整"\nfunction Compare({data}){return <Diff before={data.original} after={data.revised}/>}\n```';
const cases = [
  ["你好，今天怎么样？","你好，今天很好。",false],
  [replay.question,replay.answer,true],
  [doc,comparison,true],
  ["看看未完成的卡片","预计 7 人。\n```aibot-ui\nfunction Incomplete(){return <Box>",true],
  ["按原来的条件再算一次","按现有条件计算需要 7 人。",false],
];
let index = 0;
const result = [];
let cardRequests = 0;
const room = {scripted:true, async generateText(prompt, request) {
  if (!prompt.includes("Regenerate only the failed card")) return "工单排期";
  cardRequests++;
  assert.ok(!request.tools?.length);
  assert.doesNotMatch(prompt,/请给出轮班建议|周一交付|周二交付|function Incomplete/);
  await pause(400);
  return cardRequests === 1 ? "no UI" :
    '```aibot-ui title="排班试算"\nfunction Plan(){const [d,setD]=useState(5);return <Box><Slider label="安排天数" min={1} max={8} step={1} value={d} onChange={setD}/><Metric label="所需人数" value={Math.ceil(32/d)} unit="人"/></Box>}\n```';
}, async generatePlan(turn, delta) {
  const item = cases[index];
  if (!item || !ownTurnText(turn.prompt).includes(item[0])) return {reply:"测试用例未命中"};
  result.push(turn.systemPrompt.includes("aibot-ui"));
  index++;
  for (const piece of item[1].match(/[\s\S]{1,53}/g)) {delta(piece);await pause(7);}
  return {reply:""};
}};
const fixture = await launchVerificationServer({...process.env,AI_BOT_TEST_INTELLIGENT_UI:"0",AI_BOT_TEST_PORTS:"23620-23649"},
  undefined, undefined, undefined, undefined, room, [], undefined, join(process.cwd(),".aibot-scratch/build/rel029-next"));
const {url} = fixture.info;
const request = async(path,body) => {
  const r = await fetch(url+path,{method:body?"PATCH":"GET",headers:{origin:url,"content-type":"application/json"},body:body && JSON.stringify(body)});
  assert.ok(r.ok,path+" "+r.status);
  return r.json();
};
let browser, p;
const errors=[];
try {
  const bots = async () => (await request("/api/bots?messages=0")).bots;
  const [{threadId}] = await bots();
  const messages = async () => (await request("/api/threads/"+threadId+"/messages")).messages;
  const toggle = async intelligentUi => {
    const changed = await request("/api/config",{features:{intelligentUi}});
    assert.equal(changed.features.intelligentUi,intelligentUi);
    await p.reload();
    await p.locator("textarea[data-composer-draft]").waitFor();
    await pause(550);
  };
  browser = await chromium.launch({headless:true,channel:"msedge"});
  const ctx = await browser.newContext({viewport:{width:1320,height:940},locale:"zh-CN"});
  p = await ctx.newPage();
  p.setDefaultTimeout(16000);
  p.on("pageerror",e=>{errors.push(e.message); console.log("pageerror",e.message.slice(0,190));});
  p.on("console",m=>{if(m.type()==="error") console.log("console",m.text().slice(0,185));});
  p.on("worker",w=>console.log("Worker",new URL(w.url()).pathname));
  p.on("response",r=>{if(r.url().includes("intelligent-ui/") || r.status() >= 400) console.log(new URL(r.url()).pathname,r.status());});
  await p.goto(url);
  console.log("page",p.url(),await p.title());
  assert.equal(new URL(p.url()).origin,new URL(url).origin);
  assert.match(await p.title(),/AI Bot/i);
  const input = p.locator("textarea[data-composer-draft]");
  await input.waitFor();
  await pause(1200);
  const dismiss=p.getByRole("button",{name:"以后再说",exact:true});
  if(await dismiss.isVisible()) await dismiss.click();
  async function ask(i) {
    await input.fill(cases[i][0]);
    await input.press("Enter");
    for (let n=0;n<160;n++) {
      await pause(220);
      const h=await messages();
      const k=h.findLastIndex(m=>m.role==="user"&&m.text===cases[i][0]);
      const reply=k>=0&&h.slice(k+1).find(m=>m.role==="bot"&&m.kind==="text");
      if(reply && !(await bots())[0].tasks.some(t=>t.busy)) {
        console.log(i,reply.text?.slice(0,48),reply.blocks?.map(b=>b.kind+(b.issue??"")),result[i]);
        assert.equal(result[i],cases[i][2]);
        await pause(450);
        return reply;
      }
    }
    throw Error("turn "+i+" did not settle");
  }
  assert.equal((await request("/api/config")).features.intelligentUi,false);
  assert.equal((await ask(0)).blocks,undefined);
  await toggle(true);
  const answer=await ask(1);
  assert.ok(answer.blocks.some(b=>b.program));
  const card=p.locator(".intelligent-reply").first(), slider=card.locator("input[type=range]").last();
  await slider.waitFor();
  await slider.press("ArrowRight");
  await pause(600);
  assert.equal(await slider.inputValue(),"5");
  assert.match(await card.innerText(),/7\s*人/);
  assert.equal(await card.locator("article").evaluate(n=>getComputedStyle(n).backgroundColor),"rgb(255, 255, 255)");
  await input.fill("请给出轮班建议");
  const draft=card.getByRole("button",{name:"按当前条件追问"});
  const before=(await messages()).length;
  await draft.click();
  await draft.click();
  await pause(350);
  const text=await input.inputValue();
  console.log("draft",text);
  assert.match(text,/请给出轮班建议/);
  assert.match(text,/5/);
  assert.equal(text.match(/当前条件/g)?.length,1);
  assert.equal((await messages()).length,before);
  await p.screenshot({path:join(out,"followup.png")});
  await input.fill("");
  await p.reload();
  await slider.waitFor();
  await pause(400);
  assert.equal(await slider.inputValue(),"5");
  await card.getByText("重置",{exact:true}).click();
  await pause(400);
  assert.equal(await slider.inputValue(),"4");
  console.log("slider, draft, reload, reset OK");
  const d=await ask(2);
  assert.ok(d.blocks.some(b=>b.program?.binding?.ref==="document"));
  await p.locator(".intelligent-reply .changes ins").waitFor();
  assert.match(await p.locator(".changes ins").innerText(),/周二/);
  assert.equal(await draft.count(),0);
  await p.screenshot({path:join(out,"diff.png")});
  const incomplete = await ask(3);
  assert.equal(incomplete.text,"预计 7 人。");
  assert.ok(!incomplete.blocks?.some(b=>b.program));
  const retry = p.getByRole("button",{name:"重新生成卡片"});
  await retry.waitFor();
  assert.equal(cardRequests,0);
  await input.fill("保留此草稿");
  await p.screenshot({path:join(out,"retry.png")});
  await retry.click();
  await p.getByText("未能重新生成卡片，可稍后再试。").waitFor();
  assert.equal(cardRequests,1);
  const previous = (await messages()).map(m=>m.id);
  await retry.click();
  await p.getByRole("button",{name:"正在生成…",disabled:true}).waitFor();
  await retry.waitFor({state:"detached"});
  const repaired=p.locator('[data-citation-source="'+incomplete.id+'"]');
  await repaired.locator("input[type=range]").last().waitFor();
  assert.equal(cardRequests,2);
  assert.equal(await input.inputValue(),"保留此草稿");
  const updated=await messages();
  assert.deepEqual(updated.map(m=>m.id),previous);
  assert.equal(updated.find(m=>m.id===incomplete.id).text,incomplete.text);
  assert.equal(index,4);
  await p.screenshot({path:join(out,"regenerated.png")});
  await p.reload();
  await repaired.locator("input[type=range]").last().waitFor();
  assert.equal(cardRequests,2);
  assert.equal(await p.locator("vite-error-overlay").count(),0);
  console.log("manual card regeneration, original text, draft, no tools, reload OK");
  for(const format of ["json","markdown"]){
    const res=await fetch(url+"/api/threads/"+threadId+"/export?format="+format,{headers:{origin:url}});
    assert.ok(res.ok);
    const exported=await res.text();
    assert.match(exported,/32/);
    assert.doesNotMatch(exported,/aibot-ui|function Incomplete|"blocks"|__h\(/);
  }
  await toggle(false);
  assert.equal(await p.locator(".intelligent-reply").count(),0);
  assert.equal((await ask(4)).blocks,undefined);
  await p.screenshot({path:join(out,"disabled.png")});
  assert.deepEqual(errors,[]);
  console.log("PASS",result);
} catch(e) {
  if(p){ console.log((await p.locator("body").innerText()).slice(-500)); await p.screenshot({path:join(out,"error-"+Date.now()+".png")}); }
  throw e;
} finally {await browser?.close();await fixture.close();}
