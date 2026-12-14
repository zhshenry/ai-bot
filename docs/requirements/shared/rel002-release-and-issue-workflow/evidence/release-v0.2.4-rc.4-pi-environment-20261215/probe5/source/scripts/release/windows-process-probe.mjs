import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {verificationServerEnvironment} from '../control-ai-bot.ts';

if(process.platform!=='win32'||process.env.GITHUB_ACTIONS!=='true')throw Error('This diagnostic requires a disposable Windows Actions runner');
const exec=promisify(execFile),out=resolve('.aibot-scratch/verify-evidence/windows-process-probe'),parent={...process.env};
mkdirSync(out,{recursive:true});
const data=mkdtempSync(join(tmpdir(),'aibot-process-probe-'));
mkdirSync(join(data,'tmp'),{recursive:true});
const isolated=verificationServerEnvironment(parent,data,22310);
const powershell=join(parent.SystemRoot||parent.SYSTEMROOT||'C:/Windows','System32/WindowsPowerShell/v1.0/powershell.exe');
const inventory='@(Get-CimInstance Win32_Process | Select-Object ProcessId,CommandLine,ExecutablePath) | ConvertTo-Json -Compress';
const key=(env,name)=>Object.keys(env).find(k=>k.toUpperCase()===name);
const names=[...new Set([...Object.keys(parent),...Object.keys(isolated)].map(k=>k.toUpperCase()))].sort();
const differences=names.filter(name=>{const p=key(parent,name),i=key(isolated,name);return p!==i||parent[p]!==isolated[i];});
const environment=restored=>{
 const result={...isolated};
 for(const name of restored){const current=key(result,name);if(current)delete result[current];const original=key(parent,name);if(original)result[original]=parent[original];}
 return result;
};
const report={candidate:parent.GITHUB_SHA??null,runId:parent.GITHUB_RUN_ID??null,attempt:parent.GITHUB_RUN_ATTEMPT??null,node:process.version,arch:process.arch,platform:process.platform,readOnly:true,processContentsRetained:false,parentEnvironmentNames:Object.keys(parent).sort(),changedEnvironmentNames:differences,startedAt:new Date().toISOString(),cases:[]};
const save=()=>writeFileSync(join(out,'report.json'),JSON.stringify(report,null,2)+'\n');
const query=async(name,env,restored=[],command='Write-Output ready')=>{
 const entry={name,restoredEnvironmentNames:restored,status:'running',startedAt:new Date().toISOString()};
 const started=Date.now();
 try{
  const result=await exec(powershell,['-NoLogo','-NoProfile','-NonInteractive','-Command',command],{env,windowsHide:true,timeout:10000,maxBuffer:4*1024*1024,encoding:'utf8'});
  entry.status='returned';entry.stdoutBytes=Buffer.byteLength(result.stdout);entry.stderrBytes=Buffer.byteLength(result.stderr);
  if(command===inventory){try{const list=JSON.parse(result.stdout.trim());entry.jsonArray=Array.isArray(list);entry.processCount=Array.isArray(list)?list.length:null;}catch{entry.jsonArray=false;}}
  else entry.expectedOutput=result.stdout.trim()==='ready';
 }catch(error){entry.status='failed';entry.code=error.code;entry.signal=error.signal;entry.killed=error.killed;entry.stdoutBytes=Buffer.byteLength(error.stdout??'');entry.stderrBytes=Buffer.byteLength(error.stderr??'');}
 entry.elapsedMs=Date.now()-started;report.cases.push(entry);save();console.log(JSON.stringify(entry));
 return command===inventory?entry.jsonArray===true:entry.expectedOutput===true;
};
if(!await query('default-hello',parent))throw Error('Default environment failed');
if(await query('isolated-hello',isolated))throw Error('Isolated failure did not reproduce');
if(!await query('restore-all',environment(differences),differences))throw Error('Restoring the parent environment did not recover PowerShell');
const necessary=['PSMODULEPATH'];
report.necessaryEnvironmentKeys=necessary;save();
report.minimalEnvironmentWorks=await query('minimal-hello',environment(necessary),necessary);
report.minimalInventoryWorks=await query('minimal-inventory',environment(necessary),necessary,inventory);
const paths=parent[key(parent,'PSMODULEPATH')].split(';');
report.parentModuleDirectories=paths;save();
let required=paths,granularity=2,queries=0;
while(required.length>1&&queries<16){
 const size=Math.ceil(required.length/granularity);let reduced=false;
 for(let start=0;start<required.length&&queries<16;start+=size){
  const trial=required.filter((_,index)=>index<start||index>=start+size);queries++;
  if(await query('module-minimize-'+queries,{...isolated,PSModulePath:trial.join(';')},trial)){required=trial;granularity=Math.max(2,granularity-1);reduced=true;break;}
 }
 if(!reduced){if(granularity>=required.length)break;granularity=Math.min(required.length,granularity*2);}
}
report.necessaryModuleDirectories=required;report.moduleMinimizationCapped=queries>=16;save();
await query('minimal-module-inventory',{...isolated,PSModulePath:required.join(';')},required,inventory);
report.finishedAt=new Date().toISOString();save();
