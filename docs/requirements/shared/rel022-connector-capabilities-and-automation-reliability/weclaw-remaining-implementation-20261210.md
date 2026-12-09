# WeClaw 剩余优化续接实现与验收

日期：2026-12-10（北京时间）。归属 [REL022](proposal.md)，对应 [完整方案](weclaw-remaining-plan-20261209.md)。

源码已整合回根目录 `dev`，本次完成可独立验证的实现与隔离验收。**真实厂商版本、接口和数据库结构仍待核验，不宣称员工助手实机七项能力全部完成。** 未更新安装版、提交、推送、打 tag 或发布。

## 1. 续接来源

Grok Build 临时工作树与根目录同基线 `1225a628ec1232b02c097e0d05b21940ca4248ac`，没有独有提交。55 项原文件逐项校验并备份，原始补丁、两次中断交接、4 项被忽略的验证资料保留。原临时工作树和分支已清理，当前仅保留根目录 `dev`。[归档记录](evidence/weclaw-remaining-20261210/grokbuild-original/preservation.json)；完整字节备份在根目录 `.aibot-scratch/archive/weclaw-remaining-grokbuild-20261210/`。

公共 MCP 入口按行为合并，保留根目录已有 WeLink 消息预算、状态维护、其他连接器和界面工作，未用临时工作树覆盖根目录。

## 2. P0–P6 状态

| 阶段 | 本次结果 | 待验边界 |
| --- | --- | --- |
| P0 | 检查安装位置、卸载注册信息、进程、资料目录及运行时；不探测未知 HTTP 端口 | 无可核验 Desktop，版本、`/doc`、网关、SSE、两个库的实际 schema 全部 pending |
| P1 | SID／登录会话／安装／PID／创建时间／监听的动态发现保留；可信网关再核对账号、环境；保存环境绑定 | 实际网关组件位置、健康字段和账号切换 |
| P2 | busy 不冒充指定任务运行；精确消息关联；多终态／后续分支保持未知；写失败不重放 | 真实执行、响应丢失和终态 |
| P3 | 分片 CRLF、快照竞态、旧来源作废、新 PID 重连、空闲后重建、退出清理通过 | 厂商事件字段、真实断线和重启 |
| P4 | 身份／物理路径／文件来源锚点；在线会话补充比对；只读事务、WAL、分页和条目裁剪 | 平面 schema 1 仅合成库通过，真实布局／schema 未知 |
| P5 | 保留十工具、旧会议和 CLI 语义；Bot／单工具权限、Full／定时确认和独立代理通过 | 真实 Desktop、安装和完整候选 Windows |
| P6 | 新范围哈希、实际命令和遗留由[交接回执](evidence/weclaw-remaining-handoff-20261210-attempt-3/receipt.json)记录；旧回执不覆盖 | 回执不代替厂商、完整 Windows 或发行验收 |

## 3. 修复要点

**身份与来源。** 保留 `whoami` 的 JSON／纯文本／框线解析。新连接保存 `WECLAW_BOUND_ENV`，不放宽通用 MCP 保留变量限制，也不改变原四个位置参数。同账号换环境也拒绝本次在线操作。旧连接没有环境绑定时，应重新连接后再建立可离线读取的来源。

网关先证明进程来源，再读健康响应；service 标记、候选端口或会话集合均不能单独证明实例。多实例、账号和环境冲突硬拒绝，不用离线历史绕过；没有可信网关的旧版本保留原渠道，增强检查如实未确认。

锚点绑定 OS SID、账号、环境、安装、物理资料目录及数据库文件身份。根目录 junction、路径逃逸、文件替换、首次离线无来源均拒绝。在线建立锚点还核对库中会话 ID 和目录，这是补充证据，不能代替可信进程或 Bot 权限。

固定的 `session-pro.db` Agent 映射仅在当前环境明确为 pro 时读取；其他或未知环境返回 `status-unsupported`，可继续使用在线列表的精确 sessionId，不猜测其他映射库。[环境拒绝专项](evidence/weclaw-remaining-20261210/mapping-environment.json)。

**任务结果。** `sessionStatus=busy` 只描述会话；指定任务须关联用户消息和 `assistant.parentID`。tool-calls 中间回复不是完成，多分支或冲突终态保持 unknown。已经完成的旧消息可与 busy 会话同时存在。发送后的未知结果保留消息编号；超时、403、写后账号校验失败都不能当成未发送，不自动重发。停止须读回 idle，只受理 abort 不报已停止。

**事件与退出。** 只在声明接口时使用 SSE，程序处理事件，不把原始流交给模型。修复跨块 CRLF／UTF-8、多行 data、无关字段、超大帧；缓存与竞态缓冲有界。消息保存事件本身不证明任务执行。断线清缓存，重新核验来源后取快照；迟到的旧来源结果作废。连接头及停读有时限，禁止重定向。无消费者后释放，后续可重建。

取消读取只取消本地等待，不向厂商发 abort。stdin 结束、进程终止和超大输入清理订阅。Windows `SIGTERM` 检查证明终止后的连接释放，不等同于 POSIX 信号处理函数执行证明。

**历史与预算。** 默认 20 条、最多 50 条，SQL 先分页；只读文本，不加载推理和原始工具载荷。文本和 part 数量设限，完整条目裁剪并说明覆盖范围。只读事务读取已提交 WAL，不迁移、不 checkpoint、不改日志模式。

