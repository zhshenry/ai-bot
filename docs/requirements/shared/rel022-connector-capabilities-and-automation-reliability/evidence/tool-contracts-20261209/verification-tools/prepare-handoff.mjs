import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { preflightSteps } from "../../../scripts/release/preflight.mjs";
import { sources as piSources, tests as piTests, documents as piDocuments, languageKeys } from "../pi-compaction-recovery-20261209/scope.mjs";

const scratch = ".aibot-scratch/verify-evidence/tool-contracts-20261209";
const evidence = "docs/requirements/shared/rel022-connector-capabilities-and-automation-reliability/evidence/tool-contracts-20261209";
const handoff = "docs/requirements/shared/rel022-connector-capabilities-and-automation-reliability/evidence/tool-contracts-handoff-20261209";
const changed = ["server/drivers/agents-catalog.ts", "server/drivers/agents-proxy.test.ts", "server/drivers/agents-claude-defer.test.ts",
  ...["full.tools-list.json", "profiles.json", "bridged.tools-list.json", "bridged.profiles.json"].map(file => `server/drivers/agents-catalog-goldens/${file}`)];
const sources = [...new Set([...piSources, ...piTests, ...changed])];
const documents = [...new Set([...piDocuments, ...["proposal.md", "tasks.md", "qa.md", "tool-contracts-20261209.md"].map(file => `docs/requirements/shared/rel022-connector-capabilities-and-automation-reliability/${file}`)])];
const hash = file => createHash("sha256").update(readFileSync(file)).digest("hex");
const walk = directory => readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(join(directory, entry.name)) : [join(directory, entry.name).replaceAll("\\", "/")]);
const old = JSON.parse(readFileSync("docs/requirements/shared/rel021-model-context-budget/evidence/compaction-recovery-final-20261209/manifest.json", "utf8"));
const en = JSON.parse(readFileSync("src/locales/en.json", "utf8")), zh = JSON.parse(readFileSync("src/locales/zh.json", "utf8"));
for (const item of old.ownLanguageValues) if (en[item.key] !== item.en || zh[item.key] !== item.zh) throw new Error(`Pi language drift: ${item.key}`);
const oldEnglish = JSON.parse(readFileSync("docs/requirements/shared/rel021-model-context-budget/evidence/compaction-recovery-final-20261209/after/src/locales/en.json.snapshot", "utf8"));
const localeDrift = Object.keys(en).filter(key => en[key] !== oldEnglish[key]);
const targeted = JSON.parse(readFileSync(join(scratch, "targeted.json"), "utf8"));
if (targeted.numPassedTests !== 316 || targeted.numFailedTests) throw new Error("Targeted verification is incomplete.");
const baseline = JSON.parse(readFileSync(join(scratch, "baseline.json"), "utf8"));
if (baseline.numFailedTests !== 8) throw new Error("Baseline did not reproduce the eight failures.");
const names = new Set(targeted.testResults.flatMap(suite => suite.assertionResults.filter(test => test.status === "passed").map(test => `${suite.name}:${test.fullName}`)));
if (baseline.testResults.flatMap(suite => suite.assertionResults.filter(test => test.status === "failed").map(test => `${suite.name}:${test.fullName}`)).some(name => !names.has(name))) throw new Error("An original failure is not covered by the passed result.");
if (existsSync(evidence)) throw new Error("Preserve existing retained evidence.");
mkdirSync(dirname(evidence), { recursive: true });cpSync(scratch, evidence, { recursive: true });writeFileSync(join(evidence, ".gitattributes"), "* -text\n");
for (const file of sources) { const copy = join(evidence, "after", `${file}.snapshot`);mkdirSync(dirname(copy), { recursive: true });cpSync(file, copy); }
mkdirSync(join(evidence, "verification-tools"));
for (const file of ["measure.mjs", "review-goldens.mjs", "prepare-handoff.mjs"]) cpSync(resolve(import.meta.dirname, file), join(evidence, "verification-tools", file));
mkdirSync(join(evidence, "service-originals"));
for (const match of readFileSync(join(scratch, "targeted.log"), "utf8").matchAll(/(?:Pi recovery evidence|Delegated recovery evidence): (.+\.json)/g)) {
  const file = match[1].trim();cpSync(file, join(evidence, "service-originals", file.split(/[\\/]/).at(-1)));
  const log = file.replace(/\.(?:delegated-)?compaction-recovery\.json$/, "");if (existsSync(log)) cpSync(log, join(evidence, "service-originals", log.split(/[\\/]/).at(-1)));
}
const actionBase = ".aibot-scratch/verify-evidence/rel022-implementation";
const actions = readdirSync(actionBase).filter(name => name.startsWith("app-action-")).map(name => join(actionBase, name));
const time = path => JSON.parse(readFileSync(join(path, "result.json"), "utf8"));
const complete = actions.filter(path => existsSync(join(path, "result.json")) && time(path).passed);
complete.sort((a, b) => JSON.stringify(time(b)).localeCompare(JSON.stringify(time(a))));
for (const path of complete) {
  const result = time(path);
  if (result.run?.startedAt >= targeted.startTime || result.run?.completedAt >= targeted.startTime) { cpSync(path, join(evidence, "fixed-action-service"), { recursive: true });break; }
}
writeFileSync(join(evidence, "manifest.json"), JSON.stringify({ requirement: "REL022", includes: "REL021 Pi compaction recovery", recordedAt: new Date().toISOString(),
  changedThisTurn: changed.map(file => ({ file, sha256: hash(file) })), checkedScope: [...sources, ...documents].map(file => ({ file, sha256: hash(file) })),
  targeted: { files: 13, passed: 316, originalFailuresNowPassed: 8 },
  originalPiLanguageValues: languageKeys.map(key => ({ key, en: en[key], zh: zh[key] })), otherParallelEnglishKeys: localeDrift,
  bounds: { piToolSchemaBytes: 21000, claudeTotal: { default: 5067, specialist: 2791, fullest: 5199 }, directoryTolerance: 0.02 },
  actualClaude: JSON.parse(readFileSync(join(scratch, "claude-measured.json"), "utf8")),
  remaining: ["Exact candidate full Windows", "Installed and real provider acceptance", "Other REL022 capabilities are outside this tool-contract completion"],
  artifacts: walk(evidence).map(file => ({ file, sha256: hash(file) })),
}, null, 2));
writeFileSync(join(evidence, "qa.md"), `# 工具目录与输入预算整合验收\n\n用户确认后收尾原八项失败；未更新安装版或发布。新交接同时核验REL021压缩恢复与本次工具修复，准确源码／测试／文档哈希见[manifest.json](manifest.json)，最终交接状态见[原始回执](../tool-contracts-handoff-20261209/receipt.json)。\n\n` +
  `## 实际检查\n\n| 检查 | 结果 |\n| --- | --- |\n` +
  `| 原八项 | [变更前JSON](baseline.json)八项全部失败；[修复后JSON](targeted.json)确认八项逐一通过，316项／13文件全通过 |\n` +
  `| 目录同步 | [四处说明差异](golden-diff.json)；完整工具清单51个工具55006→54739字节，桥接清单19个16789→16714字节；参数／权限元数据未改 |\n` +
  `| 生成过程 | [生成模式日志](catalog-sync.log)保留两个跨文件先后更新导致的旧快照比较失败；两份目录生成后，关闭更新开关完整316项通过，不将生成模式替代最终验证 |\n` +
  `| 原权限与实际SDK | 固定签到仍出专属确认卡；确认前不建任务／不领取，确认后程序执行一次且无额外模型请求。能力脱敏、范围、撤权、账号／主机变化及不重复提交通过；压缩恢复两条实际服务场景通过 |\n` +
  `| Pi预算 | 三种真实Pi新会话请求保持24首发工具、21000字节说明及12000估算Token约束，原测试通过 |\n` +
  `| Claude预算 | [实际计量](claude-measured.json)：5004／2728／5136字节，各比原总量少63；名称组件因新增工具多29，常驻说明少92。旧总额度5067／2791／5199新增明确守卫，各组件2%守卫保留 |\n` +
  `| 静态／服务打包 | [类型](typecheck.log)、[Lint](lint.log)、[服务打包及冒烟](packaged-server.log)通过；不包含完整Windows、安装或真实模型语义质量 |\n\n` +
  `本次没有改变Claude延迟加载集合、计量方法、工具名称或路由。六条压缩文案与上一份记录逐条相同；共享语言目录的其他作者变化单独列入manifest，按本次准确字节一起检查。\n\n` +
  `## 边界\n\n只在已有定义与确认规则内精简说明和同步验证契约。没有扩大Bot权限、签到授权、文件范围或后台能力；没有操作用户的真实应用、账号、任务或CSV。旧失败与服务打包首轮异常仍按原路径保留。完整候选Windows八片和安装／真实供应商另验，交接只证明声明范围。\n`);
