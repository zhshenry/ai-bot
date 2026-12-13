# 表格弹窗加宽 · 2026-12-13

2026-12-14：本项增量已随 v0.2.4-rc.3 发布，准确候选的完整 Windows、安装／升级与发行见 [本次记录](../rel002-release-and-issue-workflow/release-v0.2.4-rc.3-20261214.md#rc-发行结果)。下文原始开发验收及失败保持原范围。

用户根据[上一轮默认弹窗截图](evidence/table-dialog-20261213/daylight-1440.png)要求弹窗大一些。本次将表格弹窗从随内容收缩、最大 840px，改为窗口的 92%、最大 1100px；表格卡片与表格本身铺满内部宽度。高度继续随内容并受窗口高度限制。范围为表格预览尺寸，沿用现有默认弹窗、工具栏、字体与关闭逻辑。

修改 `src/components/RichTable.tsx` 的表格弹窗、表格卡片及表格宽度；更新 `RichTable.fit.test.ts` 中现有尺寸预期。`pnpm exec vitest run src/components/RichTable.fit.test.ts src/components/RichTable.test.ts src/components/FilePreviewPanel.dom.test.ts --maxWorkers=1`，3 文件 28 项通过。

Browser plugin not available，复用自有 Playwright Chrome、`launchVerificationServer` 与 `mountPreview` 假数据页面，未访问个人会话、文件或账号。目标流程为聊天 CSV／TSV、资料库 CSV → 表格弹窗 → 搜索／缩放 → Escape 返回入口；每组另验证正文表格放大与关闭按钮。复用上一轮同一份三行五列数据，原截图及原始记录保留。

| 环境 | 弹窗宽度 | 表格卡片宽度 | 表格宽度 | 结果 |
| --- | --- | --- | --- | --- |
| 1440×960 Daylight | 1100px | 1074px | 1072px | 通过 |
| 1440×960 Midnight | 1100px | 1074px | 1072px | 通过 |
| 430×960 Daylight | 395.59px | 369.59px | 460.78px，内部横向滚动 | 通过 |

三组共九次文件预览与三次正文表格放大通过：实际宽度符合 `min(92vw, 1100px)`，桌面表格铺满卡片，弹窗未超出窗口；搜索、125%／100% 缩放、Escape／关闭按钮与焦点返回正常；原侧栏、聊天宽度及草稿保留。页面身份、非空正文、无 Vite 错误覆盖、无 console warning／error 和 pageerror 均通过。

原始材料：[ui-results.json](evidence/table-dialog-wide-20261213/ui-results.json)、[check-ui.mjs.txt](evidence/table-dialog-wide-20261213/check-ui.mjs.txt)、[preview.tsx.txt](evidence/table-dialog-wide-20261213/preview.tsx.txt)；截图：[浅色宽窗](evidence/table-dialog-wide-20261213/daylight-1440.png)、[深色宽窗](evidence/table-dialog-wide-20261213/midnight-1440.png)、[窄窗](evidence/table-dialog-wide-20261213/daylight-430.png)。

按项目要求运行 `pnpm release:handoff`：[源码回执](evidence/table-dialog-wide-20261213/handoff-code/receipt.json)记录本次两个源码文件的哈希、类型、构建、自动选测及实际结果；[文档回执](evidence/table-dialog-wide-20261213/handoff-docs/receipt.json)记录交互约定、需求状态及本次隔离证据。上一轮默认弹窗的回执仅代表当时的范围，不替代此次尺寸验证。

本次仅本地开发，准确候选完整 Windows、真实安装及发行另验，未发版。
