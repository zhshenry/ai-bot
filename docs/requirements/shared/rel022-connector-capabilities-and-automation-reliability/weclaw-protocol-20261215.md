# WeClaw 原生发送与登记协议适配

归属 [REL022](proposal.md)。2026-12-15；续接[同日兼容修复](weclaw-desktop-compatibility-20261215.md)，不另建连接器。用户要求先修复已核实部分，当前账号原生 UUID 的关联由内网后续核查。本轮不发布、不操作真实聊天或办公账号，不修改个人 Bot 指令、记忆或厂商数据库。

## 证据来源

用户通过已授权聊天转交内网只读报告。报告来源为 WeClaw Desktop `7.11.100-1130.1`、内置 OpenCode `1.3.14`、`pro`；报告给出的 app.asar SHA-256 为 `38B708D1FE6E76874CA2B65F224DEBEDF8B5B7D7CDE463ACC0C1ECAB176F4F16`。附件原字节 SHA-256 为 `FA53F04D6FE38991888B31C4DD848C5903D02FCD7D911F79633F1D7BC25C447F`。

这证明的是另一台电脑上的代码核查和只读数据库观察。报告里的调查副本不是当前开发机厂商原件，也没有真实 POST 验收。开发侧按报告的字段和完整 DDL 构造自有夹具；本机测试不能证明所有厂商版本均兼容。

## 发送契约与目标选择

`POST /v1/agents/:agentId/chat` 必须带 `requestContext`。发送使用 `mode: "task"`，保留调用方生成的 `trace_id`，不再依赖无路由作用的顶层 sessionId。

| 选定的 AgentSession | 请求上下文 |
| --- | --- |
| `groupId === "default"` | `{trigger: "interactive", channel: "dm"}` |
| 非 default 的明确分组 | `{trigger: "interactive", channel: "group", groupId: 真实映射值}` |
| 分组缺失、空白或多候选未选定 | 预检拒绝，零 POST；不得静默落到 default |

先按 Agent／session 精确选择 `(agent_id, groupId)`，发送前后复核账号、环境、可信进程、监听、分组、session 和目录。前后目标各自保留快照，不把可变映射对象当成旧值。合法多分组 Agent 可以发送；只给 Agent 且有多个候选仍应按标题／项目／时间请用户选择，Bot 复用已有 ID。

报告只核实了 `trigger: "interactive"` 的主动交互语义。因此 Pi／OpenAI 驱动从可信回合来源传入人工标记，挂载层覆盖连接配置中的同名环境变量，MCP 不接受模型传入 requestContext。自动回合即使获本次写确认，也不能冒充人工来源；后台触发参数未知时返回 `trigger-unsupported`。这属于厂商协议缺项，不要求用户补抄会话 ID，也不新增一套授权入口。

## 回执不能混为完成

| 原生回执 | 对外结果 | 不可推断的事情 |
| --- | --- | --- |
| HTTP 200，`ok: true`，Agent／trace／实际 `session_id` 均匹配 | `accepted`，带服务器确认的 session 与目标验证来源 | 没有精确 messageId，不能声称消息落库或 assistant 完成 |
| HTTP 202，`status: "queued"`，Agent／trace 匹配，无 session_id | `queued`，只保留 requestedSessionId，目标确认 pending | 不能回填本地 sessionId 充当受理证据，不能重发 |
| session 缺失／不符、trace 不符、回执丢失、映射变化 | `unknown`，保留 Agent、请求目标和 trace，禁止自动重放 | 不能用最后一条回复、会话 idle 或更新时间补造成功 |

响应中的其他队列内容不传给 Bot。现有精确 messageId → assistant.parentID → finish／完成时间判定保持；trace 到 messageId 的稳定厂商关联仍未知。HTTP／解析失败保留安全 reason、stage、outcome、retryable，原始服务内容不进入错误文本。

## 新建与桌面登记

新建发送 `{name, directory?}` 到 `POST /v1/agents`。目录可选且必须是明确绝对路径；省略时沿用原生默认项目。不得自动设置 full trust、模型、未知可选字段。

HTTP 201 的 `{agent_id, project_dir}` 只确认 Agent 已创建。只读回查该 Agent 的 default 映射后，另行说明 sessionBinding；目录与服务端不符、映射在回查期间变化或账号变化时保留未知结果，不重建。HTTP 回执不包含 session_id，不能虚构。

报告中的顺序是 Agent、默认执行 session、AgentSession 创建后，renderer 异步写 `home.sqlite.Chat`。适配器最多三次只读登记回查；登记结果分开表示：

- `registered`：可信当前 UUID 的 Chat 中发现该 Agent。
- `pending`：已核实身份并成功读取当前 UUID 的 Chat，但该行暂未出现。
- `unverified`：UUID、库来源或 schema 尚不足，不能判断桌面可见性。

登记迟到、失败或未知都不得再次 POST 创建，也不得直接写厂商数据库补登记。

