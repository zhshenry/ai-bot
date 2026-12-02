# GitHub Releases 自动更新接入验收（2026-11-29）

本轮处理两条批注：删除仍描述上游发布流程的旧文档，并参考 OnoSan Workbench 接入 AI Bot 自己的 GitHub Releases。所有修改在本地，未提交、推送、上传 Release、执行安装器或升级用户正在使用的应用。

## 已完成的实现

- 删除 `docs/releasing.md`，修正原 CI 文档中的引用；以[当前发布规范](../operations/release.md)为唯一发布流程入口。
- 只读核对外部仓库 OnoSan Workbench 的 `C:/Myself/vibe_coding/onosan_workbench/electron/updater.ts`、`C:/Myself/vibe_coding/onosan_workbench/electron/main.ts`、该仓库的 package.json 与 scripts/release/package-release.ps1。沿用启动 30 秒后检查、每 4 小时检查、发现新版自动下载、展示进度、用户点击重启安装的机制。未修改 OnoSan 的代码或数据。
- AI Bot 正式安装版通过既有 vendored electron-updater 和更新协调器读取 `zhshenry/ai-bot` 的 GitHub Releases。运行时固定本产品仓库，排除预发布版和降级；不使用上游或 OnoSan 更新源。自动下载由协调器统一发起，SDK 的 `autoDownload` 保持关闭以避免重复下载。
- 取消按产品名禁用更新的分支。打包环境仍需有 `resources/app-update.yml`；开发、便携启动和未配置发布源的构建明确说明原因。普通 `package:win` 保持无源，正式发行使用 `release:build:win`。
- `autoInstallOnAppQuit` 关闭；主进程不再装配空闲／锁屏安装器。只有下载完成后，授权页面的安装操作才会进入原有安装流程。保留既有 IPC 页面授权、包校验、下载并发、替换已暂存更新、失败处理及 Linux 包管理器交接。
- 通用设置重新挂载既有 `UpdatesRow`，显示当前应用版本、检查、下载进度、失败重试和重启安装。首次未检查时说明自动检查机制；未启用的构建禁用操作，账号菜单不提供无效更新操作。没有新增布局、主题或设置栏目。
- 无正式 Release、元数据缺失和网络失败得到对应提示；校验错误保持独立，不能通过重试分类降格为网络故障。
- 便携 ZIP 按 OnoSan 的方式移除归档内 `resources/app-update.yml`，保留应用文件及安装器／解包目录。使用 Windows 自带压缩 API，不新增依赖、不改变执行策略。最终校验值在 ZIP 准备完成后生成；不重新构建应用、不改动已发布资产。

主要实现：[主进程更新](../../electron/updater.mjs)、[设置行](../../src/components/AppSettingsRows.tsx)、[挂载入口](../../src/components/settings/pages/AppPages.tsx)、便携包处理（历史附件未随仓归档，不能作为当前通过证据；原路径：`../../scripts/release/prepare-portable.ps1`）、[产物准备](../../scripts/release/prepare-release.mjs)。

## 远端状态

