# AI Bot v0.1.0 发布验收（2026-11-29）

## 当前状态

[v0.1.0 已正式发布](https://github.com/zhshenry/ai-bot/releases/tag/v0.1.0)，发布时间为 2026-11-29 10:51:26（Asia/Shanghai；GitHub `published_at` 为 `2026-11-29T02:51:26Z`）。五项草稿文件完整下载校验、真实 Windows 安装验收、正式公开地址的第二次完整下载校验均通过。未在用户 Windows 账号运行 NSIS 安装。全量回归仍有失败和未完成项，不能描述为全库绿色。

用户授权为“等问候用户任务做完帮我发布 v0.1.0”。前置任务 `01a21d6a-46d1-7f60-81d2-6a717b875bb6` 的回合 `01a22316-4c0a-7241-86a1-f90e8632188b` 已完成；该任务记录 158 项回归、46 项隔离检查及构建、类型检查通过。其真实厂商账号调用未验收。

## 来源与产物

- 仓库：`zhshenry/ai-bot`。
- 候选、远端 main、标签 `v0.1.0` 的实际提交：`0e5b1a2481d7d6875730917e24a2f6889eb075af`。
- 原共享工作区仍在 `codex/onobot-foundation` / `134cc5f8c4ab79a8c7be71d834ab6765ae8286dd`；未重置或提交其原有索引。
- 发行候选在独立、干净的 `main` 工作树构建。首次独立快照为 `5bcc6ebceeb0c4625b583eb3ccb33cd2abbe33f6`，后续仅提交发行所需锁文件及检查修正。
- 目标：Windows x64；应用 ID：`com.aibot.app`；版本：`0.1.0`。
- Release 数字 ID：`461777092`，`draft=false`、`prerelease=false`。安装器未做 Authenticode 签名。
- 同一次构建执行 `release:build:win`，未使用构建器自动发布；本地 `release:dry-run` 通过。

| 文件 | 字节 | SHA256 |
| --- | ---: | --- |
| AI-Bot-0.1.0-setup.exe | 263300604 | `df683b1cac3fc0df090a807ab2a58ab1784b1a3f58a16205250f4e43c5b9c91d` |
| AI-Bot-0.1.0-setup.exe.blockmap | 267804 | `f1fc2748230d1685c90dc6a472c9b7c4c3de3e862ab49015f254d76ee4d1996f` |
| latest.yml | 341 | `5cda2b8098a5ecec0a7f64677ee50f6012e3d1d9306e2dabd2cbf6ee28e7af0d` |
| AI-Bot-0.1.0-x64.zip | 366650101 | `950d88128ec35a524ff246f25aaf146c8d15b680ec64a25fa9d8723366d00cfe` |
| SHA256SUMS.txt | 351 | `4f0423d0574b8141a7cde4f5c7137b3d9509f1b21ca02a93d29de5e4e9390ea1` |

`latest.yml` 中的安装器名、大小和 SHA512 均与实际文件一致。草稿下载时使用 `.worktrees/release-v0.1.0-final/release/downloads/v0.1.0-draft`；完整下载后的后续复核重新验证已有文件哈希，报告为 `passed`。正式发布后从公开 URL 下载到独立的 `v0.1.0-published` 目录，[公开下载报告](release-v0.1.0/published-download.json) 为 `passed`，五项的 `downloaded` 均为 `true`，与本地构建及原草稿的哈希一致。

当前本地发行文件保留在 `.aibot-scratch/main-consolidation-20261129/worktree-artifacts/release-v0.1.0-final/release`，包含一套安装器、blockmap、便携 ZIP、更新清单和 SHA256 清单。哈希相同的草稿／公开下载副本与可再生成的 `win-unpacked` 已清理，两个下载目录中的 `verification.json` 和本页链接的原始报告保持原文。

## 已执行的产品验证

| 项目 | 结果与边界 |
| --- | --- |
| 依赖锁、类型、lint、国际化、对比度 | 候选 `362fa9111dc7c9fc41586ad2d95c94c4171708ab` 均通过；后续变更为 CI 配置、选择清单和生成的 updater bundle |
| GitHub updater 与 CI 选择 | 最终候选 186 项通过；`electron/github-updater.test.mjs` 和 `scripts/ci-scope.test.ts` |
| 发布工具与版本历史收尾 | 显式标签参数修复后 5 项既有发行契约检查通过，公告 Schema 检查通过；便携打包用例曾被低权限沙箱阻止，在允许执行隔离 PowerShell 的环境复核通过 |
| 已修正的核心运行时、存储与例行任务回归 | 合计 745 项通过、1 项原有平台跳过；运行记录保留具体候选与分次结果 |
| 打包服务 | 与源码、外部 node_modules 隔离启动；13 条代理路径、MCP、doctor、加密备份及公共请求拒绝检查通过 |
| 打包浏览器 | agent-browser 0.45.0 / Chromium 153.0.8010.47；冷启动、点击输入、截图、关闭重开及两个 Bot 的 cookie / localStorage 隔离通过 |
| 打包 Pi 对话 | 实际 `AI Bot.exe` 启动隔离服务、Pi SDK 对回环模拟模型完成流式对话；重启后读回原消息。未调用付费模型或真实账号 |
| 便携包结构 | 1210 个条目；主程序、服务和页面存在；ZIP 内不包含 `app-update.yml` |
| 安装版更新源 | 解包目录含本产品 `zhshenry/ai-bot` 配置；这不替代跨版本升级验收 |
| Windows 真实安装 | 最终下载后的安装器在一次性 Windows Actions runner 执行 NSIS 安装，应用启动及版本读取、便利贴保存和界面显示、同版本重启后读回全部通过；未重建安装包 |
| 迁移回归 | 最终候选 39 通过、1 失败；失败为本机创建真实文件符号链接时 `EPERM`，未执行到该用例的泄漏防护断言；未删减用例 |
| Electron 全量 Node 回归 | 最终候选共 1815 项：1720 通过、61 失败、34 跳过。包含已退役远程流程、原生桥断言及在 Windows 运行 Linux AppImage 用例时缺少 `mv` 等失败；未逐项确认所有失败的归因，不能宣称均为无关历史问题 |

本地日志与结构化结果保存在 `.aibot-scratch/release-v0.1.0`。其中 `final-checks/compiled-pi-smoke.json` 记录实际执行文件、候选、两次自有进程及清理结果。所有模拟模型、HTTP 服务与临时应用数据均为隔离测试所有，不使用用户正在运行的应用或真实会话。

## Actions 与未通过检查

- [下载后安装验收，run 46178787714 / attempt 1](https://github.com/zhshenry/ai-bot/actions/runs/46178787714)：`workflow_dispatch`，工作流 `.github/workflows/ai-bot-release-verification.yml`，ref 为 `v0.1.0`，head / tested 候选为 `0e5b1a2481d7d6875730917e24a2f6889eb075af`。锁文件安装通过；草稿下载步骤报 `Release does not exist`，安装步骤未执行。
- [权限修复后的安装验收，run 46216654843 / attempt 1](https://github.com/zhshenry/ai-bot/actions/runs/46216654843)：工作流分支 `codex/verify-v0.1.0` / `5077ce72973d7a3a77c457f896eb4dedd73e6db2`，应用 tested SHA 为 `0e5b1a2481d7d6875730917e24a2f6889eb075af`。草稿下载、真实安装和应用启动成功；便利贴列表断言超时，原因是验收脚本的 `.island-note-list` 与真实组件 `.island-notes-list` 不一致。
- [最终安装验收，run 46217131833 / attempt 1](https://github.com/zhshenry/ai-bot/actions/runs/46217131833)：成功。验收器 head 为 `6cb0954b139d1483c66746dd301de3b2b2349a8b`，应用始终 checkout `v0.1.0` / `0e5b1a2481d7d6875730917e24a2f6889eb075af`，仅修正验收选择器并单独记录 verifier SHA，保留完整重启断言；资产未重建。唯一 artifact ID 为 `15292960435`，名称 `ai-bot-release-verification-46217131833-1`，原始证据共 18185 字节。
- [CI，run 46175219982](https://github.com/zhshenry/ai-bot/actions/runs/46175219982)：失败。文档守卫仍无条件读取当前 OSS 快照没有的 ~~`enterprise/server/workspace-access.ts`~~（已移除，仅为当时记录，不是当前验证入口）。
- [Docker，run 46175220128](https://github.com/zhshenry/ai-bot/actions/runs/46175220128)：失败。镜像构建、启动后 `/api/edition` 返回 OSS；旧商业版校验仍要求许可拒绝文案和商业层文件。未发布 GHCR 镜像。
- [Windows 全量回归，run 46175220051](https://github.com/zhshenry/ai-bot/actions/runs/46175220051)：运行约 90 分钟后取消。`pnpm test` 未完成，迁移、构建与安装步骤未执行，不能标记为通过。
- 初始候选的完整本地 Vitest 运行约 9 小时后主动结束并清理本轮所有的测试进程树，已有失败且未完成；不能用最终候选的定向通过数字替代全库结果。旧 CLI 主聊天、移除的远程功能及部分 UI / 语言夹具尚待逐项核对。
- 修正数据目录后的完整 `server/index.test.ts` 为 208 通过、122 失败、8 跳过；搜索和 JSON / Markdown 导出单独通过。没有删除团队、权限或导出覆盖。

GitHub 的[接口文档](https://docs.github.com/en/rest/releases/releases)说明只有具备推送权限的身份能列出草稿。唯一的 `downloaded-installer` job 设置 `contents: write`，顶层仍为只读，工作流继续 checkout 准确 tag 并仅下载、校验、安装。自动审批最初因缺少具体仓库写入范围的授权而拒绝提交和推送；用户在了解该任务也具备仓库内容写能力后明确回复“允许”，随后提交并推送上述三行修复到单独验收分支。

## 发布过程与持久证据

最终验收报告逐字节保留在 [installed-acceptance.json](release-v0.1.0/installed-acceptance.json)，SHA256 为 `fda59f9206a838e21fe62a94115381051c43ef62bd5550e10b41e7bd3ec66281`。配套保存 [运行上下文](release-v0.1.0/context.json)、[来源核验](release-v0.1.0/installed-proof.json)、[实际截图](release-v0.1.0/installed-shelf.png) 和 [草稿文件校验](release-v0.1.0/draft-download.json)。报告中的 candidate、verifier、run/attempt、安装器哈希与真实 GitHub 工作流及本地发行文件分别核对，未手写或改写通过结果。

更新草稿说明后，GitHub 返回了临时 `tag_name`，原发布脚本按守卫停止，未发布错误标签。随后按数字 ID 恢复 `v0.1.0`，重新执行草稿校验，再核对准确来源、干净 main、本地及远端 tag、五项远端 digest 和真实安装报告，使用显式 `tag_name` 与完整元数据发布。对应预检和请求保存在本轮 `.aibot-scratch/release-v0.1.0`，发布脚本同步补充显式标签参数。

版本历史在实际发布后使用真实 `published_at` 更新。v0.1.0 首包构建时尚无已发布历史，因此其随包公告为空；新增历史进入后续发行，不重建或替换这次资产。

## 未覆盖与后续问题

首次发布没有旧 AI Bot 正式安装版，因此跨版本自动更新未覆盖。Linux 安装、UAC / SmartScreen、USB 真机及厂商真实账号不作通过声明。在线反馈服务尚未部署 `ai_bot` 映射，线上收件、GitHub 建单、WeLink 和 GrokBot 接管仍未完成；本轮未部署该共享服务，也未发送通知。
