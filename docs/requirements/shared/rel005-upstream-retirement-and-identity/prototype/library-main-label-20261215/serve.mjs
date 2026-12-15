import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {launchVerificationServer} from '../../../../../../scripts/control-ai-bot.ts';
import {mountPreview,parkUntilSignal} from '../../../../../../scripts/testing/preview-fixture.ts';
const output=join(process.cwd(),'.aibot-scratch/verify-evidence/library-main-label-20261215');
mkdirSync(output,{recursive:true});
const names=['checkin-log-2026-12-13-v2.csv','checkin-log-2026-12-13.csv','checkin-log-2026-12-12.csv','checkin-log-main.csv'];
const csv='date,status,reward\n2026-12-13,claimed,100\n2026-12-12,unverified,0\n';
let fixture,preview;
try {
  fixture=await launchVerificationServer();
  preview=await mountPreview(fixture,{entry:'/docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/library-main-label-20261215/preview.tsx',route:'/__library-main-label.html',title:'资料库标签隔离验证',logLevel:'error',extraRoutes:[
    {path:'/favicon.ico',method:'GET',handler:(_req,res)=>{res.setHeader('content-type','image/svg+xml');res.end(readFileSync('public/app-icon.svg'));}},
    {path:'/api/bots/daily/library',method:'GET',handler:(_req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify({pages:[],apps:[],files:names.map((name,index)=>({threadId:'daily-main',messageId:`file-${index}`,at:10-index,attachments:[{kind:'file',path:`/work/${name}`,name,private:true}],links:[]}))}));}},
    {path:/^\/api\/threads\/daily-main\/messages\/file-(\d)\/file$/,method:'POST',handler:async(req,res,match)=>{
      let body='';for await(const part of req)body+=part;
      const name=names[Number(match[1])];assert(name);assert.equal(JSON.parse(body).path,`/work/${name}`);
      res.setHeader('content-type','text/csv; charset=utf-8');res.setHeader('content-disposition',`attachment; filename="${name}"`);res.end(csv);
    }},
  ]});
  const info={url:preview.previewUrl,backend:fixture.info.url,fixtureLog:fixture.info.logPath,pid:process.pid};
  writeFileSync(join(output,'preview.json'),JSON.stringify(info,null,2)+'\n');console.log(JSON.stringify(info));
  await parkUntilSignal();
} finally {try{await preview?.close();}finally{await fixture?.close();}}
