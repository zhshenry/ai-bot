# 回复风格菜单说明单行 · 2026-12-15

用户要求与权限菜单一致：每项说明只显示一行，过长省略，悬停可读完整内容。本次只给现有 `ReplyStyleMenu` 的说明增加 `truncate` 与完整 `title`，不改说明原文、选项或保存流程；原菜单为已有未提交实现，基线保留于 `.aibot-scratch/verify-evidence/reply-style-one-line-20261215/baseline-ReplyStyleMenu.tsx`。

`pnpm exec vitest run src/components/bot-panel/SettingsPage.menus.dom.test.ts src/components/ApprovalModeSelector.dom.test.ts`：两项通过。范围 `oxlint --deny-warnings` 通过。没有新增仅检查 CSS 类名的测试。

使用本聊天已启动的临时数据与回环模型预览，通过项目隔离 Chrome 驱动实测。807×726 与 420×760、DPR 1 下，两项说明均为 16px 高，`line-height:16px`、`white-space:nowrap`、`text-overflow:ellipsis`，完整说明保存在 title。420px 窗口无横向溢出；Escape 关闭菜单并将焦点返回回复风格行，当前默认选中态保留。已查看[实际截图](evidence/reply-style-one-line-20261215/narrow.png)，[桌面截图](evidence/reply-style-one-line-20261215/desktop.png)及[测量记录](evidence/reply-style-one-line-20261215/ui-result.json)一同保留。

范围实现及证据见[源码交接](../../../../.aibot-scratch/verify-evidence/reply-style-one-line-20261215-checked/receipt.json)，共享正文、任务及总表见[文档交接](../../../../.aibot-scratch/verify-evidence/reply-style-one-line-20261215-docs/receipt.json)。回执状态与最终指纹共同决定就绪，不以截图代替检查。代码交接采用 schema 3，未修改的自动发现消费者留到准确候选完整 Windows 八片重新认证；本次未安装、推送或发布。
