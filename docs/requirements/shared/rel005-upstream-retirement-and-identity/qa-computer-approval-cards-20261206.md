# 本机授权与工具审批卡片 · 本地验收

2026-12-07 发行复核：本轮改动已随 [v0.2.3-rc.3](../rel002-release-and-issue-workflow/release-v0.2.3-rc.3-20261206.md#最终发行结果) 在 main 发布。准确候选完整 Windows 门禁、草稿与公开原件下载、真实 NSIS，以及 RC2／v0.2.2 内置 updater 自动重启与原便利贴 ID 保留通过。 本机授权与工具审批卡已实施；保留独立决定、原卡错误和原审批来源，开发阶段记录按其日期保留。

[REL005](proposal.md#本机授权与工具审批卡片) · [确认的设计与高保真](design/computer-approval-cards-20261205.md) · [任务](tasks.md#本机授权与工具审批卡片设计)

2026-12-06，用户确认 12-05 方案，授权在当前版本基础上实施。本轮只交付本地源码与专项隔离验收，不更新已安装应用、提交发行版本或发布。

## 实现范围

- 本机一次授权与普通工具审批改用最大 560px、26px 圆角、16px 内边距的内容自适应卡片。等待状态在聊天中保留原审批按钮，输入框不再重复展示这类审批面板；其他业务审批沿用原位置与动作。
- 本机卡片始终显示完整实际范围，明确包含文件和应用、查看屏幕、点击及输入。任务用途只从已确认的用户请求链读取；命名应用／站点的原说明继续显示，不推测“只读”。
- 已处理的本机工具审批按明确的本机范围、请求／轮次、可见上下文、日期和未读／窗口边界聚合。普通回复、待处理事项、不同电脑授权及来源不明的记录分别展示；相同工具的两次请求分别计数，同一审批 ID 重放不重复计数。
- 聚合卡头由该次电脑授权的真实决定确定，工具决定独立列出；有拒绝或失效时收起入口也能看见数量。两层详情读取原工具和参数，长内容换行且限高滚动，不新增权限撤销或批量允许。
- 继续调用原 decideRequest，保留原 threadId、requestId、设置刷新和服务端审批守卫。提交有即时锁和原卡失败反馈；不可处理的旧请求显示失效，系统取消不显示为用户拒绝。普通工具的既有 Bot 按钮配色、可记住选项及收件箱原请求身份保持。

## 行为与验证契约

| 场景 | 原预期 | 本轮预期与兼容范围 | 覆盖 |
| --- | --- | --- | --- |
| 普通工具等待 | 聊天紧凑行，输入框面板操作 | 聊天卡片直接审阅与决定，输入框不重复；特殊业务审批不迁移 | ApprovalCard、Composer.simple、ToolApprovalCard.dom |
| 已处理工具 | 紧凑行直接展开原始参数 | 收起卡片不显示 JSON，逐条决定与原参数在详情中可读 | ToolApprovalCard.dom、隔离页面 |
| 本机范围 | 名称混在长说明里 | 申请人、范围和本次用途分层；范围不可缩成只读，不能始终允许 | ToolApprovalCard.dom |
| 多条记录 | 每条平铺 | 只在可靠来源和本机范围内聚合，保留重复动作及每次原 ID | tool-approvals.test |
| 故障、过期与停止 | 原服务端结果继续生效 | 不提前报已允许；失败可处理，不可用申请失效，取消不冒充拒绝 | tool-approvals.test、ToolApprovalCard.dom、隔离故障替身 |
| 资料回执／收件箱 | 原撤销及原事项处理 | 资料卡不被工具分组吞入；收件箱仍处理原事项 | 回执与 inbox 专项回归 |

既有 src/ 路径继续由 CI 选择 renderer 检查与 UI smoke，本轮未调整流水线。新模块通过既有 Vite 依赖图进入前端构建，不新增依赖、原生资产或打包例外。没有修改后端审批权限契约。

## 实测结果

### 连接应用完成后的接续复验

2026-12-06，按用户要求等待[连接应用](codex://threads/01a22f57-4fa3-7153-9780-3225f6801f23)最后一轮 completed、聊天 idle 后，再检查该聊天完成后的共同代码。原授权卡三种状态、原审批动作和卡内报错去重均已实现并完整保留，未发现需要重复实现的缺口；没有覆盖连接应用的改动。

19 文件 298 项相关回归通过，覆盖授权卡、收件箱、输入框、既有资料回执、原错误回退，以及 NativeCli 设置、应用列表与 Pi；前后端类型、前端生产构建和中英文源哈希校验通过。隔离页面再次验证 503 错误只在原卡出现一次、原请求允许／拒绝重试可用、顶部没有重复条及 520px 窄窗无溢出，无未捕获异常。证据见[回归](evidence/approval-after-connections-20261206/regression.log)、[构建](evidence/approval-after-connections-20261206/build.log)、[语言](evidence/approval-after-connections-20261206/locale.log)、[页面结果](evidence/approval-after-connections-20261206/browser-results.json)及[视觉复验](evidence/approval-after-connections-20261206/design-qa.md)。实际截图见[桌面](evidence/approval-after-connections-20261206/inline-error.png)和[窄窗](evidence/approval-after-connections-20261206/inline-error-narrow.png)。

本地实现与接续复验完成；未更新安装版、提交或发版。下方首轮记录及后续错误去重保留各自原验证范围。

### 后续调整：错误只显示在卡内

2026-12-06，用户要求移除顶部重复长条。工具／本机授权卡接管自己的提交错误，包含请求失败、保存失败及仍在确认的反馈；卡内显示理由并解除提交锁，顶部不再重复报错。其他没有卡内展示入口的调用继续使用原全局错误提示，不清空无关错误。审批接口、原请求身份和权限范围不变，CI 与打包范围不增加。

4 文件 71 项相关回归、前端类型检查、变更文件 Lint 与文件大小门禁通过。真实隔离页面注入 503 后，全页错误文案只出现一次且位于原卡；仍可继续处理同一请求，桌面及窄窗显示通过，无未捕获异常。见[后续回归](evidence/computer-approval-inline-error-20261206/regression.log)、[界面结果](evidence/computer-approval-inline-error-20261206/browser-results.json)、[最新截图](evidence/computer-approval-inline-error-20261206/inline-error.png)与[视觉验收](evidence/computer-approval-inline-error-20261206/design-qa.md)。仅本地修改，未更新安装版或发布。

### 首轮卡片实现

以下保留首轮实现的原始验证范围和截图；其中顶部重复错误条已由上面的后续调整替代。

- 15 个测试文件、189 项专项回归全部通过，包括分组、原审批身份、拒绝与提交失败、不可用／停止、收件箱及既有资料回执。另有文件大小门禁 1 项通过。见[回归输出](evidence/computer-approval-cards-20261206/regression.log)与[大小检查](evidence/computer-approval-cards-20261206/file-size.log)。
- `pnpm build` 完成前后端类型检查和前端生产构建；变更源码与新增测试的 `oxlint --deny-warnings`、中英文目录及源哈希检查通过。Vite 的既有大块提示不计为构建失败。见[构建](evidence/computer-approval-cards-20261206/build.log)与[静态检查](evidence/computer-approval-cards-20261206/lint.log)。
- 真实隔离 React 页面检查待授权、已允许收起、三条详情、Enter／Space、分层 Escape、焦点归还、草稿、窄窗、主题和语言。收起卡实测 560×193px，圆角 26px、内边距 16px；520px 窄窗卡宽 488px，页面与控件无横向溢出。见[界面结果](evidence/computer-approval-cards-20261206/browser-results.json)及[视觉验收](evidence/computer-approval-cards-20261206/design-qa.md)。
- Pi 通过真实审批链路产生两个请求；页面连续点击允许只发送一次原 ID，再对第二请求拒绝。服务端回读分别为 allow／deny，MCP 替身只收到第一次 list_windows，没有收到已拒绝的 get_window_state。见[Pi 事件](evidence/computer-approval-cards-20261206/pi-approval-evidence.jsonl)及[替身调用](evidence/computer-approval-cards-20261206/mcp-calls.jsonl)。
- 故障替身返回 HTTP 503 后，原卡仍为待处理，内联提示且解除提交锁；没有提前出现已允许。页面无未捕获异常，控制台唯一预期错误为该次明确注入的 503。

截图：[待授权](evidence/computer-approval-cards-20261206/pending.png) · [收起](evidence/computer-approval-cards-20261206/allowed.png) · [展开](evidence/computer-approval-cards-20261206/expanded.png) · [窄窗](evidence/computer-approval-cards-20261206/narrow.png) · [深色英文](evidence/computer-approval-cards-20261206/dark-en.png) · [提交失败](evidence/computer-approval-cards-20261206/submission-error.png) · [原请求决定](evidence/computer-approval-cards-20261206/real-decisions.png)。

本地实现与本轮专项隔离验收已完成。没有以源码通过代表安装版已更新。

## 隔离与证据边界

使用项目 launchRestartableServer 与 mountPreview，独立临时数据目录及专用 Vite 页面；不连接用户应用、用户账号或实际屏幕工具。CUA 初始化报 CreateProcessSecurityEnvironment 0x800705AA，按项目既有隔离流程使用 Playwright／Chrome。

电脑授权的视觉状态使用保存的夹具记录，提交故障使用明确的 HTTP 503 替身。允许／拒绝链路使用真实 Pi SDK、真实 respond 接口与纯内存 MCP 服务；工具只返回固定测试文字，不读取窗口或操作 OS。模拟来源与实际 Pi 事件分别保留，不能把夹具文本当成真实 Codex 核对结果。

完整候选 Windows 门禁、安装版验收及发布不在本次专项结论内。
