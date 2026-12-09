# REL003 · 既有桌面验收入口对齐

2026-12-09，补查正式实现的既有验收入口。主实现与边界见 [implementation-20261209.md](implementation-20261209.md)。

`scripts/verify-island-feedback.mjs` 原来重开弹窗后直接寻找历史描述，并等待旧的诊断标题；新界面将历史放进“反馈记录”，JSON 放进“反馈详情”。现已同步为：打开历史页签、选择原记录、核对中文确认标题、断言详情默认折叠、通过 summary 展开并读取原 UUID。其余灵动岛场景、夹具、超时和无发送边界保持。

已在新的私有 profile、真实 React／preload／IPC／磁盘和 loopback 接收端上验证 7 项：页面加载；预览仅保存一个编号；描述原文与默认折叠；历史页签重开；展开详情读取原编号；零反馈提交；零渲染错误。实际记录：[native-ui.json](evidence/legacy-feedback-verification-20261209/native-ui.json)，截图：[历史重开确认页](evidence/legacy-feedback-verification-20261209/history-confirm-zh.png)。本次只执行反馈片段，没有重跑完整灵动岛验收旅程。

冷启动 Vite 首次加载超时，以及最初使用按钮选择器寻找 summary 的失败，均保留为 `native-ui-attempt-*` 原件。前者在明确完成开发模块编译后核对，后者改为真实 summary 操作；没有放宽超时或断言。最终 7 项通过不替代原失败记录。

追加文件范围与命令见[补充交接输入](evidence/legacy-verification-handoff-20261209/input.json)，结果以[补充交接回执](evidence/legacy-verification-handoff-20261209/receipt.json)为准。主实现的交接回执独立保留；两份记录分别说明其声明范围，不把专项通过当作整体交接通过。本轮未修改用户数据、发送真实反馈或 WeLink、部署或发布。

## 休眠中断后的复核

首次补充交接的 25 个关联文件为 980 项通过、2 项失败；失败均在未修改的 `server/context-budget.e2e.test.ts`，分别为 ordinary 场景超时和 max-skills 临时输出目录缺失。该轮的墙钟耗时为 26,726 秒，不能作为正常运行耗时。

[系统电源记录](evidence/handoff-diagnostics-20261209/power-events.json)确认 12 月 9 日北京时间 02:14:32–09:28:11、09:28:18–09:30:56 有休眠。恢复后以原断言和超时定向复核，该文件 3 项均通过：[原始 JSON](evidence/handoff-diagnostics-20261209/context-budget-recheck.json)。首次失败与日志原件保留，不改写为通过。

恢复后的完整补充交接另存[新输入](evidence/legacy-verification-handoff-20261209-recovered/input.json)和[新回执](evidence/legacy-verification-handoff-20261209-recovered/receipt.json)。检查期间使用临时系统运行请求阻止自动休眠，完成后释放；没有更改永久电源策略。新回执的实际状态决定补充交接是否通过。