通过 GitHub 连接器只读检查：仓库 `zhshenry/ai-bot` 为 public，Release 集合在核对时返回 `[]`。因此当前没有可供客户端实际升级的正式版本。没有创建仓库、改变可见性、创建标签或发布版本。见远端检查记录（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/remote-status.json`）。

参考的供应商契约为 [electron-builder v26 自动更新文档](https://www.electron.build/v26/docs/features/auto-update/)。本项目采用自己的发布专用配置；真正安装后的在线跨版本更新仍属于发布验收。

## 专项验证

| 检查 | 结果与边界 |
|---|---|
| 原生启动与前端回归 | 7 个 Vitest 文件、49 项通过。新增更新宿主覆盖 AI Bot 来源、首次检查、禁用原因、定时检查、自动下载、错误、授权页面与显式安装；既有菜单、横幅和更新按钮用例保留，过时品牌和按钮样式预期改为当前契约。 |
| 主进程状态推送 | 补充验证授权窗口实际收到下载进度和就绪状态，7 项宿主测试再次通过；这 7 项与上一行重合，不能累加为唯一用例总数。 |
| 更新库与发布保护 | 4 个 Node 测试文件、62 项通过，覆盖更新协调器、已暂存更新替换、五项资产校验和便携 ZIP。 |
| 真实 vendored SDK | 上一行中的两个用例使用真实 GitHub 提供方解析 Atom、latest 和 latest.yml，经仅允许本仓库路径的本地 HTTP 替身下载文件，执行真实 SHA512 校验。正常字节进入安装交接，改变后的字节被拒绝。安装器启动与应用退出使用测试替身，未执行真正 NSIS 安装。 |
| 类型与构建 | UI／服务端 TypeScript、Vite 生产构建、407 个 Electron 模块语法检查通过。Vite 保留现有大 chunk／第三方注解提示。 |
| lint 与本地化 | 本轮修改文件的严格 lint 通过；中英文目录 12159 键、中文 100%。英文错误提示修改后同步了对应中文源哈希，没有整批接受其他翻译。 |
| 静态 UI | 严格检查 0 发现。审计器只接受目录，故使用三份实际 UI 文件的精确副本组成目标目录；保留了原文件与副本的 SHA256 对照。范围不包括整个软件。 |
| 实际浏览器 | Browser 插件不可用，复用本机已安装的 Playwright 与独立 Chrome。真实 `UpdatesRow` 在隔离 renderer 中验证检查、37% 下载、就绪、键盘 Enter 安装、失败重试、不可用原因、中英文和深浅主题。1440×900／780×920 无溢出、无控制台错误、无框架覆盖层。 |

浏览器仅模拟 preload 状态与按钮回执，不把它当作真实安装证明。窗口偏好 API 返回独立空测试响应，其他 API 与外网请求不放行；不读取用户工作区或浏览器资料。浏览器与 Vite 服务均在 `finally` 中关闭。

证据：前端回归（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/tests-ui.txt`）、状态推送（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/tests-broadcast.txt`）、SDK／Node 回归（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/tests-sdk.txt`）、浏览器结果（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/ui-report.json`）、严格 UI 审查（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/static-audit.json`）。

截图：中文就绪（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/updates-ready-desktop.png`）、窄窗下载（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/updates-downloading-narrow.png`）、英文深色（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/updates-ready-dark-en.png`）。截图是实际组件的独立验证页，不是正式安装版截图。

## 完整检查中保留的问题

- 完整 `test:migration`：40 项中 39 通过、1 项失败。失败为证据保护用例创建真实文件 symlink 时 Windows 返回 EPERM；原断言保留，未跳过或修改系统安全设置。见完整输出（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/tests-migration.txt`）。
- 全仓 lint 仍有 `scripts/feedback-receiver/server.mjs:154` 的既有 `no-useless-spread` 警告，本轮未改该模块；本轮文件的 lint 单独通过。
- 扩展原生检查还发现既有旧 `nativeStaging` 断言与 Windows 上运行 Linux AppImage／`mv` 用例的问题。旧 `electron/updater.test.mjs` 则仍导入已删除的云账号模块，无法启动；本轮未恢复退役模块，也未删除或跳过这些旧用例。原文件与本轮开始快照的 SHA256 相同。新增当前更新宿主用例承担本轮验证。见扩展检查（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/tests-native.txt`）、旧用例基线（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/tests-before.txt`）。
- 相对仓库 HEAD 的 whitespace 检查命中旧主进程／旧测试的已有行尾空格；相对本轮逐文件快照没有新增 whitespace 错误。

上述问题未计入通过数，本轮不宣称全库或发布 CI 全绿。未在用户账号安装新程序，未执行真实签名／SmartScreen、Linux 安装或正式安装版的跨版本升级。首次发行后的公开下载、真实安装与数据保留仍按发布规范验收。

测试日志和开始快照保存在 `.aibot-scratch/archive/legacy-experiments/github-updates-20261128`；清理记录见结果汇总（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/github-updates-20261128/verification-result.json`）。
