# 员工助手 Desktop 接入：另一台电脑只读核查清单

2026-12-14。归属 [REL022](proposal.md)。用于补足 Desktop 原生登记、聊天映射和网关协议证据；WeLink 不在本轮范围。

## 可直接交给另一台电脑 Agent 的任务

请在安装了 WeClaw／员工助手的那台 Windows 电脑上，做一次**只读协议调查**。目标是让 AI Bot 通过本机员工助手网关管理原生 Desktop 聊天，而不是只在底层 OpenCode 创建桌面看不见的执行会话。请不要修改应用、AI Bot 源码、登录凭据或现有数据库。

以下接口与数据库名称来自现场线索，必须核实当前版本，不能把线索当成已确认协议：

- 新建：`POST /v1/agents`，已知请求示例 `{"name":"标题"}`。
- 续聊：`POST /v1/agents/:agentId/chat`。
- 历史：`GET /v1/opencode/db/sessions/:sessionId/messages`。
- 身份：`GET /v1/health`，线索字段为 `service`、`userId`、`env`。
- Desktop 聊天索引：`home.sqlite` 的 `Chat` 表。
- Agent 与执行会话映射：`session-pro.db` 的 `AgentSession` 表。
- 执行历史：`opencode.db`。

### 1. 版本与服务归属

请记录当前 Desktop、CLI、内置 OpenCode 的可确定版本，以及实际运行文件路径。通过 Windows 进程／监听信息确认网关与引擎各由哪个进程监听：可执行文件、父进程、PID、创建时间、Windows 登录会话、当前用户是否一致、监听地址和实际端口。

不要仅凭端口号或 `service` 字段断定可信。先从已确认安装目录与本用户进程找监听端口，再做本机只读 HTTP。不要扫描未知开发服务；不要改为监听局域网或公网。路径里的用户名可统一替换为 `<USER>`。

请核实网关是否真的独立运行于 `weclaw-daemon.exe`／`agent-bridge.exe`，或由 Desktop／其他宿主进程承载。AI Bot 当前只识别前两种文件名，这一项会决定是否需要修改服务发现。

### 2. 两条写接口的精确契约（最高优先级）

**不实际调用新建／发送接口。** 从该版本本地程序、路由处理函数、OpenAPI／`/doc` 或现有脱敏诊断资料读取协议。

请分别给出新建和续聊的：

| 信息 | 要确认的内容 |
| --- | --- |
| 请求 | 方法、路径、Content-Type、必填／可选字段、字段类型、默认值 |
| 新建参数 | 是否只有 `name`；是否支持项目目录、模型、父聊天；省略时使用什么上下文 |
| 成功响应 | HTTP 状态、完整 JSON 外层结构、Agent ID 的精确字段名和层级 |
| 执行映射 | 是否立即返回／创建 `sessionId`，或第一次发送时才产生 |
| 发送响应 | `agent_id`／`trace_id`／消息编号的精确字段名和层级；是否仅代表受理 |
| 并发与失败 | busy、排队、拒绝、部分登记失败、超时的原生行为；是否有服务端幂等键 |
| 身份 | 当前账号和环境如何限制该 Agent 的操作；是否需要额外请求头，不返回头值或密钥 |

请找到 Desktop UI 的“新建聊天”实际调用函数，说明它是否写入 `Chat`、`AgentSession`、OpenCode session，写入顺序及是否延迟创建。不能只因路由存在就认定桌面一定会显示。

AI Bot 已用旧版真实 CLI＋隔离服务确认过默认任务请求字段 `text`、`mode: "task"`、`trace_id`，响应 `agent_id`、`trace_id`。请核实当前**指定 Agent** 路由是否沿用，`requestContext` 是否必填、允许哪些值。不要假定 CLI 默认 Agent 与所有 Desktop 聊天的语义完全相同。

### 3. Desktop 聊天与执行会话的关联（最高优先级）

