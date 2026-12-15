import {readFileSync,mkdirSync,writeFileSync,mkdtempSync,rmSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {launchVerificationServer} from '../../../../../../scripts/control-ai-bot.ts';
import {mountPreview,parkUntilSignal} from '../../../../../../scripts/testing/preview-fixture.ts';
const output=join(process.cwd(),'.aibot-scratch/verify-evidence/working-folder-dialog-20261215');mkdirSync(output,{recursive:true});
let fixture,preview,owned;
try{
  fixture=await launchVerificationServer();
  owned=mkdtempSync(join(tmpdir(),'aibot-working-folder-dialog-'));
  const paths={initial:join(owned,'original-project-with-a-long-name-for-wrapping'),next:join(owned,'changed-project'),missing:join(owned,'does-not-exist')};
  mkdirSync(paths.initial);mkdirSync(paths.next);writeFileSync(join(paths.initial,'keep.txt'),'fixture-only original file');
  const request=async(path,method='GET',body)=>{const response=await fetch(fixture.info.url+path,{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});const data=await response.json();if(!response.ok)throw new Error(`${method} ${path}: ${response.status} ${JSON.stringify(data)}`);return data;};
  const {bot}=await request('/api/bots','POST',{name:'WB打卡鸡',title:'WorkBuddy 打卡看守',color:'orange'});
  const {bot:chat}=await request('/api/bots','POST',{name:'聊天上下文'});
  await request('/api/bots/'+bot.id,'PATCH',{cwd:paths.initial,applyToMainThread:true});
  const data={botId:bot.id,chatId:chat.id,threadId:bot.mainThreadId??bot.threadId,paths};
  preview=await mountPreview(fixture,{entry:'/docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/working-folder-dialog-20261215/preview.tsx',route:'/__working-folder-dialog.html',title:'工作文件夹弹窗隔离验证',logLevel:'error',proxyHeaders:{origin:fixture.info.url},extraRoutes:[{path:'/__working-folder-fixture.json',method:'GET',handler:(_req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify(data));}},{path:'/favicon.ico',method:'GET',handler:(_req,res)=>{res.setHeader('content-type','image/svg+xml');res.end(readFileSync('public/app-icon.svg'));}}]});
  const info={url:preview.previewUrl,backend:fixture.info.url,fixtureLog:fixture.info.logPath,pid:process.pid,backendPid:fixture.info.pid,...data};writeFileSync(join(output,'preview.json'),JSON.stringify(info,null,2)+'\n');console.log(JSON.stringify(info));
  await parkUntilSignal();
}finally{
  try{await preview?.close();}
  finally{
    try{await fixture?.close();}
    finally{
      if(owned){
        const actual=realpathSync(owned);
        const matchesOwned=actual.toLowerCase()===resolve(owned).toLowerCase();
        if(matchesOwned&&actual.toLowerCase().startsWith(resolve(tmpdir(),'aibot-working-folder-dialog-').toLowerCase()))rmSync(actual,{recursive:true,force:true});
        else{console.error('Refusing to remove unexpected owned fixture directory');process.exitCode=1;}
      }
    }
  }
}
