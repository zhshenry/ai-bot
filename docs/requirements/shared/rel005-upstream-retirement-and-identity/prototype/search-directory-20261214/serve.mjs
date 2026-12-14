import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {launchVerificationServer} from '../../../../../../scripts/control-ai-bot.ts';
import {mountPreview} from '../../../../../../scripts/testing/preview-fixture.ts';
const output=join(process.cwd(),'.aibot-scratch/verify-evidence/search-directory-20261214');
mkdirSync(output,{recursive:true});
const records=[
  ['daily','WB打卡鸡','每日签到结果','今天已完成签到，奖励领取成功。',Date.UTC(2026,11,14,1,12)],
  ['daily','WB打卡鸡','签到状态说明','未核实表示当天签到状态尚未确认。',Date.UTC(2026,11,13,10,20)],
  ['daily','WB打卡鸡','签到记录导出','最近六天的签到记录已整理为表格。',Date.UTC(2026,11,12,10,20)],
];
let fixture,preview,closing=false;
async function close(){if(closing)return;closing=true;await preview?.close();await fixture?.close();}
process.on('SIGINT',()=>void close().then(()=>process.exit()));
process.on('SIGTERM',()=>void close().then(()=>process.exit()));
try{
  fixture=await launchVerificationServer(process.env,undefined,undefined,undefined,undefined,{scripted:true});
  preview=await mountPreview(fixture,{entry:'/docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/search-directory-20261214/preview.tsx',route:'/__search-directory.html',title:'AI Bot 搜索名录隔离验证',logLevel:'error',extraRoutes:[
    {path:'/favicon.ico',method:'GET',handler:(_req,res)=>{res.setHeader('content-type','image/svg+xml');res.end(readFileSync('public/app-icon.svg'));}},
    {path:'/api/search',method:'GET',handler:async(req,res)=>{
      const q=new URL(req.url,'http://fixture').searchParams.get('q')?.toLowerCase()??'';
      await new Promise(resolve=>setTimeout(resolve,q==='loading'?2500:250));
      res.setHeader('content-type','application/json');
      if(q==='error'){res.statusCode=503;res.end(JSON.stringify({error:'Isolated search unavailable'}));return;}
      const hits=records.filter(([,name,title,text])=>`${name} ${title} ${text}`.toLowerCase().includes(q)).map(([botId,name,task,snippet,at],index)=>({botId,name,task,snippet,at,threadId:`${botId}-chat`,messageId:`search-message-${index}`,role:'assistant',kind:'message',from:name,matchStart:Math.max(0,snippet.toLowerCase().indexOf(q)),matchLength:q.length,onActivePath:true}));
      res.end(JSON.stringify({hits}));
    }},
    {path:'/__fixture_info',method:'GET',handler:(_req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({records:records.length,isolated:true}));}},
  ]});
  const info={url:preview.previewUrl,backend:fixture.info.url,fixtureLog:fixture.info.logPath,pid:process.pid};
  writeFileSync(join(output,'preview.json'),JSON.stringify(info,null,2));
  console.log(JSON.stringify(info));
  await new Promise(()=>{});
}catch(error){console.error(error);await close();process.exitCode=1;}
