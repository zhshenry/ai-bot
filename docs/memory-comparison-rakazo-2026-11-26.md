# AI Bot 与 Rakazo 的记忆机制对比

日期：2026-11-26。AI Bot 以当前工作树为准，包含刚接入的内嵌 Pi Agent；Git 基线为 `134cc5f`。Rakazo 固定对照提交 `1b3a8b826f6a771a3b17f1e3992397f15d236b04`。

实施状态更新：本页对照表保留实施前快照。用户确认后的持续聊天召回与 Dream 适配已落地，当前规则见[记忆说明](memory.md#continuous-chat-history)，验证范围见[验收说明](verification/memory-layer.md#onobot-continuous-chat-adaptation)。

**两边都由产品宿主管理长期记忆，使用同一个 Pi SDK 不会让记忆机制自动一致。我们已有自动记录、归档、纠错和撤销；Rakazo 的主要不同是将长期文档与可选语义记忆服务分开。当前最需要适配的是“一 Bot 一条持续聊天”之后的历史召回和夜间综合整理。**

## 我们现在怎样记住事情

当前有三层内容，作用不同：

| 层次 | 保存内容 | 如何使用 |
| --- | --- | --- |
| 聊天记录与压缩摘要 | 用户消息、Bot 回复、活动和压缩记录 | 保留可查看的历史；上下文过长时用摘要与近期内容继续对话 |
| Pi 会话上下文 | SDK 消息，包括工具调用和结果 | 保存到 `DATA_DIR/pi-agent-sessions/<会话标识>.json`，支持下一轮和重启后继续执行；它不等于经过整理的长期事实 |
| 长期记忆 | Bot 的核心笔记、主题笔记、日志，以及用户 About me | 按预算加载、按关键词检索、通过自动维护和记忆工具更新 |

Pi 每轮使用宿主传入的系统提示；长期笔记仍由原来的 AI Bot 机制装配。调用 CLI 得到的结果会进入 Pi 的工具消息，CLI 自己的缓存、规则或记忆文件不会自动变成主 Bot 的长期记忆，仍需要主 Bot 或维护流程提炼。[Pi 执行和持久化](../server/drivers/pi-agent.ts)、[系统提示中的记忆装配](../server/index.ts)。

每个 Bot 的文件位于其数据目录下的 `workspaces/<botId>/`：

```text
MEMORY.md               核心记忆，每轮加载前 200 行或 24,000 字节
memory/<topic>.md       按项目、人物或领域组织的详细笔记
memory/archive.md       过期、被替代或移出的历史笔记
memory/log/<date>.md    日志
```

详细笔记通过 SQLite FTS5 全文索引检索，并补充主题标题和别名匹配。当前自动召回以文字匹配为主，没有在这条链路中计算向量。每轮最多注入四条笔记和四段其他聊天内容，总计最多 6,000 字符；核心笔记已经在提示中，因此不重复召回，归档和日志也不参加自动召回。[加载预算与文件索引](../server/workspace.ts)、[自动召回](../server/recall.ts)、[FTS 查询](../server/message-db.ts)。

## 与 Rakazo 的具体区别

| 对比项 | 当前 AI Bot | Rakazo 对照源码 |
| --- | --- | --- |
| 长期内容保存 | 本地 Markdown 为主，SQLite 保存检索索引；用户资料单独管理 | Markdown 文档内容保存在数据库的 MemoryStore，带修订记录，可导入、导出 Markdown |
| 默认加载 | 核心笔记按 200 行／24,000 字节加载，详细主题按需读取 | 加载 Bot 私有文档和 Space 共享文档，组合提示预算为 32 KiB，Bot 私有文档优先 |
| 默认检索 | FTS5、主题名称和别名匹配 | 内置 MemoryStore 的搜索是内容或路径的文字包含匹配；不能把它理解成默认已启用向量记忆 |
| 可选语义服务 | 当前自动召回链路直接连接本地文件与索引 | 另设 SemanticMemoryProvider，可连接 Supermemory、Serenity、Honcho、Hindsight、Mnemoverse；没有 Space 配置时不启用 |
| 自动学习 | 默认允许维护；安静两分钟或累计六轮后提炼事实，写核心笔记／主题；满足条件的个人事实可进入 About me | Bot 可调用 remember；接入具备 retainConversation 能力的服务后，可在完成一轮对话后提交学习，具体提炼能力由服务决定 |
| 整理和纠错 | 夜间清理过期、重复和矛盾笔记，保留来源与替代标记；另有跨聊天 Dream | 加载时处理有结束日期的笔记，remember 可以增删替换；外部服务的遗忘、反思等能力分别声明，并非每家一致 |
| 长聊天处理 | 根据上下文预算压缩，保存摘要与后续消息，再构造执行上下文 | 用历史游标和后台压缩任务管理；定义了 50 条压缩批次、50 条近期窗口及 200 条兼容窗口，并保留本地摘要。实际窗口随摘要和召回结果变化 |
| 修改与遗忘 | 编辑冲突检查、修改日志、符合条件时撤销；forget 可移除核心、主题、归档和个人资料中的相应事实，并防止被自动再次学回 | 数据库修订号与事务防覆盖；语义服务的逐条 forget 为可选能力，另有聊天清空后清除该聊天学习结果的流程 |

Rakazo 的基础文档层并不依赖外部语义服务；其本地压缩也不要求语义服务在线。启用服务后，自动召回仍取决于服务声明的能力和当前运行场景，并不是所有服务、所有轮次都执行同一种召回。[文档存储与修订](https://github.com/elie222/rakazo/blob/1b3a8b826f6a771a3b17f1e3992397f15d236b04/packages/memory/src/index.ts#L19-L115)、[记忆装配](https://github.com/elie222/rakazo/blob/1b3a8b826f6a771a3b17f1e3992397f15d236b04/packages/adapters/src/memory/memory-context.ts#L13-L76)、[32 KiB 预算](https://github.com/elie222/rakazo/blob/1b3a8b826f6a771a3b17f1e3992397f15d236b04/packages/adapters/src/memory/memory-context.prompt.ts#L5-L6)、[可选服务注册](https://github.com/elie222/rakazo/blob/1b3a8b826f6a771a3b17f1e3992397f15d236b04/packages/adapters/src/memory/memory-providers.ts#L12-L18)、[无配置时不启用](https://github.com/elie222/rakazo/blob/1b3a8b826f6a771a3b17f1e3992397f15d236b04/packages/adapters/src/memory/memory-provider-factory.ts#L179-L210)。

两边都把召回内容作为可能过时的背景资料，而不是新的用户指令。Rakazo 的可选服务支持学习对话，也不意味着它可以把对话中的任何一句话提升为指令。[我们的召回提示](../server/recall.ts)、[Rakazo 的召回条件与资料边界](https://github.com/elie222/rakazo/blob/1b3a8b826f6a771a3b17f1e3992397f15d236b04/packages/adapters/src/runs/assembly/run-assembly-history.ts#L225-L281)、[服务能力接口](https://github.com/elie222/rakazo/blob/1b3a8b826f6a771a3b17f1e3992397f15d236b04/packages/adapter-kit/src/interfaces.ts#L383-L424)。

我们的维护行为见 [现有记忆说明](memory.md)、[维护实现](../server/memory-upkeep.ts)、[遗忘实现](../server/memory-forget.ts)和[修改日志与撤销](../server/memory-journal.ts)。Rakazo 的行为见 [remember 的修订控制](https://github.com/elie222/rakazo/blob/1b3a8b826f6a771a3b17f1e3992397f15d236b04/packages/adapters/src/runs/tools/run-tools-memory.ts#L103-L149)、[按能力学习对话与清理](https://github.com/elie222/rakazo/blob/1b3a8b826f6a771a3b17f1e3992397f15d236b04/packages/adapters/src/memory/conversation-memory.ts#L27-L52)、[历史压缩](https://github.com/elie222/rakazo/blob/1b3a8b826f6a771a3b17f1e3992397f15d236b04/packages/adapters/src/runtime/context/history-compaction.ts#L34-L55)。

## 刚切换的 Pi 是否能继续使用我们的记忆

源码接线具备：维护流程通过 `sideJobs.text("memory", botId)` 获取后台文本调用；它优先使用实例的 `generateText`，新内嵌 Pi 已提供这一方法，且调用不挂载工具。压缩摘要也能使用这条文本能力。因此不能继续沿用“Pi 没有后台文本调用，只能清理过期和重复”的旧结论。[维护接线](../server/index.ts)、[后台调用选择](../server/side-jobs.ts)、[Pi generateText](../server/drivers/pi-agent.ts)。

`docs/memory.md` 中关于旧 Pi 引擎缺少该能力的描述需要后续同步。这里确认的是当前代码如何连接；尚未以新主运行时完成跨天真实对话的记忆效果验收。模型连接可用、记忆和维护开关开启，才会实际执行相应维护。

## 一条持续聊天带来的两个适配点

**第一，压缩后的当前聊天需要更直接的自动回查。** 我们的 `autoRecallPrompt` 明确排除当前 `threadId`，原本主要用于找其他聊天里的资料。改为一条主聊天后，如果某个旧细节没有进入长期笔记，也没有保留在压缩摘要中，不能指望这项自动召回从当前聊天找回来；需要通过历史检索工具回查。建议允许在当前聊天中检索已经压缩的历史区间，同时排除近期已加载内容，避免重复注入。[当前排除条件](../server/index.ts)、[压缩记录与摘要](../server/host/conversation-compaction.ts)。

**第二，Dream 仍然按“至少两条聊天”设计。** `DREAM_MIN_CONVERSATIONS` 为 2，输入按 thread 收集。一个新 Bot 即使在同一条主聊天中持续工作很多天，也仍然只有一条聊天，达不到条件。存在符合时间条件的旧聊天时仍可能触发，因此不是所有 Bot 都完全失效。建议以日期、任务片段或压缩区间组织 Dream 输入，不再要求用户新建多条聊天。普通的逐轮事实捕获、主题整理和夜间 tidy 不受这个数量条件限制。[输入选择与数量要求](../server/memory-dream.ts)、[触发检查](../server/memory-upkeep.ts)。

这两项是按现有条件推导出的产品适配问题，不代表当前所有记忆都不可用。

## 建议的调整顺序

1. 保留现有 Markdown、用户资料、来源、修改日志和遗忘机制，先让一条主聊天的旧消息自动回查与 Dream 输入适配持续聊天。检验跨天偏好、项目决定和旧工具结果是否能准确找回。
2. 补充新 Pi 的专项验收：重启后恢复、压缩后回忆、改口覆盖旧事实、遗忘后不再学回、Bot 间私有记忆隔离，以及调用 CLI 后由主 Bot 保存有效结果。
3. 再按需要引入类似 Rakazo 的可插拔语义服务。它有助于改善换一种说法时的检索，但会增加服务配置、调用成本和数据去向管理；默认本地记忆应独立可用。接入时分别展示召回、自动学习、逐条遗忘和反思的真实能力，不把接口存在等同于全部功能可用。

上述对比为实施前的源码状态。2026-11-26 用户确认后，已实施当前聊天压缩区间召回、带相邻原文的读取，以及按日期／任务片段组织 Dream；使用 Rakazo 固定提交中的批次游标与连续性检查算法，适配 AI Bot 的存储和权限接口。代码来源及修改声明见 `third_party/rakazo/`，当前行为见[记忆说明](memory.md#continuous-chat-history)。可选外部语义记忆服务未接入。

Windows 进入休眠后，本机 API 和后台维护会暂停；是否能在电脑休眠时继续工作，取决于有没有独立运行的服务器或 Worker。