const files = [...sources, ...documents, ...walk(evidence)];
const base = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const required = preflightSteps(files, base, process.platform, files, []).filter(step => step.name === "file-guard" || step.args.includes("vitest") || step.args[0] === "--test")
  .map(step => [step.command, ...step.args.filter(arg => !arg.startsWith("--reporter="))]);
const input = { requirement: "REL022", scope: "合并核验REL021 Pi压缩恢复与用户确认的八项工具契约修复；清单/授权说明同步、精简模型输入、锁定原额度，保留权限及原工具结果",
  base, files, windowsMatrix: { include: Array.from({ length: 8 }, (_, index) => ({ os: "windows-2022", shard: index + 1, shards: 8, files: "" })) },
  checks: [["pnpm", "i18n:check"], ["pnpm", "exec", "oxlint", "--deny-warnings", ...sources.filter(file => /\.tsx?$/.test(file))], ["pnpm", "typecheck"], ...required],
  remaining: ["准确候选完整Windows八片认证后才能消费；未修改消费者后移到该完整矩阵", "未更新安装版或发布，安装/升级、真实模型/厂商另验", "REL022其他能力和独立并行工作不由本工具契约交接替代"], blockers: [] };
if (input.checks.flat().some(arg => arg.startsWith("docs/") && /\.test\.[cm]?[jt]sx?$/.test(arg))) throw new Error("Retained evidence must not be executable tests.");
writeFileSync(resolve(import.meta.dirname, "handoff-input.json"), JSON.stringify(input, null, 2));
console.log(JSON.stringify({ files: files.length, sourceFiles: sources.length, documents: documents.length, requiredChecks: required.length, languageDrift: localeDrift, report: `${handoff}/receipt.json` }));
