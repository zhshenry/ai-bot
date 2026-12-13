# REL021 · Pi 无正文结束与一次补答

2026-12-13：本增量已随 v0.2.4-rc.2 发布，准确交接、完整 Windows 及安装／升级结果见 [本次发行](../rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md#rc-发行结果)。下文 2026-12-10 的原始状态和失败保留；真实厂商账号与现场仍待验。

## RC2 语音兼容补修（2026-12-11）

首轮发行候选 `95a1fcc158fa97e49fef1edb67b8c2ecdc23179e` 的完整 Windows 报告发现仅语音回复被误判为空正文。本机原 12 项语音用例同样复现 1 失败；新增两项驱动断言也先复现附件存在时仍额外请求的问题。修复由宿主提供当前活动回合的已保存回复附件状态；Pi 仅在无正文且无已保存回复附件时补答，不根据工具名字或可伪造文案放行。

- [x] 保留修复前端到端与单元失败原件。
- [x] 驱动、语音、停止／失败与空回复兼容 5 文件 119 项通过，前后类型检查通过；工具禁用、失败暂停与原结果保留保持。
- [x] 新准确候选的认证交接、完整 Windows、安装／双来源升级与 v0.2.4-rc.2 公开发行通过。

[修复原件](evidence/rc2-voice-only-repair-20261211/manifest.json) · [本次发行记录](../rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md)。下文 2026-12-10 的原始状态及本机符号链接失败保持原样。

日期：2026-12-10。用户已授权实施。工作基线：dev `51a93f6f5520f182bcf44e4b44fdc510b1a01b07`，版本仍为 `0.2.4-rc.1`。

状态：已完成驱动复现、本地修复、专项／隔离服务与构建／服务包验证；完整源码交接未通过，独立复现出 Windows 符号链接权限阻挡。本增量未发布。完整发行候选、真实供应商和安装版另验。

## 问题与范围

工具成功后，模型可能返回 `stopReason: stop`，但最后一条 assistant 只有 thinking、空文本或空白，没有可见正文。旧驱动只检查错误、停止、授权及工具失败，因而把这种轮次判为成功。用户只能看到工具之前的开场白。

实际 SDK 驱动回归在修改实现前失败：`recovers a thinking-only end_turn after a completed tool without repeating the tool` 期望第三次补答请求，实际只有两次请求。测试使用本地合成 Anthropic SSE，经真实 Pi SDK 解析；不是供应商现场复现。

缺失正文可能来自模型服务、兼容网关或 SDK 转换；这次修复兜住应用层完成判定，不宣称已经定位 GLM 的供应商根因。activity 的原始创建时间也不能证明同一时间执行完毕，本次不据此改动自动审核顺序。

交付目标：显式人类轮次能从已有工具结果补出答复；补答最多一次且不能执行工具；仍失败时明确标记未完成，防止自动重跑造成重复操作。

## 具体实施

### 触发条件

使用现有来源契约 `SendTurnInput.contextRecovery === person`。主私聊在人类直接发言时设置它；群聊沿用服务端已有的人类来源判定。本次不扩展 wire、会话数据格式或授权范围。

同时满足下列条件才自动补答：

- SDK 终态为 `stop`，原始原因不是 `pause_turn`。
- 该条终态消息没有非空 text，也没有 toolCall；检查的是工具之后的终态，早先开场白不算结果答复。
- 没有停止、调用上限、现存错误、拒绝授权或末次工具失败。
- 本轮尚未进行无正文补答。

正常非空正文和显式静默标记保持现状，不推测自然语言的静默意图。自动来源和未标记来源保持旧行为；这不是覆盖所有后台静默任务的完成质量判定。

### 原轮补答

在现有 `finishTurn` / `prepareNextTurnWithContext` 接入一次继续，沿用原 turn、session、模型和已完成工具结果。追加运行时提示：只根据原请求和已有结果给出简短答复，信息不足则说明未知，不展开内部推理，不授予新权限。

将下一轮 SDK context 的可执行工具集合清空。此动作发生在 SDK 生成工具变更声明之前，使协议请求和实际执行集合同时不含工具。仅在最后 `prepareRequest` 清空 tools 不足以更改已生成的协议声明，回归也检查实际 HTTP body。

模型忽略提示而返回工具调用时，SDK 找不到可执行工具；`finishTurn` 随即结束并报未完成，不再生成下一轮。不是仅靠提示词防止重复调用。

补答成功后正常完成；该限制仅作用于本轮恢复，下一次用户显式继续时重新挂载获准工具，保存的结果仍能读回。

### 失败、停止与上层恢复

- 补答仍为空或试图调用工具：`ok: false`、`stopReason: error`，错误码 `serverError.model.replyMissing`。
- 补答遇供应商错误：保留原始错误、鉴权／额度标志，附上补答未完成的结构化错误码。
- 补答再次长度截断：不追加第三次补答，使用既有 `replyTruncated`。
- 预算不足或摘要错误：继续使用具体上下文错误码与原诊断。
- 用户停止：仍为 `interrupted`，不生成新的错误提示、不在停止后补发请求。
- `routine-recovery.contextPaused` 纳入新错误码；定时任务／主管故障恢复不自动重开整轮，主管仅报告。用户显式续聊仍可继续。

聊天历史、工具结果、用量累计和持久化路径沿用原机制。thinking 保持原通道，不复制成聊天正文；不增加新的顶部通知条或授权卡。

## 行为与兼容验收

| 场景 | 原行为 | 新预期 | 用例 |
| --- | --- | --- | --- |
| 工具完成后 thinking-only `end_turn` | 可能仅开场白却成功结束 | 原轮补答，工具只执行一次 | `server/drivers/pi-agent.test.ts`；隔离服务 |
| 三种协议空白正文 | 直接结束 | 最多补答一次，协议工具集为空 | 同一驱动测试 |
| 补答仍为空／新工具调用 | 可能成功或重复尝试 | 明确失败、无工具执行、无下一次推理 | 同一驱动测试 |
| 补答供应商鉴权失败 | 无专门保护 | 保留鉴权标志和原错误、上层不整轮重跑 | 同一驱动测试及恢复分类 |
| 补答长度截断 | 可能另走普通续跑 | 立即按既有截断错误暂停 | 同一驱动测试 |
| 用户停止、拒绝、工具失败 | 维持其终态 | 不补答、不绕过原决定 | 驱动与 HTTP fixture |
| 自动／未标记来源、静默正文、`pause_turn` | 原处理 | 保持原处理 | 驱动测试 |
| 失败后显式继续 | 依赖历史 | 读回原工具结果、工具重新可用 | 驱动持久化测试 |
| Auto 审核后真实 MCP 调用 | 审核后调用 | 授权与执行分离，补答不重复 MCP | `server/pi-empty-reply.e2e.test.ts` |

CI 沿用 `server/**/*.test.ts` 自动发现和服务端区域选择，新 E2E 属于已有可移植隔离服务集合；不增加平台白名单或跳过。无依赖、资源和数据格式变化；打包使用现有服务包冒烟验证。

## 实际验证与证据

- 驱动、定时恢复、主管恢复、完成状态和发送语言键：5 文件 233 项通过，见 [JSON 原件](evidence/empty-reply-20261210/core-regression.json)。
- 隔离服务的 4 个模式通过：补答成功 3 次主请求／1 次 MCP 执行，补答再次为空 3／1，拒绝 2／0，补答时停止 3／1。一个 E2E 用例内依次断言四模式，见 [测试原件](evidence/empty-reply-20261210/http-regression.json)、[实际请求与消息](evidence/empty-reply-20261210/http-requests-and-messages.json)和[隔离服务日志](evidence/empty-reply-20261210/server.log)。协议工具集合和实际 MCP 执行次数分别验证，辅助主管 Bot 使用独立 fixture 模型，避免与被测模型轮次混记。
- 前后端类型检查通过；本项 Oxlint 通过；`pnpm i18n:check` 通过。
- `pnpm build` 和 `pnpm test:packaged-server` 在准确源码交接中再次通过。服务包脱离 node_modules 启动、13 条代理路径、MCP、doctor、备份和信任边界冒烟均通过。UI 构建有现有 `::highlight` 和体积提示；本次不改引用界面或构建告警策略。
- [源码检查单](evidence/empty-reply-20261210/source-input.json)对应 [首轮 checked handoff](evidence/empty-reply-20261210/handoff-source/receipt.json)和[双 worker 重跑](evidence/empty-reply-20261210/handoff-source-attempt-2/receipt.json)。两次构建、服务包、CI 契约、源码守卫和 file-guard 准备通过；全部消费者未完成，回执均非 passed。首轮为缩短串行等待而中断，已出现链接相关失败；第二轮在独立确认宿主阻挡后停止，保留其原输出，不把主动终止当作产品测试通过。
- 自动消费者集合共 2115 个文件。原广泛检查已见备份、Codex 配置链接、记忆路径等失败；不据不完整输出断言每一条都是同一原因。两个未修改原用例的独立复跑均在 `fs.symlinkSync` 处报 `EPERM`，见[环境失败原件](evidence/empty-reply-20261210/environment-regression.json)。`server/workspace-backup.test.ts`／实现、`server/memory-store.test.ts`／实现、`server/drivers/codex.test.ts`／实现与上述基线的 Git diff 为空。
- 不导入任何产品代码的独立 Node 脚本，创建文件与目录符号链接同样失败，见[宿主能力记录](evidence/empty-reply-20261210/symlink-environment.json)。这是实际宿主条件，不通过修改本项实现、删测试或跳过权限断言掩盖。全部消费者须在具备对应权限的环境重新完成，不能将本次专项通过等同完整交接。
- [六项错误契约](evidence/empty-reply-20261210/user-errors-regression.json)通过；相关运行时／工具契约 34 文件 1152 项通过，反馈 Node 契约 41 项通过，见[独立报告](evidence/empty-reply-20261210/supplemental/report.json)与其原日志。此批次与核心专项有重叠，不相加为去重总数。
- 补验的发布工具首次由普通 Node 上下文启动，缺少 `npm_execpath`，出现 `Run this entry through pnpm`；`pnpm exec node` 也未提供该变量，原失败日志保留。该失败属于本轮验证启动方式，不能冒充产品回归；后续由正式 `pnpm release:handoff` 的文档／证据范围重新执行同一组发布工具契约，实际状态以该回执为准。
- 文档和证据的独立交接见[对应回执](evidence/empty-reply-20261210/handoff-docs/receipt.json)，其范围不包含替代未通过的全部源码消费者。
- [修改前复现摘记](evidence/empty-reply-20261210/reproduction.md)注明未另存原终端日志，不伪造原始失败报告。

保留原测试和交接输出，不以本地 loopback fixture 代表真实 GLM、远端现场、完整 Windows 候选或已安装应用。本次不发布、不修改供应商设置、不读取或写入个人 live 数据。

## 任务

- [x] 先添加实际驱动失败复现，再修复完成判定。
- [x] 接入一次无工具补答、失败暂停及原始诊断保留。
- [x] 覆盖三种协议、停止、拒绝、空白、异常工具和历史续聊。
- [x] 完成实际 SDK／MCP 隔离服务，拒绝和停止仍不执行多余工具。
- [x] 完成构建、服务包及语言检查。
- [x] 完成相关运行时／工具契约及反馈补验，确认本项源码字节未在检查期间变化。
- [x] v0.2.4-rc.2 认证源码 checked handoff 和完整 Windows 消费者通过；原本机 EPERM 保留。
- [x] v0.2.4-rc.2 完整发行候选和安装／升级验收通过。
- [ ] 真实 GLM／网关与原远端现场验收。