从程序代码确认三个数据库的实际路径、环境选择规则、迁移版本。SQLite 只用 readonly／`mode=ro` 打开；禁止迁移、checkpoint、修改 journal 模式或复制覆盖正在使用的库。

需要这些结构证据，**不需要聊天记录内容**：

- `home.sqlite`：`Chat` 的建表 SQL、列名／类型／主键、索引和外键；说明聊天 ID、Agent ID、账号／环境、标题、项目、排序、软删除／归档分别用哪个字段。
- `session-pro.db`：`AgentSession` 的相同结构，以及一 Agent 对多会话、一个会话对多 Agent 是否可能。其他环境如何选择对应库。
- `opencode.db`：`session`、`message`、`part` 的建表 SQL／列名／版本；JSON 数据字段如何解码。不要用未经核验的平面测试结构代替厂商 schema。
- 给出一张字段对应表：`Chat 主键 → Agent ID → session ID → directory → 当前账号/环境`。若只能从代码推断，请标注“代码推断，未做行关联实测”。
- 核实桌面列表及改名后的标题最终读取哪个字段，不能拿 OpenCode 的旧标题冒充 Desktop 当前标题。

可使用 `PRAGMA user_version`、`PRAGMA table_info(...)`、`PRAGMA foreign_key_list(...)` 及 `sqlite_schema` 读取表结构。不要导出数据库或查询完整消息正文。若需要示例关联行，请只返回相互一致的占位编号，例如 `CHAT_A / AGENT_A / ses_A`。

### 4. 只读历史和实时状态

核实历史 GET 路由的真实返回外层、分页／数量限制、消息结构、时间戳类型，以及文本／推理／工具 part 的区别。优先从代码提取结构；若需本机 GET，只记录字段类型，丢弃正文和工具参数，避免把真实历史写入报告。

核实 `/session/status`、`/event` 是否存在及实际事件结构；状态究竟是“会话忙”还是“本条任务运行”。确认发送回执的 trace 能否准确映射到某条用户消息及 assistant 的 parentID；没有稳定关联时明确写“无法证明该 trace 已完成”。

停止只查原生路由和代码：`/session/:id/abort` 会停止什么、是否留下队列任务、如何确认停止。不要实际停止现有任务。Desktop 关闭时哪些资料能只读回看，哪些操作必须等待客户端启动，也请分别记录。

### 5. 输出格式

请返回四份脱敏文本（可以直接贴回复）：

1. `summary.md`：实际版本、已确认事实、未知事项、代码路径和行号。区分“代码确认／只读实测／推断”。
2. `protocol-shapes.json`：新建、续聊、历史、health、状态的请求与响应**字段结构**。用占位值；从代码整理的示例必须注明，不冒充真实响应。
3. `schemas.sql`：上述相关表的 DDL／字段／外键及 schema 版本。
4. `runtime.json`：脱敏进程归属和实际监听信息，不含命令中的密钥。

最先返回第 2、3 项中“新建／续聊响应”和 `Chat`／`AgentSession` 结构即可，我可以先继续适配。

**全程不创建、发送、续聊、停止、改名或删除真实聊天，不触发签到，不读取 token、cookie、clientSecret 或凭据文件；不修改／重启 Desktop，不升级组件。** 找不到的结构直接标未知，并记录查过的位置。不要编造接口、填充示例库后当成厂商证明，也不要删除那两条已有测试对话。

## AI Bot 当前待核验点

开发机未找到可核验员工助手 Desktop。当前增量已移除裸 OpenCode 新建／发送路径，隔离适配使用 `POST /v1/agents` 与指定 Agent 的 chat 路由，但新建响应结构暂仅按 `agent_id` 做严格识别；其他格式返回未知，不自动重试。`Chat` 完整列表、标题和真实 schema 尚未接入，不能宣称可完整管理实机 Desktop。该文档用于补齐证据，不能代替厂商联调或开发交接回执。

当前隔离验证与尚未完成事项见[进度记录](evidence/weclaw-desktop-20261214/progress.json)和[验收记录](qa.md)。
