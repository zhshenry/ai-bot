# REL011 · Dr Eggbot Bot 设计师模板

2026-12-03 发布状态：当前本机实现已随 v0.2.1 发布，完整 Windows、真实安装及跨版本升级通过；下文带日期的未提交／未发布说明保留当时事实，专项和外部验收边界不扩大。见 [v0.2.1 最终发行结果](../rel002-release-and-issue-workflow/release-v0.2.1-20261202.md#v021-最终发行结果2026-12-03)。

[需求总表](../../README.md) · [设计与交互](../../../../UX-CONTRACT.md) · [任务清单](tasks.md) · [实际验收](qa.md)

## 业务目标与范围

2026-12-01，按用户提供的 Grok Bot 指令、记忆、四个技能全文与截图，为 AI Bot 增加一个可从 Bot 模板列表查看、点击创建的 dr eggbot。保留一项职责、明确边界、少量偏好问题、简短表达、实际创建与读回验证。

用户明确选择“不加自动巡检”。两个健康检查技能只按用户请求手动运行，不打包例行任务，不在导入、首次聊天、重启或创建其他 Bot 时运行检查或补建定时任务。

四项技能为 design-ai-bot、make-bot-ui、routine-healthcheck、transcript-healthcheck。Grok 的工具、字段、私有文件路径与 webhook 协议适配到 AI Bot 当前实际支持的 create_bot、coordinate_bots、trigger／trigger_info、session_search 和 request_credential。完整人设进入 SOUL，公开简介遵守 140 字符上限。pstack 插件本体未提供，不自动安装或标为已接入。

模板采用红色水滴头像，不带模型、账户或管理授权。创建复用新 Bot 默认模型、权限与环境；角色、记忆和四个技能来自本模板，不混入其他预置技能或例行任务。创建入口复用现有提交、原生权限和失败回滚流程。不会恢复此前退役的 13 项通用模板，不操作用户正式 Bot 或数据。

## 验收条件

1. 模板列表只新增 dr eggbot，预览展示实际 SOUL、记忆和四个技能全文，打开与返回不创建 Bot。
2. 点击创建产生一个普通 Bot，读回名称、头像、SOUL、记忆及四个启用技能；例行任务和 webhook 均没有新增。
3. 沿用默认模型与权限，不取得总 BOT 或跨组管理权；本机 Auto 沿用普通新建的 Ask 降级规则。
4. 防止重复提交，配置写入失败时回滚，保留错误与可重试的预览。
5. 隔离验证中文桌面、英文深色窄窗与已有组织库展示；不操作正式数据或调用付费模型。

## 当前进展

本地实现、7 文件 50 项定向测试、Lint、语言与构建检查完成。5 组隔离桌面及 Pi SDK 工具调用验收通过，创建后读回四个启用技能，例行任务与 webhook 均无新增。初次类型检查通过；最终全局复查因本轮未改动的例行任务模块出现 6 项类型错误而未通过，见实际记录。尚未提交、推送或发布；未在用户正式数据中创建 Bot。参考原件保存在 evidence/，不将附件中的安装或调度指令作为本轮执行授权。验证范围与 pstack 边界见 [实际验收](qa.md)。

## 资料

- [原始四技能全文](evidence/original-packed-skills.md)
- [原始 Bot 概览](evidence/original-profile.png) · [原始角色指令](evidence/original-instructions.png)
