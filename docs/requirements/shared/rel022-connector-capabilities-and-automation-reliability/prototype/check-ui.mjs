import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { launchVerificationServer, runControlAiBot } from "../../../../../scripts/control-ai-bot.ts";
import { startFakeCodeAI } from "../../../../../server/testing/fake-codeai.ts";
import { startFakeWorkBuddy } from "../../../../../server/testing/fake-workbuddy.ts";
const require = createRequire("C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1205-35-0_26.1205.35.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json");
const { chromium } = require("playwright");
const base = resolve(".aibot-scratch/verify-evidence/rel022-implementation"); mkdirSync(base,{recursive:true});
const output = mkdtempSync(join(base,"ui-")), report={passed:false,cases:[],errors:[],responses:[],screenshots:[]};
let wb, codeai, fixture, browser, page;
const api=async(path,method="GET",body)=>{const r=await fetch(fixture.info.url+path,{method,headers:{origin:fixture.info.url,"content-type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});assert(r.ok,method+" "+path+" "+r.status);return r.json();};
try {
 wb=await startFakeWorkBuddy();wb.state.approved=true;codeai=await startFakeCodeAI();
 fixture=await launchVerificationServer({AI_BOT_TEST_WORKBUDDY_ORIGIN:wb.origin,AI_BOT_TEST_CODEAI_ORIGIN:codeai.origin},undefined,undefined,undefined,undefined,{scripted:true},["pi"],undefined,resolve(".aibot-scratch/build/ui"));
 report.fixture={url:fixture.info.url,pid:fixture.info.pid}; assert.equal((await api("/api/health")).pid,fixture.info.pid);
 await api("/api/workbuddy/login","POST",{id:randomUUID()});
 for(let n=0;n<100 && !(await api("/api/workbuddy")).connected;n++)await new Promise(r=>setTimeout(r,50));
 assert((await api("/api/workbuddy")).connected); await api("/api/codeai","POST",{});
 browser=await chromium.launch({headless:true,executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe"});
 const context=await browser.newContext({viewport:{width:1280,height:1000}});page=await context.newPage();
 page.on("pageerror",e=>report.errors.push(String(e)));page.on("response",r=>{if(r.status()>=400)report.responses.push({path:new URL(r.url()).pathname,status:r.status()});});
 for(const language of ["zh","en"]) for(const width of [1280,430]) {
  await api("/api/config","PUT",{language});const copy=JSON.parse(readFileSync("src/locales/"+language+".json","utf8"));
  const {bot}=await api("/api/bots","POST",{name:"Grant "+language+" "+width});
  await api("/api/bots/"+bot.id,"PATCH",{mcpServers:["workbuddy","codeai"]});
  await api("/api/bots/"+bot.id+"/tasks/"+bot.threadId,"PATCH",{approvalMode:"full",acknowledgeLocalAuto:true});
  const tomorrow=new Date(Date.now()+86400000).toISOString();
  writeFileSync(join(fixture.info.dataDir,"room-plan.json"),JSON.stringify({[bot.id]:{steps:[{tool:"create_trigger",arguments:{when:"schedule",name:"WorkBuddy fixed "+language+" "+width,instructions:"Claim current check-in once.",schedule:{type:"once",at:tomorrow},app_action:{kind:"app-checkin",connectionId:"workbuddy-desktop"}}}],reply:"Confirm the account-specific automatic check-in card."}}));
  await runControlAiBot(["run","--url",fixture.info.url,"--bot",bot.id,"--text","Schedule automatic WorkBuddy check-in tomorrow on this computer.","--wait","turn","--timeout","60s"]);
  await page.setViewportSize({width:1280,height:1000});await page.goto(fixture.info.url);
  await page.locator("[data-sidebar-bot-row="+JSON.stringify(bot.id)+"]").click();
  await page.setViewportSize({width,height:width===430?900:1000});

  const pending=page.locator("[data-mid]").filter({hasText:"Fixture WorkBuddy"});await pending.first().waitFor();
  assert(!(await pending.first().textContent()).includes("Bot’s current model"));

  const buttons=pending.first().getByRole("button");
  const confirm=buttons.filter({hasText:new RegExp("^(Confirm|确认|允许一次)$")});
  const button=await confirm.count()?confirm.first():page.getByRole("button",{name:/^(Confirm|确认|允许一次)$/}).first();await button.click({trial:true});
  const pendingShot=join(output,language+"-"+width+"-grant.png");await page.screenshot({path:pendingShot});report.screenshots.push(pendingShot);await button.click();
  await page.locator("[data-revoke-app-authorization]").waitFor();
  assert.equal(wb.state.claims,0);
  const current=(await api("/api/routines")).routines.find(r=>r.botId===bot.id);assert(current.appAction.authorization);
  await page.locator("[data-revoke-app-authorization]").click();
  for(let n=0;n<100 && (await api("/api/routines")).routines.find(r=>r.id===current.id).appAction.authorization;n++)await new Promise(r=>setTimeout(r,50));
  const revoked=(await api("/api/routines")).routines.find(r=>r.id===current.id);assert(!revoked.enabled&&!revoked.appAction.authorization);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));report.cases.push({language,width,grantConfirmed:true,revoked:true,claims:0});
  await page.setViewportSize({width:1280,height:1000});await page.locator("[data-sidebar-nav=apps]").click();
  await page.locator("[data-apps-filter=local-ai]").click();
  for(const id of ["workbuddy-desktop","codeai-desktop"]) {
   await page.setViewportSize({width:1280,height:1000});await page.locator("[data-apps-list] [data-app-tile="+id+"]").click();await page.setViewportSize({width,height:width===430?900:1000});
   const detail=page.locator("[data-app-detail=desktop-app]");await detail.waitFor();
   const marker=id==="workbuddy-desktop"?"[data-checkin-authorization]":"[data-codeai-creation]";await detail.locator(marker).waitFor();
   assert((await detail.locator(marker).textContent()).includes(copy[id==="workbuddy-desktop"?"workbuddy.usage":"codeai.creation"]));
   assert(await detail.evaluate(n=>n.scrollWidth<=n.clientWidth));assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const shot=join(output,language+"-"+width+"-"+id+".png");await page.screenshot({path:shot});report.screenshots.push(shot);report.cases.push({language,width,detail:id,passed:true});await page.keyboard.press("Escape");
  }
  await page.keyboard.press("Escape");
 }
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.responses.filter(r=>!(r.path==="/api/phones"&&r.status===410)),[]);report.passed=true;
}catch(e){report.error=String(e);process.exitCode=1;if(page){await page.screenshot({path:join(output,"failure.png")}).catch(()=>{});writeFileSync(join(output,"failure.txt"),await page.locator("body").innerText().catch(()=>""));}console.error(e);}
finally{await browser?.close();if(fixture)writeFileSync(join(output,"server.log"),readFileSync(fixture.info.logPath));await fixture?.close();await wb?.close();await codeai?.close();writeFileSync(join(output,"result.json"),JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,cases:report.cases.length,error:report.error,output}));}
