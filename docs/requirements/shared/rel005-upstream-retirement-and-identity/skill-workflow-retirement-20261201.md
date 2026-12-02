# 技能流程退役验收

2026-12-01：本地实现和专项隔离验收完成；未提交、推送或发布。

## 当前范围

- 移除技能流程开关、聊天保存卡片、侧栏菜单、技能页流程列表，以及草稿、摘要、保存、编辑和运行接口。
- 模型目录不再提供 run_workflow／workflow_edit；普通 SKILL、明确聊天保存、技能管理和自动学习保留原机制。
- 原流程文件和索引不删除，以原专用来源标记排除出私有／共享技能列表、读取、模型提示词和受管原生链接。旧流程开关被配置解析和迁移忽略。历史活动名称保留，仅用于阅读旧消息；Antigravity 的同名上游兼容配置属于外部工具协议。

## 通过的检查

238 项直接相关回归通过，涵盖旧数据原文保留、普通技能、自动学习、配置迁移、侧栏入口、页面预加载与技能计数。真实隔离服务配置测试 1 项通过；工具目录 31 种配置均仅减少两个流程工具，预算下调，快照一致。前端类型、指定文件严格 Lint、双语言目录和独立 UI 构建通过。

使用临时数据、独立 Electron profile、真实 Pi SDK 与本地模拟模型，确认：两步工具工作结束后无流程卡片；聊天明确要求保存时，通过 skill_manage 实际保存普通 SKILL，技能页能显示；旧配置不能开启或持久化流程；4 个公开旧接口均返回 404。1440px 和 600px 的设置页面仅保留编写技能与自动学习两个开关，无水平溢出，截图已目视检查。所有临时实例已关闭，未访问用户正式数据。

## 扩展检查边界

- 工具目录 97 项通过、1 项触发器字段断言失败；代理扩展 151 项通过、9 项触发器／旧凭据文案／资料字段断言失败。10 项均在恢复本次修改前模块的隔离快照中复现。
- 资料库旧测试仍从资料库查找已移到详情的记忆入口；同一断言在原始测试快照中复现。本次旧流程计数回归移到真实的详情页，已通过。
- 服务端全量类型检查有 2 处未修改测试错误：mcp-remote-proxy 的可选 args、trigger-tools 的 sameConversation 类型。未扩展修改这些功能。
- 全局差异空白检查保留 2 处修改前已有问题，记录在 verification.json。安装包、完整回归和发布均不在本次通过范围。

[结果](evidence/skill-workflow-retirement-20261201/verification.json) · [核心回归](evidence/skill-workflow-retirement-20261201/workflow-retirement-core-tests.json) · [隔离桌面结果](evidence/skill-workflow-retirement-20261201/rendered.json) · [普通技能](evidence/skill-workflow-retirement-20261201/skills-zh.png) · [窄窗设置](evidence/skill-workflow-retirement-20261201/settings-600-zh.png) · [修改前快照复现](evidence/skill-workflow-retirement-20261201/workflow-retirement-baseline.log)。
