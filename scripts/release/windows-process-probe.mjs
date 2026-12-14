import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdirSync,mkdtempSync,writeFileSync,realpathSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {verificationServerEnvironment} from '../control-ai-bot.ts';

if(process.platform!=='win32')throw Error('This diagnostic requires disposable Windows');
const exec=promisify(execFile),out=resolve('.aibot-scratch/verify-evidence/windows-process-probe'),parent={...process.env};
mkdirSync(out,{recursive:true});
const powershell=join(parent.SystemRoot||parent.SYSTEMROOT||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const modules=join(dirname(powershell),'Modules'),system32=join(parent.SystemRoot||parent.SYSTEMROOT||'C:/Windows','System32');
const inventory='@(Get-CimInstance Win32_Process | Select-Object ProcessId,CommandLine,ExecutablePath) | ConvertTo-Json -Compress';
const systemKeys=['SystemDrive','ProgramFiles','ProgramFiles(x86)','ProgramW6432','PROCESSOR_ARCHITECTURE','PROCESSOR_IDENTIFIER','USERNAME','USERDOMAIN'];
const key=(env,name)=>Object.keys(env).find(k=>k.toUpperCase()===name.toUpperCase());
const value=(env,name)=>env[key(env,name)];
const restore=(env,names)=>{for(const name of names){const k=key(parent,name);if(k)env[k]=parent[k];}return env;};
const osPath=env=>({...env,PATH:[dirname(process.execPath),system32,dirname(powershell)].join(';')});
const cases=[
 {name:'default-powershell',environment:()=>parent},
 {name:'isolated-hello',command:'Write-Output ready'},
 {name:'isolated-inventory'},
 {name:'isolated-created-profile-directories',directories:true},
 {name:'isolated-system-keys',change:env=>restore(env,systemKeys)},
 {name:'isolated-trusted-modules',change:env=>({...env,PSModulePath:modules})},
 {name:'isolated-system-path',change:osPath},
 {name:'isolated-profile-only',change:env=>restore(env,['HOME','USERPROFILE','APPDATA','LOCALAPPDATA'])},
 {name:'isolated-system-keys-modules-path',change:env=>osPath({...restore(env,systemKeys),PSModulePath:modules})},
 {name:'isolated-real-paths',realPaths:true,directories:true},
 ...(parent.PROBE_PWSH_PATH?[{name:'isolated-pwsh',program:parent.PROBE_PWSH_PATH}]:[]),
];
const report={candidate:parent.GITHUB_SHA??null,runId:parent.GITHUB_RUN_ID??null,attempt:parent.GITHUB_RUN_ATTEMPT??null,node:process.version,arch:process.arch,platform:process.platform,readOnly:true,processContentsRetained:false,startedAt:new Date().toISOString(),cases:[]};
for(const item of cases){
 const raw=mkdtempSync(join(tmpdir(),'aibot-process-probe-')),data=item.realPaths?realpathSync(raw):raw;
 mkdirSync(join(data,'tmp'),{recursive:true});
 let env=item.environment?item.environment():verificationServerEnvironment(parent,data,22310);
 if(item.directories)for(const name of ['APPDATA','LOCALAPPDATA','TEMP'])if(value(env,name))mkdirSync(value(env,name),{recursive:true});
 if(item.change)env=item.change(env);
 const entry={name:item.name,program:item.program??powershell,startedAt:new Date().toISOString(),profilePath:data,environment:Object.fromEntries(['HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','PATH','PSModulePath',...systemKeys].map(name=>[name,{present:Boolean(value(env,name)),length:value(env,name)?.length??0}])),status:'running'};
 const started=Date.now();
 try{
  const result=await exec(item.program??powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',item.command??inventory],{env,windowsHide:true,timeout:10000,maxBuffer:4*1024*1024,encoding:'utf8'});
  entry.status='returned';entry.stdoutBytes=Buffer.byteLength(result.stdout);entry.stderr=result.stderr.slice(0,1000);
  if(!item.command){try{const list=JSON.parse(result.stdout.trim());entry.jsonArray=Array.isArray(list);entry.processCount=Array.isArray(list)?list.length:null;}catch{entry.jsonArray=false;}}
  else entry.expectedOutput=result.stdout.trim()==='ready';
 }catch(error){entry.status='failed';entry.code=error.code;entry.signal=error.signal;entry.killed=error.killed;entry.stdoutBytes=Buffer.byteLength(error.stdout??'');entry.stderr=String(error.stderr??'').slice(0,1000);entry.message=String(error.message).split('\n')[0];}
 entry.elapsedMs=Date.now()-started;report.cases.push(entry);writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
 console.log(JSON.stringify({name:entry.name,status:entry.status,elapsedMs:entry.elapsedMs,code:entry.code,signal:entry.signal,jsonArray:entry.jsonArray,processCount:entry.processCount,expectedOutput:entry.expectedOutput,stderr:entry.stderr}));
}
report.finishedAt=new Date().toISOString();writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
