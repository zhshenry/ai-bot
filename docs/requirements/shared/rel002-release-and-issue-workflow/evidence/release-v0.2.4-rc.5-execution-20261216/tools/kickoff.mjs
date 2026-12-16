import{execFileSync,execFile}from'node:child_process';
import{promisify}from'node:util';
import{readFileSync,writeFileSync}from'node:fs';
const task='.aibot-scratch/verify-evidence/release-v0.2.4-rc.5-20261216',file=task+'/candidate.json',c=JSON.parse(readFileSync(file,'utf8')),exec=promisify(execFile),git=a=>execFileSync('git',a,{cwd:c.worktree,encoding:'utf8',maxBuffer:8e6}).trim(),save=()=>writeFileSync(file,JSON.stringify(c,null,2)+'\n'),api=async(p,args=[])=>{const r=await exec('gh',['api','repos/zhshenry/ai-bot'+p,...args],{encoding:'utf8',timeout:30000,maxBuffer:8e6});return r.stdout?JSON.parse(r.stdout):null;};
if(git(['branch','--show-current'])!=='main'||git(['rev-parse','HEAD'])!==c.candidate||git(['status','--porcelain']))throw Error('Need exact clean main checkout');
const remote=git(['ls-remote','origin','refs/heads/main']).split(/\s/)[0];if(remote!==(c.previousCandidate??c.base)&&remote!==c.candidate)throw Error('Remote main changed');
if(remote!==c.candidate){git(['push','origin','HEAD:refs/heads/main']);c.mainPushedAt=new Date().toISOString();c.phase='main-pushed';save();}
if(!c.handoffRequestStatus){c.handoffRequestStatus='prepared';save();}
const handoffRuns=async()=>(await api('/actions/workflows/ai-bot-development-handoff.yml/runs?event=workflow_dispatch&head_sha='+c.candidate+'&per_page=100')).workflow_runs.filter(r=>r.head_sha===c.candidate&&r.display_title.endsWith(c.requestId));
let matches=await handoffRuns();if(matches.length>1)throw Error('Duplicate handoff requests');
if(matches.length)c.handoffRun=matches[0].id;
else if(c.handoffRequestStatus==='prepared'){const input=task+'/handoff-dispatch.json';writeFileSync(input,JSON.stringify({ref:'main',inputs:{base:c.base,request_id:c.requestId}}));c.handoffRequestStatus='dispatching';save();await api('/actions/workflows/ai-bot-development-handoff.yml/dispatches',['--method','POST','--input',input]);c.handoffRequestStatus='dispatched';save();}
for(let attempt=0;attempt<12;attempt++){
 const results=await Promise.allSettled([api('/actions/workflows/ci.yml/runs?event=push&head_sha='+c.candidate+'&per_page=100'),handoffRuns()]);for(const r of results)if(r.status==='rejected')throw r.reason;
 const ci=results[0].value.workflow_runs.filter(r=>r.head_sha===c.candidate&&r.head_branch==='main');matches=results[1].value;if(ci.length>1||matches.length>1)throw Error('Reconcile duplicate candidate runs');if(ci.length)c.ciRun=ci[0].id;if(matches.length)c.handoffRun=matches[0].id;save();if(c.ciRun&&c.handoffRun)break;await new Promise(r=>setTimeout(r,2000));
}
if(!c.ciRun||!c.handoffRun)throw Error('Dispatch or CI not visible; resume original request without redispatch');console.log(JSON.stringify(c));
