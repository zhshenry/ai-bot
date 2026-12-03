# AI Bot 发布规范

AI Bot 通过 `zhshenry/ai-bot` 发布 Windows x64 安装版，产品标识为 `com.aibot.app`。后续版本只生成 NSIS 安装包，不再生成或发布便携 ZIP。发版遵循一次构建、草稿验证、完整下载、真实安装及跨版本更新流程，更新源固定为本产品仓库。

## 客户端更新

正式安装版使用 electron-updater 的 GitHub Releases 提供方，启动 30 秒后检查一次，此后每 4 小时检查；用户也可在「设置 → 关于 → 更新」手动检查。发现新版后自动下载，显示下载进度，校验通过后由用户点击「重启并安装」。普通退出、锁屏或空闲不会自行安装。不接受预发布版或降级版本。

客户端同时要求打包环境和随包的 `resources/app-update.yml`，运行时把来源固定为本产品仓库，不继承上游或其他产品的更新源。开发模式及无更新配置的构建明确说明不可自动更新；暂无正式 Release 或更新文件缺失时显示可重试的发布源提示，不冒充已经检查到最新。

普通 `package:win` 和实际发版均只生成 NSIS 安装器。普通打包使用无发布源配置；实际发行应使用 `release:build:win`，让安装版携带本产品更新源。

底层使用包文件 SHA512 校验，发布阶段另验证 GitHub 资产和本地候选的 SHA256。正式跨版本安装仍按下面的独立验收要求执行，不能以夹具测试替代。

## 授权与版本

普通功能按 [Issue 工作流程](issue-workflow/README.md)执行“方案与实施”和“准确 PR head 的合入收尾包”两关；发版是独立动作，必须在发布 Issue 明确批准版本、完整 candidate SHA、范围、通道和允许的发布步骤。合入、CI 绿色或环境变量都不能自行产生发布授权。用户说“只推代码，不发版”时不得改版本、打标签或上传 Release。

开始前 fresh read 批准、当前 main、仓库、完整 SHA、未完成反馈与 CI，核实无撤回或版本漂移。产品版本号以 `package.json` 为准；pnpm 锁文件没有根版本字段，以 `pnpm install --frozen-lockfile` 验证依赖锁。保留 Apache-2.0、NOTICE 和第三方许可证。

数据格式有独立的发布基线 `server/data-format-released.json`。先在旧基线上运行 `pnpm exec vitest run server/data-format.test.ts scripts/testing/record-data-format.test.ts` 验证 N-1 兼容性，再准备获批版本并运行 `node scripts/record-data-format.mjs`，将记录与版本改动一起提交。不得通过重写基线或降低格式数字消除兼容性失败；打包和校验产物不更新此记录。

`CHANGELOG.md` 对应 `## [版本] - 日期`，日期在前的发布卡采用“日期 → What's new in 版本 → 一句话摘要 → 可展开条目 → 当前版本标记”，只描述 AI Bot 的实际改动。不要复制上游发布历史冒充本产品发布。

## 构建与四项 Windows 产物

