# Codex 已有会话管理 · 2026-12-05

用户确认「那补上吧」：让自行创建的 Bot 读取、绑定并继续 Codex 中已有的对话，无需经过全局主 Bot。本轮覆盖 Codex CLI 与 Codex Desktop 内置引擎，保留其它 CLI 的临时委派。

入口仍是与使用默认 Pi 运行时的管理 Bot 对话。先在应用中连接相应的 Codex 来源，然后让 Bot 列出对话、读取指定项目、绑定用户选中的会话，再继续该会话。没有新增窗口或全局默认接收 Bot。

## 实现与兼容

| 行为 | 既有行为 | 本轮行为 |
| --- | --- | --- |
| `run_cli` 无 `threadId` | 新建独立临时会话 | 保留，原模型、身份、审批、工具活动与取消转发继续适用 |
| 查已有对话 | 没有入口 | `codex_threads` 的 `list`、`read`，支持分页；显式包含 Desktop 的 `appServer` 来源和全部模型供应商 |
| 持久绑定 | 无 | `bind`、`bindings`、`unbind`，按 Bot、连接 ID、原生历史目录隔离；一个 Bot 可绑定多个对话 |
| 继续已有对话 | 上层委派清空原生游标 | `run_cli` 显式指定已绑定的 `threadId`；继续同一原生 ID，写回原生历史 |
| 原会话模型和指令 | 临时委派注入工作指令 | 接续时使用原会话记录的模型、供应商、工作目录；不覆盖原指令，不注入管理 Bot 的人设、聊天历史或 MCP |
| 绑定权限 | 无 | 沿用 Bot 的 Ask／Auto／Full 和审批限制；访客不暴露入口，工具选择可独立禁用 `native:codex_threads` |
| 失败与中断 | 临时委派报错并释放进程 | 断连、未绑定、来源改变、忙碌或临时会话拒绝；不自动新建替代会话、不自动取消归档；消息提交后结果不确定时不自动重发 |

绑定文件存放于 AI Bot 数据目录中的 `codex-conversations/`，文件名由 Bot ID 摘要生成；原生历史仍由 Codex 维护。解绑只删除本 Bot 的关联。工具返回的历史是资料，不能作为管理 Bot 的新指令执行。

## 任务与必需验收

