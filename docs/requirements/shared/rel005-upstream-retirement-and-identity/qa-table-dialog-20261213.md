# 表格预览默认弹窗 · 2026-12-13

2026-12-14：本项增量已随 v0.2.4-rc.3 发布，准确候选的完整 Windows、安装／升级与发行见 [本次记录](../rel002-release-and-issue-workflow/release-v0.2.4-rc.3-20261214.md#rc-发行结果)。下文原始开发验收及失败保持原范围。

用户选择默认弹窗，取消表格附件在宽窗口中自动进入右侧面板。仅改变 CSV／TSV 预览按钮的打开路径，复用现有 `TableDialog` 与 `TableFileContent`；正文表格原有放大入口沿用。

| 场景 | 旧行为 | 本次预期 | 验证 |
| --- | --- | --- | --- |
| ≥1280px 聊天内 CSV／TSV | 自动关闭其他右侧面板并展示表格侧栏 | 居中弹窗，当前面板保持 | 新增两项回归，旧实现失败、修改后通过 |
| 窄窗、侧栏内表格附件 | 弹窗 | 保留弹窗 | 新增两项回归通过 |
| 关闭表格 | 回到打开入口 | 关闭后焦点返回按钮 | 四项入口回归通过 |
| 正文表格放大 | 弹窗 | 保留弹窗 | 三组隔离浏览器检查通过 |
| 搜索、缩放、Escape、聊天宽度及草稿 | 现有表格能力与会话状态 | 沿用，弹窗不挤压聊天区域 | 九次附件预览全部通过 |

定向回归：`pnpm exec vitest run src/components/FilePreviewPanel.dom.test.ts src/components/RichTable.test.ts src/components/RichTable.fit.test.ts src/lib/table-data.test.ts --maxWorkers=1`，4 文件 37 项通过。原实现新增宽窗 CSV／TSV 两项失败，窄窗与侧栏两项通过。

改动文件定向 Oxlint、`pnpm exec tsc -b` 已通过。Browser plugin not available，使用自有 Playwright Chrome 与 `launchVerificationServer`／`mountPreview` 的假数据页面，不访问个人工作区、账号或会话。目标流程为隔离聊天页 → 表格预览图标 → 居中表格弹窗 → 搜索／缩放 → 关闭并恢复入口焦点。

1440×960 的 Daylight／Midnight 与 430×960 的 Daylight 三组真实渲染验证通过。每组从聊天 CSV、聊天 TSV、侧栏 CSV 三个入口打开，用真实 Worker 解析三行五列表格；验证搜索至一行、125%／100% 缩放、原侧栏保留、无文件预览侧栏、聊天宽度及草稿不变、Escape 与焦点返回。每组另验证正文表格放大与关闭按钮，合计九次文件预览及三次正文表格放大。页面身份、非空正文、无 Vite 错误覆盖、无 console warning／error 与 pageerror、弹窗位于窗口内均通过。

原始结果及脚本：[ui-results.json](evidence/table-dialog-20261213/ui-results.json)、[check-ui.mjs.txt](evidence/table-dialog-20261213/check-ui.mjs.txt)、[preview.tsx.txt](evidence/table-dialog-20261213/preview.tsx.txt)。图像：[宽窗浅色](evidence/table-dialog-20261213/daylight-1440.png)、[宽窗深色](evidence/table-dialog-20261213/midnight-1440.png)、[窄窗](evidence/table-dialog-20261213/daylight-430.png)。首轮脚本因误写中文缩放按钮名称超时，已按实际标签修正；[原报告](evidence/table-dialog-20261213/ui-selector-failure.json)保留，不计入通过。

`pnpm release:handoff` 源码范围完成并通过全部九项检查，[原始回执及日志](evidence/table-dialog-20261213/handoff-code/receipt.json)保存两个源码文件的前后哈希，检查期间未漂移。自动发现 266 个关联候选，加入必需契约后实际关联回归为 288 文件 3,834 项全部通过。各阶段独立记录，不将重叠测试数相加：

| 检查 | 实际结果 |
| --- | --- |
| 改动文件 Oxlint、生产 UI 构建 | 通过 |
| CI／发行关键守卫 | 7 文件 257 项通过 |
| 语言／文件长度等关键守卫 | 31 文件 101 项通过，3 项既有 todo 未计入通过 |
| Windows 文件保护准备 | 通过 |
| 关联回归及必需契约 | 288 文件 3,834 项通过 |
| 关键过滤用例 | 2 文件 4 项通过，69 项未匹配过滤条件而跳过，未计入通过 |
| Node 检查 | 两阶段分别为 41 项、70 项通过 |

交互约定、需求状态和隔离证据另以[文档范围回执](evidence/table-dialog-20261213/handoff-docs/receipt.json)记录，避免将并行开发的其他源码算入本项。完整候选 Windows、真实安装与发行未执行。

源码开发验收与准确候选完整 Windows、真实安装及发行分别记录；本项未发版。
