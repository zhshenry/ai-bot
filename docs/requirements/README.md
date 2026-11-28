# AI Bot 需求与实施登记

新功能先登记编号、业务正文、计划、状态与验收；实现、隔离运行验证、外部部署和已发布版本分别记录。本目录原有上游 issue 材料保留为历史，不作为本产品已实现的证明。

| 编号 | 需求 | 实施与验收入口 | 当前状态 |
|---|---|---|---|
| REL001 | 桌面灵动岛：顶部开关、文件/便利贴、主 Bot 对话、消息待接入 | [迁移范围](island-feedback-release-20261128.md)、[验收](../verification/island-feedback-release-20261128.md) | 本地实现，验收状态见记录 |
| REL002 | 发版要求、自动开发协议与 GrokBot 交接 | [发布规范](../operations/release.md)、[工作流程](../operations/issue-workflow/README.md)、[交接](../operations/grokbot-handoff.md) | 仓库流程已迁移，GrokBot 任务待用户传达后调整 |
| REL003 | 私有反馈、内外网识别与 WeLink 人工包转交 | [迁移范围](island-feedback-release-20261128.md)、[共享接收端](../../tooling/feedback-receiver/README.md)、[真实核查](../verification/feedback-live-20261129.md) | 本地实现；生产端实测 400 unsupported_product，需同步 ai_bot 映射后复验建单 |
