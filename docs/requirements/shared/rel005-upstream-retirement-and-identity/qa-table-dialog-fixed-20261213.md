# 表格弹窗加高并固定尺寸 · 2026-12-13

2026-12-14：本项增量已随 v0.2.4-rc.3 发布，准确候选的完整 Windows、安装／升级与发行见 [本次记录](../rel002-release-and-issue-workflow/release-v0.2.4-rc.3-20261214.md#rc-发行结果)。下文原始开发验收及失败保持原范围。

用户在[加宽预览](evidence/table-dialog-wide-20261213/daylight-1440.png)后要求高度也加大，并固定长宽。本次表格弹窗外框使用 `min(92vw,1100px)` × `min(86dvh,720px)`，宽窗为 1100×720px，小窗保留边距。表格区域填满剩余高度，工具栏与行数栏位于上下两端，滚动在表格视口内完成。文档预览继续按内容取高，默认弹窗路由保持。

仅调整 `src/components/RichTable.tsx` 中表格弹窗及其内部纵向布局；表格视口按固定布局分配空间，缩放不再向该视口写入内容测得的外框尺寸。更新 `RichTable.fit.test.ts` 现有尺寸预期。定向命令 `pnpm exec vitest run src/components/RichTable.fit.test.ts src/components/RichTable.test.ts src/components/FilePreviewPanel.dom.test.ts --maxWorkers=1`，3 文件 28 项通过。

Browser plugin not available，使用自有 Playwright Chrome 与 `launchVerificationServer`／`mountPreview` 假数据页面；显式保留经典滚动条。未访问个人会话、文件或账号。文件响应由脚本控制放行，分别核对加载前后；聊天 CSV／TSV 为三行五列，资料库 CSV 为 120 行并启用原有虚拟滚动。

| 环境 | 弹窗实际尺寸 | 外框采样 | 同一环境内宽高变化 |
| --- | --- | --- | --- |
| 1440×960 Daylight | 1100×720px | 31 | 0px |
| 1440×960 Midnight | 1100×720px | 31 | 0px |
| 430×960 Daylight | 395.59×720px | 31 | 0px |
| 1280×600 Midnight | 1100×516px | 31 | 0px |

四组共十二次文件预览、四次正文表格放大，124 次外框采样通过：加载、数据就绪、筛选一行、空结果、清空搜索、125%／100% 缩放、关闭／开启换行、就绪及长表滚动，外框宽高不变并保持原位置。120 行表格内部可滚动，外层正文容器无溢出滚动；弹窗未超出窗口。原侧栏、聊天宽度、草稿、Escape／关闭按钮与入口焦点返回保持；页面身份、非空正文、无 Vite 错误覆盖、无 console warning／error 和 pageerror 均通过。

材料：[ui-results.json](evidence/table-dialog-fixed-20261213/ui-results.json)、[check-ui.mjs.txt](evidence/table-dialog-fixed-20261213/check-ui.mjs.txt)、[preview.tsx.txt](evidence/table-dialog-fixed-20261213/preview.tsx.txt)；图像：[宽窗短表](evidence/table-dialog-fixed-20261213/daylight-1440.png)、[宽窗长表](evidence/table-dialog-fixed-20261213/daylight-1440-long.png)、[深色](evidence/table-dialog-fixed-20261213/midnight-1440.png)、[窄窗](evidence/table-dialog-fixed-20261213/daylight-430.png)、[低窗口](evidence/table-dialog-fixed-20261213/midnight-1280.png)。

首轮脚本将表格宽度与卡片外框比较，未扣除经典滚动条占位；修正为视口 `clientWidth` 后复验通过。[原脚本失败报告](evidence/table-dialog-fixed-20261213/ui-width-check-failure.json)保留，不计作产品通过或失败。

按项目要求运行 `pnpm release:handoff`：[最新标准源码复验](evidence/table-dialog-fixed-20261213/handoff-code-stable/receipt.json)记录两个源码文件的哈希、类型、构建、全部必跑检查及实际结果；[最新文档复验](evidence/table-dialog-fixed-20261213/handoff-docs-stable/receipt.json)记录交互约定、需求状态与本次隔离证据。先前回执保留其历史范围，仅以与当前文件哈希匹配的最新回执作为本项交接。

首次[源码交接](evidence/table-dialog-fixed-20261213/handoff-code/receipt.json)被并行例行任务改动的两项全局守卫阻断：`server/routines.ts` 当时 1561 行，超过既有限制 1553 行；`server/routine-requests.ts` 引用的 `server.appActions.botGrant` 当时缺少英文词条。首次[文档交接](evidence/table-dialog-fixed-20261213/handoff-docs/receipt.json)仅余文件长度失败。[定向复核](evidence/table-dialog-fixed-20261213/guard-recheck.json)保留失败；并行改动恢复限制后，[两项守卫共三例复核通过](evidence/table-dialog-fixed-20261213/guard-restored.json)。本项未修改这些服务端或语言文件。

期间曾尝试先运行关联回归，发现自动生成的必跑命令参数顺序变化会造成重复运行，已[中止该尝试](evidence/table-dialog-fixed-20261213/handoff-code-recheck/cancelled.json)，未将其原始 `running` 回执计为通过。最终恢复未修改的标准检查顺序与全部守卫；原失败、取消记录均保留。

恢复标准顺序后的[前一轮源码复验](evidence/table-dialog-fixed-20261213/handoff-code-final/receipt.json)在关联回归中得到 288 文件、3831 项通过、4 项失败，失败全部位于 `agents-bridge-wire.test.ts` 与 `agents-catalog-wire.test.ts` 的服务端工具目录协议快照；本项未修改这些文件。并行改动恢复后，[四项失败用例的当前定向复核](evidence/table-dialog-fixed-20261213/wire-recheck.json)已通过，未匹配过滤条件的其余用例未计入通过。完整标准复验仍独立执行，不拼接两次结果充当通过回执。

本次仅本地开发，准确候选完整 Windows、真实安装及发行另验，未发版。
