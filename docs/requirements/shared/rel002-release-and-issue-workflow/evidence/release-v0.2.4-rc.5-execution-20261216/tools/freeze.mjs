import {execFileSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,lstatSync,readFileSync,writeFileSync} from 'node:fs';
const task='.aibot-scratch/verify-evidence/release-v0.2.4-rc.5-20261216',json=f=>JSON.parse(readFileSync(f,'utf8')),hash=b=>createHash('sha256').update(b).digest('hex');
const git=(args,binary=false)=>execFileSync('git',['-c','core.safecrlf=false',...args],{encoding:binary?null:'utf8',maxBuffer:128e6,stdio:['pipe','pipe','pipe']});
const prepared=json(task+'/prepared.json'),ready=json(task+'/ready.json'),request=json(task+'/request.json'),checks=json(task+'/pre-freeze-acceptance.json');
if(ready.status!=='ready'||prepared.tag!=='v0.2.4-rc.5'||prepared.checkoutHead!==ready.head||prepared.base!==request.releaseBase||checks.status!=='passed'||git(['branch','--show-current']).trim()!=='dev'||git(['rev-parse','HEAD']).trim()!==prepared.checkoutHead||json('package.json').version!=='0.2.4-rc.5'||existsSync(task+'/candidate.json'))throw Error('Need completed readiness, preparation and successful early guards before freezing RC5');
for(const f of checks.sources??[])if(hash(readFileSync(f.file))!==f.sha256)throw Error('An early-verified source changed before freeze: '+f.file);
git(['merge-base','--is-ancestor',prepared.base,'HEAD']);
const files=[...new Set([['diff','HEAD','--name-only','--no-renames','-z'],['diff','--cached','--name-only','--no-renames','-z'],['ls-files','--others','--exclude-standard','-z']].flatMap(args=>git(args).split('\0')).filter(Boolean))].sort();
const snapshot=files.map(file=>{if(!existsSync(file))return{file,deleted:true,sha256:null,object:null};if(!lstatSync(file).isFile()||lstatSync(file).isSymbolicLink())throw Error('Expected a regular RC5 candidate file: '+file);return{file,deleted:false,sha256:hash(readFileSync(file)),object:git(['hash-object','--path='+file,'--',file]).trim()};});
const indexed=new Set(git(['ls-files','-z']).split('\0').filter(Boolean)),addPaths=files.filter(file=>existsSync(file)||indexed.has(file));
writeFileSync(task+'/staged-paths.nul',addPaths.join('\0')+'\0');
if(addPaths.length)git(['add','-A','--pathspec-from-file='+task+'/staged-paths.nul','--pathspec-file-nul']);
const remaining=snapshot.filter(f=>!f.deleted).map(f=>f.file);writeFileSync(task+'/normalize-paths.nul',remaining.join('\0')+'\0');
if(remaining.length)git(['add','--renormalize','--pathspec-from-file='+task+'/normalize-paths.nul','--pathspec-file-nul']);
const staged=new Map();for(const entry of git(['ls-files','--stage','-z']).split('\0').filter(Boolean)){const at=entry.indexOf('\t'),meta=entry.slice(0,at).split(' ');if(meta[2]!=='0')throw Error('Unexpected unresolved RC5 index');staged.set(entry.slice(at+1),meta[1]);}
for(const f of snapshot){if(f.deleted){if(existsSync(f.file)||staged.has(f.file))throw Error('RC5 deletion changed: '+f.file);continue;}if(hash(readFileSync(f.file))!==f.sha256||staged.get(f.file)!==f.object)throw Error('RC5 staged bytes changed: '+f.file);if(f.file.includes('/evidence/')&&hash(git(['cat-file','blob',f.object],true))!==f.sha256)throw Error('Original RC5 evidence was normalized: '+f.file);}
const stagedPaths=git(['diff','--cached','--name-only','--no-renames','-z']).split('\0').filter(Boolean).sort();
if(stagedPaths.some(f=>!files.includes(f)))throw Error('Unexpected staged paths outside RC5 input review');
writeFileSync(task+'/staged-originals.json',JSON.stringify({files:snapshot},null,2)+'\n',{flag:'wx'});
writeFileSync(task+'/freeze-commit.log',git(['commit','-m','feat: prepare v0.2.4-rc.5 with clearer communication and app controls']),{flag:'wx'});
const candidate=git(['rev-parse','HEAD']).trim();
if(git(['rev-parse','HEAD^']).trim()!==prepared.checkoutHead||git(['status','--porcelain']).trim())throw Error('RC5 committed inputs drifted; preserve and reconcile');
if(JSON.stringify(git(['diff','HEAD^','HEAD','--name-only','--no-renames','-z']).split('\0').filter(Boolean).sort())!==JSON.stringify(stagedPaths))throw Error('RC5 committed scope drifted');
for(const f of snapshot){if(f.deleted){if(git(['ls-tree','HEAD','--',f.file]).trim())throw Error('RC5 committed deletion differs');}else if(git(['rev-parse','HEAD:'+f.file]).trim()!==f.object)throw Error('RC5 committed object differs');}
const result={tag:prepared.tag,candidate,base:prepared.base,checkoutHead:prepared.checkoutHead,worktree:'C:/Users/henry/.codex/worktrees/release-v024-rc5/ai_bot',createdAt:new Date().toISOString(),sourceFiles:files.length,fromVersions:request.fromVersions,requestId:randomUUID(),phase:'frozen'};
writeFileSync(task+'/candidate.json',JSON.stringify(result,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(result));