## Chat 标题的身份门槛

已按报告的 nullable 十二列、`PRIMARY KEY (Id, Uuid)` 和 `user_version = 0` 实现只读解析，限定当前 profile 内的 `%APPDATA%/weclaw-desktop/sqlite/pro/home.sqlite`，使用参数化 `Uuid` 过滤及 `Id = TypeId` 的 Agent 行。只返回 Agent、标题和项目编号，不读取 Answer，不向 Bot 暴露 UUID。支持已提交 WAL，未知版本／列结构或路径逃逸拒绝。

**生产路径目前没有可信原生 UUID，因此不会打开 Chat，也不会枚举库中 UUID 来猜账号。**`whoami` 的工号、网关 userId 和 Chat.Uuid 不可混用。生产列表仍以执行服务标题为准，并标明 `titleSource: "engine"`、`desktopVisibility: "unverified"`。隔离身份夹具已覆盖重命名标题和异步登记，但不等于已为真实账号开放。

用户已确认 UUID 对应尚未查证。下一步只需转发[原生 UUID 只读核查指令](weclaw-uuid-check-20261215.md)；拿到来源和绑定关系后，在原连接器补齐身份获取，再开放标题和可见性判断，不从模型参数接收 UUID。

## 修改范围与验证

主要实现位于 `weclaw-desktop.ts`、`weclaw-sessions.ts`、`weclaw-gateway.ts` 和新 `weclaw-chats.ts`；可信回合标记只改 Pi／OpenAI 挂载路径及原 MCP 入口。测试统一使用报告形状的 AgentSession／Chat DDL。保留原十项工具、Bot 访问权限、逐次写确认、精确任务判断、SSE 与离线读取边界；WeLink 邮件方案保持独立。

| 行为变化 | 对应验证 |
| --- | --- |
| 多分组路由由拒绝变为显式定向 | 默认 dm、非默认 group、Agent 歧义、空组、禁止顶层 session 路由 |
| 受理使用真实服务器 session | 202 排队、错 session／trace、chat-only 回执、丢失响应和目标变化 |
| 创建支持明确目录，分开登记状态 | 201 字段、原生默认规则、错误项目、登记延迟、映射／账号竞态、一轮只 POST 一次 |
| 只读 Chat 解析等待身份 | nullable 完整 DDL、不同 UUID 不泄漏、WAL 不改、路径／版本拒绝、无 UUID 零探测 |
| 来源不可由模型或保存配置伪造 | 挂载层私有标记覆盖、自动来源拒绝、实际 Pi/MCP Full 与定时确认流程 |
| 构建产物包含实现 | 复制实际 `native-office-mcp.js` 到隔离目录并通过 MCP 调用，非源码关键字检查代替运行 |

最终本批验证：35 文件 1,145 项关联测试、43 项历史／SSE／Agent、4 项委派预算命名场景、41 项反馈 Node、70 项发布工具 Node、257 项 CI 契约通过。未选中的 69 项命名场景保留为 skipped。完整类型、全局 Lint、服务构建和[独立 MCP 十项](evidence/weclaw-protocol-20261215/bundled-handoff-1.json)通过；[实际 Pi 权限结果](evidence/weclaw-protocol-20261215/pi-permission-proof.json)确认 Full 本次允许只发送一次、定时拒绝零发送，以及定时本次确认不能伪造 interactive。

[核心交接](evidence/weclaw-protocol-20261215/handoff-core-attempt-1/receipt.json)共十二项检查，前十一项通过，最后公共守卫失败：`AttachmentPreview.tsx` 增长到 1,038 行超过既有 1,025 行限额；`LibraryTab.tsx` 绕过统一复制方法，导致两项复制断言失败。这两处未在本轮修改，未放宽守卫。23 个范围文件[前后指纹](evidence/weclaw-protocol-20261215/source-after.json)全部稳定；仍不把该交接标为 passed。

本批原始命令、结果和未验证边界统一保存在 [evidence/weclaw-protocol-20261215/](evidence/weclaw-protocol-20261215/)，不能复用前一批的通过数或旧回执。文档与证据单独记录范围，避免收尾改文档使源码回执失效；[元数据交接](evidence/weclaw-protocol-20261215/handoff-metadata-attempt-1/receipt.json)也必须保留实际公共守卫结果，不能替代核心交接通过。

## 待验边界

1. 当前原生 UUID 的可信来源和账号／环境关联；生产 Chat 标题、登记和完整桌面可见列表尚未开放。
2. 定时／后台 requestContext 的真实 trigger 语义尚未核实；不可把所有来源补成 interactive。
3. 稳定 trace → messageId 关联未知，受理／排队都不是任务完成。
4. 当前厂商真实账号与写入链路、本地数据库版本升级、准确候选完整 Windows 八片、安装／升级和发行另验。

本轮没有把报告中的只读调查扩大为实机写验收，也没有启动发版。
