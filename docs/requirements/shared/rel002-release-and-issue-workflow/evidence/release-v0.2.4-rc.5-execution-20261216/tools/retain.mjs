import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';

export function retainExecution({task,c,state}) {
 const json=f=>JSON.parse(readFileSync(f,'utf8')),hash=b=>createHash('sha256').update(b).digest('hex');
 const dir='docs/requirements/shared/rel002-release-and-issue-workflow/evidence/release-v0.2.4-rc.5-execution-20261216',files=[];
 function retain(source,name){
  const original=readFileSync(source),compress=original.length>512*1024&&!/\.(zip|png)$/.test(source),bytes=compress?gzipSync(original):original,target=name+(compress?'.gz':'');
  mkdirSync(dirname(dir+'/'+target),{recursive:true});
  if(existsSync(dir+'/'+target)){if(hash(readFileSync(dir+'/'+target))!==hash(bytes))throw Error('Preserve differing RC5 execution evidence: '+target);}
  else writeFileSync(dir+'/'+target,bytes,{flag:'wx'});
  files.push({file:target,size:bytes.length,sha256:hash(bytes),source,originalSize:original.length,originalSha256:hash(original)});
 }
 mkdirSync(dir,{recursive:true});
 if(!existsSync(dir+'/.gitattributes'))writeFileSync(dir+'/.gitattributes','* -text\n',{flag:'wx'});
 else if(readFileSync(dir+'/.gitattributes','utf8')!=='* -text\n')throw Error('RC5 execution byte rule changed');
 const required=['request.json','turn.json','ready.json','input-backup.json','prepared.json','candidate.json','staged-originals.json','authenticated-handoff.json','local-preflight.json','accepted-local-preflight-report.json','accepted-local-preflight.log','full-ci-cached.json','additional-ci-artifacts.json','plan.json','regression-totals.json','highlights-plan.json','prepared-highlights-and-input-cache.json','functional-release-notes.md','functional-release-notes.json','publication-before.json','publication-after.json'];
 for(const name of required)if(!existsSync(task+'/'+name))throw Error('Missing required RC5 execution input: '+name);
 for(const name of readdirSync(task).filter(name=>/\.(json|log|md)$/.test(name)&&!/^keep-awake|^CONTINUE|^release-run\.|^local-preflight-c3-process-tree\.json$/.test(name)).sort())retain(task+'/'+name,'execution/'+name);
 for(const name of ['run','retain','github','preflight','kickoff','final-check','backup','freeze','plan','freeze-fixture-repair','freeze-fourth','save-finished-design','save-finished-design-second']){
  const source='.aibot-scratch/verify-tools/v024rc5-'+name+'.mjs';if(existsSync(source))retain(source,'tools/'+name+'.mjs');
 }
 const handoff=json(task+'/authenticated-handoff.json');
 if(handoff.candidate!==c.candidate||'sha256:'+hash(readFileSync(handoff.archive))!==handoff.digest)throw Error('Original RC5 handoff differs');
 retain(handoff.archive,'handoff/original.zip');retain(handoff.directory+'/receipt.json','handoff/receipt.json');
 const full=json(task+'/full-ci-cached.json');
 if(full.candidate!==c.candidate||full.proof.runId!==c.ciRun||full.artifacts.length!==8)throw Error('Need exact RC5 eight-shard proof');
 for(const a of full.artifacts){if('sha256:'+hash(readFileSync(a.archive))!==a.digest)throw Error('Original RC5 CI ZIP differs');retain(a.archive,'full-ci/shard-'+a.shard+'.zip');}
 const extra=json(task+'/additional-ci-artifacts.json');if(extra.candidate!==c.candidate)throw Error('Additional RC5 CI source differs');
 for(const a of extra.artifacts){if('sha256:'+hash(readFileSync(a.archive))!==a.digest)throw Error('Original additional ZIP differs');retain(a.archive,'additional-ci/'+a.artifactId+'.zip');}
 for(const name of ['build','asset-check','upload','draft-acceptance','publish','public-acceptance',...c.fromVersions.map(v=>'upgrade-'+v)])retain('.aibot-scratch/verify-evidence/release-progress/'+c.tag+'/logs/'+name+'.log','commands/'+name+'.log');
 retain(c.worktree+'/.aibot-scratch/verify-evidence/release-progress/'+c.tag+'/progress.json','publisher-progress-before-close.json');
 const published=json(task+'/publication-after.json'),turn=json(task+'/turn.json'),minutes=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/6000)/10;
 const timing={requestAt:turn.startedAt,releaseStartedAt:turn.releaseStartedAt,publishedAt:published.published_at,publicAcceptedAt:state.steps.public.finishedAt,localPreflight:json(task+'/local-preflight.json'),stages:state.steps,waitingMinutes:minutes(turn.startedAt,turn.releaseStartedAt),releaseToPublicationMinutes:minutes(turn.releaseStartedAt,published.published_at),releaseToPublicAcceptanceMinutes:minutes(turn.releaseStartedAt,state.steps.public.finishedAt),totalToPublicationMinutes:minutes(turn.startedAt,published.published_at),capturedBeforeDocumentationClose:true};
 if(!existsSync(dir+'/timing.json'))writeFileSync(dir+'/timing.json',JSON.stringify(timing,null,2)+'\n',{flag:'wx'});
 const manifest=JSON.stringify({candidate:c.candidate,tag:c.tag,capturedBeforeDocumentationClose:true,files},null,2)+'\n';
 if(existsSync(dir+'/manifest.json')){if(hash(readFileSync(dir+'/manifest.json'))!==hash(manifest))throw Error('RC5 execution manifest changed');}
 else writeFileSync(dir+'/manifest.json',manifest,{flag:'wx'});
}