- [x] 确认官方协议与本机程序的会话列表、元数据、历史读取及续聊能力；保留修改前源码。
- [x] 增加有界只读 RPC、历史分页、绑定持久化、来源与 Bot 隔离。
- [x] 接入真实 Pi 工具、正常审批及原生驱动，保留一次性委派。
- [x] 隔离完整服务：自建 Bot 读取、绑定、续聊，服务重启后绑定保留并续聊同一会话。
- [x] 本机实际 Codex Desktop 附带引擎：独立 HOME／CODEX_HOME／SQLite 目录与环回 Responses 服务，原生创建一轮后续聊两轮，三轮都留在同一历史；原模型、会话专属指令及先前上下文保留。
- [x] 验证 ACK 丢失后不重发、绑定与续聊权限、断连、来源改变、跨 Bot 并发和取消后解锁。
- [x] 服务端类型及本次文件 lint 通过。
- [x] 受影响 Codex、Pi、原生来源与 CI 选择回归收尾；4 项文件链接失败在修改前源码上相同复现，单独记录。
- [x] 打包服务验收并归档专项结果。
- [x] 2026-12-06 随 v0.2.3-rc.2 发布，准确候选完整 Windows、真实 NSIS 与两条自动升级通过，见 [RC2 最终验收](../rel002-release-and-issue-workflow/release-v0.2.3-rc.2-20261205.md#最终发行结果)。Windows runner 中 Codex 驱动 336 项与会话管理 10 项通过，本机原文件链接失败仍保留原记录。

本机真实引擎验证发现：省略 `thread/resume.model` 会跟随当前原生配置的默认模型。实现因此显式传入原会话元数据中的模型；原生配置的默认模型改动后仍须保持原会话模型。旧版 Codex 若不提供原会话模型元数据，可以读历史，不能绑定或续聊；提示升级，不猜测模型。

## 当前边界

- 本轮使用 Codex 原生 App Server 和历史存储，没有操作 Desktop 窗口。Desktop 内正在打开的页面是否即时刷新未验收。
- AI Bot 内同一原生历史、同一会话的并行续聊会被拒绝；独立 App Server 的状态不能证明另一个 Desktop／CLI 进程空闲。使用时先结束原窗口中的当前任务，避免两边同时发送。
- 真实引擎的 Responses 请求只发送到自有环回桩，没有使用用户真实账号、凭据或真实聊天；不将此结果当作真实账号任务或 Desktop 窗口验收。
- 尚未覆盖其它厂商已有会话、跨机器会话、聊天删除、重命名、归档和项目规划管理。
- 本轮已随 v0.2.3-rc.2 完成发行门禁和发布；真实厂商账号及 Desktop 页面验收不因发行而扩大。

## 实际验证结果

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 最终定向回归 | 6 个文件，200 项通过，0 失败、0 跳过；涵盖 Pi、原生模型跟随、一次性委派、会话管理、完整服务重启及 CI 选择 | [原始结果](evidence/conversations-20261205/targeted-results.json) |
| 扩大的受影响回归 | 537 项：530 通过、4 失败、3 跳过；4 失败都在旧 Codex 套件的文件链接场景 | 失败基线见下文；之后两项新边界纳入上述最终 200 项 |
| 修改前源码对照 | 同一机器、相同 Windows 权限、相同用例：3 通过，原样复现上述 4 项失败 | [原始基线](evidence/conversations-20261205/baseline-results.json) |
| 实际厂商引擎 | `codex-cli 0.173.0-alpha.4.1`，来自 `OpenAI.Codex_26.1123.13983.0` 的 Windows Desktop 包；原生历史三轮同 ID、模型默认值改变后原模型保留、专属指令保留；管理 Bot 指令未进入原会话 | [原生结果](evidence/conversations-20261205/native-engine-result.json)、[验证器原件](evidence/conversations-20261205/native-verifier.mjs.txt) |
| 模型漂移复现 | 先实际复现省略模型导致使用新默认值，再修正并验证；原始失败保留 | [修正前结果](evidence/conversations-20261205/native-model-before-fix.json) |
| 打包后的专项调用 | 实际 Pi 经打包服务完成列表、读取、绑定、续聊、解绑五步，全部成功；原生桩保留种子和续聊两轮 | [打包结果](evidence/conversations-20261205/bundled-conversation-result.json)、[验证器原件](evidence/conversations-20261205/bundled-verifier.mjs.txt) |
| 打包标准与静态检查 | `build:server`、无仓库依赖的打包服务 smoke、服务端类型、本次文件 lint 通过；验证文档检查 8 项通过 | [打包 smoke](evidence/conversations-20261205/packaged-smoke.log)、[文档结果](evidence/conversations-20261205/docs-results.json) |

修改前基线为 `f96de2fd2bd064497cc79c282ce3ce769562df33`，Codex 源文件 blob 为 `8b19d6eee0cd357e9ba9d069db583800e4a24777`，与开工保存原件一致。对照仅将保存的原驱动和原用例复制为临时验证文件，测试后移除，没有切换分支或覆盖工作区改动。4 项失败分别是原实例环境隔离目录、原生来源重启后的目录，以及 Cloud home／hosted enterprise 的配置文件链接；失败处是当前 Windows 不允许创建文件符号链接导致的 `EPERM`／`ENOENT`，与新增会话路径分开记录。

真实并发探针也记录在原生结果中：另一个原生进程正在处理环回模型请求时，独立读取返回 `notLoaded`，因此不能把该状态当成全局空闲证明。探针没有发送第二条竞争任务；本轮工具说明已写明交接边界。

打包专项夹具初次使用依赖源码模块实例的 Pi SDK 跟踪钩子，不能用于 bundle；最终改用直接环回 completion 服务，从实际工具结果和原生历史验证整条链路，没有修改生产代码或放宽权限断言。原始尝试与最终日志保留于 `.aibot-scratch/verify-evidence/rel006-conversations-20261205/`。

本轮未提交、推送或发版；重启开发版后加载新增能力。已安装的 v0.2.3-rc.1 不因此自动获得更新。协议依据：[Codex App Server](https://learn.chatgpt.com/docs/app-server)。
