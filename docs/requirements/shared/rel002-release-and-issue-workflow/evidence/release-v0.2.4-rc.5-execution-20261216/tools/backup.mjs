import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync,lstatSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,resolve} from 'node:path';
import {ensureEvidenceDirectory} from '../../scripts/release/actions-artifact.mjs';
const task='.aibot-scratch/verify-evidence/release-v0.2.4-rc.5-20261216',archive='.aibot-scratch/archive/v024rc5-input-20261216';
const json=f=>JSON.parse(readFileSync(f,'utf8')),hash=b=>createHash('sha256').update(b).digest('hex');
const git=(args,binary=false)=>execFileSync('git',['-c','core.safecrlf=false',...args],{encoding:binary?null:'utf8',maxBuffer:128e6,stdio:['pipe','pipe','pipe']});
const ready=json(task+'/ready.json'),request=json(task+'/request.json'),turn=json(task+'/turn.json');
if(request.tag!=='v0.2.4-rc.5'||ready.tag!==request.tag||!['writers-completed','ready'].includes(ready.status)||!Number.isFinite(Date.parse(ready.releaseStartedAt))||
 JSON.stringify(ready.threads.map(t=>t.id).sort())!==JSON.stringify([...request.requestedThreads].sort())||[...ready.threads,...(ready.otherWriters??[])].some(t=>t.status!=='completed'||t.threadStatus!=='idle'))throw Error('Need completed requested UI chat and stopped shared writers');
if(git(['branch','--show-current']).trim()!=='dev'||git(['rev-parse','HEAD']).trim()!==ready.head||json('package.json').version!=='0.2.4-rc.4'||resolve(git(['rev-parse','--show-toplevel']).trim()).toLowerCase()!==process.cwd().toLowerCase())throw Error('Reconcile current checkout before preserving RC5 inputs');
git(['merge-base','--is-ancestor',request.releaseBase,'HEAD']);
if(existsSync(archive+'/manifest.json'))throw Error('Original RC5 backup already exists; verify it without overwriting');
const list=()=>[...new Set([['diff','HEAD','--name-only','--no-renames','-z'],['diff','--cached','--name-only','--no-renames','-z'],['ls-files','--others','--exclude-standard','-z']].flatMap(args=>git(args).split('\0')).filter(Boolean))].sort();
const files=list(),head=new Map(),index=new Map();
for(const entry of git(['ls-tree','-r','-z','HEAD']).split('\0').filter(Boolean)){const at=entry.indexOf('\t');head.set(entry.slice(at+1),entry.slice(0,at).split(' ')[2]);}
for(const entry of git(['ls-files','--stage','-z']).split('\0').filter(Boolean)){const at=entry.indexOf('\t'),meta=entry.slice(0,at).split(' ');if(meta[2]!=='0')throw Error('Preserve unresolved index');index.set(entry.slice(at+1),meta[1]);}
const save=(relative,bytes)=>{const file=join(archive,relative);ensureEvidenceDirectory(process.cwd(),dirname(resolve(file)));if(existsSync(file)){if(!lstatSync(file).isFile()||lstatSync(file).isSymbolicLink()||hash(readFileSync(file))!==hash(bytes))throw Error('Preserve differing RC5 original: '+relative);}else writeFileSync(file,bytes,{flag:'wx'});};
const manifest=[];
for(const file of files){
 if(isAbsolute(file)||file.split(/[\\/]/).includes('..'))throw Error('Candidate paths must remain inside the workspace');
 const item={file,headObject:head.get(file)??null,indexObject:index.get(file)??null};
 if(existsSync(file)){if(!lstatSync(file).isFile()||lstatSync(file).isSymbolicLink())throw Error('Expected a regular RC5 input: '+file);const bytes=readFileSync(file);save('files/'+file,bytes);Object.assign(item,{size:bytes.length,sha256:hash(bytes),deleted:false});}
 else{item.deleted=true;if(item.headObject){const bytes=git(['cat-file','blob',item.headObject],true);save('deleted-head/'+file,bytes);item.headSha256=hash(bytes);}}
 if(item.indexObject&&item.indexObject!==item.headObject){const bytes=git(['cat-file','blob',item.indexObject],true);save('staged-original/'+file,bytes);item.indexSha256=hash(bytes);}
 manifest.push(item);
}
for(const [name,args] of [['working.patch',['diff','--binary','HEAD']],['staged.patch',['diff','--cached','--binary']],['unstaged.patch',['diff','--binary']],['status.txt',['status','--short','--untracked-files=all']],['worktrees.txt',['worktree','list','--porcelain']]])save(name,git(args,true));
const indexFile=git(['rev-parse','--git-path','index']).trim();if(existsSync(indexFile))save('git-index.bin',readFileSync(indexFile));
if(git(['rev-parse','HEAD']).trim()!==ready.head||JSON.stringify(list())!==JSON.stringify(files))throw Error('A writer changed the RC5 backup scope');
for(const f of manifest)if(f.deleted?existsSync(f.file):!existsSync(f.file)||hash(readFileSync(f.file))!==f.sha256)throw Error('A writer changed RC5 input: '+f.file);
save('manifest.json',JSON.stringify({tag:request.tag,head:ready.head,releaseBase:request.releaseBase,createdAt:new Date().toISOString(),files:manifest},null,2)+'\n');
if(turn.startedAt!==request.startedAt||turn.releaseStartedAt&&turn.releaseStartedAt!==ready.releaseStartedAt)throw Error('Preserve the original RC5 clock');
writeFileSync(task+'/turn.json',JSON.stringify({...turn,releaseStartedAt:ready.releaseStartedAt},null,2)+'\n');
writeFileSync(task+'/input-backup.json',JSON.stringify({archive,head:ready.head,files:manifest.length,deleted:manifest.filter(f=>f.deleted).length,bytes:manifest.reduce((n,f)=>n+(f.size??0),0)},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({archive,files:manifest.length,deleted:manifest.filter(f=>f.deleted).length,originalsPreserved:true}));
