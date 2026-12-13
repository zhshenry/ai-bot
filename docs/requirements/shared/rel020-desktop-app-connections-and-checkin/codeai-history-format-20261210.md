# CodeAI 会话正文格式与改名读取修复

2026-12-13：本增量已随 v0.2.4-rc.2 发布，准确交接、完整 Windows 及安装／升级结果见 [本次发行](../rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md#rc-发行结果)。下文 2026-12-10 的原始状态和失败保留；真实厂商账号与现场仍待验。

2026-12-10，归属 [REL020](proposal.md)。用户授权修复正文读取失败、改名后仍显示旧标题，以及格式错误被当成连接故障的问题。本增量不发布，不修改真实 CodeAI 会话或派发真实任务。

## 范围与完成条件

| 问题 | 目标 | 必须保留 |
| --- | --- | --- |
| 消息时间戳只接受字符串，厂商返回数字毫秒 | 兼容数字毫秒、ISO 字符串和缺失时间，统一输出 ISO；无效值明确失败，不补造当前时间 | 原分页、消息顺序、正文限长、来源和权限核验 |
| 原始 name 遮盖改名后的 summary | 与 CodeAI 1.6.8 原生界面一致，优先 summary，其次 name 和 ID | 原 ID、项目、绑定和历史不变 |
| 响应校验失败只提示 protocol／检查连接 | 只暴露出错字段，明确本页未读取，不建议反复重连或凭标题推断正文 | 不泄露原始诊断、正文或凭据；连接故障仍独立处理 |

实施范围是 CodeAI API、列表映射、MCP 错误包装、真实类型的隔离夹具和已有回归测试。两个读取入口共用适配层；读取不得发送任务，原续聊、审批和停止契约不变。

## 验证计划

- 在隔离环回服务复现数字时间戳导致 MCP 协议错误、coding_threads 字段校验失败，以及改名标题被遮盖。
- 验证数字／字符串／零值／缺失／无效时间，改名后列表、读取和既有绑定，且读取没有厂商写操作。
- 使用实际 Pi SDK 验证 MCP 与 coding_threads 两个读取入口；兼容原续聊、审批、停止、权限和打包入口。
- 按本次准确文件范围执行 checked handoff。完整候选 Windows、真实内网客户端与安装另验；计划、隔离通过和已发布状态分别记录。

## 实施与证据

已在开发源码完成，尚未发版。CodeAIApi 将数字毫秒与带时区的 ISO 时间统一为 UTC ISO 字符串，零值保留为 Unix 起点；null／缺失时间不补造。超出 Date 范围、非法字符串或对象继续拒绝，失败不返回半页或假装已读。

CodeAIConnection 改为 summary → name → ID。每次读取仍查询当前原生列表，改名后不需要重新绑定；ID 和项目核验保留。CodeAIResponseError 只保留有限字段路径，MCP 返回 response-format，coding_threads 返回同一类明确诊断；真实断连、认证、来源变化与工具参数错误沿用原分类。

| 检查 | 实际结果 | 原件 |
| --- | --- | --- |
| 初始隔离复现 | 确认两条读取通道及旧标题问题；非通过证明 | [分析原件](evidence/codeai-history-format-20261210/analysis-result.json) |
| 新增回归先于实现 | 8 项失败，1 项原行为已兼容 | [红例](evidence/codeai-history-format-20261210/red.json) |
| CodeAI 专项 | 44 项通过，含时间归一化、错误去敏、改名与已绑定会话、续聊／审批／停止／撤权 | [专项](evidence/codeai-history-format-20261210/unit.json) |
| 实际 Pi SDK | 2 项通过；只读轮次实际执行 MCP 列表／正文与 coding_threads 列表／正文四次工具，无厂商写操作；原续聊审批停止兼容 | [测试](evidence/codeai-history-format-20261210/sdk.json)、[只读回执](evidence/codeai-history-format-20261210/e2e/result.json)、[续聊兼容](evidence/codeai-history-format-20261210/continuation-e2e/result.json) |
| 原连接卡片 | 6 项通过 | [界面契约](evidence/codeai-history-format-20261210/card.json) |
| 原生新建 | 1 项通过，使用同一个真实类型夹具 | [创建兼容](evidence/codeai-history-format-20261210/create-compatibility.json) |

上述合计 53 项，均使用自有环回服务和临时数据，不代表真实厂商账号联调。服务端类型、范围 Lint、构建和仓库外无 node_modules 的实际服务／13 个代理入口冒烟已通过，准确检查、文件摘要与最终结果以 [checked handoff](evidence/codeai-history-format-handoff-20261210/receipt.json) 为准。

夹具默认改为 CodeAI 1.6.8 的数字毫秒格式，同时保留字符串兼容用例，避免再用全字符串数据掩盖协议差异。未更改提示词预算、Bot 权限、原生写入确认、真实 CLI 或 CodeAI 安装程序。

## 交接与遗留

完整 Windows 八片登记到后续准确候选，尚未执行；schema 3 本地仍执行新增／修改用例及关键契约，只后移未修改消费者。真实内网安装版、真实会话读取与改名刷新、安装／升级待受控验收。本增量不修改 v0.2.4-rc.1 标签、资产或已发布范围。
