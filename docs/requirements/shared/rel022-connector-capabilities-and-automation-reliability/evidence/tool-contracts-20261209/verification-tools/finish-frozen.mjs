import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";
import { create } from "tar";

const root = "C:\\Myself\\vibe_coding\\ai_bot", frozen = "C:\\Users\\henry\\.codex\\worktrees\\tool-contracts-20261209\\ai_bot";
const evidence = "docs/requirements/shared/rel022-connector-capabilities-and-automation-reliability/evidence/tool-contracts-20261209";
const handoff = "docs/requirements/shared/rel022-connector-capabilities-and-automation-reliability/evidence/tool-contracts-handoff-20261209-frozen";
const hash = file => createHash("sha256").update(readFileSync(file)).digest("hex");
const receipt = JSON.parse(readFileSync(resolve(frozen, handoff, "receipt.json"), "utf8"));
if (receipt.status !== "passed" || receipt.checks.some(check => check.status !== "passed")) throw new Error("Frozen handoff has not passed.");
const changed = receipt.files.filter(item => hash(resolve(frozen, item.file)) !== item.sha256);
if (changed.length) throw new Error(`Frozen scope changed: ${changed.map(item => item.file).join(", ")}`);
for (const check of receipt.checks) if (hash(resolve(frozen, handoff, check.log)) !== check.sha256) throw new Error(`Log changed: ${check.log}`);
if (existsSync(resolve(root, handoff))) throw new Error("Preserve the retained frozen handoff.");
cpSync(resolve(frozen, handoff), resolve(root, handoff), { recursive: true });
cpSync(resolve(frozen, evidence, "frozen-manifest.json"), resolve(root, evidence, "frozen-manifest.json"));
const snapshotDirectory = resolve(root, evidence, "frozen");mkdirSync(snapshotDirectory);
for (const language of ["en", "zh"]) cpSync(resolve(frozen, `src/locales/${language}.json`), resolve(snapshotDirectory, `${language}.json.snapshot`));
cpSync(resolve(frozen, ".aibot-scratch/verify-tools/tool-contracts-20261209/handoff-input.json"), resolve(snapshotDirectory, "handoff-input.json"));
const currentDrift = receipt.files.filter(item => !existsSync(resolve(root, item.file)) || hash(resolve(root, item.file)) !== item.sha256).map(item => item.file);
const original = JSON.parse(readFileSync(resolve(root, evidence, "manifest.json"), "utf8"));
const ownDrift = original.changedThisTurn.filter(item => hash(resolve(root, item.file)) !== item.sha256);
if (ownDrift.length) throw new Error(`Own tool-contract changes drifted in the live workspace: ${ownDrift.map(item => item.file).join(", ")}`);
const contracts = receipt.checks.find(check => check.argv.includes("server/context-budget.e2e.test.ts"));
const log = readFileSync(resolve(root, handoff, contracts.log), "utf8"), count = log.match(/Tests\s+(\d+) passed/);
const archive = resolve(root, ".aibot-scratch/archive/tool-contracts-frozen-source-20261209");
if (existsSync(archive)) throw new Error("Preserve existing frozen source archive.");mkdirSync(archive, { recursive: true });
const git = args => execFileSync("git", ["-c", "core.longpaths=true", ...args], { cwd: frozen, maxBuffer: 64 * 1024 * 1024 });
const base = git(["rev-parse", "HEAD"]).toString().trim();
if (base !== receipt.head) throw new Error("Do not remove unique worktree commits.");
writeFileSync(resolve(archive, "tracked.patch"), git(["diff", "--binary", "HEAD"]));
const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"]).toString().split("\0").filter(Boolean);
for (const file of untracked) if (!resolve(frozen, file).startsWith(frozen + sep)) throw new Error("Untracked archive path escaped the frozen checkout.");
await create({ cwd: frozen, file: resolve(archive, "untracked.tgz"), gzip: true, portable: true }, untracked);
writeFileSync(resolve(archive, "index.json"), JSON.stringify({ base, untracked, trackedPatch: hash(resolve(archive, "tracked.patch")), untrackedArchive: hash(resolve(archive, "untracked.tgz")) }, null, 2));
const result = { recordedAt: new Date().toISOString(), status: "passed", kind: "frozen-development-handoff", includes: ["REL021 Pi compaction recovery", "REL022 eight tool-contract fixes"],
  targeted: { files: 13, passed: 316, originalFailuresNowPassed: 8 }, affectedPassed: count ? Number(count[1]) : undefined, checks: receipt.checks,
  frozenScopeDrift: [], liveWorkspaceScopeDrift: currentDrift, ownToolContractDrift: [],
  receipt: { file: `${handoff}/receipt.json`, sha256: hash(resolve(root, handoff, "receipt.json")) }, sourceArchive: archive,
  windowsPathSupport: "core.longpaths=true supplied only through this verification process environment; no persistent Git config changed",
  released: false, remaining: ["Exact candidate complete Windows eight shards", "Installed/upgrade acceptance", "Real provider/model semantic quality", "Any later parallel work remains outside this frozen development handoff"] };
writeFileSync(resolve(root, evidence, "completion.json"), JSON.stringify(result, null, 2));
writeFileSync(resolve(root, evidence, "completion.md"), `# 工具契约与压缩恢复整合完成\n\n原八项失败已修复，冻结开发快照的${receipt.checks.length}项交接检查全部通过。13文件316项专项、36文件${result.affectedPassed ?? "见原件"}项关联通过；各批重叠，不相加。未更新安装版或发版。\n\n` +
  `这份回执同时声明REL021压缩恢复与REL022工具目录／预算修复。冻结范围和日志SHA256再次核对无变化，见[最终结果](completion.json)及[原始回执](../tool-contracts-handoff-20261209-frozen/receipt.json)。根目录[首次交接](../tool-contracts-handoff-20261209/receipt.json)的10项检查也全过，但新增16条连接状态文案使文件稳定性检查失败；原件保留，未覆盖其它作者工作。\n\n` +
  `Pi工具说明预算保持21000字节，Claude三档总输入5004／2728／5136字节，各减少63；新增原总额度5067／2791／5199守卫。固定签到仍需账号专属确认，能力查询／文件结果作用域及不重复操作边界保留。\n\n` +
  `一次性工作树只用于验证；源码补丁、未跟踪资料和原始回执已归档，工作树清理状态见[cleanup.json](cleanup.json)。Windows Git长路径支持仅用于本次验证进程，没有修改用户Git配置。\n\n` +
  `主开发目录在验证期间继续前进，与冻结声明范围不同的文件为：${currentDrift.length ? currentDrift.map(file => "\n- " + file).join("") : "无"}。本项7个工具修改文件无漂移。完整Windows八片仍须绑定准确发行候选；安装／升级、真实供应商及模型语义质量另验，并行增量保持各自边界。\n`);
for (const file of ["freeze.mjs", "finish-frozen.mjs"]) cpSync(resolve(root, ".aibot-scratch/verify-tools/tool-contracts-20261209", file), resolve(root, evidence, "verification-tools", file));
console.log(JSON.stringify({ status: "passed", checks: receipt.checks.length, affectedPassed: result.affectedPassed, liveWorkspaceScopeDrift: currentDrift, sourceArchive: archive }));
