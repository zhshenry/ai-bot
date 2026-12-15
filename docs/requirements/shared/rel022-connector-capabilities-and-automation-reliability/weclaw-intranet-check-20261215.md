# 可原话转发：WeClaw Desktop 只读协议核查

请在安装员工助手／WeClaw Desktop 的内网电脑上做一次只读调查。外网开发侧已经修复网关发现、AgentSession 复合映射和错误说明；现在需要真实协议，才能接通多分组发送及确认 Desktop 原生聊天登记。

不要修改应用或 AI Bot，不升级／重启组件，不操作现有聊天，不新建／发送／停止／改名／删除任务。不要读取或输出 token、cookie、密钥、完整消息、推理、工具参数、源码中的凭据。发现这些内容时不要把它们写进报告。

## 最优先：找到两条路由的处理函数

从当前安装包的本地程序代码、路由定义或 OpenAPI 查证，**不要实际 POST**：

1. `POST /v1/agents`：路径是否正确？请求是不是 `{name}`？响应的真实外层和 Agent ID 字段／类型是什么？是否立即产生 Chat、AgentSession、session，还是首次发送才登记？省略目录／模型后采用什么上下文？
2. `POST /v1/agents/:agentId/chat`：请求字段、字段类型、成功响应、HTTP 状态；`text`、`mode`、`trace_id` 是否支持？trace 是调用方生成还是服务端生成？
3. **同一 Agent 对应多个 groupId 时，服务端如何选择目标？** 是否支持显式 groupId／sessionId／requestContext？放在 body、query、header 还是其它通道？请贴参数解析及最终取 group/session 的函数片段和文件／行号，用占位值脱敏。
4. 显式 group/session 是否被原子地用于实际发送，还是只改了全局 active group 再发送？确认后若用户在 Desktop 切换分组，会不会把消息发到另一组？能否从受理回执拿到实际选定的 group/session 或精确 messageId？
5. busy、排队、拒绝、部分登记失败、超时的状态码与 JSON 结构；是否有服务端幂等键？不要用一个 Agent／trace 回执就声称执行完成或送达指定 session。

优先返回上面两条路由的请求／响应结构和第 3 项。查不到请写“未知”，说明搜索过的文件；不要根据现有 AI Bot 夹具编造厂商格式。`OPTIONS 404` 不能证明 GET／POST 路由不存在。

## 其次：真实表结构与对应关系

SQLite 只用 readonly／`mode=ro`，不 checkpoint、不迁移、不改 journal、不覆盖数据库。输出 `PRAGMA user_version`、建表 SQL、列类型、主键、唯一索引、外键，**不导出数据或消息正文**：

- `session-pro.db` 的 AgentSession：核实 `(agent_id, groupId)`、`session_id` 唯一约束、groupId 的实际类型、空串／NULL 语义，环境如何选择文件。
- `home.sqlite` 的 Chat 和关联表：Chat ID 如何对应 agentId、groupId、sessionId；账号／环境、标题、项目、删除／归档分别是什么字段。Desktop 改名后到底读哪个标题？
- `opencode.db` 的 session、message、part：真实路径、schema 版本、字段和 JSON 嵌套方式，WAL 是否启用。不需要历史内容。
- 从代码整理 `Chat ID → agentId + groupId → sessionId + directory → account/env` 对应表。可用 `CHAT_A / AGENT_A / GROUP_A / ses_A` 作为一致占位值，不要输出真实标题／正文。

## 最后：运行身份与只读接口

- 记录 Desktop／CLI／内置 OpenCode 版本、安装根目录。记录网关和引擎的文件路径、PID／父 PID、创建时间、当前用户／Windows 登录 Session 是否一致、实际监听地址和端口；命令参数只保留 serve／hostname／port，不输出完整命令行。
- 先用进程归属找到可信 localhost 端口，再 GET `/v1/health`；只返回 service、userId、env、status 的字段类型及脱敏值。不要扫描未知开发服务。核实 Desktop、daemon、bridge 谁在监听，共同宿主是谁。
- 从代码或 OpenAPI 核实 `GET /v1/opencode/db/sessions/:id/messages` 的响应外层、分页、上限、时间戳类型；不读取真实聊天来试格式。
- 核实状态／SSE／停止的原生路由和字段；只查协议，不停止任务。说明能否从 trace 稳定关联精确用户 messageId 和 assistant.parentID。

请输出以下脱敏文本，可直接贴回外网：

1. `summary.md`：版本、确认事实、未知项、代码路径与行号，区分“代码确认／只读实测／推断”。
2. `protocol-shapes.json`：创建、指定目标发送、health、历史、状态的字段结构；示例注明是从代码整理的占位值。
3. `schemas.sql`：上述表的 DDL、索引、版本；不含 INSERT 或真实行。
4. `runtime.json`：脱敏进程树、身份关系和实际监听。

这一步只收集协议，不需要部署修复、不需要给现有工作聊天试发。之后的真实写入验收另行安排一次性测试聊天。