在与最新主干整合后的候选上提前运行 [Windows 验收工作流](../../.github/workflows/ai-bot-acceptance.yml)。手动选择候选所在分支或标签，核对实际 tested SHA。Windows 验收在 `windows-2022` 使用 `AI_BOT_VITEST_E2E=all`，八个分片各用两个 worker，包含通用端到端测试。按 run/attempt 记录 head、base、实际 tested SHA 和通过、失败、跳过的结果。失败时按[行为变更与回归](../standards/README.md#行为变更与回归)核对预期及原基线。

同一候选再次验收时，可以复用本仓库该工作流在 push 或手动运行中实际通过的八个 Vitest 分片。核对完整提交 SHA（包含依赖锁、工作流与用例）、Windows 镜像版本、架构及 Node 版本。八份报告须来自同一 run/attempt，且均在三天保留期内。工作流摘要及安装验收的 `context.json` 记录复用来源。候选或环境变更、分片失败、证据不全或读取失败时，重新运行完整套件。

发布复盘记录两项数字。第一项是首次在发布候选阶段发现的过时测试预期数。第二项是同一候选在相同环境下重复执行完整回归的次数，复用结果单独列出。

以下命令列出在干净候选工作区执行的完整检查。复用时只省去八个 Vitest 分片。Electron、打包服务、迁移及本次构建的真实安装继续验收。发布阶段还要验证实际下载的安装包和跨版本升级。

```sh
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm i18n:check
pnpm check:contrast
pnpm test
pnpm test:migration
pnpm release:build:win
pnpm release:dry-run
```

一次构建形成：

1. `AI-Bot-<version>-setup.exe`
2. 同名 `.exe.blockmap`
3. `latest.yml`
4. `SHA256SUMS.txt`

`scripts/release/prepare-release.mjs` 校验元数据的版本、安装器名、大小及 SHA512，并记录前三项 SHA256；`scripts/release/release-assets.mjs` 对本地和下载文件执行相同校验。普通 `package:win` 保留无发布源配置；只有 `electron-builder.release.yml` 使用本产品 GitHub 源，打包也使用 `--publish never`。平台构建不上传发布物，不修改正式 latest。

## 草稿、安装、正式发布

先按批准推送准确 main/tag（标签 `v<version>` 必须与本地、远端 main/head 完全相同）。在已核实批准的执行环境设置 `AI_BOT_RELEASE_APPROVED_SHA=<完整 SHA>`；脚本仅把它当防误触守卫，不能把它当批准来源认证。

```sh
pnpm release:upload
pnpm release:verify-draft
```

Release 以数字 ID 识别草稿。上传只能更新草稿，已正式发布的资产不覆盖、不重新构建同版本。验证下载全部四项，逐项对照 GitHub digest、本地候选 SHA256 和 latest SHA512；网络返回成功不是校验完成。

v0.1.0 已发布的五项资产包含便携 ZIP，按原样保留。复核历史版本时使用该 tag 内的校验脚本；下载验收工作流会 checkout 输入的准确 tag，因此按对应版本的资产约定验证。后续版本使用上述四项约定，发版前需提升版本号。

从 **刚下载的草稿安装器**在一次性 Windows Actions runner 执行。不要在用户的 Windows 账号运行真安装验收，因为 NSIS 会写该账号的安装登记。可用 `.github/workflows/ai-bot-release-verification.yml`，选择准确 tag 和 draft/published；此工作流只下载已构建的字节，不重建、不发布：

```sh
node scripts/release/installed-acceptance.mjs --installer <下载的安装器> --candidate <完整 SHA>
```

脚本只支持 Windows，在独立 HOME、userData、数据目录和安装目录中运行真实安装后的程序，验证页面启动、灵动岛置物架、便利贴读写及重启恢复；报告写入 `release/metadata/installed-acceptance.json`。默认应用数据和正在使用的桌面不作测试目标。UI 证据与报告按当轮总量限制提交，不把安装包当截图附件。

```sh
pnpm release:publish
pnpm release:verify
```

从对应 run/attempt 的单一证据 artifact 取回 installed-acceptance.json，核对真实工作流、tag、tested SHA 和安装包 hash 后放入 release/metadata，保留原始 run 链接。正式发布前必须有匹配 candidate、版本及安装器 SHA256 的安装验收。发布后再次从公开 URL 全量下载验证。实际跨版本升级仍须用旧安装版运行内置 updater 下载新版本、重启并读回版本和原数据；不得用开发模式、手工覆盖安装或“已下载更新”冒充自动更新通过。没有旧 AI Bot 正式版时明确记“首次发布，跨版本自动更新未覆盖”，不借用 ONOSAN/上游版本。

草稿读取仅为 `downloaded-installer` job 配置 `contents: write`，顶层保持只读。工作流从自身准确 revision 取得验收脚本，应用源码仍 checkout 输入的 tag；报告分别记录 candidate 与 verifier，验收器修正不需要重建既有安装包。令牌只提供给下载发行文件和验收器的步骤，不传给安装后的应用。修改草稿或正式发布时明确携带 `tag_name`，再按数字 ID 核对实际标签。

## 失败与恢复

草稿阶段可用同编号、同字节继续 upload/verify；发布结果未知先按数字 ID 查询，禁止盲目再次发布。安装/校验失败保留候选、报告和草稿，阻止 publish。正式版发现问题发新修复版本，不替换旧资产。发布完成后，反馈单只有在实际修复验收通过、准确版本已发布后，才可设置 `status:resolved` 与唯一 `fixed-in:<version>` 并关闭。

## v0.2.1 整合与升级验收

本轮发布授权来自用户明确要求「把所有新功能合入主分支，并发布 v0.2.1」。整合候选包含本地功能快照、v0.2.0 修正和独立升级验收分支。

已发布后在 release-verification 工作流设置 upgrade=true、from_tag=v0.2.0，并提供刚下载草稿安装器的 installed-acceptance.json 中 installedBundleSha256，验证旧安装版下载、替换安装包、自动重启及原便利贴 ID。默认 upgrade=false 执行完整下载与真实安装验收。

2026-12-03：v0.2.1 已按上述四项资产正式发布，公开下载、真实安装及 v0.2.0 自动更新和原便利贴 ID 持久化通过；见[准确 SHA、run/attempt 与原始报告](../requirements/shared/rel002-release-and-issue-workflow/release-v0.2.1-20261202.md#v021-最终发行结果2026-12-03)。首次升级因验证器清理进程报错失败，修正后以独立 verifier 重跑通过，正式资产未重建。
