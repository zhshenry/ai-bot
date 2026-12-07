# WeClaw CLI 任务能力补充调研

2026-12-06。用户要求进一步确认员工助手作为 Coding Agent 的任务能力。本次只调研与隔离协议观察，未新增应用工具、未创建真实员工助手任务，也未调用真实模型。

后续于 2026-12-07 经用户确认完成模型查询及任务下发的本地实现和隔离验证，未发布，见 [接入与验收](weclaw-agent-20261207.md)。下文保留调研阶段的事实与范围。

## 结论

本机这份 CLI 已有「给默认 Agent 下发任务」能力，不是只能读取办公资料。AI Bot 当前尚未接入此入口；此前的暂缓不能解释为厂商没有任务下发接口。

| 用户操作 | 当前证据 |
| --- | --- |
| 查询可用模型 | `weclaw-cli agent models`；实际 GET `/v1/config/opencode/global/models`，CLI 将提供方的模型列表输出为 `providerID:modelID` |
| 下发编程任务 | `weclaw-cli agent task "任务描述" [--model "providerID:modelID"]`；实际 POST `/v1/agents/default/chat`，未指定模型时不附带模型字段 |
| 查看任务是否被受理 | CLI 解析响应的 `agent_id`、`trace_id`，打印 `Task accepted`；该回执不能当作执行完成或最终结果 |
| 列出既有编程任务、查询进度／最终结果 | 当前根帮助、`agent` 帮助及补全未公开对应命令；trace 是否可用于服务端查询尚未确认 |
| 指定已有聊天、新建独立界面聊天、取消任务 | 当前 `agent task` 只公开任务文字及模型参数；无已核验的聊天 ID、任务 ID 或取消参数，界面落点待真实服务验证 |
| 另发问题并流式获取回答 | `weclaw-cli compose "问题"`；这是问答入口，不能当成既有编程任务查询接口。本次观察到它调用 `/weclawCli`，成功解析真实回答流尚未验证 |

CLI 帮助说明任务交给默认 Agent，经 OpenCode 执行。隔离调用实际请求体包含 `text`、`mode: "task"`、本次生成的 `trace_id`、`requestContext`；指定模型时附带 `{providerID, modelID}`。请求中没有选定项目或既有聊天参数，不能由此声称已经能控制任意原对话。

```powershell
weclaw-cli agent models
weclaw-cli agent task "任务描述" --model "providerID:modelID"
```

`todo query/create/delete` 管理 WeTask 办公待办，`watch query/create/delete` 管理关注任务；它们不能替代 Coding Agent 执行记录／会话的查询和取消。`todo create` 的扩展参数还受本地服务提供的工具 schema 影响，离线帮助里的兜底参数不能当作完整生产参数契约。

## 本轮实际做了什么

- 读取 CMO vendor 中 `weclaw-cli.exe` 的根帮助、补全、agent、models、task、compose、todo、watch 与 faq 帮助；没有向真实员工助手发送指令。[帮助记录](evidence/weclaw-task-cli-20261206/help-audit.json)、[根命令](evidence/weclaw-task-cli-20261206/root.txt)、[Agent 补全](evidence/weclaw-task-cli-20261206/complete-agent.txt)。
- 只读分析本机二进制，发现并核验 `WECLAW_AGENT_PORT` 环境变量。启动自有随机 loopback 端口，将真实 CLI 的模型／任务请求导向该服务；HOME、USERPROFILE、AppData 和工作目录均隔离，不读取或复制登录凭据。[二进制线索](evidence/weclaw-task-cli-20261206/binary-api-hints.json)。
- 实际验证指定模型／默认模型两种任务请求及受理回执；非法模型不发送任务 POST，服务端返回 409 时 CLI 报错且只发送一次。模型列表使用自有响应成功解析。compose 的路由／请求体已观察到，但构造的 SSE 响应没有形成可见回答，不把零退出码当作回答流已经验收。[完整协议记录](evidence/weclaw-task-cli-20261206/mock-protocol.json)。
- 所有受理 Agent／trace、任务文字、模型和身份均为夹具内容。假服务关闭，没有真实任务入队、没有真实模型 Token 消耗；这些证据只证明当前 CLI 的命令及传输／回执行为，不证明真实员工助手已执行任务。

组件 SHA-256 为 `8181194ea6ffcea30c452744bb1dd9cf95e6f0bc78bdb08d7ecb12d1a2cf9d73`。本轮开始时本机 3008 端口无员工助手服务；已知安装位置、注册表和进程未找到可用服务。不能据此推断其它版本没有新增接口。

公开检索发现多个同名微信桥接项目，与本机华为员工助手 CLI 不符，未用它们的 `/new`、`/space` 等能力推断本机产品。AI Hub 中精确检索 `weclaw-cli` 命中技能规则及其测试，不是本产品任务查询／取消协议的证据；未将公共检索结果作为接口不存在的证明。

## 接入判断

「下发任务 → 返回受理 Agent／trace」可以作为一项独立能力设计接入，无需把它包装成完整聊天管理。本次没有实施该接入。返回时应明确“已受理、未确认完成”；超时或回执不确定时不能自动重发。

要补查询、续聊和取消，需要可运行并登录的员工助手服务或对应版本的协议文档，核验 trace 与任务／会话的映射、进度、结果、取消及界面落点。新增任务是否生成独立聊天仍需实测，不能把“发给默认 Agent”当作“新建可控会话”。员工助手代办 WeLink 登录保持原 pending 范围。

可复核脚本与本机组件摘要见 [检查汇总](evidence/weclaw-task-cli-20261206/checks.json)。脚本复制到 `.aibot-scratch/verify-tools/weclaw-task-cli-20261206/` 后运行，所有协议实验只用自有端口；不对默认 3008 发送业务请求。
