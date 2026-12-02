# AI Bot

以聊天为入口的桌面 AI 工作台。让 Bot 处理任务，调用已授权的本机 AI 应用、浏览器和电脑操作，并保留过程、文件与工作产物。

[下载安装包](https://github.com/zhshenry/ai-bot/releases/latest) · [更新记录](CHANGELOG.md) · [文档入口](docs/README.md) · [验收记录](docs/verification/README.md) · [项目 Issues](https://github.com/zhshenry/ai-bot/issues)

## 工作方式

AI Bot 使用 **Pi 作为统一主运行时**。聊天模型通过「设置 → AI」配置；Claude Code、Codex、Cursor、DSH 等本机软件通过「连接应用 → 本机 CLI 应用」接入，作为 Bot 可以调用的工具。

每个 Bot 有自己的持续聊天、指示、记忆、技能和工作目录。你可以为不同 Bot 选择模型与权限，让它们执行各自的任务，也可以让 Bot 把适合的工作交给已连接的 CLI，再把结果带回对话。

主要能力包括：

- **任务执行**：流式对话、工具调用、审批与执行记录。
- **本机应用协作**：调用已连接的 AI CLI 完成开发、分析和终端任务。
- **记忆与技能**：保留工作上下文，为 Bot 配置可复用能力与规则。
- **浏览器与电脑操作**：配置运行环境，为当前 Bot 选择并授权操作环境。
- **例行任务**：按计划执行工作，并保留运行结果。
- **桌面灵动岛**：文件置物架、便利贴与桌面交互入口。
- **数据与凭据管理**：工作区备份恢复、保险库及访问权限。

本机任务需要服务持续运行；电脑休眠或本机服务停止期间不会继续执行。

## 安装与开始使用

当前发行目标为 **Windows x64**，后续版本只提供安装版。

1. 打开 [GitHub Releases](https://github.com/zhshenry/ai-bot/releases/latest)，下载 `AI-Bot-<版本>-setup.exe` 并安装。
2. 启动应用，在「设置 → AI」添加模型连接，填写相应服务的地址、凭据和模型。
3. 创建 Bot，在右侧选择可用模型，开始对话。
4. 需要调用本机 AI 软件时，在「连接应用 → 本机 CLI 应用」选择已安装的程序或桌面引擎来源，完成连接并授予 Bot 对应权限。

使用安装版不需要自行安装 Node.js 或 pnpm。连接本机 AI 软件时，需要准备该软件及其账号或配置；不同来源的认证和可用能力由相应软件决定。

当前安装器尚未进行代码签名。v0.1.0 的真实安装、启动、便利贴重启恢复和公开下载校验结果见[发布验收](docs/verification/release-v0.1.0-20261129.md)。

## 设置与 Bot 面板

全局设置集中在七个栏目：

| 栏目 | 管理内容 |
| --- | --- |
| 通用 | 个人资料、语言、输入、通知与应用更新 |
| 外观 | 主题、材质、字体、消息显示与布局 |
| AI | 聊天模型及图像、语音、实时通话连接 |
| Bot 默认与规则 | 通用规则、新 Bot 默认、运行限制及相关能力开关 |
| 运行环境 | 本机状态、后台运行、浏览器与桌面配置 |
| 数据与备份 | 存储、日志、备份、恢复和迁移 |
| 保险库 | Bot 使用的凭据、秘密及访问权限 |

右侧面板负责当前 Bot 的日常使用：

| 入口 | 用途 |
| --- | --- |
| 详情 | 模型选择、记忆、技能、工作文件夹和这个 Bot 的执行记录 |
| 资料库 | 查看工作产物 |
| 电脑 | 选择当前 Bot 的操作环境，观看与管理会话 |
| Bot 设置 | 调整当前 Bot 的指示、行为与权限 |

模型连接决定有哪些模型可用；右侧模型选择决定当前 Bot 使用哪个模型。本机 AI CLI 通过应用授权接入。

## 数据与备份

Windows 安装版默认使用以下位置：

| 内容 | 默认位置 |
| --- | --- |
| 工作区数据、Bot 与对话 | `%USERPROFILE%\.aibot` |
| 桌面应用设置 | `%APPDATA%\AI Bot` |

数据目录可以通过运行配置调整。已连接的 CLI 仍有各自的账号与配置目录。使用外部模型或应用时，任务所需的数据会发送给对应服务。

在「设置 → 数据与备份」导出和恢复工作区备份；凭据与权限在「保险库」管理。开发或验证时使用独立数据目录，服务和对话的测试方法见[验证指南](docs/verification/README.md)。

## 应用更新

安装版使用 [zhshenry/ai-bot 的 GitHub Releases](https://github.com/zhshenry/ai-bot/releases) 作为更新源。

- 应用会定期检查新版，也可以在「设置 → 关于 → 更新」手动检查。
- 发现新版后下载更新，完成后由你确认「重启并安装」。
- 普通退出、锁屏或空闲不会自行安装更新。
- 开发环境或未带更新配置的构建不提供自动更新。

首次发布尚未完成真实跨版本自动升级验收，具体边界见[发布规范](docs/operations/release.md)。

## 从源码开发

需要 **Node.js 24 或更高版本**，以及 `package.json` 中指定的 **pnpm 10.33.0**。

克隆仓库后，在项目根目录执行。以下 PowerShell 示例为开发服务指定单独的数据目录：

```powershell
pnpm install --frozen-lockfile
$env:AI_BOT_DATA_DIR = Join-Path (Get-Location) ".aibot-scratch/dev-data"
pnpm dev
```

首次开发启动会准备 Windows 屏幕控制组件，需要能够下载相应依赖。桌面设置与服务数据是不同的存储范围；自动化验证应使用验证指南中的独立夹具。

常用命令：

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 启动桌面开发环境 |
| `pnpm build` | 类型检查并构建应用 |
| `pnpm start` | 运行已构建的桌面应用 |
| `pnpm start:web` | 运行已构建的网页界面与本地服务 |
| `pnpm typecheck` | 检查前端和服务端类型 |
| `pnpm lint` | 静态检查 |
| `pnpm test` | 运行完整测试流程 |
| `pnpm test:migration` | 运行灵动岛、反馈和发布等定向回归 |
| `pnpm package:win` | 本地生成 Windows 安装包，不发布 |
| `pnpm release:build:win` | 构建带本产品更新源的正式发行候选，不上传 |

网页模式不提供全部桌面功能。当前完整回归仍有失败，测试命令的存在不代表所有用例已通过。

项目主要目录：

| 目录 | 内容 |
| --- | --- |
| `src/` | React 界面、样式和本地化 |
| `server/` | Pi 运行时、工具、应用连接、存储与 API |
| `electron/` | 桌面窗口、系统能力、桥接和更新 |
| `dev/previews/` | 开发预览页面入口，不进入正式构建 |
| `shared/` | 前后端共享协议与类型 |
| `scripts/release/` | 发布、安装验收和反馈接收工具 |
| `scripts/` | 开发启动、构建与验证脚本 |
| [`docs/`](docs/README.md) | 开发规范、需求、原型、操作流程与验收记录 |

## 发版

后续 Windows 发行只包含四项资产：

```text
AI-Bot-<版本>-setup.exe
AI-Bot-<版本>-setup.exe.blockmap
latest.yml
SHA256SUMS.txt
```

发布前先确定新版本和候选提交，再执行构建、草稿校验、一次性 Windows runner 真实安装、正式发布及公开下载校验。已经发布的同版本资产不覆盖或重建。完整步骤见[发布规范](docs/operations/release.md)。

## 当前验证边界

- 当前产品仅支持 Windows x64；Linux 主机版本与 Antigravity 接入已退役，见[退役验收](docs/requirements/shared/rel005-upstream-retirement-and-identity/platform-antigravity-retirement-20261202.md)。v0.1.0 已通过 Windows x64 安装与公开文件下载验收；首次真实跨版本升级尚未验收。
- 全量回归仍存在失败与未完成项，详见[发布验收记录](docs/verification/release-v0.1.0-20261129.md)。
- 应用内公网反馈已完成服务器接收、私有 GitHub 建单、状态回执和同编号去重的线上验收，也可以导出反馈包。WeLink 送达和 GrokBot 接管仍未完成线上验收，见[反馈链路核查](docs/verification/feedback-live-20261129.md)。
- 本机 AI 软件的真实账号、外部模型、可选云服务及 USB 手机等能力需要对应环境；模拟回归不代表这些服务或硬件全部验证通过。

## 许可证

项目代码按 [Apache License 2.0](LICENSE) 发布。来源署名与第三方组件声明见 [NOTICE](NOTICE) 和 [third_party/](third_party/)；第三方组件保留各自的许可证。