`live` 不偷切历史；`auto` 仅在纯可用性失败时降级，取消、身份／权限冲突、错误 ID、超大结果和未知 schema 均不换源。历史返回 `source=saved-db`、`freshness=saved-history`、`accountVerification=cached`、`sessionStatus=unknown`；本页完整不等于全部历史或当前在线。

未接未经核验的网关历史路由，不猜测其他库布局。平面 schema 1 是当前合成适配契约，不是厂商已验证结构；未知结构拒绝不能被描述成实机能力已完成。

## 4. 实际证据

全部在临时 HOME／USERPROFILE、合成库、独立 HTTP／SSE、自有 Windows 进程中执行，没有操作真实对话、签到或办公账号。

| 检查 | 结果与原件 |
| --- | --- |
| 基线与复现 | 保留[原基线](evidence/weclaw-remaining-20261210/imported-baseline.json)、[事件／来源红例](evidence/weclaw-remaining-20261210/gaps-red.json)、[写后错误红例](evidence/weclaw-remaining-20261210/write-phase-red.json)，不把失败删成通过 |
| 核心兼容 | [124 项通过](evidence/weclaw-remaining-20261210/compatibility.json)；最终必测集合与额外契约见交接日志 |
| 工具与预算兼容 | [269 项通过](evidence/weclaw-remaining-20261210/contracts-final.json)，包含实际 MCP、会议材料、工具目录和上下文预算 |
| Pi SDK → MCP | [权限及确认通过](evidence/weclaw-remaining-20261210/permissions-third.json)：在线建立来源再读历史；应用撤权／单工具拒绝无泄露；Full 确认后仅发一次；定时拒绝后零发送 |
| 自有 Windows 进程 | [7 项通过](evidence/weclaw-remaining-20261210/runtime-sse.json)：IPv4／IPv6、错误来源／端口、多实例、同端口重启、新 PID SSE 重连及快照替换 |
| 类型／Lint | 服务端类型及本次文件 Lint 已通过；交接再次执行并保留退出码 |
| Electron 独立代理 | [实际 bundle 结果](evidence/weclaw-remaining-20261210/packaged-electron-first/result.json)：复制到仓库外，无 node_modules；10 工具、可选分页 schema、WAL、取消无 abort、环境变化拒绝写、stdin／SIGTERM／超大输入清理通过 |
| 完整服务 bundle | `node scripts/smoke-packaged-server.mjs` 已通过：独立服务器、13 个代理路径、stdio、CLI、备份及入口；交接再执行 |
| P0 与运行时 | [协议探测](evidence/weclaw-remaining-20261210/protocol.json)、[运行时](evidence/weclaw-remaining-20261210/runtime.json)：开发 Node v24.16.0／SQLite 3.53.0；Electron 43.7.9 的 Node v24.21.0／SQLite 3.53.4 |

CMO 附带的 CLI 文件存在，但 `--version` 不受支持，不能据此推断 Desktop 版本。安装位置、注册项和进程未找到可核验员工助手，不把模拟接口代替厂商证据。完整原件见[证据索引](evidence/weclaw-remaining-20261210/evidence-index.json)。

SSE 解析参考 [WHATWG 事件流规则](https://html.spec.whatwg.org/multipage/server-sent-events.html#parsing-an-event-stream)，只读 WAL 边界参考 [SQLite 官方说明](https://sqlite.org/wal.html#read_only_databases)。它们不证明特定员工助手版本的路由或 schema。

## 5. 交接及尚未完成的验收

使用新目录 [weclaw-remaining-handoff-20261210-attempt-3](evidence/weclaw-remaining-handoff-20261210-attempt-3/receipt.json)实际运行 `pnpm release:handoff`；准确文件范围、前后哈希、实际命令及退出结果以该回执为准，12 月 9 日两次中断原件保留。

采用仓库现行 schema 3：新增／修改测试、关键守卫、Node 契约、追加类型／Lint／代理检查仍本地执行；未修改的自动依赖消费者交给后续准确候选的完整 Windows 八片。矩阵是登记的后续计划，**尚未执行、没有 CI run，不将中断的 1,334 文件回归算通过**。发行器仍须重新认证同一候选的完整矩阵，本地回执不能授权发布。

下一项真实联调需要可核验 Desktop 安装：版本、`/doc`、网关进程及身份字段、SSE、两个库结构。之后以非敏感专用会话验证新建、发送、精确结果、停止、重启及离线读取。不支持版本标 unsupported，不换库或自动重发。完整 Windows、安装／升级与发行分开验收，本次不发版。

## 6. 使用者会看到的行为

授权给指定 Bot 后，它才可读取该连接允许的对话资料。在线复核身份；离线只能回看已核验过的保存历史，并提示实时状态未知。新建、发送、停止始终需要确认。异常结果未知时不擅自重发。以上是源码及隔离成果，真实员工助手支持版本仍待验。

第一轮新交接已保留为 [Lint 失败原件](evidence/weclaw-remaining-handoff-20261210/receipt.json)：本次验证脚本的一处表达式告警已修正，另四处旧验证资料告警未改原件。第二轮对本次完整范围执行 Lint，保留全部必需关键契约；全仓告警列入后续发行遗留。

第二轮在类型、范围 Lint、打包、链接和 CI 契约通过后，为收紧固定 pro 映射主动停止后续守卫检查；[停止记录](evidence/weclaw-remaining-handoff-20261210-attempt-2/stop.json)保留，不记为通过。第三轮针对加入环境拒绝后的准确源码重新交接。
