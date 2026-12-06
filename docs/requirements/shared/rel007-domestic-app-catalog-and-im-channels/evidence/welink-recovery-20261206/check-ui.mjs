import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {launchVerificationServer} from '../../../scripts/control-ai-bot.ts';
const require=createRequire('C:/Program Files/WindowsApps/OpenAI.CodexPrimaryRuntime.v26-1205-35-0_26.1205.35.0_x64__3k8sg7r9htsxt/dependencies/node/node_modules/playwright/package.json');
const {chromium}=require('playwright');
const root=process.cwd(),evidence=join(root,'.aibot-scratch/verify-evidence/welink-recovery-20261206');
const pictures='C:/Users/henry/.codex/visualizations/2026/12/01/01a22f57-4fa3-7153-9780-3225f6801f23/welink-recovery-20261206';
mkdirSync(pictures,{recursive:true});
const report={status:'running',checks:[],cases:[],screenshots:[],errors:[],failedResponses:[],scope:'Owned isolated service, synthetic HOME/data and CLI HTTP fixture; headless installed Chrome; no real office account or WeClaw task'};
let fixture,browser,page,bot,threadId,locale='zh',health='logged-out',owner='z00123456',login,refreshRelease,expireReads=0;
const calls=[];
const office=createServer(async(req,res)=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);const {args}=JSON.parse(Buffer.concat(chunks).toString());calls.push({args,time:Date.now()});
 if(args[0]==='auth'&&args[1]==='login'){login=res;res.write('+--------+\n| █ ▄ █ |\n+--------+\n');return;}
 if(args[0]==='auth')return res.end(health==='client-closed'?'cannot connect to WeLink PC':`UID: ${owner}\nUser Token: ${health==='ready'?'valid (expires in 1h)':'expired'}\nRefresh Token: ${health==='refreshable'||health==='ready'?'valid':'expired'}`);
 if(args[0]==='im'&&args[1]==='query-recent-conversation'){if(refreshRelease!==undefined)await new Promise(done=>{refreshRelease=done;});health='ready';return res.end('{}');}
 if(args[0]==='mail'){if(expireReads-->0){health='refreshable';res.statusCode=401;return res.end('token expired');}return res.end('{"code":200,"data":[{"subject":"RECOVERED_MAIL"}]}');}
 if(args[0]==='im'&&args[1]==='send-to-user'){health='refreshable';return res.end('ambiguous fixture receipt');}
 res.end('{"code":200}');
});
const api=async(path,method='GET',body)=>{const response=await fetch(fixture.info.url+path,{method,headers:{origin:fixture.info.url,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});const result=await response.json();assert(response.ok,`${method} ${path}: ${response.status} ${JSON.stringify(result)}`);return result;};
const until=async(fn,ms=20000)=>{const end=Date.now()+ms;while(Date.now()<end){const value=await fn();if(value)return value;await new Promise(done=>setTimeout(done,100));}throw new Error('Condition timed out');};
const copy=(key,params={})=>Object.entries(params).reduce((s,[key,value])=>s.replaceAll(`{${key}}`,value),JSON.parse(readFileSync(join(root,`src/locales/${locale}.json`),'utf8'))[key]);
const tile=()=>page.locator('[data-app-detail=office] [data-app-tile=welink]');
const healthText=state=>tile().getByText(copy(`nativeOffice.auth.${state}`),{exact:true});
const status=()=>api('/api/native-office/welink');
const reads=()=>calls.filter(c=>c.args[0]==='mail').length,renewals=()=>calls.filter(c=>c.args[0]==='im'&&c.args[1]==='query-recent-conversation').length,sends=()=>calls.filter(c=>c.args[0]==='im'&&c.args[1]==='send-to-user').length;
const shot=async name=>{await page.evaluate(async()=>{await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));});const path=join(pictures,name);await page.screenshot({path});report.screenshots.push(path);};
const overflow=async()=>{assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('[data-app-detail]')].filter(n=>!n.hidden).every(n=>n.scrollWidth<=n.clientWidth)),'horizontal overflow');};
const saved=()=>JSON.stringify(JSON.parse(readFileSync(join(fixture.info.dataDir,'config.json'),'utf8')).mcpServers.welink);
const open=async()=>{await page.locator('[data-sidebar-nav=apps]').click();await page.locator('[data-apps-list] [data-app-tile=welink]').click();await tile().waitFor();};
try{
 await new Promise(done=>office.listen(0,'127.0.0.1',done));const origin=`http://127.0.0.1:${office.address().port}`;
 fixture=await launchVerificationServer({...process.env,AI_BOT_TEST_OFFICE_ORIGIN:origin},undefined,undefined,undefined,undefined,{scripted:true},['pi'],undefined,join(root,'.aibot-scratch/build/ui-welink-recovery-20261206'));
 assert.equal((await api('/api/health')).pid,fixture.info.pid);report.fixture={...fixture.info};
 const pi=(await api('/api/instances')).instances.find(v=>v.instanceId==='pi-agent');assert(pi);
 ({bot}=await api('/api/bots','POST',{name:'WeLink Recovery Fixture',modelSelection:{instanceId:'pi-agent',model:pi.models.default},approvalMode:'full',mcpServers:['welink']}));
 browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});const context=await browser.newContext({viewport:{width:1280,height:1000},locale:'zh-CN'});page=await context.newPage();
 page.on('pageerror',error=>report.errors.push(String(error)));page.on('response',response=>{if(response.status()>=400)report.failedResponses.push({url:response.url(),status:response.status()});});
 await api('/api/config','PUT',{language:'zh'});await page.goto(fixture.info.url);await open();
 await tile().getByRole('button',{name:copy('hostedMcp.connect',{service:copy('nativeOffice.welink')}),exact:true}).click();await tile().getByLabel(copy('nativeOffice.qr')).waitFor();await shot('initial-qr-zh.png');
 health='ready';login.end('Login successful');await until(async()=>(await status()).connected);await tile().getByRole('button',{name:copy('hostedMcp.disconnect',{service:copy('nativeOffice.welink')}),exact:true}).waitFor();await api(`/api/bots/${bot.id}`,'PATCH',{mcpServers:['welink']});const binding=saved();
 report.checks.push('Actual detail connect starts transient QR and binds the verified synthetic account.');
 health='refreshable';refreshRelease=false;const check=api('/api/native-office/welink/check','POST');await healthText('renewing').waitFor();await shot('renewing-zh.png');await until(()=>typeof refreshRelease==='function');refreshRelease();refreshRelease=undefined;assert((await check).connected);
 report.checks.push('In-flight readonly renewal appears as a short state in the real detail page.');
 health='logged-out';await api('/api/native-office/welink/check','POST');await healthText('needs-login').waitFor();await tile().getByRole('button',{name:copy('nativeOffice.reauthorize'),exact:true}).waitFor();
 assert.equal(saved(),binding);assert.deepEqual((await api('/api/bots?messages=0')).bots.find(v=>v.id===bot.id).mcpServers,['welink']);
 assert.equal(await tile().getByLabel(copy('nativeOffice.path')).count(),0);await shot('expired-zh.png');report.checks.push('Expiry retains binding, Bot grants and Disconnect; exposes Authorize again without path setup.');
 await tile().getByRole('button',{name:copy('nativeOffice.reauthorize'),exact:true}).click();await tile().getByLabel(copy('nativeOffice.qr')).waitFor();await tile().getByRole('button',{name:copy('mcp.auth.cancel'),exact:true}).click();await until(async()=>!(await status()).login);assert.equal(saved(),binding);
 await tile().getByRole('button',{name:copy('nativeOffice.reauthorize'),exact:true}).click();await tile().getByLabel(copy('nativeOffice.qr')).waitFor();owner='z00987654';health='ready';login.end('Login successful');await healthText('account-changed').waitFor();assert.equal(saved(),binding);assert.equal((await status()).connected,false);await shot('wrong-account-zh.png');
 owner='z00123456';await tile().getByRole('button',{name:copy('nativeOffice.reauthorize'),exact:true}).click();await tile().getByLabel(copy('nativeOffice.qr')).waitFor();login.end('Login successful');await until(async()=>(await status()).connected);assert.equal(saved(),binding);report.checks.push('Cancel and wrong-account QR preserve the original binding; the original account can authorize again.');
 health='client-closed';await api('/api/native-office/welink/check','POST');await healthText('client-closed').waitFor();health='ready';await tile().getByRole('button',{name:copy('nativeCli.rescan'),exact:true}).click();await until(async()=>(await status()).connected);report.checks.push('Closed client is distinct from expired login and the Check again control restores the same binding.');
 const read={server:'welink',tool:'welink_read',arguments:{service:'mail',subcommand:'list',args:['--max','5']}};
 const write={server:'welink',tool:'welink_write',arguments:{service:'im',subcommand:'send-to-user',args:['--receiver','fixture-peer','--text','RECOVERY_WRITE_ONCE']}};
 writeFileSync(join(fixture.info.dataDir,'room-plan.json'),JSON.stringify({[bot.id]:{script:[{key:'recovery',match:['RECOVERY_FLOW'],steps:[read,write],reply:'RECOVERY_FINISHED'}]}}));
 const beforeReads=reads(),beforeRenew=renewals();expireReads=1;await api(`/api/bots/${bot.id}/messages`,'POST',{text:'RECOVERY_FLOW'});threadId=await until(async()=>{const current=(await api('/api/bots?messages=0')).bots.find(v=>v.id===bot.id);return current.activeTaskId||current.threadId;});
 const messages=async()=>(await api(`/api/threads/${threadId}/messages?limit=200`)).messages;const card=await until(async()=>(await messages()).find(m=>m.card?.requestId&&!m.card.answered)?.card,60000);assert.equal(sends(),0);assert.equal(card.alwaysAllow,undefined);assert.notEqual(card.allowSession,true);
 await api(`/api/bots/${bot.id}/respond`,'POST',{threadId,requestId:card.requestId,behavior:'allow'});await until(async()=>(await api('/api/bots?messages=0')).bots.find(v=>v.id===bot.id).busy===false,60000);assert.equal(reads()-beforeReads,2);assert.equal(renewals()-beforeRenew,1);assert.equal(sends(),1);assert(JSON.stringify(await messages()).includes('RECOVERY_FINISHED'));
 await api('/api/native-office/welink/check','POST');assert.equal(sends(),1);report.checks.push('Real Pi SDK turn retries its failed mail read once after shared recovery; Full still asks for write approval and an uncertain write executes once, including after a later recovery.');
 for(const language of ['zh','en'])for(const skin of ['daylight','midnight'])for(const width of [1280,430]){
  locale=language;health='logged-out';await api('/api/native-office/welink/check','POST');await api('/api/config','PUT',{language});await page.evaluate(skin=>localStorage.setItem('aibot-skin',skin),skin);await page.setViewportSize({width:1280,height:1000});await page.reload();await open();await page.setViewportSize({width,height:width===430?900:1000});await healthText('needs-login').waitFor();await overflow();await tile().getByRole('button',{name:copy('nativeOffice.reauthorize'),exact:true}).waitFor();report.cases.push({language,skin,width});if(language==='en'&&skin==='midnight'&&width===430)await shot('expired-en-dark-narrow.png');
 }
 report.checks.push('Expired-login detail, short copy, existing Bot access and actions render in both languages, both skins, wide and 430px without horizontal overflow.');
 await page.getByRole('button',{name:copy('connectors.closeAria'),exact:true}).click();health='ready';await api('/api/native-office/welink/check','POST');const renewStart=renewals(),loginStart=calls.filter(c=>c.args[1]==='login').length;health='refreshable';const started=Date.now();
 await until(()=>renewals()>renewStart,70000);report.backgroundElapsedMs=Date.now()-started;assert.equal(calls.filter(c=>c.args[1]==='login').length,loginStart);await until(async()=>(await status()).connected);report.checks.push('With Apps closed, the real minute timer renews the existing connection using a readonly query and never starts QR login.');
 await api('/api/native-office/welink','DELETE');assert.equal((await status()).configured,false);assert.equal((await api('/api/mcp/servers')).servers.some(s=>s.name==='welink'),false);report.checks.push('Manual disconnect removes the saved MCP connection and ends its maintenance.');
 const unexpected=report.failedResponses.filter(r=>!(r.status===410&&new URL(r.url).pathname==='/api/phones'));assert.deepEqual(report.errors,[]);assert.deepEqual(unexpected,[]);report.status='passed';
}catch(error){report.status='failed';report.error=String(error);process.exitCode=1;console.error(error);if(page)try{await shot('failure.png');}catch{}}
finally{if(fixture?.info.dataDir)for(const name of ['pi-prompts.jsonl','pi-prompts.jsonl.tools.jsonl','room-plan.json.evidence.jsonl'])if(existsSync(join(fixture.info.dataDir,name)))writeFileSync(join(evidence,name),readFileSync(join(fixture.info.dataDir,name)));report.calls=calls;await browser?.close().catch(()=>{});await fixture?.close();office.closeAllConnections();await new Promise(done=>office.close(()=>done()));if(fixture?.info.logPath&&existsSync(fixture.info.logPath))writeFileSync(join(evidence,'server.log'),readFileSync(fixture.info.logPath));writeFileSync(join(evidence,'ui-results.json'),JSON.stringify(report,null,2));console.log({status:report.status,checks:report.checks.length,cases:report.cases.length,error:report.error});}
