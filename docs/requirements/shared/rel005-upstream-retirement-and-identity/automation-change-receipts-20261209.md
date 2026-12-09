# REL005 · 定时任务修改回执卡 · 2026-12-09

用户指出“更改了自动化”的回执仍是旧紧凑行，并确认修改。本轮将这一路定时任务已生效回执改成与创建卡和 REL009 操作回执相同的 ELEVATED_CARD 表面、最大 560px、26px 圆角与 16px 内边距。结果在顶部，原说明在正文，执行者与撤销／详情在底部，卡片高度随内容变化。

仅修改 routineRequest 已自动生效的展示分支，同一分支的暂停、恢复、删除和立即运行采用相同布局。创建卡保持上一轮成果，Webhook 修改、技能、模型、团队及待审批的处理保持原样。沿用已有中英文结果词条，不改调度、审批、API、请求 ID、撤销范围、保存内容、依赖或打包配置。前一轮共享夹具串线及其失败交接另行保留，不在本项中修复。

## 任务与完成条件

- [x] 保存改前组件／测试并运行基线；核对原回执的摘要、撤销和详情来源。
- [x] 统一结果、正文、执行者、底部操作与已撤销状态；仅对定时任务分支更改外观。
- [x] 验证原详情、Escape 焦点、撤销请求身份、等待防重复、局部失败和真实服务撤销。
- [x] 检查 1280×900、390×844、中英文与深浅主题的实际渲染，无横向溢出。
- [x] 运行 93 项关联回归、类型与定向 Lint，归档源码／基线与界面原件。
- [x] 执行构建及新的 checked handoff；9 项实际检查全部通过，但需求总表在运行中漂移使最终回执未通过，见[交接补记](automation-change-receipts-handoff-status-20261209.md)。
- [ ] 取得准确整合候选的就绪交接；不把本地专项通过替代最终文件一致性核对。

| 旧行为／预期 | 当前目标 | 兼容与检查 |
| --- | --- | --- |
| “更改了自动化”紧凑行及链接 | 与创建回执同一表面，结果置顶，操作置底 | 原摘要和每次原请求独立撤销继续保留 |
| 详情展开保存的原文 | 在卡内展开相同内容，Escape 收起并回焦点 | 不从实时任务信息重造旧记录 |
| 撤销期间禁用、服务拒绝后提示 | 原请求 ID 不变，失败只在原卡显示 | 不重发任务，不增加权限，不把已更新／已排队当成执行成功 |

## 实际验收

- 改前组件相关 55 项基线通过。改后 7 个文件、93 项相关回归通过，覆盖创建卡、原操作回执、技能／团队／记忆等兼容路径。新增 DOM 用例验证原请求 ID、撤销等待防重复、原文详情、中文已撤销状态及 Escape 回焦点；[原始回归](evidence/automation-change-receipts-20261209/regression.json)。
- `pnpm typecheck` 与本项 3 个源码／测试文件的 Oxlint 通过。没有新增语言词条，既有中文和英文结果标签由组件与实图检查；构建和自动必测以独立交接日志为准。
- 真实 `launchVerificationServer` 的临时数据中，通过 `create_trigger` 创建每日 10:00 的任务，再由 `manage_trigger` 改为 10:30，真实 App 渲染并读回隔离服务状态。卡片撤销后恢复 10:00，详情仍逐字等于该次已保存的变更内容。所有调用绑定明确的 fixture URL，没有访问个人任务或外部账号。
- 桌面 1280×900 的卡片为 560px、26px 圆角、16px 内边距；390×844 的卡片宽 358px，横向溢出 0。中文浅色、英文深色及窄窗实图已检查；[桌面卡片](evidence/automation-change-receipts-20261209/change-receipt-closeup-zh.png)、[窄窗](evidence/automation-change-receipts-20261209/change-receipt-narrow-zh.png)、[英文深色](evidence/automation-change-receipts-20261209/change-receipt-en-dark.png)。
- 详情在卡内展开，Escape 收起并回到原按钮。受控 409 响应验证仅一处卡内错误，不代表服务端冲突规则验收；随后取消拦截，原按钮真实撤销成功。[详情](evidence/automation-change-receipts-20261209/change-receipt-details.png)、[局部错误](evidence/automation-change-receipts-20261209/change-receipt-inline-error.png)、[撤销后](evidence/automation-change-receipts-20261209/change-receipt-undone.png)。
- UI 无应用运行错误；控制台保留预览 favicon 的 404 和明确注入的 undo 409，来源逐条记录。首次取景在缩窗后点击不可见的侧栏元素超时，修正验证导航／居中步骤，并确认卡片命中后截图；没有改产品逻辑或放宽超时，初次观察原件仍保留在 evidence 的 attempt-1。Browser 插件未提供，沿用本机已有的 Playwright 库及隔离 Chrome profile，没有增加项目依赖。
- 修改的断言与新增 DOM 测试由现有 Vitest／CI 入口自动收集。只改前端展示，不改接口、调度、权限、依赖或打包清单；自动关联契约选择由 checked handoff 实际发现。[实窗核对与来源](evidence/automation-change-receipts-20261209/ui-checks.json)、[范围与原件哈希](evidence/automation-change-receipts-20261209/manifest.json)。

本地实现、专项隔离验收及构建完成。checked handoff 的 9 项实际检查均通过，关联批次 226 个文件、2950 项通过；最终因共享需求总表在运行期间变化而未通过，卡片源码、测试及原件哈希未变，详见[交接补记](automation-change-receipts-handoff-status-20261209.md)。准确整合交接、完整 Windows 候选及安装另验，未更新个人安装版或发布。前一轮创建卡交接失败原件继续保留，本项不将旧失败改写为通过。
