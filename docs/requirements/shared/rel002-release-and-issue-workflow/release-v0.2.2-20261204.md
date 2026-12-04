# REL002 · v0.2.2 正式发布

日期：2026-12-04。入口：[proposal.md](proposal.md#v022-正式发布2026-12-04)。授权来源为当前会话中用户明确要求「帮我发布v0.2.2正式版」。目标为 Windows x64 正式 Release 及四项安装资产，发布后验证公开下载和 v0.2.1 安装版的真实自动升级。

## 来源与范围

- 发行准备分支为 `codex/prerelease-update-channel`，来源提交为 `26aa65936ff43edc020809b98f74e6e207db7d98`。此前应用候选 `690976b1b` 已完成完整 Windows、UI、真实 NSIS 安装和重启验证；后续只有文档改动，不将旧 SHA 的报告称为 v0.2.2 候选验证。
- 开工时远端 main 为 `042de0af1c01a19ca31ceba11110801ebf9c0a3c`。发行内容限于已验收分支及本次必要的版本、发布说明和发布流程调整；不纳入原始开发目录的其他未提交内容。
- 新版本提供默认关闭的预发布更新开关，完善通道切换、RC 更新及正式版接续，并修复 Windows 浏览器连接准备顺序；发布说明以真实代码差异为准。
- 读取仓库全部 Release 后，最新正式版为 v0.2.1，没有已发布 RC 或现存草稿；读取开放 Issue 未发现未完成反馈。用户随后明确选择「沿用规则：先发布 v0.2.2-rc.1，再构建并发布 v0.2.2」。本次授权覆盖这两个版本的构建、标签、草稿、下载／真实安装验证、公开发布及最终升级；不修改 RC 来源规则。
- RC 已将已验收分支及上述发行记录以快进方式整合到 main，没有混入原始开发目录的其他内容。正式版从已发布 RC 的冻结源码准备，仅改变版本、对应 CHANGELOG 标题／日期和数据格式发布版本，再重新构建与验收。

## 完成条件与进度

- [x] 核对仓库、分支、来源 SHA、当前 main、Release 和开放反馈。
- [x] 在旧数据格式发布记录上执行兼容性检查：两文件 20 项通过、2 项既有跳过，记录仍为 version 0.2.1 / writes 2 / reads 2。
- [x] 明确缺少 RC 时的正式发布路径：先发 v0.2.2-rc.1，再从其冻结源码发布 v0.2.2。
- [x] 为 RC、正式版分别准备准确候选，更新版本、CHANGELOG 和数据格式发布记录，并核对来源差异。
- [x] 为两个准确候选分别取得完整 Windows 八片及所选门禁结果；失败按实际影响定位。
- [x] 分别构建四项 Windows 安装资产，执行本地预检并记录哈希。
- [x] RC 草稿及公开下载、真实 NSIS 安装和同版本重启通过；保持 Pre-release。
- [x] 上传草稿后完整下载四项资产，逐项核对 SHA256、安装器 SHA512、版本和元数据。
- [x] 在一次性 Windows runner 真实安装刚下载的草稿字节，验证启动、便笺读写和重启保留，核对 tag、candidate、verifier 及安装器哈希。
- [x] 正式发布后重新完整下载公开资产并确认 latest，保留同一组字节。
- [x] 使用旧 v0.2.1 安装版的真实 updater 下载、重启到 v0.2.2，核对程序版本、安装后 bundle 哈希和原便笺 ID。
- [x] 使用已发布 RC 的真实 updater 下载、自动重启到 v0.2.2，核对 bundle 哈希和原便笺 ID。
- [x] 归档单次 run/attempt 的结果、原始报告、四项资产哈希及已知边界，同步 proposal 和需求总表。

兼容性[原始报告](evidence/release-v0.2.2-20261204/format-before-version.json)已归档。[RC](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.2-rc.1)与[正式版](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.2)均已公开；正式版于 2026-12-04 15:41（Asia/Shanghai）发布，成为 latest stable。[发布元数据](evidence/release-v0.2.2-20261204/stable-published-release.json)与[原 RC 保留核对](evidence/release-v0.2.2-20261204/rc-preserved-release.json)确认两版本各自的原始四项资产。公开安装及两条自动升级均已通过，不跨版本复用安装报告。

RC 发行预检：pnpm install --frozen-lockfile 通过，版本／发布器／冻结 RC 转正式共 14 项 Node 测试通过、0 跳过；日志暂存 .aibot-scratch/verify-evidence/release-v0.2.2-20261204/。

## 准确候选与完整门禁

| 版本／用途 | 准确源码 | Release ID／来源 |
| --- | --- | --- |
| v0.2.2-rc.1 | `6b26f5a950e4767e1b387086fb77e7f19867ecef` | `468760960`，已公开的 Pre-release |
| v0.2.2 | `815bd6f4778578b7ba944deccf9246e9405c18eb` | `468799550`，从上述已发布 RC 准备并独立构建 |
| 后续校验器修复 | `246bdcf0ea673dae09708492147fd5710f4b39f2` | 仅两份 model-manifest 检查／测试文件，不进入冻结正式候选 |

正式候选仅改变 `package.json` 版本、对应 `CHANGELOG.md` 标题／日期和数据格式发布版本。发布守卫重新读取 RC tag、SHA、Release ID 和最新已发布 RC；后续 main 前进未进入正式包。[来源原件](evidence/release-v0.2.2-20261204/stable-source-rc.json)保留冻结关系。

| 来源 | run／attempt | 八片原始结果 | renderer UI |
| --- | --- | --- | --- |
| RC `6b26f5a95` | [47276584833／1](https://github.com/zhshenry/ai-bot/actions/runs/47276584833) | 3093 文件，39020 通过，0 失败，1080 pending，3 todo | 3 份报告／11 文件，18 通过，0 失败／跳过 |
| 正式 `815bd6f47` | [47282829982／1](https://github.com/zhshenry/ai-bot/actions/runs/47282829982) | 3093 文件，39020 通过，0 失败，1080 pending，3 todo | 3 份报告／11 文件，18 通过，0 失败／跳过 |

两套八片分别来自单一 run／attempt，实际环境均为 `win22-20261129.381.1-X64-24.22.3`。不跨候选相加，不将 pending／todo 称为通过。正式候选手动 `scope=all` 的完整运行还包含 Windows CUA、browser S4、打包服务、构建和离线行为门禁；RC 的 main push 按原范围选择跳过可选 CUA／S4，不称为该 SHA 上已执行。

[回归来源、八份原始报告哈希及 job 耗时](evidence/release-v0.2.2-20261204/regression-provenance.json)、[RC 摘要](evidence/release-v0.2.2-20261204/rc-ci-summary.json)、[正式摘要](evidence/release-v0.2.2-20261204/stable-ci-summary.json)、[正式 UI](evidence/release-v0.2.2-20261204/stable-ui-summary.json)。完整原始大报告留在本轮 `.aibot-scratch/verify-evidence/release-v0.2.2-20261204/`，未将安装器提交到 Git。

两版本 `pnpm install --frozen-lockfile`、发行本地预检通过。两个实际构建的资源目录各自通过 8 项打包浏览器检查，覆盖冷启动、点击输入、截图／中继、关闭后重开／重启和两 Bot 的 cookie／localStorage 隔离；[RC 原始输出](evidence/release-v0.2.2-20261204/rc-packaged-browser-smoke.log)、[正式原始输出](evidence/release-v0.2.2-20261204/stable-packaged-browser-smoke.log)。

## 构建与资产

两版本分别生成安装器、blockmap、latest.yml 和 SHA256SUMS.txt。全部名称、大小、SHA256 见 [RC 清单](evidence/release-v0.2.2-20261204/rc-assets.json)和[正式清单](evidence/release-v0.2.2-20261204/stable-assets.json)。

| 版本 | 安装器 SHA256 | 安装后 app.asar SHA256 |
| --- | --- | --- |
| 0.2.2-rc.1 | `0902c9e30bbc87a0093bcd431e8285ef168ada037a7dffd73a6e3928578ecdca` | `3ed33763e8c15c94fcb03837ea8fc6527628914e068c0abef1679a6ecb2ae120` |
| 0.2.2 | `fa88e0b3e258073dfb20f5393e65e39c036129ea8201dd6ff4cf409dd05fb779` | `8f7bd3ecc818d8a7558dba6b914f74aa26f4785568ef3b6d6dd08dc7090796f4` |

独立正式包的字节与 RC 不同；原 RC 保持原 tag、Release ID、Pre-release 标记和四项资产。构建上下文分别为 [RC](evidence/release-v0.2.2-20261204/rc-build-context.json)和[正式](evidence/release-v0.2.2-20261204/stable-build-context.json)。

构建依赖下载故障发生在安装器生成前：browser 使用既有代理配置恢复；正式构建复用缓存中相同固定版本的 cloudflared、CUA 官方 ZIP 和 browser 归档，经固定 SHA256 核对后仍执行正常版本／架构／库存校验、SDK staging 和实际打包。没有复用旧安装器或重建已发布版本。正式草稿上传多次重连／切换，每次按数字 Release ID 重读状态；最终直连 HTTP/1.1 上传 263614830 字节、返回 201，标准发布器补全其余三项并核对全部哈希，没有重新构建。

## 下载后的真实安装

| 版本／阶段 | run／attempt | 结果及原始报告 |
| --- | --- | --- |
| RC 草稿 | [47280567042／1](https://github.com/zhshenry/ai-bot/actions/runs/47280567042) | 通过，[安装](evidence/release-v0.2.2-20261204/rc-draft-install/installed-acceptance.json)、[上下文](evidence/release-v0.2.2-20261204/rc-draft-install/context.json) |
| RC 公开 | [47281222663／1](https://github.com/zhshenry/ai-bot/actions/runs/47281222663) | 通过，[安装](evidence/release-v0.2.2-20261204/rc-public-install/installed-acceptance.json)、[上下文](evidence/release-v0.2.2-20261204/rc-public-install/context.json) |
| 正式草稿 | [47289929639／2](https://github.com/zhshenry/ai-bot/actions/runs/47289929639/attempts/2) | 通过，[安装](evidence/release-v0.2.2-20261204/stable-draft-install/installed-acceptance.json)、[上下文](evidence/release-v0.2.2-20261204/stable-draft-install/context.json)；首轮失败另存 |
| 正式公开 | [47291287911／1](https://github.com/zhshenry/ai-bot/actions/runs/47291287911) | 通过，[安装](evidence/release-v0.2.2-20261204/stable-public-install/installed-acceptance.json)、[上下文](evidence/release-v0.2.2-20261204/stable-public-install/context.json) |

RC 两次均从干净 Windows runner 完整下载四项资产，校验 GitHub digest、SHA256 和安装器 SHA512，再对刚下载的字节执行 NSIS current-user install、置物架便笺 create／read 和同版本重启保留。candidate／verifier 均为 RC 准确 SHA。本机发布器缓存的 `verified existing download` 只代表与原始构建字节一致，不替代干净 runner 的实际网络下载。未在用户自己的 Windows 账号执行真实 NSIS 安装。

正式草稿与正式公开分别从全新 runner 实际下载后验证，candidate 为 `815bd6f47`、verifier 为工作流 revision `246bdcf0e`，两次三项安装检查全部通过。[草稿四项下载](evidence/release-v0.2.2-20261204/stable-draft-install/download.log)、[公开四项下载](evidence/release-v0.2.2-20261204/stable-public-install/download.log)与原始报告分别保留；安装器及 app.asar 哈希与本地正式构建一致，未复用 RC 安装报告。

## 真实自动升级

| 原安装版 → 正式版 | run／attempt | 原始报告 |
| --- | --- | --- |
| v0.2.1 → v0.2.2 | [47291293691／1](https://github.com/zhshenry/ai-bot/actions/runs/47291293691) | [upgrade.json](evidence/release-v0.2.2-20261204/upgrade-from-v021/upgrade.json) |
| v0.2.2-rc.1 → v0.2.2 | [47291302637／1](https://github.com/zhshenry/ai-bot/actions/runs/47291302637) | [upgrade.json](evidence/release-v0.2.2-20261204/upgrade-from-rc1/upgrade.json) |

两次均在独立干净 Windows runner 安装原已发布安装器，由其内置 GitHub updater 下载正式包、调用重启安装，并自动启动 `0.2.2.0`，不是手动覆盖或重新打开。新进程读回原便笺及其 ID，安装后 bundle SHA256 均为 `8f7bd3ecc818d8a7558dba6b914f74aa26f4785568ef3b6d6dd08dc7090796f4`。准确 candidate 均为 `815bd6f47`、verifier 均为 `246bdcf0e`。这两次目标是正式版，`allowPrerelease=false`；不将它们称为订阅保持开启时的实际升级覆盖。

## 失败定位与范围边界

1. 正式候选首次 main push [47281684877](https://github.com/zhshenry/ai-bot/actions/runs/47281684877) 在模型清单检查提前失败，八片未启动。RC 与正式候选的清单 Git blob 同为 `1fa2d595595a4ad0325335efade7fc758b50f8fa`，checkout 的 CRLF 与 git show 的 LF 触发比较误判；[复现](evidence/release-v0.2.2-20261204/stable-model-manifest-eol-repro.json)。冻结正式 SHA 通过现有手动完整入口取得全门禁结果，保留严格 schema 与正式来源限制，未修改清单内容或伪造 updatedAt。
2. 后续主干独立修复检查器的换行比较，不进入正式包。[修复前](evidence/release-v0.2.2-20261204/manifest-eol-before.json)为 11 通过／1 失败，[修复后](evidence/release-v0.2.2-20261204/manifest-eol-after.json)为 12 通过／0 失败；新测试同时确认真实内容编辑仍要求 updatedAt 前进。
3. 校验器提交的独立 CI [47284381545／1](https://github.com/zhshenry/ai-bot/actions/runs/47284381545) 总结论失败。八片为 39020 通过、1 失败、1080 pending、3 todo；surface-pins 的一个本地服务 fetch 收到 ECONNRESET。相同应用源码的正式候选完整运行中该文件 13 项通过；后续主干本机定点复核亦为 13 通过、0 跳过。[原始失败分片](evidence/release-v0.2.2-20261204/tooling-failed-shard1.json)、[候选对照](evidence/release-v0.2.2-20261204/surface-pins-comparison.json)、[本机复核](evidence/release-v0.2.2-20261204/tooling-surface-pins-local.json)。连接重置根因尚未确认，保留为独立稳定性事项，不宣称已修复。
4. 同一后续 CI 的辅助 renderer 第三片一项启动失败：Chrome 158 新页停在 about:blank，直接 HTTP 探针 200／text/html、无应用 console 错误；[原始报告](evidence/release-v0.2.2-20261204/tooling-renderer3.json)。应用和 UI 用例相对正式候选未变，正式候选自身 18 项 UI 与打包浏览器 8 项均通过；未以辅助标签单独豁免，也未扩大为共用浏览器工具重写。后续主干不能称为全绿。
5. 正式草稿首轮安装 [47289929639／1](https://github.com/zhshenry/ai-bot/actions/runs/47289929639/attempts/1) 已完成四项实际下载、NSIS 安装并核对正确的 app.asar，但首次启动的 Windows 凭据库保护子进程失败，验收最终表现为 debug page 超时；[原始失败](evidence/release-v0.2.2-20261204/stable-draft-first-install/installed-acceptance.json)、[桌面日志](evidence/release-v0.2.2-20261204/stable-draft-first-install/installed-desktop.log)、[上下文](evidence/release-v0.2.2-20261204/stable-draft-first-install/context.json)。该代码和验收器与两次通过的 RC 相同，本机真实 DPAPI／保护拒绝契约等 [7 项检查](evidence/release-v0.2.2-20261204/vault-protection-local.log)通过。保留原包、原断言与加密方式，换全新 runner 定点复核后 attempt 2 全部通过；未增加自动重试、放宽超时或绕过凭据保护。具体首轮故障根因尚未确认。

不同 SHA／run 的结果分别保留。正式发行的完整权威结果始终为冻结候选 `815bd6f47` 的 run `47282829982／1`，不从后续失败扣数字拼成通过。首次在本轮发行候选发现的过时功能预期为 0；RC 与正式候选各实际执行一次完整八片，首次正式 preflight 失败未启动八片；后续校验器 SHA 的完整运行单独记录，上传／安装未再次重复全量。RC 和正式候选八片均未触发既有 flaky 重试，分别保留 [RC](evidence/release-v0.2.2-20261204/rc-ci-retry-summary.log)和[正式](evidence/release-v0.2.2-20261204/stable-ci-retry-summary.log)原始摘录。

未覆盖 UAC／SmartScreen、Linux、真实厂商账号与模型。未创建 RC.2，真实 RC → 下一 RC 升级仍待后续版本；订阅开启后的正式接续保留真实 bundled SDK／回环覆盖，不冒充实际安装升级。应用内公告历史源在本轮前仅含 0.1.0，RELEASES_URL=null 使用随包数据；GitHub Release 与 CHANGELOG 已有本轮说明，公告缺口独立保留，未改变冻结 RC 的产品内容。
