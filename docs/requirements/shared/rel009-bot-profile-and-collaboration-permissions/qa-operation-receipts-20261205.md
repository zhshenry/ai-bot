# 操作回执卡片验收 · 2026-12-05

## 详情展开与收起动效

2026-12-21 · 本地 dev 专项验证，未安装或发布。三类回执组件及关联逻辑共 6 个测试文件、86 项通过，覆盖创建、合并回执独立开合、撤销和收起途中重新展开。

隔离服务与 Chrome 使用改名、长角色设定、技能、共享记忆、Webhook 五种回执，分别检查中文浅色、英文深色窄窗、应用和系统减少动态效果，共 20 组通过。正常模式下高度、透明度和箭头均过渡 200 毫秒，收起时立即禁止详情交互，结束后高度归零并移除内容。减少动态效果时无过渡。Esc 返回触发按钮，详情和撤销按钮横向位置稳定。

## 初次验收

归属 [REL009](proposal.md#操作回执卡片样式提案2026-12-05)，依据[已确认方案](design/operation-receipts-20261205.md)。与 [REL016 摘要分割线](../rel016-context-compaction-fidelity/qa-context-summary-divider-20261205.md)共同验收。

本地 `dev`，基线 `f96de2fd2`，`0.2.3-rc.1` 的共享工作区后续修改。未提交、推送、替换已安装应用或发布；并行修改保留。

## 范围与兼容

创建 Bot 和自动生效的资料变更改用 `OperationReceiptCard`，继续使用原卡片与原 undo 接口。模型、技能、共享记忆、混合团队操作及其他审批／回执沿用原实现，没有修改服务端权限、存储协议或撤销原子性。

| 场景 | 原行为 | 当前行为与保留项 |
| --- | --- | --- |
| 创建 Bot | 长句加撤销／详情 | 结果、头像／名称／职务置顶，执行者和原操作按钮在底部；多 Bot 创建仍只有原操作的一次撤销 |
| 同目标连续资料修改 | 每条长句独立展示 | 相同执行者、目标 ID、线程和已确认请求范围时共享外壳，原操作分别展开和撤销 |
| 缺少来源或边界改变 | 独立记录 | 轮次／请求标识优先，否则沿完整消息父链确认用户请求；缺失父节点、跨作用域、普通回复、待处理卡、不同目标和未读／窗口边界时分开 |
| 详情 | 等宽原说明 | 在原卡内展示已有旧值和新值、轻量变化标记；原说明留在技术信息披露区。原值缺失明确标记，不从实时资料补造旧快照 |
| 撤销 | 原 requestId 提交 | 保留原 threadId／requestId；禁用重复提交，成功保留已撤销历史和剩余数量；后续改动拒绝仍在原条目解释 |
| 群聊与其他卡片 | 原问题／审批／回执 | 群聊使用相同单条回执外观，不跨收发身份合并；混合团队操作保留原来的创建／更新区分 |

变更位于 `src/components/OperationReceiptCard.tsx`、`src/lib/operation-receipts.ts` 及 `ApprovalCard`／`OptionsCardRow`／`ChatView` 接入点。没有新增依赖或原生打包资产，正常 Vite 导入进入既有 UI 构建。现有 CI 的 `src/` renderer 集合自动包含新增测试；文档与 UI 路径分别选取 `docs`／`web` 范围，不需改流水线。

## 专项检查

共同最终回归：**18 文件、148 项通过，0 失败、0 跳过**。原始报告见 [final-regression.log](evidence/operation-receipts-20261205/final-regression.log)。包含合并／来源、撤销／详情、摘要、原审批、OptionsCardRow、聊天行稳定／未读／跟随和 GroupView 兼容。

前端 `tsc -b`、变更范围 `oxlint --deny-warnings`、语言检查和生产前端构建通过。中英文共 12,250 个源键，中文 100%；[构建输出](evidence/operation-receipts-20261205/build.log)保留工具对既有 CSS highlight 的警告。

辅助全局文件大小检查当次有 1 项范围外失败：并行 `server/drivers/codex.ts` 为 1,593 行、上限 1,585。未更改驱动或放宽门禁；本次 `ChatView.tsx` 未超过其 1,201 行上限。不把该全局门禁计为通过。

## 真实隔离界面

使用现有 `launchRestartableServer`、真实 Pi SDK 与本地脚本模型，通过实际 `create_bot` 产生创建卡，再用该运行的有效 Bot 能力在同一线程提交名称与 SOUL 变更。卡片、前后值、撤销依据和 HTTP 成功／拒绝均来自真实隔离服务；未访问个人数据或真实模型账号。

内置浏览器被 MXC 启动环境阻断，改用已安装 Playwright 1.62.1 与 Chrome `156.0.8078.80`、全新浏览上下文。1440 × 1080、520 × 950，浅色中文与深色英文。临时工具位于 `.aibot-scratch/verify-tools/receipts-summary/`，独立数据位于本任务 scratch 证据区；早期中间截图保留在 scratch／archive，正式证据只引用最终核对状态。

| 真实检查 | 观察结果 |
| --- | --- |
| 单条创建与两条资料合并 | 两张外壳；合并卡只有一份目标、执行者，两条原操作分别有按钮 |
| 实测几何 | 两卡宽度均 560px、圆角 26px、内边距 16px；收起高度分别 175／299px |
| 详情与长正文 | 名称变化只标识原片段；完整 SOUL 前后值都可读。阅读区约 319px、内容约 806px，可滚动，不裁掉数据 |
| 真实撤销 | 先撤销名称得到 changed-since 拒绝；撤销后续 SOUL 成功，名称仍保持新名，标题更新为剩余 1 项且显示部分撤销。未放宽后端的后续修改保护 |
| 键盘与草稿 | Enter 展开、Escape 返回入口；真实 textarea 草稿不丢失，披露不提交业务写入 |
| 深色／英文 | 主题表面、辅助色、成功和焦点语义沿用产品；控件与标签正常切换 |
| 520px | 卡片宽 488px、左右在视口内；等待原侧栏动画结束后，实际命中卡片及按钮，无遮挡、无水平溢出 |
| 页面／控制台 | URL 与标题属于独立 App；无框架错误遮罩或应用控制台错误；预期 409 资源日志单独排除 |

视觉比较通过，具体五项核对与已接受差异见 [design-qa.md](evidence/operation-receipts-20261205/design-qa.md)。

证据：[浏览器结果](evidence/operation-receipts-20261205/browser-results.json)、[窄窗与原摘要不变](evidence/operation-receipts-20261205/narrow-results.json)、[单条创建](evidence/operation-receipts-20261205/creation-card.png)、[收起](evidence/operation-receipts-20261205/receipts-collapsed.png)、[详情](evidence/operation-receipts-20261205/receipt-details.png)、[部分撤销](evidence/operation-receipts-20261205/receipt-partly-undone.png)、[深色英文](evidence/operation-receipts-20261205/receipts-dark-en.png)、[窄窗](evidence/operation-receipts-20261205/receipts-narrow-settled.png)。

## 未覆盖范围

未执行冻结候选完整 Windows、NSIS 安装或已安装应用验收，未发布。局部前端变更不作为真实模型质量、其他外部应用或全仓门禁通过证据。
