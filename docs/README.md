# AI Bot 文档入口

按工作来源选择入口。本地产品需求从需求总表进入，GitHub 工单的讨论与处理状态保留在原 Issue。目录内的 README 负责导航和放置规则，具体需求以 proposal.md 为入口。

| 分类 | 入口 | 内容 |
| --- | --- | --- |
| 开发规范 | [standards/](standards/README.md) | AI 开发入口、视觉与交互规则、隔离验证和资料维护 |
| 本地需求 | [需求总表](requirements/README.md) | REL 编号、业务目标、原型、规格、任务、交付状态与验收 |
| GitHub 工单 | [issues/](issues/README.md) | 本产品 Issue、自动开发协议和反馈处理入口 |
| 流程与操作 | [operations/](operations/README.md) | 发布、GrokBot 交接与反馈运维 |
| 验证指南 | [verification/](verification/README.md) | 隔离夹具、跨需求验证方法与已有验收记录 |
| 专题资料 | [资料索引](RESOURCE-INDEX.md#专题资料) | 已有功能说明、接口和部署资料 |
| 历史资料 | [archive/](archive/README.md) | 上游需求、设计、计划、原型与迁移依据 |
| 开发预览 | [通用预览](../dev/previews/README.md) | 复用应用组件的开发和回归页面 |
| 逐项映射 | [RESOURCE-INDEX.md](RESOURCE-INDEX.md) | 文档、原型、附件的当前位置及迁移关系 |

全局规范保留唯一正文：[AGENTS.md](../AGENTS.md)、[DESIGN.md](../DESIGN.md) 和 [UX-CONTRACT.md](../UX-CONTRACT.md)。文档分类页链接这些原件，具体需求只记录本次范围内的补充决定。

新需求的设计、可运行原型和有保留价值的验收证据放在所属需求的 design/、prototype/ 和 evidence/。通用开发预览继续放在 dev/previews/；一次性验证输出、工具、缓存和实验放在 .aibot-scratch/ 的对应子目录。已有跨需求验收记录及其外部引用保留原路径，由需求正文链接。

资料存在、源码实现、隔离测试、外部部署与已发布版本分别记录。历史方案中的功能、供应商和链接代表当时的材料，当前可用性以产品代码及对应验收记录为准。
