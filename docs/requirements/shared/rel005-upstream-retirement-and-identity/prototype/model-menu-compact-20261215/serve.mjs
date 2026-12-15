import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {launchVerificationServer} from '../../../../../../scripts/control-ai-bot.ts';
import {mountPreview,parkUntilSignal} from '../../../../../../scripts/testing/preview-fixture.ts';
const output=join(process.cwd(),'.aibot-scratch/verify-evidence/model-menu-compact-20261215');
mkdirSync(output,{recursive:true});
let fixture,preview;
try {
  fixture=await launchVerificationServer();
  preview=await mountPreview(fixture,{entry:'/docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/model-menu-compact-20261215/preview.tsx',route:'/__model-menu-compact.html',title:'模型菜单尺寸与图标隔离验证',logLevel:'error',extraRoutes:[{path:'/favicon.ico',method:'GET',handler:(_req,res)=>{res.setHeader('content-type','image/svg+xml');res.end(readFileSync('public/app-icon.svg'));}}]});
  const info={url:preview.previewUrl,backend:fixture.info.url,fixtureLog:fixture.info.logPath,pid:process.pid};writeFileSync(join(output,'preview.json'),JSON.stringify(info,null,2)+'\n');console.log(JSON.stringify(info));
  await parkUntilSignal();
} finally {try{await preview?.close();}finally{await fixture?.close();}}
