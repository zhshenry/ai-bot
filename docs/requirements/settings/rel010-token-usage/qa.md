# REL010 · Token 用量验收

2026-12-16 RC5 发行补记：Token 用量和费用组成展示已发布；模型、周期与 Bot 筛选沿实际数据和专项范围。 [v0.2.4-rc.5 发行与认证](../../shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果)。以下带日期开发状态及原始失败保持历史原样。

[需求正文](proposal.md) · 2026-12-01

## 已实现范围

- 设置新增「Token 用量」，位于 AI 后面；侧栏、搜索、旧 `usage` 页标识和 Bot 设置地图指向同一页。
- 显示当前工作区账本中的今日、本月、累计总量和输入、输出、其中缓存输入。只展示 Token，不展示金额、价格、账单、图表、导出或限额表单。
- 总量为输入加输出；缓存输入已经包含在输入中，推理包含在输出中。累计读取全部现存月份，不沿用日期查询的一年上限；不统计未来时间的记录。
- 新的只读 `GET /api/usage/tokens?tz=...` 使用现有管理员权限与账本隐私处理，禁止响应缓存，校验 IANA 时区。入口仅对 owner/admin 显示，远程客户端隐藏。
- 未完整提供用量时，已知正数总量显示 `≥`；没有已知 Token 时显示 `—`。无记录显示零及空状态；读取失败保留 `—` 并可重试。
- 打开页面和手动刷新时读取，退出取消请求。没有轮询或模型调用。

## 验证结果

| 检查 | 实际结果 |
| --- | --- |
| 改动前后前端及服务端类型检查 | 通过：本地 TypeScript 执行 `tsc -b`、`tsc -p tsconfig.server.json` |
| 相关单元及 DOM 测试 | 6 文件、130 项通过，覆盖跨年、月界、查看者时区、夏令时、缓存、缺失上报、账本刷新、不可读月份、权限及页面状态 |
| 设置窗口导航 | 单独验证新增后的十一项导航，通过；其余 9 项未在这次定向命令中执行 |
| 扩展设置窗口回归 | 首轮合计 140 项中 139 通过、1 项失败：`SettingsWindow.test.ts:93` 的关于页断言仍期待 `About AI Bot`，当前组件和规范为 `About`。该关于页内容及断言未在本次修改 |
| 代码与语言检查 | 全仓 `oxlint --deny-warnings .`、改动文件检查、`git diff --check` 与语言目录校验通过；中文目录完整 |
| 前端正式构建 | 通过；保留既有大于 500 kB 的分块提醒，没有按此功能扩展打包改造 |
| 新页面严格静态审查 | 对新增页面的逐字副本及项目现有 Canonical UI Map 检查，0 问题；全 src 审查消耗超过 350 秒 CPU 后停止，未将其计为通过 |
| 真实隔离桌面与 API | 9 组检查通过；无 renderer 页面异常，保留请求错误日志，不宣称控制台无错误 |

运行本地安装的 TypeScript、Vitest、Vite 和 oxlint；未安装新依赖。系统的 pnpm 包管理器切换尝试联网失败，检查改用本地工具。Windows 沙盒阻止隔离启动所需的目录租约硬链接，因此桌面验收在相同临时数据约束下通过已批准的执行权限运行。

## 隔离桌面与数据边界

使用 `launchVerificationServer`、本次独立的 Electron profile/home、临时账本及本地正式前端构建。Browser 插件不可用，使用本地已有 Playwright 连接本次启动的 Electron CDP。验收结束后关闭其浏览器连接、桌面与服务进程。

截图中的 **1,326,000 等数字全部为合成测试数据，不是用户的真实消耗**。没有读取或改动用户用量，没有调用付费模型或真实账户。

实际走查包括：

1. 空账本响应、只含 Token 的响应字段、禁止缓存、非法时区及 client 身份 403。
2. 三年前记录、前一月与当前日期记录的总量，以及缓存输入只计入输入一次。
3. 1150×900 中文桌面、同一个设置窗口及共享设置行，无金额。
4. 键盘聚焦刷新后按 Enter，新追加记录进入总量。
5. 切到关于再从设置搜索「累计」，返回同一统计页。
6. 模拟失败、重试、慢请求时禁止重复刷新、空记录；加载及错误不伪装成零。
7. 真实账本月份不可读取时响应 503，恢复后可再次读取。
8. 英文、深色主题、390×844 窄窗、减少动态效果，无页面横向溢出，完整数值仍可见。
9. Escape 关闭原设置窗口，没有新增弹窗层或 renderer 异常。

## 证据

- [隔离桌面与 API 结果](evidence/desktop-results.json)
- [相关 130 项测试](evidence/targeted-tests.json)、[导航定向检查](evidence/window-nav.json)、[含关于旧断言失败的扩展结果](evidence/expanded-settings-tests.json)
- [本次页面静态检查](evidence/premium-audit-scoped.json)、[全 src 检查停止记录](evidence/premium-full-timeout.txt)、[验证源码指纹](evidence/sources.json)
- [中文桌面](evidence/token-usage-zh.png)、[英文深色窄窗](evidence/token-usage-en-dark-narrow.png)
- [加载](evidence/token-usage-loading.png)、[空记录](evidence/token-usage-empty.png)、[读取失败](evidence/token-usage-error.png)

## 交付边界

本地实现及专项隔离验收已完成；未提交、推送、部署或发布安装包。没有为此功能运行约四万项全量测试，也没有修改全量测试策略。统计只覆盖当前工作区仍保留的账本与运行时已提供的用量；已丢失的历史或未上报的消耗不能补造。
