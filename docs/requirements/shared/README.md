# 跨界面与服务需求

[需求总表与写法](../README.md) · [文档入口](../../README.md)

| 编号 | 需求正文 |
| --- | --- |
| REL002 | [Windows 发版与 Issue 自动开发交接](rel002-release-and-issue-workflow/proposal.md) |
| REL003 | [私有反馈与 WeLink 人工转交](rel003-private-feedback-and-welink-handoff/proposal.md) |
| REL004 | [需求、原型与开发文档归档规范](rel004-requirements-and-documentation/proposal.md) |
| REL005 | [上游残留退役与 AI Bot 身份统一](rel005-upstream-retirement-and-identity/proposal.md) |
| REL006 | [CLI 与桌面端内置引擎独立连接](rel006-native-cli-and-desktop-connections/proposal.md)；Grok Build 更名兼容源码与隔离验收完成，新增改动未发布 |
| REL007 | [国内应用目录与 IM 消息渠道接入](rel007-domestic-app-catalog-and-im-channels/proposal.md) |
| REL011 | [Dr Eggbot Bot 设计师模板](rel011-dr-eggbot-template/proposal.md) |
| REL014 | [主聊天中的 Bot 往来与双方对话](rel014-bot-exchange-timeline/proposal.md) |
| REL015 | [系统提示词与工具上下文开销优化](rel015-prompt-and-tool-context-budget/proposal.md) |
| REL016 | [对话压缩的信息保留与成本观测](rel016-context-compaction-fidelity/proposal.md) |
| REL017 | [模型图片理解能力与输入约束](rel017-model-image-input/proposal.md) |
| REL018 | [Bot 记忆统一与会话笔记退役](rel018-bot-memory-simplification/proposal.md) |

REL015 已完成本地实现与专项隔离验证，默认固定上下文约 10.4–10.9K；边界和证据见 [验收记录](rel015-prompt-and-tool-context-budget/qa.md)。尚未发布。

REL014 已完成本地收发聚合、双方持续阅读及隔离实窗验收，符号链接环境限制与待执行的候选门禁见 [验收记录](rel014-bot-exchange-timeline/qa.md)。本轮功能尚未发布。

REL017 已完成逐模型图片理解声明、选模标识与图片请求约束，252 项专项和隔离界面／会话验收通过；共用符号链接权限限制、真实模型及发行边界见 [验收记录](rel017-model-image-input/qa.md)。尚未发布。
