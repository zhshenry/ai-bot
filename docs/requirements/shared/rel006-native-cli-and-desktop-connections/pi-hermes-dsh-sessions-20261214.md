# Pi、Hermes 与 DSH CLI 会话接入

2026-12-15 发行补记：Coding Agent 已知会话查询、实时状态和权限说明，以及已实现的 Grok／Pi／DSH／Hermes 原会话接入已发布；完整候选、安装和升级通过。真实账号／原窗口、支持版本及 Hermes 实机网关仍单独待验；Pi 隔离环境补修、原失败、只读定位和新增占用保护回归另有原件。 [v0.2.4-rc.4 发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。下文带日期的开发状态和原始边界保留。

2026-12-14，用户同意在 Grok Build 增量后继续：先修 Pi 新建与会话占用保护，再接 Hermes 会话管理／运行控制，最后补 DSH 历史读取和原模型核验。本轮在根目录 dev 开发，不发布。

## 范围与完成条件

| 项目 | 已有行为 | 本轮目标 |
| --- | --- | --- |
| Pi 新建 | 共用新建入口复用 AI Bot 内部目录 | 原生新建使用原配置和原生历史目录，返回的 ID 可列出、读取、绑定、续聊 |
| Pi 占用 | 静态日志标为 notLoaded，仅限制本机 Bot 重复派发 | 明确日志不能证明空闲；接续前核对外部占用，不对未知活跃实例并发写入 |
| Hermes 管理 | ACP 历史与空闲恢复，未开放改名／删除／原任务控制 | 复用厂商命令和共享网关，绑定准确来源／会话，确认后写入并回查 |
| DSH 历史 | ACP resume 不回放正文，原模型缺失时拒绝绑定 | 用经核验的原生只读入口取历史与模型，再按同一来源恢复；缺证据的版本拒绝而非猜测 |

原连接和权限身份保留，复用 coding_threads／run_cli；不增加首轮工具。写入继续逐次确认，提交后结果未知时不自动重发。停止只针对核实的目标，不终止厂商共享后台。未核验的厂商版本不计作已支持。

## 任务

- [x] 保存修改前原件和共享差异到 `.aibot-scratch/archive/pi-hermes-dsh-20261214-before/`。
- [x] 核验 Hermes 官方网关身份、传输、状态、写入及回执；核验本机 DSH 0.3.0-rc.1 原生历史入口和模型字段。
- [x] Pi 原生新建／读取／绑定／续聊闭环及原配置保留。
- [x] Pi 外部进程占用保护；无法证明状态时明确拒绝。
- [x] Hermes 改名、删除、状态、追加、停止与来源／运行快照复核。
- [x] DSH 有界历史、原模型核验、恢复和不支持版本的明确诊断。
- [x] 隔离协议进程及真实 Pi SDK Bot 工具入口验证权限、确认、拒绝、断线和未知写入。
- [x] 定向类型、Lint、受影响测试及实际服务包启动。最终冻结检查与工具预算以标准回执为准。
- [x] 整理标准交接范围与检查。通过条件为 [checked handoff](evidence/pi-hermes-dsh-20261214/handoff-v3/receipt.json) 的 `status: passed`，不能以本文任务勾选代替回执。

## 验证约束

仅使用独立 HOME、数据目录、项目、假账号和回环模型／协议服务，不向用户真实应用发送验证消息。厂商源码、模拟协议、实际厂商程序、真实账号、完整 Windows 和安装／发布分别记录。厂商接口不符时记录 unsupported，不把夹具当作厂商协议。

源码变更包含对应断言、夹具、CI 选测和打包约束。共用目录中其他作者修改保留，本轮不切分支或清理他人工作。最终交接只冻结声明的产品文件，完整候选仍独立执行 Windows 八片及安装验收。

## 实际进度

实现和定向验证已完成，标准冻结检查结果以交接回执为准，未发版。

### Pi

原生持久新建沿用当前连接配置，目录按厂商规则编码绝对项目路径。普通临时委派仍使用原来的隔离目录。新建回传的会话文件必须位于所选原生目录，否则首条任务不发送。新建后的 ID 能列出、读取、绑定和继续；续聊保留原模型，不混入管理 Bot 的角色指令。

绑定和继续之前查询进程。只比对解析后的具体 Pi 程序，忽略自己的执行子进程；不会把普通 Node 进程一律当成 Pi。无法核验或发现同程序的外部实例就拒绝。这里是保守的进程保护：即使外部终端空闲也可能拒绝，需要关闭那个 Pi 进程；它不是原终端任务状态接口，也不是跨进程原子锁。不会据此宣称能插话或停止外部 Pi。

### Hermes

通过当前已连接 CLI 执行 `gateway attach --json --timeout 5`，不带 `--start`／`--recover`。由官方 CLI 向当前用户的原生服务申请一次性短期票据，然后仅连接同来源的回环 WebSocket。票据不写入 Bot 结果、日志或审批卡。

核对原生 profile、instance、authority epoch 和 `hermes-gateway-v1`；用 `session.resume` 的 `omit_messages: true` 取得有界快照，不把完整消息、工具原文或事件流塞进上下文。读取 `active_list`／`status`；改名、删除、追加指令和停止继续复用 `coding_threads`，不增加首轮工具。

每次写入，包括 Full，先展示明确目标并确认，然后重新读取快照。改名／删除带原生 revision，删除还带 execution generation；运行、排队或待审批的会话禁止删除。原生删除可能包含该会话的压缩链，审批会说明。追加和停止必须匹配当前运行代次；追加报告 `instructionQueued`，不把受理当完成。停止指定任务并保留队列 hold，不调用 gateway stop 或杀共享进程。拒绝代替原终端回答厂商权限问题。结果未知时保留核对编号，不自动重放。

当前依据为 [Hermes 官方 attach 实现](https://github.com/NousResearch/hermes-agent/blob/main/hermes_cli/gateway_runtime_cli.py)、`gateway/session_controls.py`、`gateway/session_local.py` 与原生 receipted mutation 实现。协议来源和文件指纹见 [protocol.json](evidence/pi-hermes-dsh-20261214/protocol.json)。尚无本机真实 Hermes 网关和真实账号验收；不支持此协议或不能核验项目的版本明确拒绝。

### DSH

本机安装包的内置 CLI 和 JSONL 读取模块实测为 `0.3.0-rc.1`，Session 格式为 v4。ACP 仍不回放历史，因此新增独立只读 worker：用同一 CLI 的 `--profile acp --dump-config` 取得组合后的存储配置，再由同安装源的厂商 `JsonlSessionPersistence.open(id, "read")` 读取。压缩、历史代际和格式校验由厂商模块处理；只接受已核验版本和明确的原生 JSONL 根目录，不执行配置中的任意 JS 表达式，不猜测 SQLite 或其他后端结构。

worker 由已验证 CLI 的 Node／Electron 运行时加载，独立随服务打包；不启动 Desktop 窗口或模型任务。限制运行时间、进程内存、读取字节和输出；比较读取前后 revision，核对真实文件在配置目录内。列表／正文使用带来源及 revision 的游标，跨页变化时要求刷新。正文只保留当前可见的用户／助手文字，不返回推理和工具内容；长消息分片，单页正文最多 8,000 字符，可继续读取。

首次使用尚无历史目录时返回空列表，不为读取而新建目录。首轮标准交接在打包检查阶段主动中断，以补齐这个边界后重新冻结；原回执和原日志保留在 `evidence/pi-hermes-dsh-20261214/handoff/`，不计为通过。

第二轮交接的类型、语言、Lint、服务包及 CI 契约通过，文件长度门禁发现 Pi 驱动超过 1,000 行，原件保留在 `handoff-v2/`。将目录选择和确认提取到原有 `pi-session.ts` 后，驱动保持在门禁范围内，125 项相关回归通过；没有放宽长度阈值。最终以 `handoff-v3/` 的准确文件检查为准。

标题使用原生标题投影，模型使用 `pending ?? lastUsed` 的原生选择投影，包括请求头记录。缺少原模型仍禁止绑定／续聊。通过同一入口恢复已选 ID，原生恢复失败不新建替代对话、不重发。旧版未经核验的存储不开放此读取器；原 ACP 列表仍可退回原路径。保存的历史统一标为 `liveStatus: unknown`，不据此判断外部任务已结束。

用 [DSH 官方完整 v4 样例](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/experimental/webworker-runtime/tests/fixtures/vfs-example/home/sessions/--dsh-workspace--/preview-turn-spacing/session.v4.jsonl) 与真实安装包的压缩写入器在独立 DSH_HOME 生成日志，再经产品入口列出／检查／读取；全部日志文件读取前后哈希一致。见 [真实只读结果](evidence/pi-hermes-dsh-20261214/dsh-native-read.json)。真实厂商模型执行、原窗口同步、其他版本仍待现场核验。

## 实际验收与剩余范围

- 受影响驱动与会话回归：13 文件、264 项通过；3 项按现有条件跳过，见 [原始报告](evidence/pi-hermes-dsh-20261214/integration-tests.json)。
- 新增 Pi 占用／Hermes／DSH 测试随标准交接重新执行，包含真实 Pi SDK 的 Full 确认与拒绝、来源／权限变化、运行代次变化、断线后未知写入不重试、只读历史分页与模型保留。
- 服务包移到仓库外启动，15 个代理入口均能解析；新的 DSH worker 从包内读取隔离契约库并确认源字节不变。该 smoke 不等同厂商账号模型执行。
- 本机 DSH 真实二进制仅在独立数据目录读取厂商样例；Pi CLI 与 Hermes 网关为协议／进程夹具，Bot 工具入口使用实际 Pi SDK。
- 尚未执行本增量的完整 Windows 八片、真实厂商账号／原终端现场、安装升级和发布；未授权本轮发行。

原始源码保留在 dev；共享文件中的其他作者改动保留，交接哈希覆盖整份当前文件，不把其他需求的功能归为本轮实现。最终确认与检查命令见标准回执。
