# REL002 · RC 默认发布与回归优化

日期：2026-12-04。入口：[proposal.md](proposal.md#rc-默认发布与回归优化2026-12-04)。规则实现阶段分支为 `codex/prerelease-update-channel`，基于 main `042de0af1c01a19ca31ceba11110801ebf9c0a3c`；应用候选 `690976b1bf2766da648fcc31716d664577ead6cf` 的完整 Windows、全部 UI、八片复用和真实 NSIS 安装／重启见 [流水线最终结果](ci-optimization-20261204.md#最终候选与安装验收)。该阶段未发版；随后用户明确要求的 v0.2.2-rc.1 与冻结 RC 正式化均已完成公开发行、准确候选完整验证和真实安装／升级，见 [独立发行记录](release-v0.2.2-20261204.md)。

## 开发交接选测与并发

- [x] 单项、批量和共享拆分默认使用八片计划，保留全本地入口。覆盖 200 个文件边界、跨组去重、超限停止、显式执行与错误回执。

- [x] 共享清单保留基线与共同八片计划，混合输入保守回退，校验会话右键菜单及下游界面选测。
- [x] 分离快照准备和验证名额，按资源和任务类型调度，保留失败、日志和回执检查。
- [x] 开发交接读取现有 Actions 八片计划，修正手动工作流的交接说明，验证实际清单生成与凭证约束。
- [ ] 后续正常推送后核对云端运行和多会话实际等待时间，见[选测与排队验证](cloud-rc-20261219.md#选测与排队验证)。

## 交接按测试文件去重

- [x] 开发交接保存原始结果，批量检查独立选测后按相同输入合并，跨组取交集并补齐缺失项。
- [x] 结合平台历史耗时和资源名额分配测试，每项独立复核分片与摘要，按文件统计复用次数及可核对的耗时。
- [ ] 后续授权发版核对实际整批耗时、云端回执认证与安装升级结果，见[操作及验证](cloud-rc-20261219.md#按文件补验)。

## RC10 后的交接和归档

- [x] 清单核对保留用户明确的等待条件。局部补验保留原始日志，重型检查限制并发。
- [x] 日常单次执行完整预检和构建。工具链变更保留独立演练。公开验收与后台分段归档分开报告。
- [ ] 下一次授权 RC 验证云端派发、安装升级、断点归档与总耗时，见[操作与验证](cloud-rc-20261219.md#范围和等待条件)。

## 确定的规则

用户确定用 `vX.Y.Z-rc.1 → rc.2 → vX.Y.Z`。后续「发布／发版」默认先发布 RC；序号从 1 起，修正递增，不使用 Alpha／Beta 版本序列。设置里的 BETA 只是订阅入口标记，开启后接收较新的 RC 和正式版，关闭不降级。

用户明确「转正式」后，从最新已发布 RC 准备，按完整版本排序，排除草稿。固定来源 tag、SHA 和 Release ID，不能夹带之后 main 的功能。移除 RC 后缀改变包内版本，必须重新构建、下载和真实安装；原 RC 及其资产不修改。规则正文见 [开发规范](../../../standards/README.md#发布默认与正式化)和 [发布操作](../../../operations/release.md#预发布与转正式)。此规则替代 [12-03 验收](prerelease-channel-20261203.md)中的数字预发布与原资产转正式方案，保留原证据。

## 本机实现与验证范围

| 改变的行为 | 仍须保留的场景 | 实现与验证 |
| --- | --- | --- |
| 版本决定通道，默认 RC | 历史正式版可只读核验；无授权不能写 Release | release-version、publish、release-assets；实际 CLI 使用合成资产验证 RC 预检及默认正式写入拒绝 |
| 从最新已发布 RC 准备正式候选 | 后续 main 不进入候选，不改原 RC；来源变化停止 | promote-release；临时真实 Git 仓库／工作树，GitHub 响应为替身；验证 main 前进、版本递增、缺少资产、tag 漂移和产品改动拒绝 |
| RC 更新与正式接续 | 稳定客户端默认不订阅、不降级、下载校验和安装交接 | bundled NsisUpdater + 回环 HTTP；验证稳定版 → RC、RC → 下一 RC、RC → 正式，及退出订阅后的行为 |
| 验收工作流从准确 tag 判通道 | 草稿／公开下载不同，旧版升级来源准确 | 实际 PowerShell tag 校验与下载步骤；解析全部 run 步骤，不运行 GitHub 写入或真安装 |
| 更新日志包含 RC | 正式版排序高于对应 RC，rc.10 高于 rc.2 | 共享类型、schema、发布摘要；严格 feed、排序与服务端输出用例 |

实际 bundled electron-updater 6.8.9 在当前 RC、允许预发布时跳过对应正式版。本轮先用真实 bundled SDK 复现失败，再修改打包补丁及生成的 bundle，最终通过；补丁目标不存在或不唯一时构建失败，不静默忽略。它保留 RC 序列选择，只补充正式版本的接续。

Windows 资产仍为四项：包含完整 RC 版本的安装器及 blockmap、latest.yml、SHA256SUMS.txt。electron-builder 26.15.3 的当前 GitHub 配置生成 latest.yml；文件属于具体 tag，不改变正式 latest 指针。SDK 的 RC 元数据回退由回环集成验证，不靠改名伪造正式包。

`pnpm release:promote` 只从最新已发布 RC 创建本机正式准备分支及工作树，记录 source-rc.json，不直接发布。仅 package.json 版本、对应 CHANGELOG 标题／日期、data-format-released.json 发布版本可变化；正式上传／发布还需显式 --stable、准确候选授权、新标签和新安装报告。发布器重新读取来源，若有更新 RC 或来源改变则停止。RC → 正式的版本差异回归复用尚未接入，当前仍遵循完整 SHA／环境约束。

## 实测结果

Windows，当前依赖锁，Node v24.16.0。下表保存 RC 专项阶段受影响集合的独立执行结果，重复单项执行不累计；当时未执行全仓 Windows、真实 GitHub RC 发布或 NSIS 安装。后续完整 Windows 与安装验收见 [流水线最终结果](ci-optimization-20261204.md#最终候选与安装验收)，不与下表相加。

| 检查 | 结果 |
| --- | --- |
| Node：偏好、通道、更新协调、待安装替换、原空闲规则、版本、发布器、转正式、真实 SDK 和工作流 | 107 通过，0 失败，0 跳过 |
| Vitest：原更新器与权限、开关 DOM、设置索引及窗口、更新文案、本地化键、RC 更新日志 | 10 文件 107 通过，0 失败 |
| pnpm typecheck、pnpm lint | 通过 |
| node scripts/generate-locale.mjs --check | 通过；中英文各 12205 项 |

命令：

```sh
node --test electron/update-preferences.node-test.mjs electron/updater-channel.node-test.mjs electron/updater-coordinator.node-test.mjs electron/updater-staged-recheck.node-test.mjs electron/update-when-quiet.node-test.mjs scripts/release/release-version.node-test.mjs scripts/release/release.node-test.mjs scripts/release/promote-release.node-test.mjs scripts/release/github-update.node-test.mjs scripts/release/prerelease-workflow.node-test.mjs
pnpm exec vitest run electron/github-updater.test.mjs electron/updater.test.mjs src/components/AppSettingsRows.updates.dom.test.ts src/components/settings/settings-index.test.ts src/components/settings/SettingsWindow.test.ts src/lib/updater.test.ts src/locales/native-keys.test.ts shared/release-notes.test.ts scripts/release-notes-feed.test.mjs server/announcements/release-notes.test.ts
pnpm typecheck
pnpm lint
```

开关的界面与真实 preload／IPC、独立进程重启保留已有 [12-03](prerelease-channel-20261203.md#界面验收与证据)及 [BETA 补充](prerelease-channel-20261203.md#beta-标识补充2026-12-04)证据。后续候选已取得完整 Windows、18 项 renderer UI、18 组原生 UI 及真实 NSIS 安装／同版本重启，见 [最终验收](ci-optimization-20261204.md#最终候选与安装验收)。真实 v0.2.2-rc.1 发行、冻结源码正式化、v0.2.1／RC 自动升级至正式版已在[发行记录](release-v0.2.2-20261204.md#真实自动升级)单独验收；v0.2.1 原包没有订阅桥接，本次经正式更新进入 v0.2.2 后才获得新开关。

## 测试维护与流水线任务

2026-12-19 · [云端 RC 的操作与隔离验证](cloud-rc-20261219.md)

- [x] 开发交接复用按完整输入和命令核验，提前验证定时任务报告，拆分 CI 专项并检查三组计划一致。
- [x] 在独立工作流接入原 RC 接续流程，验证加密交接、草稿回执与安装包恢复。对照 RC9 两个候选，保留完整 SHA 要求。
- [x] 创建仅允许 main 的演练环境，分离环境检查和候选演练。
- [x] 冻结云端输入，在隔离仓库验证并行开发、原子推送、冲突保护、双分支 CI 及收尾恢复。
- [x] 在开发入口说明并行开发边界，提供[只读状态查询与交接提示](proposal.md#开发会话查询发布状态)，隔离验证冻结前后和异常状态。
- [ ] 下次获准发布时确认实际候选和收尾分支状态，记录开发分支前进时的同步结果。
- [ ] 在未发布候选上完成云端演练和下一次获准 RC 全流程，记录排队、最长步骤和失败返工。

2026-12-07 的新增实施任务与验收转入 [发布可靠性改造](release-reliability-20261207.md)：本地／CI 统一预检、Windows 文件夹具、三个偶发用例、认证回执与发布恢复、纯文档分流。下方已完成项保持原阶段的验收范围。

规范用于规定谁在何时维护测试，流水线与用例本身还需实际修改。避免仅删数量：优先处理重复运行、已退役的正向流程及低效端到端夹具；保留权限隔离、数据读写／导出、真实安装启动与升级。快速单元契约不因数量多而自动删除。

- [x] AGENTS、开发规范及 PR 模板要求同一次行为变更同步预期、夹具、范围与打包清单，记录受影响旧场景和实际结果。
- [x] 规范要求先跑受影响集合、区分产品／测试／环境失败，以状态等待、受控时钟和 Bot／线程／操作绑定取证治理不稳定用例。
- [x] 定义快检、受影响回归、夜间全量、冻结候选完整门禁与新构建安装／升级的目标分层。
- [x] 固定当前基线与 runner，记录各 job、分片和最慢 20 个用例的实际耗时、首次失败及重跑原因；重新复核现有失败，不能沿用旧计数断言当前状态。
- [x] 核对 scripts/ci-scope.mjs 与 windows-regression.mjs：文档、独立验收工具仅跑对应检查；发布器、依赖、权限、持久化和打包变动保留足够回归，未分类路径仍回退完整检查。以实际路径选择测试验证。
- [x] 统一 ci.yml 与 ai-bot-acceptance.yml 的权威 Windows 结果与证据协议，减少同候选重复全量。两条流程现用 windows-2022／Node 24，继续按真实镜像、Node 精确版本、架构和 attempt 核对来源，不靠 runner 标签推断环境一致。
- [x] 按测得耗时调整分片；对不稳定用例逐项复现、修复和回归，不能只加重试、放宽断言或删除覆盖。退役正向流程在替代覆盖验证后再删。
- [x] 为准确候选取得完整 Windows、打包服务、全部 UI、真实 NSIS 安装及同版本重启结果；安装准确复用八片，对照各 job 耗时和重复次数。未证明全量墙钟稳定加速，不把同版本重启当作跨版本升级。
- [x] 首次真实 RC 发布、冻结源码重建正式版及 RC → 正式的安装版自动重启升级验收，保留准确来源、候选和安装器哈希，见 [发行记录](release-v0.2.2-20261204.md)。
- [x] RC → 下一已发布 RC 的真实安装升级：v0.2.2-rc.1 → v0.2.3-rc.1 已通过内置 updater 下载、替换、自动重启及原便利贴 ID 保留，见[发行记录](release-v0.2.3-rc.1-20261205.md#最终发行结果)。
- [ ] 保持预发布订阅开启时的后续正式接续，当前仍仅有真实 bundled SDK／回环覆盖。

本节保存 RC 实现时的待办。用户随后要求继续完成，流水线与范围选择改造及新验收转入 [同日实施记录](ci-optimization-20261204.md)，以该记录区分代码与真实 runner 结果；上面的 214 项仅代表原 RC 定向集合。
