# 跨界面与服务需求

[v0.4.0-rc.7](rel002-release-and-issue-workflow/release-v0.4.0-rc.7-20261230.md#rc-发行结果) 已发布 Windows 预发布版。本轮更新浏览器、电脑面板、应用连接、Codex 会话和聊天审批。生产连接器目录独立发布。

2026-12-30 · [REL019 审批原卡与自动摘要](rel019-tool-approval-and-file-protection/qa.md#聊天里的自动审批摘要)和 [REL006 续聊目标与未发送原因](rel006-native-cli-and-desktop-connections/qa.md#续聊审批与归档回执)已完成本地隔离验证，未发布。

[v0.4.0-rc.6](rel002-release-and-issue-workflow/release-v0.4.0-rc.6-20261229.md#rc-发行结果) 已发布 Windows 预发布版。本次更新包括 Codex 连接管理、浏览器控制、例行任务授权和智能 UI。已通过公开安装与三条升级验收。

REL019 · [Windows 内置浏览器双引擎适配](rel019-tool-approval-and-file-protection/proposal.md#内置浏览器双引擎适配)已随 RC6 发布。聊天操作卡片、临时连接、切换恢复和账号确认已接入，保留原默认值。

[v0.4.0-rc.5](rel002-release-and-issue-workflow/release-v0.4.0-rc.5-20261228.md#rc-发行结果) 已发布 Windows 预发布版，改进 Codex 运行概览、主子会话展示和连接器独立适配。公开安装及三条升级路径通过。

[v0.4.0-rc.4](rel002-release-and-issue-workflow/release-v0.4.0-rc.4-20261228.md#rc-发行结果) 已发布 Windows 预发布版，涵盖员工助手任务卡、办公和邮件授权提示、消息渠道与托管服务操作确认。完成公开安装和三条升级验收。

REL022 · [15 个应用逐项复核](rel022-connector-capabilities-and-automation-reliability/evidence/application-host-rc4.md)完成宿主权限、任务卡和连接状态适配及隔离验证。厂商实号与生产环境单独验收。

[v0.4.0-rc.3](rel002-release-and-issue-workflow/release-v0.4.0-rc.3-20261228.md#rc-发行结果) 已发布 Windows 预发布版，涵盖18 个编程助手连接来源、任务状态与 Codex 桌面会话读取。完成公开安装和三条升级验收。

REL025 · [应用运行概览卡片](rel025-native-agent-connection-parity/tasks.md#应用运行概览卡片)已完成本地隔离验证，按应用分卡、按项目折叠，已随 RC6 发布。

REL025 · [Codex 运行总览与独立升级验证](rel025-native-agent-connection-parity/evidence/codex-rc5.md)覆盖桌面与 CLI。安装版已通过发行验收，独立窗口仍需按实际服务核实。

REL025 · [18 个编程助手来源复核](rel025-native-agent-connection-parity/evidence/agent-host-rc3.md)完成宿主能力适配和隔离验证。厂商实机账号联调单独验收。

[v0.4.0-rc.2](rel002-release-and-issue-workflow/release-v0.4.0-rc.2-20261228.md#rc-发行结果) 已发布 Windows 预发布版，通过公开安装和三条升级验收。包含 Codex 详情去重、存量应用兼容、更新检查和 BETA 设置。

REL006 · [Codex 连接详情刷新](rel006-native-cli-and-desktop-connections/qa.md#codex-连接详情刷新)已完成隔离回归。

REL028 · [RC2 公网多版本分发与网页版增强](rel028-app-capability-composition/evidence/rc2-distribution.md)已本地实现，公开发布和安装包升级单独验收。

[v0.4.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) 已发布 Windows 预发布版，通过[完整回归](https://github.com/zhshenry/ai-bot/actions/runs/52040900992)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52047826701)和两条升级验收。企业部署、连接器分发与厂商账号联调单独验收。

[需求总表与写法](../README.md) · [文档入口](../../README.md)

| 编号 | 需求正文 |
| --- | --- |
| REL002 | [Windows 发版与 Issue 自动开发交接](rel002-release-and-issue-workflow/proposal.md) |
| REL003 | [私有反馈与 WeLink 人工转交](rel003-private-feedback-and-welink-handoff/proposal.md) |
| REL004 | [需求、原型与开发文档归档规范](rel004-requirements-and-documentation/proposal.md) |
| REL005 | [上游残留退役与 AI Bot 身份统一](rel005-upstream-retirement-and-identity/proposal.md)；[本机授权与工具审批卡片](rel005-upstream-retirement-and-identity/qa-computer-approval-cards-20261206.md)已完成本地实现与专项隔离验收，未发布 |
| REL006 | [CLI 与桌面端内置引擎独立连接](rel006-native-cli-and-desktop-connections/proposal.md)；已有来源隔离与 Grok Build 兼容已发布；[Codex 会话管理](rel006-native-cli-and-desktop-connections/conversation-management-20261205.md)与 [DSH 检测修复](rel006-native-cli-and-desktop-connections/qa.md#2026-12-05-dsh-desktop-检测与启动兼容)的源码、定向和打包隔离验收通过，新增能力未发布 |
| REL007 | [国内应用目录与 IM 消息渠道接入](rel007-domestic-app-catalog-and-im-channels/proposal.md) |
| REL011 | [Dr Eggbot Bot 设计师模板](rel011-dr-eggbot-template/proposal.md) |
| REL014 | [主聊天中的 Bot 往来与双方对话](rel014-bot-exchange-timeline/proposal.md) |
| REL015 | [系统提示词与工具上下文开销优化](rel015-prompt-and-tool-context-budget/proposal.md) |
| REL016 | [对话压缩的信息保留与成本观测](rel016-context-compaction-fidelity/proposal.md) |
| REL017 | [模型图片理解能力与输入约束](rel017-model-image-input/proposal.md) |
| REL018 | [Bot 记忆统一与会话笔记退役](rel018-bot-memory-simplification/proposal.md) |
| REL019 | [工具审批与文件保护](rel019-tool-approval-and-file-protection/proposal.md)，专项通过；按用户要求保留 CLI 原系统执行，已撤除新增进程隔离；未发布 |
| REL021 | [逐模型上下文预算](rel021-model-context-budget/proposal.md)，会话统一跟随模型、自动 128K。预算专项、实窗、构建和服务包已验收。[聊天进度、工具开关与最终答复](rel021-model-context-budget/proposal.md#聊天进度与最终答复)与[单聊上翻历史消息](rel021-model-context-budget/proposal.md#单聊上翻历史消息)已在本地实现并通过隔离验证，未发布。 |
| REL023 | [CodeHub 应用连接与合并请求检视](rel023-codehub-app-connection/proposal.md) |
| REL025 | [本机 AI 应用连接能力对标与调度体验升级](rel025-native-agent-connection-parity/proposal.md) 11 组均已有本地实现和隔离验证，18 个本机连接器包已在暂存目录验证。[RC1 后存量兼容复核](rel025-native-agent-connection-parity/evidence/compatibility-review.md)已做本地隔离验证，待后续候选和厂商实机验收。 [隔离验收](rel025-native-agent-connection-parity/evidence/rc04.md) · [v0.4.0-rc.1 已发布](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) |
| REL028 | [应用通用能力组合与动态化架构升级](rel028-app-capability-composition/proposal.md)（P1 已交接，[P2 终审](rel028-app-capability-composition/evidence/p2-implementation-verification-20261226.md)已通过；含[技术规格](rel028-app-capability-composition/spec.md)、[实施清单](rel028-app-capability-composition/tasks.md)、[P1 验收记录](rel028-app-capability-composition/evidence/p1-implementation-verification-20261225.md)、[P0-B 证据](rel028-app-capability-composition/evidence/p0b-migration-spike-20261225.md)、[P0-A 证据](rel028-app-capability-composition/evidence/p0a-browser-spike-20261225.md)与[离线高保真原型](rel028-app-capability-composition/prototype/app-capability-composition/index.html)；[P3 审批](rel028-app-capability-composition/evidence/p3-approval-and-origins.md)、[P4 网页](rel028-app-capability-composition/evidence/p4-web.md)、[P5 应用授权](rel028-app-capability-composition/evidence/p5-apps.md)已本地验证，交接见分项回执，主程序已发布 RC） · [v0.4.0-rc.1 已发布](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) · [六种连接方式模板方案](rel028-app-capability-composition/design/connection-templates.md) · [连接方式统一高保真](rel028-app-capability-composition/prototype/connection-templates/index.html#apps)（[第 5 步公共框架及 Codex 已随 RC6 发布](rel028-app-capability-composition/evidence/connection-templates-dev.md)，其他应用待迁移） |
| REL029 | [智能交互回答（Intelligent UI）](rel029-intelligent-ui/proposal.md)（[第四版方案](rel029-intelligent-ui/spec.md)已定稿，[P0.0 真实模型评测](rel029-intelligent-ui/evidence/p0-generation-20261226.md)已完成，[P0b 原型](rel029-intelligent-ui/prototype/)已验证 13 个组件，[新题 4/6 达成交互要求](rel029-intelligent-ui/evidence/p0b-20261226.md)，[P0a 记录](rel029-intelligent-ui/evidence/p0a-20261226.md)可查，[绑定复测、P1 完整问句回放、重试与白底卡片](rel029-intelligent-ui/evidence/p0b-binding-p1-20261226.md)已验证，[P1 实时试用](rel029-intelligent-ui/evidence/p1-live-20261227.md)6 题中独立页面未按预期调用，[单聊 Beta](rel029-intelligent-ui/beta.md)默认关闭，[首次验证](rel029-intelligent-ui/evidence/beta-20261227.md)，[手动重新生成、两模型与文件验证](rel029-intelligent-ui/evidence/beta-next-20261227.md)，[下一版 RC 与 DeepSeek 直连复测](rel029-intelligent-ui/evidence/rc-deepseek-20261227.md)已登记，追问保留草稿。[卡片选择、联动与旧图表迁移](rel029-intelligent-ui/evidence/rollout-20261228.md)和[分流复测](rel029-intelligent-ui/evidence/routing-20261228.md)属于 RC2 之后的开发，未发布，[图表联动](rel029-intelligent-ui/proposal.md#图表交互)，含[任务清单](rel029-intelligent-ui/tasks.md)与[合成测试记录](rel029-intelligent-ui/evidence/quickjs-worker-20261226.md)） |

REL015 基础优化随 RC1、文字精简随 RC5 发布。12-08 第 2 步数据工具按需发现已实现，新会话主助手约 9.29K、普通 Bot 约 8.86K、30 技能约 9.95K，入口 26 → 24；均为字节粗估，首次数据脚本累计输入约增加 19.5%。本次尚未发布，第 3 步尚未实施；任务与实际验收见[数据工具按需发现](rel015-prompt-and-tool-context-budget/data-discovery-20261208.md)，原阶段见[验收记录](rel015-prompt-and-tool-context-budget/qa.md)。

REL014 已完成本地收发聚合、双方持续阅读及隔离实窗验收，符号链接环境限制与待执行的候选门禁见 [验收记录](rel014-bot-exchange-timeline/qa.md)。本轮功能尚未发布。

REL017 三态版已随 v0.2.3-rc.1 发布；后续默认开启的眼睛按钮修订通过 208 项专项与隔离界面／会话验收，尚未发布。当前修订及厂商模型边界见 [眼睛开关验收](rel017-model-image-input/qa-eye-toggle-20261205.md)，[首次三态记录](rel017-model-image-input/qa.md)保留原范围。
