import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {resolve,relative,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {validatePlan} from '../../scripts/release/run-release.mjs';
const task=resolve('.aibot-scratch/verify-evidence/release-v0.2.4-rc.5-20261216'),read=f=>readFileSync(f,'utf8'),json=f=>JSON.parse(read(f)),hash=b=>createHash('sha256').update(b).digest('hex');
const rel='docs/requirements/shared/rel002-release-and-issue-workflow',recordName='release-v0.2.4-rc.5-20261216.md',record=rel+'/'+recordName;
const scopes=[
 ['shared/rel002-release-and-issue-workflow',['proposal.md'],'准确候选、完整 Windows、一次构建和真实安装／双来源升级通过，历史用例价值审查另列。'],
 ['shared/rel003-private-feedback-and-welink-handoff',['proposal.md','tasks.md'],'扫码登录、CLI 定位与安装入口已发布；仍由用户确认发送，真实企业账号与人工转交另验。'],
 ['shared/rel005-upstream-retirement-and-identity',['proposal.md','tasks.md','qa.md'],'设置与右栏独立、紧凑文本附件、模型／任务菜单、资料库、记忆页签和审批栏已发布；后续表格、附件、链接浮层与应用会话卡片仍是方案或未接入原型。'],
 ['shared/rel007-domestic-app-catalog-and-im-channels',['proposal.md','tasks.md','qa.md'],'WeLink CLI 发现、自选路径、固定来源安装和反馈扫码入口已发布；真实公司网络和账号继续专项核验。'],
 ['shared/rel009-bot-profile-and-collaboration-permissions',['proposal.md','qa.md'],'资料回执执行者去重、移除重复职务及明确角色设定更新已发布，保留实际变更详情和撤销。'],
 ['settings/rel010-token-usage',['proposal.md','qa.md'],'Token 用量和费用组成展示已发布；模型、周期与 Bot 筛选沿实际数据和专项范围。'],
 ['shared/rel018-bot-memory-simplification',['proposal.md','tasks.md','qa.md'],'内部记忆主题正文、分页、版本核对和同窗范围切换已发布；原访问范围、编辑及私有数据保护保留。'],
 ['shared/rel019-tool-approval-and-file-protection',['proposal.md','tasks.md','qa.md'],'历史授权核对、模型否决转人工、外发规则与审批栏增量已发布；原权限、准确目标和逐次确认边界保留。'],
 ['shared/rel020-desktop-app-connections-and-checkin',['proposal.md','tasks.md','qa.md'],'独立签到、Desktop 分别连接和三家版本识别改进已发布；内置 CSV 写入／补写退役，已有个人文件保留，真实账号和原窗口另验。'],
 ['shared/rel022-connector-capabilities-and-automation-reliability',['proposal.md','tasks.md','qa.md'],'通讯卡片、WeClaw 兼容与原生回执、邮件受管存储增量已发布；生产邮件发送、下载和后台读取未开放，内网协议／Chat 身份及真实写入仍待专项核查。'],
];
for(const [folder,names]of scopes)for(const name of names){const file='docs/requirements/'+folder+'/'+name;if(!existsSync(file))throw Error('Missing canonical requirement document: '+file);}
if(process.argv.includes('--validate-documents')){console.log(JSON.stringify({canonicalDocuments:scopes.reduce((n,s)=>n+s[1].length,0),validated:true}));process.exit(0);}
const c=json(task+'/candidate.json'),h=json(task+'/authenticated-handoff.json'),cache=json(task+'/full-ci-cached.json'),checks=json(task+'/pre-freeze-acceptance.json');
if(h.candidate!==c.candidate||cache.candidate!==c.candidate||cache.proof.runId!==c.ciRun||cache.artifacts.length!==8||checks.status!=='passed')throw Error('Need exact candidate handoff and complete CI evidence');
const totals={files:0,passed:0,failed:0,skipped:0,todo:0};
for(const a of cache.artifacts){const r=json(a.directory+'/shard-'+a.shard+'.json');if(!r.success||r.numFailedTests)throw Error('Need successful shard report');totals.files+=r.testResults.length;for(const f of r.testResults)for(const t of f.assertionResults){if(!['passed','failed','skipped','todo'].includes(t.status))throw Error('Unexpected test result status');totals[t.status]++;}}
const first=json(task+'/candidate-first.json'),firstCi=json(task+'/failed-ci-'+first.ciRun+'-attempt-1/source.json'),finalCi=json(task+'/ci-latest.json').run;
if(firstCi.run.head_sha!==first.candidate||firstCi.run.conclusion!=='cancelled'||firstCi.jobs.some(j=>/shard \d\/8/.test(j.name)&&j.conclusion!=='skipped')||finalCi.head_sha!==c.candidate||finalCi.id!==c.ciRun||finalCi.run_attempt!==1||finalCi.conclusion!=='success')throw Error('Review actual candidate and full-regression history before recording metrics');
const second=json(task+'/candidate-second.json'),secondCi=json(task+'/failed-ci-'+second.ciRun+'-attempt-1/source.json'),repair=json(task+'/full-regression-repair-acceptance.json');
if(second.candidate!=='cf6f5a3bdd1917a0a0b8b0b110b9c4d42e17ebdb'||secondCi.run.head_sha!==second.candidate||secondCi.run.conclusion!=='failure'||repair.status!=='passed'||repair.originalFailedAssertions!==128||repair.recheckedOriginalAssertions!==128||repair.remainingOriginalAssertions!==0)throw Error('Need authenticated second failure and complete bounded repair acceptance');
const third=json(task+'/candidate-third.json'),thirdCi=json(task+'/failed-ci-'+third.ciRun+'-attempt-1/source.json'),thirdHandoff=json(task+'/failed-handoff-'+third.handoffRun+'-attempt-1/source.json'),fourth=json(task+'/fourth-candidate-targeted.json'),design=json(task+'/finished-design-preserved.json'),designSecond=json(task+'/finished-design-second-preserved.json');
if(third.candidate!=='210ef40b6c18ece1a73722c8c30e9530abeced7a'||thirdCi.run.head_sha!==third.candidate||thirdCi.run.conclusion!=='failure'||thirdHandoff.run.head_sha!==third.candidate||thirdHandoff.run.conclusion!=='failure'||!fourth.success||fourth.numPassedTests!==9||c.previousCandidate!==third.candidate||c.base!==third.candidate||c.initialReleaseBase!==second.base||[design,designSecond].some(d=>d.releaseCandidate!==c.candidate||d.productImplementation!==false))throw Error('Need actual third failure, bounded fourth repair and separately preserved design');
const metrics={frozenCandidates:4,ciRunsRequested:4,firstDiscoveredOutdatedTestAssumptions:8+repair.outdatedTestCases,countingUnit:'Affected failed test identities, including cascading failures; not distinct root causes',preFreezeFixtureCases:7,postFreezeConnectionHintCases:1,firstFullRegressionFailedAssertions:128,fixtureReadinessCorrection:repair.fixtureReadiness,repairClassifications:repair.classificationCounts,fullWindowsRounds:3,sameCandidateRepeatedFullWindowsRounds:0,initialReleaseBase:c.initialReleaseBase,finalScopedComparisonBase:c.base,comparisonBaseClaimsSuccessfulCi:false,firstCi:{runId:firstCi.run.id,attempt:1,conclusion:firstCi.run.conclusion,fullShardsStarted:0},secondCi:{runId:secondCi.run.id,attempt:1,candidate:second.candidate,conclusion:'failure',failedAssertions:128},thirdCi:{runId:thirdCi.run.id,attempt:1,candidate:third.candidate,conclusion:'failure',failedAssertions:3,newFixtureContractFailures:true},thirdHandoff:{runId:thirdHandoff.run.id,attempt:1,failedCases:5,additionalToFullWindows:2},fourthRepair:{files:4,targetedPassed:9,deadlinesChanged:false,productionCodeChanged:false},finalCi:{runId:finalCi.id,attempt:finalCi.run_attempt,candidate:c.candidate},preservedPostCandidateDesignCommit:design.commit,jobBudgetCorrection:{fromMinutes:15,toMinutes:25,individualTestDeadlinesChanged:false}};
writeFileSync(task+'/regression-metrics.json',JSON.stringify(metrics,null,2)+'\n');
const documents=[];
function template(path,text){const file='close/'+documents.length+'.md';mkdirSync(dirname(task+'/'+file),{recursive:true});if(existsSync(task+'/'+file)&&read(task+'/'+file)!==text)throw Error('Preserve differing close template: '+path);writeFileSync(task+'/'+file,text);documents.push({path,template:file,templateSha256:hash(Buffer.from(text)),expectedSha256:hash(readFileSync(path))});}
const prepend=(s,n)=>s.replace(/^(#[^\r\n]*\r?\n)/,'$1\n'+n+'\n'),link=path=>relative(dirname(path),record).replaceAll('\\','/')+'#rc-发行结果';
const ui=checks.checks.find(s=>s.name==='early-renderer');
const result=`## RC 发行结果

[{{release.tag}}]({{release.releaseUrl}}) 已公开为预发布，冻结源码 \`{{release.candidate}}\`。正式 latest 保持 v0.2.3，RC4 和原正式版的正文、身份及四项资产保持原样。

准确候选的源码交接、单 worker 本地预检、完整 Windows 八片及所选专项通过。八片原报告共 ${totals.files} 文件：${totals.passed} 通过、${totals.failed} 失败、${totals.skipped} 跳过、${totals.todo} todo；跳过与 todo 不计通过。本地预检核对 SHA、基线、Node、架构和原报告哈希后复用，串联入口未再执行。

候选冻结前修复三项既有共享守卫和两处原型源无用导入；67 项定向、Lint、类型、旧基线 20 项及 11 个实际界面文件（${ui.tests.passed} 项通过）提前验证。旧格式两项跳过分别来自 Windows 权限语义和不适用的 format-1 分支，format-2 拒绝不可读标记场景实际执行；没有靠更新格式基线跳过失败。

本次只构建一次，四项资产的本地与 GitHub 哈希一致。[草稿安装]({{release.draftUrl}})、[公开下载与安装]({{release.publicUrl}})及 RC4／v0.2.3 两条内置 updater 升级通过，核对自动重启、新包、同一 profile 和原数据标识。

{{release.upgrades}}

设置、聊天、通讯卡片、应用连接、独立签到、记忆、用量及审批增量见 CHANGELOG 对应版本。表格独立卡片仍为未接入原型；生产邮件发送、附件下载及后台读取未开放。厂商版本、真实企业账号、内网协议和原窗口效果继续按专项核验，不以隔离验收代替生产可用性。

[完整 Windows]({{release.ciUrl}}) · [认证发行证据](evidence/release-v0.2.4-rc.5-20261216/manifest.json) · [原始执行证据](evidence/release-v0.2.4-rc.5-execution-20261216/manifest.json) · [准备及失败原件](evidence/release-v0.2.4-rc.5-preparation-20261216/manifest.json)。run／attempt、实际环境和耗时以认证原件为准。等待从 00:38:47 至指定聊天完成单列，发行从 01:38:53 开始，不随修正重置。

{{release.scopes}}

本轮首次发现的过时用例／夹具前提共影响 ${metrics.firstDiscoveredOutdatedTestAssumptions} 项断言身份：冻结前 7 项夹具授权前提、首次冻结后 1 项连接提示，以及首次完整回归的 128 项失败。该数字包含同一夹具导致的级联失败，不代表同样数量的独立根因；逐项分类与复验见完整回归修复记录。共请求四个源码候选的 CI，第一候选因 15 分钟预检作业预算被取消，八片均未启动；第二候选完整八片失败 128 项；第三候选失败 3 项，交接另发现 2 项夹具／心跳问题；4 文件 9 项定向复验后，第四候选完整八片通过。第三候选的新增夹具契约问题与原有过时期望分开统计。实际完整 Windows 八片共运行 3 轮，相同候选及环境重复完整回归为 0 次。失败、作业取消、修复、复验及执行中断均保留原始时间，不重置发行计时；04:54 左右中断、09:35 恢复的间隔单独说明，不称为持续实施时间。

并行设计会话完成后的附件方案和表格复制原型单独保存在 dev 文档提交 \`${design.commit}\`；链接浮层方案、应用任务卡／会话高保真及主题原型补充保存在 \`${designSecond.commit}\`。原始文件字节逐项备份。本次冻结标签不包含这两个后续提交，产品能力没有因此新增；文档收尾保留“方案／原型、待开发”状态。原范围守卫未移除；第一批待保存资料正常提交后，本机预检按原入口和全部守卫通过，第二批也在设计会话完成后正常保存。

本提交不预写文档自身 CI、同步及清理完成；由 \`.aibot-scratch/verify-evidence/release-progress/v0.2.4-rc.5/close.json\` 和最终状态独立核对。

`;
let text=read(record).replace('## 目标与授权',result+'## 目标与授权');
text=text.replace(/^- \[ \] (冻结准确 main 候选，认证源码交接、单 worker 预检、完整 Windows 八片及所选专项。|只构建一次，四项资产本地与远端哈希一致。|草稿与公开真实安装、RC4／v0.2.3 内置 updater 升级、重启及原数据保留通过。)$/gm,'- [x] $1');
text=text.replace('## 当前状态','## 准备状态（历史）').replace('版本和说明已准备；尚未创建 RC5 标签、构建或发布。候选、run／attempt、资产与实际耗时将在认证后记录。','准备阶段尚未打标签、构建或发布；实际发行及认证见上文，文档自身 CI 和清理由独立回执核对。');
template(record,text);
for(const [folder,names,note]of scopes)for(const name of names){const path='docs/requirements/'+folder+'/'+name;template(path,prepend(read(path),'2026-12-16 RC5 发行补记：'+note+' [{{release.tag}} 发行与认证]('+link(path)+')。以下带日期开发状态及原始失败保持历史原样。'));}
let register=prepend(read('docs/requirements/README.md'),'2026-12-16：[{{release.tag}}]({{release.releaseUrl}}) 已公开为预发布；设置与聊天、通讯、独立签到、记忆、用量和审批增量的准确候选、Windows、安装及双来源升级见[发行结果](shared/rel002-release-and-issue-workflow/'+recordName+'#rc-发行结果)。表格原型、未开放邮件和真实企业环境边界继续单列，正式 latest 保持 v0.2.3。');
register=register.replace(/^\| REL\d{3} \|[^\r\n]+/gm,line=>{const scope=scopes.find(s=>line.includes('('+s[0]+'/proposal.md)'));if(!scope)return line;const parts=line.split('|');parts[4]=' '+(scope[0].includes('rel002-')?'🟢 ':'🟡 ')+scope[2]+' ';parts[5]=' [v0.2.4-rc.5 验收](shared/rel002-release-and-issue-workflow/'+recordName+'#rc-发行结果) · '+parts[5].trim()+' ';return parts.join('|');});
template('docs/requirements/README.md',register);
const plan={tag:c.tag,candidate:c.candidate,base:c.base,ciRun:c.ciRun,handoffs:[relative(task,resolve(h.directory,'receipt.json')).replaceAll('\\','/')],fromVersions:c.fromVersions,closing:{root:process.cwd(),documents}};validatePlan(plan);
const bytes=JSON.stringify(plan,null,2)+'\n';if(existsSync(task+'/plan.json')&&read(task+'/plan.json')!==bytes)throw Error('Preserve differing reviewed plan');writeFileSync(task+'/plan.json',bytes);writeFileSync(task+'/regression-totals.json',JSON.stringify({proof:cache.proof,totals},null,2)+'\n');console.log(JSON.stringify({tag:c.tag,candidate:c.candidate,documents:documents.length,totals}));

