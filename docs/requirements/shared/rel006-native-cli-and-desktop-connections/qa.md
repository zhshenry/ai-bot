# REL006 验收

## Codex 会话选择与回执同步

2026-12-30 · RC7 整合复验。两个目标中明确排除一个时，只接受另一个。两个目标均未排除时拒绝自行选择。英文要求继续原会话且不要新建时，保留续聊意图。6 组编号和链接检查、16 项隔离调度用例均通过，未接入真实账号。

2026-12-30 本地隔离验证。模拟模型尝试对独立问候复用旧会话、忽略用户指定的会话链接、在原会话归档后重发。校验宿主拦截这些请求，保留明确的续聊请求。分别替换 Bot、聊天、账号来源或撤销权限，确认迟到的回执不能写入。

在隔离服务中让模拟 Codex 创建会话后暂停回复。前台及经批准的后台请求均须在回复前写入原生会话编号，完成后保留同一条工具消息。组件测试核验回执与「应用会话」同步，禁止将后台作业编号用作会话编号。未操作用户历史或真实厂商账号。完整 Windows、安装和发布另验。

本机 Chrome 使用模拟消息加载实际卡片和侧栏。只有作业编号时显示 0 条会话，已创建、已受理、已完成和执行失败时各显示 1 条。五种状态均通过，渲染未发起额外的 API 请求。

## 续聊审批与归档回执

2026-12-30 本地隔离验证。模拟模型检查自动审核、直接询问及完全访问下的后台确认。核对实际审核请求、原卡参数和执行目录，验证真实参数冲突仍被拒绝，审批中切换来源或更换项目无法沿用原授权。模拟原生服务恢复已归档会话时，校验未发送、未自动解档、未创建替代会话。后台任务另验第一次提交前的归档回执和拒绝后的重复请求。

审批组件、聊天和任务回执使用模拟数据。主程序需更新，连接器包、目录、账号授权及原有绑定均无需迁移。真实厂商、完整 Windows、安装和发布尚未验证。

[v0.4.0-rc.2](../rel002-release-and-issue-workflow/release-v0.4.0-rc.2-20261228.md#rc-发行结果) 修复 Codex 刷新后重复显示连接设置的问题，独立 CLI 和桌面端保持分别连接。

## Codex 连接详情刷新

2026-12-27 · 使用单个模拟连接重复渲染。修复前第二次刷新出现两组设置，修复后 Codex Desktop 和独立 CLI 连续刷新五次各保留一组设置和一个状态插件。桌面端显示内置引擎，独立 CLI 保留原文案。使用模拟程序路径和模型，未更改账号、登录和授权。

[v0.3.0-rc.2](../rel002-release-and-issue-workflow/release-v0.3.0-rc.2-20261221.md#rc-发行结果) 已包含编程任务跟踪、会话概览和控制。Windows 主程序安装和升级已验收。第三方实机、企业环境与独立连接器上架另验。

## 七组应用的自动选择与后台委派

统一列表的组件测试核对「本机 AI 应用」只有一个标题，pi CLI、Hermes CLI 和 Grok Build 使用同一个网格。应用面板和产品来源选择共 50 项定向测试通过。

本地开发验证。已有四组应用加入新任务自动选择，新增 [TRAE CLI](https://docs.trae.cn/cli_agent-client-protocol)、[Qoder CLI CN](https://docs.qoder.cn/cli/acp)、[WorkBuddy Code](https://www.codebuddy.cn/docs/cli/acp) 的独立 CLI 来源。运行时依赖本机已安装、可用且已登录的程序。检测到配置目录不代表已认证。签到仍用原桌面连接。

- 中文 1060 和英文 375 宽度下，隔离浏览器核对三组单入口、详情切换、安装预览取消。未自动安装或修改用户授权。
- 隔离服务使用模拟 ACP 程序，验证新建、重启后读回和续聊。新任务双来源可用时优先 CLI，显式来源和已有会话固定目标，配置变化后拒绝重发。厂商若未提供会话读取或恢复能力，不能据此宣称历史互通。
- 主人直接对话可明确要求后台委派到可用的本机引擎。提交和控制单独确认，后台遇到交互不自行授权。单个服务最多同时运行 8 个任务，同一来源同一项目只接一个，24 小时超时。活动和结果限发起 Bot 及聊天，列表不带正文，按任务查询最多返回 4000 字符。进程内最多保留 32 项，服务重启不重放，已保存会话可通过原来源另查。
- 单测与隔离对话验证受理、完成通知、按来源撤销、精确追加、失败不重试及停止请求。无法实时追加时只排一条，上一轮成功且原会话与项目核验通过才续发。仅请求中断不能证明原生任务已停止。原生跟踪与当前聊天的后台活动分列，避免重复相加。
- 在同级 ai_bot_connectors 的 connectors 下新增 trae-cn、qoder-cn、workbuddy-code 源码。使用临时签名验证 30 个包。发布工具同时生成原 27 项目录与扩展目录 connectors-v2.json，撤销同步。官方源扩展目录返回 404 才尝试原目录，签名与防回退校验保持。未签发正式包或上传。
- 与 REL007 当前开发源码配套。真实账号、原生版本差异、多窗口、完整 Windows、安装升级与发布尚待验证。

2026-12-20 · [v0.2.4-rc.10](../rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) Codex 连接核对最近轮次，提供可选的状态插件。真实安装与账号行为另验。

## 编程任务跟踪与桌面会话发现开发验收

2026-12-21 · 本地开发版本。按已确认的[任务和边界](background-sessions-20261221.md)分阶段验证。使用临时数据目录、模拟原生程序和独立浏览器夹具，未使用个人账号或操控日常运行的应用。

| 阶段 | 已验证 | 验证入口 |
| --- | --- | --- |
| P0 | 单一及多来源查阅、拒绝权限、重名不合并、同一服务与轮次去重、超时和缺页标记、已有会话的项目复核 | `server/coding-overview.test.ts`、`server/codex-conversations.test.ts`、`server/drivers/pi-agent.test.ts` |
| P1 | 拒绝跟踪不落盘、取消、断开和重连、权限或项目变化、凭证过期和重复提交、回执丢失不重发、重启后原聊天一次提醒、新发现基线与分页 | `server/coding-sessions.e2e.test.ts`、`server/coding-sessions.test.ts`、`server/coding-watches.test.ts`、`server/native-cli-control.e2e.test.ts` |
| P2 | 初始零查询，手动刷新最近三行，最多并发两条。状态在 60 秒后过期，筛选计数从 4/1/1 变为 4/0/0。Esc 取消确认后保留详情。模拟停止只在确认后提交一次 | `src/components/ApplicationSessions.dom.test.ts`、`src/lib/application-sessions.test.ts` 和浏览器记录 |

- 中文浅色 1150 像素 · [列表](evidence/session-controls-20261221/list-1150.png) · [更多菜单](evidence/session-controls-20261221/menu-1150.png) · [详情](evidence/session-controls-20261221/detail-1150.png) · [确认](evidence/session-controls-20261221/confirm-1150.png) · [请求记录](evidence/session-controls-20261221/1150.json)
- 英文深色 390 像素 · [列表](evidence/session-controls-20261221/list-390.png) · [更多菜单](evidence/session-controls-20261221/menu-390.png) · [详情](evidence/session-controls-20261221/detail-390.png) · [确认](evidence/session-controls-20261221/confirm-390.png) · [请求记录](evidence/session-controls-20261221/390.json)

Claude 后台任务回查沿用原配置目录、任务、会话和项目标识。既有隔离程序会在查询间改变开始时间，开始时间只供显示。仍需真实厂商版本、桌面窗口、系统免打扰、完整 Windows 和安装升级验收。未发布。

## 编程任务跟踪与桌面会话发现原型

2026-12-21 · 仅核验[独立 HTML 原型](prototype/background-sessions-20261221/index.html)。离线无头 Chrome 使用虚构数据，覆盖 1440×930、1060×780、390×844、320×690 浅色以及 1280×860 深色。检查筛选计数、跟踪切换、查看全部、未核实会话只读、取消停止、追加、排队、单任务停止、移除和重置。未运行真实连接器，未验证实际通知或原应用控制。

[桌面全景](evidence/background-sessions-20261221/overview.png) · [更多菜单](evidence/background-sessions-20261221/menu.png) · [窄窗](evidence/background-sessions-20261221/phone.png) · [未核实详情](evidence/background-sessions-20261221/unknown.png) · [深色停止确认](evidence/background-sessions-20261221/confirm-dark.png) · [检查结果](evidence/background-sessions-20261221/checks.json)

## 委派审批和续聊保护

2026-12-21 · 开发源码，隔离服务与模拟引擎验证。未进入已冻结的 0.3.0-rc.1。

- 同一 Claude 命令行断开再连，旧审批失效，新连接可用，桌面来源独立。停用再恢复和更换安装包也会使原审批失效。
- Codex 和 Claude 保持会话编号、改动项目目录，自动绑定与续聊均拒绝。审批前记录项目，审批期间重新绑定到其他项目也不能沿用原审批。模拟 Codex 未收到恢复或发送请求。
- 断开、停用、换版后，工具输出和运行通知不再转发，新的子任务权限请求直接拒绝。已发出的任务只报告状态未核实，不切换来源、不自动重发。无法据此保证外部程序已停止。
- 真实账号、窗口同步与发行安装仍需另验。

## 本机 AI 应用按产品连接

2026-12-21 · 开发源码，依赖同一开发树的 REL007 安装包管理。未发布。

- 产品按连接来源分开保存。四组分别为 `codex / codex-desktop`、`claude / claude-desktop`、`grok / cursor-desktop`、`deepseek / deepseek-desktop`。旧 `cursor` 继续使用 Grok CLI 包，沿用原 CLI 内部选择与断开规则。Pi 与 Hermes 入口不变。
- 隔离验证产品名称、旧名称检索、来源优先级、连接数、原生深链、单独断开、配置切换、待批准时失效及派发后换版。新任务仅向 Bot 建议已连接的具体实例，仍按实际实例执行和确认。已有会话保留原来源。换版或环境改变后的迟到结果不作为成功依据。
- Codex 隔离服务测试覆盖 CLI 与 appServer 等原生来源查询和分页、原绑定、原生新建和历史回查。要求同一配置与可见历史。历史已保存不证明窗口已刷新或有任务运行。不读取屏幕。
- 使用临时数据和模拟包服务验证中文 1060 像素与英文深色 375 像素的列表及详情。选择 Codex Desktop、打开安装确认并取消，仅发出该包的准备与取消，没有安装和连接请求。首次窄窗启动找不到折叠侧栏入口，改为先进入列表再缩窄窗口复验。
- 未安装真实厂商程序或修改用户账号，未验证真实 Desktop 窗口同步、完整 Windows、安装升级与发布。

## Codex 会话状态与可选插件

2026-12-20 · [范围与任务](proposal.md#codex-会话状态与可选插件)。开发源码已接入，尚未发布。

- CLI 与 Desktop 的列表按每页至多 50 条、4 路并发、2.5 秒补查预算读取最近一轮的元数据。单条状态复用已知编号，无需绑定。只用 `includeTurns: false` 和 `itemsView: notLoaded`，旧版不支持就标明缺项。仅显式读取历史允许正文。原始列表仍保留会话标题。
- 在匹配的本机共享服务确认当前活动。历史中的 `interrupted` 缺少结束时间、服务未加载或失联均不证明停止。事件可迟到或乱序。只给同一配置、可核对的 ChatGPT 账号、原生会话和未核实结束的最近一轮补充近十分钟的线索，不授予追加、停止或续接权限。
- 本机用户在已连接的 Codex 详情中安装，再到 Codex 复核 Hooks，回到连接详情检查。使用官方 App Server 的 `plugin/install`、`hooks/list` 与 `plugin/uninstall`。不写入信任记录。新配置可能在下次会话加载时才生效。插件依赖 Codex 能启动 Node.js。信任已生效不保证每个进程均已加载。CLI 与 Desktop 使用同一配置时共享。插件独立于连接开关，停止收集请先移除。
- 只在本机数据目录的 `codex-status` 下保存插件文件、账号摘要和限长活动缓存。接收的事件只保留会话和轮次的组合哈希、白名单事件与时间。达到 256 KiB 时轮换，移除时清理活动与账号记录。旧事件不用于判定在线。没有屏幕读取。
- 使用 Windows 随附 Codex CLI 0.179.0-alpha.5.1、空的临时配置目录、模拟身份和回环模型测试安装、7 个 Hooks、信任、移除及跨进程状态。实测等待输入与审批时独立查询均为未加载，真实运行服务分别报告等待用户和等待审批。主动中断有结束时间，强制退出没有。模型请求失败后重试成功以本轮结束为准。首轮测试发现单条状态带有标题预览，收窄返回字段后重验通过。
- 连接、工具权限、查询、事件过滤、账号切换、路由及界面使用隔离测试。临时 AI Bot 服务验过未连接和非法请求，端到端测试覆盖先查状态再绑定、续接和重启。真实已登录 Desktop 及多窗口体验、不同厂商版本、完整 Windows 八片、安装升级和发布另验。

2026-12-19 · [v0.2.4-rc.9](../rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) 接入兼容的本机 Codex 服务后，改名和新建会话会回查本地历史。

## Codex 会话名称与窗口可见性

2026-12-18，开发验证。Windows 本机 Codex Desktop 26.1212.4238.0 的本地启动分支使用 stdio，观察到的原生 app-server 无共享监听参数。不能据此把独立进程改名、回查成功或打开深层链接当作侧栏刷新。未操作用户聊天、改写厂商数据库、抢占焦点或重启桌面。

- 用随附 codex-cli 0.178.0-alpha.5、隔离 CODEX_HOME、本地模拟模型和两个客户端验证共享服务。默认控制套接字可通过 app-server proxy 接入，两个客户端都能收到 thread/started、thread/name/updated，可以读到同一新名称和运行、停止后的状态。该实验未连真实桌面或用户账号。
- AI Bot 仅在本机默认控制套接字存在、数据源可比对时尝试共享通道。检查原生目录、可核对的 ChatGPT 账号、会话 ID、路径、项目、创建时间、提供方及加载状态。列表和详情只核对共享服务首批至多 100 个已加载 ID 中与本页匹配的前 10 条。没有匹配不能推断所有终端都空闲。
- 通过模拟 CLI、隔离文件与本地服务测试。未匹配时保持原有本地历史功能，已匹配但标题变化时拒绝覆盖。共享改名只提交一次，独立历史也确认新名称才报告已保存。新建后按原 ID 回读，历史暂不可见不影响已经核实的执行结果。工具回执中的 desktopSync 保持 unverified。
- 原生桌面实际可见性、不同版本与账号的兼容性、完整 Windows、安装和发行另验。

2026-12-17 · [v0.2.4-rc.7](../rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) Codex 原生会话改名、选模和续接占用提示已随版本交付，实际支持范围取决于连接端版本。

## Codex 续接与写入占用

2026-12-16 · 适用于通过 Pi 的 `run_cli` 调用 Codex CLI 或 Desktop 内置引擎。旧消息缺少发送阶段证据时仍保留原有判断。

本地定向回归 9 个文件、209 项通过，覆盖原生会话、Pi、共享控制、分页、卡片、上下文预算和预检选测。生产构建通过。扩大到 Codex 驱动套件时，Windows 拒绝为临时登录与配置文件创建符号链接，4 项失败。单独加载基线 `a3c4903c` 的 Codex 驱动与会话模块重跑，4 项同样失败。未改动登录目录策略或跳过这些断言。原始对照日志保存在本机 `.aibot-scratch/verify-evidence/rel006-writer/` 的 `cxmore.log` 和 `cxbase.log`。

- [x] 临时任务只传应用和任务。续接指定 `threadId`，新建指定 `newConversation=true` 和现有项目目录。工具定义和执行入口都检查互斥关系，混传时不绑定、不发任务。
- [x] 区分 AI Bot 内部互斥、原会话正在执行和恢复时的 `active writer` 拒绝。后者仅依据 `thread/resume` 的原生 RPC 错误判定。保留绑定，同一轮跳过对该会话的后续恢复请求。其他会话和下一轮可正常处理。没有直接删除锁、自动改建会话或强制转交。
- [x] 开始调用 `turn/start` 后，响应丢失按状态未核实处理。只有匹配轮次的终态能确认失败或中断。回执随工具消息保存，分页裁剪后仍保留原因。卡片和详情使用同一说明，查看会话只读。
- [x] 隔离验证覆盖错误参数、连续重复调用、不同目标、明确失败、丢失应答、被占用、恢复原会话、卡片展开和分页。界面使用合成记录，[桌面](evidence/codex-writer-20261216/cards-1320.png)、[窄窗](evidence/codex-writer-20261216/cards-390.png)、[详情](evidence/codex-writer-20261216/detail-390.png)。
- [x] Desktop 26.1212.4238.0 内置引擎、独立用户目录、回环模拟模型服务。先创建并绑定会话，再用另一进程恢复并保持打开。持有方显示 `idle`，独立查询显示 `notLoaded`，实际写入遭拒，模型请求计数保持 1。退出持有方后原绑定仍在，显式续接同一 ID 成功，计数变为 2。没有使用真实账号、原桌面窗口或生产模型。
- [ ] 后续核实真实桌面端的共享服务发现、来源和权限一致性、写入交接及版本兼容性。[官方 App Server 文档](https://learn.chatgpt.com/docs/app-server)描述显式监听和远程连接。现有 `app-server proxy` 用于连接可用的共享服务查询或控制指定活动轮次，不能据此判定任意桌面会话都接受新任务。本次未改发送通道。完整 Windows 候选、安装和发行另验。

## 原生会话改名

2026-12-16 · 通过 `coding_threads` 或 `codex_threads` 传入 `rename`、已定位的 `threadId` 和新标题。复用会话控制授权，Full 仍须确认。原生服务读回同一会话、项目、服务商与标题后才调用 `thread/name/set`，随后核对 `thread/read` 的 `name`。不拿预览冒充标题，不启动任务，不依赖共享运行服务。授权中目标变化会阻止写入，回读无凭据时标记结果未核实，不自动重试。

- 使用本机 Desktop 内置 Codex 引擎、临时用户目录和回环模拟模型服务，通过 AI Bot 的实际连接器验证创建、续聊选模、拒绝改名、确认改名和重新读取。会话编号、项目、服务商和模型保持一致，只有两次实际任务请求。独立原生协议验证还覆盖了进程重启后的标题。
- 关联 [CodeAI 改名与选模](../rel020-desktop-app-connections-and-checkin/qa.md#原生改名与选模)。同批隔离回归 8 个文件通过 231 项，另有 3 项既有用语待办。两个端到端文件通过 6 项。独立安装 CLI、真实账号、原窗口即时刷新及发行另验。


## Codex 会话选模（2026-12-16）

本次支持在原 Bot 对话中指定 Codex CLI 或 Codex Desktop 的下一轮任务。示例「查一下 Codex 的模型，给这个项目新开会话，用支持高推理的模型分析依赖」「继续刚才那条，换到另一款指定模型，用中等推理复核」。用户不需要复制已知的会话编号。切换随下一条实际任务提交，不发送占位消息。运行中追加、排队、停止和临时委派没有新增选模能力。

- `coding_threads` 和 `codex_threads` 的 `models` 复用对应连接与历史读取权限。分页读取原生 `model/list`，只返回可见模型标识、声明的推理强度和默认标记。目录不证明账号有额度或服务商能执行。
- `run_cli` 继续要求任务内容。新建使用 `newConversation` 和原有 `projectPath`，续聊使用已确定的 `threadId`，可分别提供 `model` 和 `effort`。未指定时按原有默认和续聊规则处理。不新增授权方式，不更改用户的全局配置。
- 保留原模型用于发起前的身份校验。连接器重新读取目标引擎目录，按原服务商执行 `thread/start` 或 `thread/resume`，核对返回的模型、供应商和续聊 ID，随后通过 `turn/start` 提交选择。不可核实、模型不可选、档位不支持或目标变化均拒绝，未知提交不重发。若新建已返回但模型不符，可能已有空会话，先核对原生历史。
- `configuredModel` 说明引擎确认的会话配置，`requestedEffort` 说明本轮请求的档位。不推断云端实际路由。原生服务重启后未指定强度可能回归默认，需要固定时每轮指定。协议依据见 [Codex App Server](https://developers.openai.com/codex/app-server/)。

### 本机验证

Windows、本机仅发现 Desktop 内置 `codex-cli 0.178.0-alpha.5`。核对本机生成的 schema，使用隔离 HOME、CODEX_HOME、SQLite、AI Bot 数据目录和仅回环的模拟 Responses 服务。首次在沙箱内仅确认选模与回读，未收到服务请求，之后在沙箱外用相同隔离策略重验。通过实际 `createNativeCliApps` 连接 Desktop 引擎，回环端观测如下。

| 操作 | 模拟服务收到的模型 | 推理强度 |
| --- | --- | --- |
| 新建，指定模型与强度 | gpt-6.3-astra | high |
| 在同一会话换模，指定强度 | gpt-6.2-sol | medium |
| 重新连接同一会话，不传选项 | gpt-6.2-sol | low |
| 另建会话，仅指定强度 | gpt-6.3-astra | high |

已回读原会话编号、项目、供应商一致。独立 CLI 使用隔离进程夹具。未调用真实模型、操作用户会话或验证原窗口刷新，独立安装的 CLI、真实账户权限、完整 Windows、安装与发行另验。

### 检查范围

- 运行 `pnpm exec vitest run --maxWorkers=1`，覆盖 `server/codex-conversations.test.ts`、`server/codex-conversations.e2e.test.ts`、`server/connector-capabilities.test.ts`、`server/native-cli-apps.test.ts`、`server/drivers/pi-agent.test.ts`、`scripts/testing/file-size-ratchet.test.ts`，6 文件 153 项通过。服务端 TypeScript 检查通过。先前扩展回归有 1 项普通工具调用参数数量失败，改为仅在有 WeLink 请求编号时透传第四参数，保留原有断言与审批。
- 原有关键契约已包含 Pi 和 Codex 原生会话测试。本次跨进程测试与能力断言均修改，已核对交接选测覆盖四个测试文件。通用服务包、完整 Windows 八片和真实安装分开验收。本地 `release:handoff` 的首份输入缺少同期新增的发布说明，已按新格式补充。开发交接以最终文件对应的回执为准。

2026-12-15 发行补记：Coding Agent 已知会话查询、实时状态和权限说明，以及已实现的 Grok／Pi／DSH／Hermes 原会话接入已发布；完整候选、安装和升级通过。真实账号／原窗口、支持版本及 Hermes 实机网关仍单独待验；Pi 隔离环境补修、原失败、只读定位和新增占用保护回归另有原件。 [v0.2.4-rc.4 发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。下文带日期的开发状态和原始边界保留。

2026-12-15 RC4 Windows 补验修正：30 秒夹具准备未解决问题，已撤回。只读诊断在两个 Node 版本定位为隔离环境缺少完整可信 PowerShell 模块路径；现只指定 Windows 自带 CIM 模块目录，保留生产占用检查、原 10 秒限时和取消条件。新增隔离子进程的外部占用／退出后续跑回归并固定预检；本地七文件双 worker 通过，准确新候选 Windows、安装与升级仍待验。见 [根因、失败与修复原件](../rel002-release-and-issue-workflow/evidence/release-v0.2.4-rc.4-pi-environment-20261215/manifest.json)。

2026-12-14 Pi／Hermes／DSH 增量：原生 Pi 新建和占用保护、Hermes 原网关会话管理／运行代次控制，以及 DSH 0.3.0-rc.1 原生只读历史／模型读取已完成实现和定向验证。真实 Pi SDK Bot 工具链、厂商源码／模拟协议、本机 DSH 真实只读样例、服务包和未验证范围分别见 [本次验收与 checked handoff](pi-hermes-dsh-sessions-20261214.md#实际验收与剩余范围)。本项未发版，不能沿用下方 RC3 的安装认证作为新功能验证。

2026-12-14 发行补记：Codex CLI 原会话控制及 Claude 后台状态／输出／停止已随 v0.2.4-rc.3 发布；准确候选 Windows、安装和升级通过，真实账号、版本条件及 Claude 前台消息继续独立验收。 [本次发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.3-20261214.md#rc-发行结果)。带日期的开发状态和失败原件保留。

2026-12-14 RC3 整合复核：旧历史读取失败的明确诊断在 RPC 共用化中丢失，已在只读边界恢复诊断与错误码；共享当前轮控制语义保持，50 项、类型与本项 Lint 通过。完整候选另验，原失败见 [发行证据](../rel002-release-and-issue-workflow/evidence/rc3-codex-history-20261214/manifest.json)。

## CLI 会话控制（2026-12-13）

在「应用 → 本机 AI 应用」连接对应的 CLI，然后与有该连接权限、使用 Pi 运行时的 Bot 对话。

| 连接 | 在 Bot 里能做什么 | 原终端条件 |
| --- | --- | --- |
| Codex CLI | 选择并绑定原会话，提交排队消息，按回执查队列 | 使用支持队列的 CLI。消息入队后由 Codex 决定执行时机 |
| Codex CLI | 查看当前轮、追加指令、停止这一轮 | 原终端和 AI Bot 使用同一个本机 App Server 默认套接字。用 `codex app-server --listen unix://` 启动服务，原终端用 `codex --remote unix://` 连接 |
| Claude Code CLI | 看后台状态、读取最近输出、停止指定后台会话 | 原终端输入 `/bg`，选择 CLI 报告的后台会话。Agent View 列表区分终端交到后台的会话和普通 shell 任务 |

Codex 操作放在 `codex_threads`，Claude 后台操作放在 `coding_threads`。每次写入先展示目标会话和操作，确认后再次核对连接和身份。Codex 实时操作使用当时的轮次 ID。队列回执、追加受理、请求停止和已停止分别报告。Claude 以连接配置、后台 ID、后台会话 UUID 与项目核对身份，启动时间用于显示和排序。停止后只补查状态，结果未知时保留可核对的标识。

隔离 Pi 走正常 Bot 入口，覆盖 Full 模式下批准与拒绝、未绑定拒绝、旧版队列方法、失去回执后的只读回查、过期轮次、旁路的厂商审批消息，以及 Claude 后台记录状态延迟。应用详情在中英文分别验证 CLI 和 Desktop 文案。Windows 上使用真实厂商二进制和隔离目录、本地模拟模型完成协议操作。Claude Windows 2.1.220 完成后台状态、输出和停止，前台消息仍待兼容版本和原终端授权验收。完整候选八片、真实账号与安装版另验，本增量未发行。

8 个定向文件合计 61 项通过。首轮交接发现首轮工具增加到 25 个，改为复用现有工具并压缩模型侧说明后，三个场景均恢复到 24 个工具，工具定义低于 21,000 字节，整轮粗估低于 12K。首次独立会话与状态测试的原件保留。类型、Lint、语言和构建通过。最终服务包从独立目录启动，回读了确认后的 Codex 队列和 Claude 后台列表。原始证据见 [真实 Codex 0.174.0-alpha.17](evidence/cli-session-control-20261213/codex-native.json)、[真实 Claude](evidence/cli-session-control-20261213/claude-native.json)、[服务包](evidence/cli-session-control-20261213/bundled-final.json)、[首轮失败回执](evidence/cli-session-control-20261213/handoff/receipt.json)。

实际在 Windows Claude Code 2.1.220 的隔离交互终端输入 `/bg`，后台记录出现并可读取原回复。该 CLI 分配了新的后台会话 ID。AI Bot 使用 CLI 返回的后台记录作为目标。另以独立运行中的会话验证停止和状态回读。见 [原终端交接证据](evidence/cli-session-control-20261213/claude-terminal.json)。

官方说明见 [Codex App Server](https://learn.chatgpt.com/docs/app-server#steer-an-active-turn)、[Codex 消息队列](https://learn.chatgpt.com/docs/cli/reference#codex-queue)、[Claude Agent View](https://code.claude.com/docs/en/agent-view#manage-sessions-from-the-shell)及 [Claude 跨会话消息版本条件](https://code.claude.com/docs/en/cross-session-messaging#availability)。

## 前次发行

2026-12-07 发行复核：本轮改动已随 [v0.2.3-rc.3](../rel002-release-and-issue-workflow/release-v0.2.3-rc.3-20261206.md#最终发行结果) 在 main 发布。准确候选完整 Windows 门禁、草稿与公开原件下载、真实 NSIS，以及 RC2／v0.2.2 内置 updater 自动重启与原便利贴 ID 保留通过。 原生会话管理、连接详情和能力词已发行；真实厂商账号、CLI 版本及原窗口历史／即时刷新仍按原专项边界验收。

2026-12-06 用户功能词修正：能力行使用「派发任务 · 查看对话 · 继续对话 · 停止任务」，DSH 为「派发任务 · 对话列表 · 停止任务」；用法明确停止仅限 AI Bot 派发的任务。仅八条中英文文案及对应哈希变化，原限制、连接和后端不改。49 项既有组件检查、语言和构建通过，隔离界面 44 个语言／尺寸组合通过，见 [本次汇总](evidence/native-agent-user-functions-20261206/checks.json)。未发布；旧固定词验收保留下方历史记录。

2026-12-06 固定功能词：能力行统一为「代码编写 · 问题排查 · 测试验证 · 会话管理」，DSH 最后一项为「会话列表」；仅改七种引擎的中英文能力字符串与哈希，原用法、限制和其他翻译均保留。50 项相关检查、语言校验及生产构建通过，隔离界面 44 个语言／尺寸组合通过，见 [原始汇总](evidence/native-agent-capability-terms-20261206/checks.json)。原手机接口 410 继续独立记录；未发布。

2026-12-06 后续文案精简：11 个入口均改为三行短说明，中英文正文平均减少约 75%，标签、DSH 条件及 Desktop 窗口边界加重。92 项定向检查、类型、语言、Lint 与生产构建通过，隔离 Chrome／Playwright 的 44 个语言／尺寸组合通过；原手机接口 410 继续单独记录。见 [当前精简版与截图](native-conversation-management-20261206.md#精简版当前)，未发布。

## 名称精简（2026-12-06）

用户要求将应用名称中的「（原 Cursor）」去掉。共用名称格式化处移除旧称，中英文 CLI／Desktop 的卡片、详情、连接操作标签与配置来源显示同步变更。`cursor`、`cursor-desktop`、`cursorAgent`、原程序路径及连接行为保持。同步更新原有名称断言，删除不再使用的旧称语言条目与哈希；没有新增测试文件或修改厂商协议。

`NativeCliSettings.dom.test.ts` 与 `PluginsPanel.native.test.ts` 共 50 项通过，语言校验和定向 Oxlint 通过。范围为显示文案与原交互的 DOM 回归，未重复厂商账号任务、像素布局或发行验收。原始结果见 [测试报告](evidence/native-agent-label-20261206/results.json)、[语言校验](evidence/native-agent-label-20261206/locales.log)、[Lint](evidence/native-agent-label-20261206/lint.log)。源码未发布。

## 此前验收记录

2026-12-06 连接详情文案：7 个 CLI 与 4 个 Desktop 均已补充中英文「能做什么、怎么用、当前限制」，原连接与配置行为保留。92 项定向检查、类型、语言、Lint、生产构建及隔离 UI 的 44 个语言／尺寸组合通过；欢迎页对已退役手机接口的原有 410 独立记录。环境、截图和边界见 [专项验收](native-conversation-management-20261206.md#连接详情说明)。源码与隔离界面已完成，未发布。

2026-12-06 其他 Coding Agent 会话增量：共用工具、Claude／pi 原生日志和 ACP 会话控制已完成本地实现，驱动兼容、实际 Pi 隔离服务、真实 Claude 内置引擎及打包专项结果见 [独立验收](native-conversation-management-20261206.md#实际验证)。此增量未发版；下方 RC2 记录只覆盖当时冻结的 Codex 会话与 DSH 检测修复。DSH 不回放历史、缺原模型元数据拒绝接续等限制不能当作已完成的历史读取。

2026-12-06：Codex 已有会话管理与 DSH 检测／启动修复已随 v0.2.3-rc.2 发布；准确候选完整 Windows、真实安装、公开文件与 RC1／v0.2.2 自动升级通过，见 [RC2 最终验收](../rel002-release-and-issue-workflow/release-v0.2.3-rc.2-20261205.md#最终发行结果)。本机原四项文件链接失败保留，Windows 驱动 336 项及会话管理 10 项通过；真实账号、模型与 Desktop 页面刷新待验收状态不变。

最新结果见 [2026-12-05 Grok Build 更名兼容](#2026-12-05-grok-build-更名兼容)。下方原来源隔离记录为 2026-11-29 的验收快照。

[2026-11-30 收尾复核](../rel005-upstream-retirement-and-identity/closure-20261130.md)：以本轮记录区分源码、隔离验收、真实账号、平台、交接和发布。

[业务目标与任务](proposal.md) · [结构化结果](evidence/verification.json)

## 交付范围

「连接应用 → 本机 AI 应用」分为 CLI 工具七项和桌面端内置引擎四项。每项有自己的连接按钮、状态、程序路径和模型刷新目标，沿用现有卡片与共享设置控件。

| 应用 | CLI 实例 ID | Desktop 实例 ID |
| --- | --- | --- |
| Claude Code | `claude` | `claude-desktop` |
| Codex | `codex` | `codex-desktop` |
| Cursor Agent | `cursor` | `cursor-desktop` |
| DSH | `deepseek` | `deepseek-desktop` |
| Grok / pi / Hermes | `grok` / `pi` / `hermes` | 无 |

自动检测和手动路径限定对应来源。缺少某个来源时，不能借用另一来源执行或读取模型。状态缓存绑定实际运行程序；固定程序失效时保留路径供修复，不自动替换。状态区按十一项本机连接统计，不把相同驱动的 API 连接算入。

可识别的旧桌面来源保留程序路径、环境和连接状态，迁移通过现有配置保存及备份机制落盘。迁移后的来源记录阻止后续自动换源；已断开状态不会重新连接。已有自定义实例 ID 冲突及未知配置格式保持原样，不覆盖或改写，需要所有者先处理冲突或配置。

两种连接复用厂商驱动，本机配置和登录可能共享。这里调用桌面应用附带的任务引擎，不接管已有桌面窗口或聊天。

## 检查结果

- 前后端 TypeScript、独立前端构建、变更模块 Oxlint 和中英文目录检查通过。构建输出未覆盖当前应用产物。
- 按文件取最后一次结果去重：426 项通过、2 项未通过、11 项按平台或既有条件跳过。最初六个相关文件的基线为 74 通过、0 失败；新增检查覆盖来源隔离、幂等迁移、独立连接、路径保存后断开、模型读取、Pi 委派、缓存程序身份、固定路径保护和配置保留。
- 保留的两项未通过断言：`place-status.test.ts` 中屏幕控制帮助文案仍指向「设置 → 这个应用 → 帮助」；`PluginsPanel.i18n.test.ts` 把所有 `data-app-tile` 都视为已退役应用。它们不属于本次来源逻辑；翻译文件在修改前组件快照下复跑仍为 4 通过、1 失败。未把本轮称为全仓回归全通过。
- 本机只读发现检查中，四家的 Desktop 程序均有候选；每项候选都符合所属来源。该检查不运行厂商任务，不读取账号凭据，也不证明账号可调用。

## 隔离界面与接口

使用临时数据、临时 HOME、假 Pi 模型及本仓真实界面。精确匹配的临时 Codex 程序路径被映射至仓库假 app-server，真实厂商账号未参与。Browser 插件及 Playwright 不可用，复用本仓隐藏 Electron/CDP 验证工具。

十项流程检查通过：启动时迁移并保存旧桌面来源；两组分别显示 7/4 项；各自连接及断开；来源候选过滤、Esc 取消及路径保存；跨来源路径拒绝；分别读取模型；搜索及空结果恢复；缺少引擎的错误反馈；430px 窄窗及展开长路径无横向溢出；将已保存本机连接配置载入新的临时服务后，断开状态及路径保持。

中文浅色、英文深色及窄窗截图均已人工查看：

- [中文分组](evidence/groups-zh.png)
- [英文深色](evidence/groups-en-dark.png)
- [中文窄窗](evidence/groups-narrow-zh.png)
- [窄窗展开桌面来源与长路径](evidence/desktop-narrow-zh.png)

原生系统选择器的方向键选择无法在隐藏 Electron 窗口中完成；选项过滤、选择变更及 Esc 取消分别验证，未把它记录为系统弹层键盘验收通过。Premium 的 Python 静态审计未运行，本机没有可用 Python；项目自身类型、静态、构建及运行检查按上文记录。

原始工具及日志保留在 `.aibot-scratch/verify-tools/native-app-split-20261129/` 与 `.aibot-scratch/verify-evidence/native-app-split-20261129/`。临时进程和数据已关闭清理，独立 UI 构建清理后保留截图与报告。当前开发依赖、现有构建、用户数据及其他工作区改动保留。本次未提交、推送、打包或更新已安装应用；后端实例定义需重启开发应用后加载。

本机重新运行界面核对前，先恢复独立构建：

```powershell
node node_modules/vite/bin/vite.js build --outDir .aibot-scratch/verify-evidence/native-app-split-20261129/ui-build
node .aibot-scratch/verify-tools/native-app-split-20261129/check-ui.mjs
```

## 2026-12-05 Grok Build 更名兼容

### 范围与结果

按用户要求，在 v0.2.2 正式版发布及「记忆优化」聊天完成后开发。本次源码与隔离验收完成，保存在本地 `dev`；未提交、推送或发布。其它聊天留下的记忆、协作及更新器改动保留。

- CLI 与 Desktop 卡片显示 Grok Build（原 Cursor），中英文搜索、详情、路径文案、完整名称提示和无障碍名称同步。原生 Grok 入口显示 Grok Build，引擎厂商归属使用 xAI。
- 保留 `cursor`、`cursor-desktop`、`cursorAgent` 和 `grok` 等既有标识；两种来源的程序路径及连接状态仍独立，不迁移、合并或改写用户登录资料。
- 旧日期版本继续走 Cursor 的 `acp` 与 `.cursor`；统一版 2.x 走已有 Grok 的 `agent stdio` 与 `.grok`。版本检测剔除凭据环境变量，只执行 `--version`，不自动登录、读取模型或开始任务。
- Desktop 发现同时检查 `Cursor`、`Grok Build`、`GrokBuild` 产品目录及 `cursor-agent`／`grok-build` 缓存。支持完整的 `node.exe` + `index.js` 和版本目录中的 `grok.exe`，跳过下载临时目录和不完整程序；新版优先，来源过滤继续生效。

官方依据：[更名公告](https://grok.com/news/cursor-is-now-grok-build)、[CLI 更新说明](https://docs.grok.com/build/whats-new)、[无界面运行与 ACP](https://docs.grok.com/build/cli/headless-scripting)。文档确认更名、2.x 版本与 Grok ACP 入口；新增目录别名属于兼容测试覆盖，不代表已观察到本机新版安装采用这些目录。

### 回归与构建

按每个文件最后一次结果去重：**19 个测试文件、426 项通过、24 项按既有平台或显式启用条件跳过、0 项失败**。这些是定向回归，不等同于完整 Windows 发布门禁。[结构化摘要](evidence/grok-build-20261205/checks.json) 记录各轮命令和修复前结果。

| 检查 | 最终结果 |
| --- | --- |
| 版本路由、Desktop 扫描、Pi 原生委派、Cursor 驱动及连接卡片 DOM | 5 文件，137 通过 |
| 原生配置、真实驱动 ACP 桩、模型与默认值、注册表、Grok 认证／会话／模型目录 | 10 文件，131 通过、24 跳过 |
| CI 变更范围与工作流选择 | 2 文件，141 通过；现有规则已覆盖受影响的 server/shared/src 文件，无需新增选择器 |
| 引擎卡片、图标、状态与归属展示 | 1 文件，9 通过 |
| 验收文档隔离规则 | 1 文件，8 通过 |
| `pnpm typecheck` | 通过 |
| 变更源文件 Oxlint、`git diff --check`、`pnpm i18n:check` | 通过；12223 个英文键的中英文目录完整，未重生成其它聊天的翻译来源哈希 |
| 独立前端构建 | 通过，位于 `.aibot-scratch/build/ui-grok-build-20261205`；保留既有 CSS `::highlight` 与第三方注释优化提示 |
| `pnpm test:packaged-server` | 通过；无依赖可达的包启动、13 个代理路径、MCP、doctor、备份、信任边界与桌面编译缓存均通过 |

首次回归暴露的旧日期／语义版本歧义、两条旧产品名称断言和配置名称列表已修正。扩展 Grok 会话测试曾从默认测试 HOME 的真实用户祖先目录读到本机 `.grok/config.toml`；该条收窄工具范围的测试现明确指定仓库工作目录，复跑通过。没有修改或削弱生产环境的配置继承校验。

真实驱动测试通过仓库 `fake-acp-cli.ts` 子进程完成 ACP 调用，验证统一版启动参数、原连接 ID、默认模型／模型覆盖、三轮会话延续、凭据环境及配置文件字节保持。另有单元检查确认审批和恢复游标原样传递。未以这些结果代替真实厂商服务或账号验收。

### 实际页面验收

Browser 插件不可用，使用本仓隐藏 Electron／CDP 容器、临时数据和密封服务。真实产品构建在自有回环地址运行；临时 CLI／Desktop 程序路径仅映射到仓库 ACP 桩。页面身份为 AI Bot，健康接口正常，六项流程检查通过，新增渲染错误为零。

验证了 7／4 项来源分组、中文别名及英文名称、鼠标连接和独立断开、2.x 配置读取、Desktop 路径编辑与 Esc 取消、旧名 Cursor 搜索、430px 单行名称与长路径无横向溢出。三张截图已实际查看：

- [中文宽窗](evidence/grok-build-20261205/cards-zh-wide.png)
- [中文窄窗及展开详情](evidence/grok-build-20261205/cards-zh-narrow.png)
- [英文深色](evidence/grok-build-20261205/cards-en-dark.png)
- [界面结构化结果](evidence/grok-build-20261205/ui-check.json) · [原生探测日志](evidence/grok-build-20261205/native-launches.jsonl)

密封服务禁用操作系统 Desktop 自动发现，所以完整页面只验证指定路径编辑；候选目录发现和来源过滤由扫描器与真实 React DOM 测试覆盖。未声称验证隐藏窗口里的原生系统选择弹层。页面连接阶段的程序日志全部为 `--version`，没有厂商任务调用。

复跑工具位于 `.aibot-scratch/verify-tools/grok-build-20261205/`，使用以下命令；它会关闭并清理自己创建的服务、Electron 和临时配置：

```powershell
pnpm exec vite build --outDir .aibot-scratch/build/ui-grok-build-20261205
node --experimental-strip-types .aibot-scratch/verify-tools/grok-build-20261205/check-ui.mjs
```

### 尚未验证的边界

本机发现的是旧 Cursor 存储目录和既有 Grok CLI；未安装或升级新版 Desktop。新目录和 2.x 引擎行为由隔离程序替身覆盖，真实新版安装、真实账号登录／模型调用、厂商 GUI 内原有会话的互通没有实测。本次不新增 Desktop 原生项目列表、规划页面或既有聊天管理能力。完整 Windows 发布门禁、安装包验收和已安装应用更新不属于本次完成状态。

## 2026-12-05 DSH Desktop 检测与启动兼容

用户截图中的「未检测到桌面端内置引擎」来自已安装的 AI Bot v0.2.3-rc.1。本机 DeepSeek Harness 0.2.2-rc.5 安装完整，路径为 `C:\Users\henry\AppData\Local\Programs\DeepSeek Harness`，附带 `resources\runtime\cli\bin\dsh.cmd`。在普通 Node 下，已有扫描规则能找到它；在 Electron 43.7.9 的 Utility 和 Node 模式下，常规 `fs.statSync(app.asar)` 将归档根呈现为目录，原代码要求 `isFile()`，误判为不完整安装。

同一判断在 `dsh.cmd` 启动解析中也存在，因此仅手动指定原启动器仍会受到影响。现在这两处共用物理归档文件判断：Electron 使用内置 `original-fs`，普通 Node 继续使用原文件系统；仍拒绝缺失归档以及实际名为 `app.asar` 的普通目录，保持安装完整性和 CLI／Desktop 来源边界。

| 行为 | 修正前 | 修正后 |
| --- | --- | --- |
| Electron 自动发现 | 完整安装被排除，候选为空 | 找到本机安装附带的 `dsh.cmd` |
| 启动解析 | 停留在不可直接 spawn 的 `.cmd` | 使用安装附带的 `DeepSeek Harness.exe`、原生 `cli.js` 和 `ELECTRON_RUN_AS_NODE=1` |
| 普通 Node 及其它来源 | 既有文件与来源检查 | 保持，归档判断只替换上述两处 |

- [x] 只读核对真实安装、版本、启动器和当前安装版的检测结果，保存修改前源码。
- [x] 在自有 Electron Utility 进程中复现，再验证本机同一安装的检测与启动解析；探针正常退出。
- [x] 增加真实 ASAR 的隔离回归，同时覆盖 Electron Utility 和 Node 模式、物理目录拒绝。
- [x] 完成定向回归、类型、lint、生产服务构建及打包服务检查。
- [x] 归档证据并同步需求入口与总表；未更改 DSH 安装、账户或当前运行应用的设置。

| 验证 | 实际结果 | 证据 |
| --- | --- | --- |
| 同一真实安装的 Electron 前后对照 | 修正前为空、修正后找到正确启动器，启动参数保留 | [修正前](evidence/dsh-discovery-20261205/before.json)、[修正后](evidence/dsh-discovery-20261205/after.json) |
| 实际 DSH `--version` | 在独立 HOME、DSH_HOME 和 AppData 中返回 `0.2.2-rc.5`，凭据环境变量剔除 | [版本结果](evidence/dsh-discovery-20261205/version-result.json) |
| 自动回归 | 5 文件、72 通过、0 失败；17 项按既有平台／启用条件跳过；新增真实 Electron 回归执行通过 | [原始结果](evidence/dsh-discovery-20261205/targeted-results.json) |
| 完整打包服务／真实 Electron Utility | 自有数据、密封发现、显式指向本机 DSH，API 返回 `available` 和 `0.2.2-rc.5` | [结果](evidence/dsh-discovery-20261205/bundled-result.json) |
| 静态及标准包验证 | 服务端类型、本次文件 lint、`build:server`、打包 smoke 全部通过 | [构建](evidence/dsh-discovery-20261205/build.log)、[打包 smoke](evidence/dsh-discovery-20261205/packaged-smoke.log) |

自动发现的实际 Electron 前后对照与完整打包服务的显式路径验证分别记录，没有把密封夹具当成操作系统自动发现。只验证程序识别、启动解析和版本，没有发送模型任务或使用真实账户。没有运行完整 Windows 发行门禁、提交、推送或更新已安装应用；当前安装版仍须后续包含修复的版本才能生效，无需重装 DSH。原始工具和中间结果位于 `.aibot-scratch/verify-tools/dsh-discovery-20261205/` 与 `.aibot-scratch/verify-evidence/dsh-discovery-20261205/`。
## 2026-12-14 Pi／DSH 原终端控制

2026-12-14 后续 Pi／DSH 原进程控制、Hermes 程序核查、权限与打包边界见 [原终端控制专项](cli-live-control-20261214.md)。该专项复用原连接和工具；不以控制插件的安装回执表示原进程已经就绪，不把消息受理当作完成，不代答原生审批。源码、隔离原生运行时、真实账号、完整 Windows 和发行分别记录。

## 2026-12-14 会话查询、目标与权限一致性

见 [实施与逐家范围](session-query-consistency-20261214.md)。回归覆盖已知 ID 内部关联、读取显式拒绝、只读不依赖执行／控制授权及损坏书签、原服务活动与历史 notLoaded／旧轮 interrupted 并存、分页覆盖、断线未知，以及审批期间任务结束阻止旧停止。真实 Pi SDK 读取模型实际收到的完整工具结果，HTTP 工具摘要仅是界面预览，不能用其截断文本充当协议正文。

最终 [交接回执](evidence/session-query-consistency-20261214/handoff-v3/receipt.json)同时收口前一批 Pi／DSH 原终端控制，保留旧轮失败／中断证据。实施、准确快照的本地检查、完整 Windows、真实厂商、安装与发行分别记录；本轮不发布。

## 2026-12-14 Grok CLI 统一入口与共享会话控制

实现、任务、真实协议与范围见 [本轮专项](grok-cli-control-20261214.md)。本机 Grok 1.0.30 配合独立 HOME、项目、socket 和本机假模型，生产模块完成改名、原轮次追加、停止和删除回读。特别覆盖追加后 `request_id` 已变而原主任务仍在执行的回执差异；停止按实际被取消的 prompt ID 与同一会话空闲确认。

Pi 真实 SDK 的隔离服务验证工具发现、Full 下确认、拒绝与权限撤销，并复验 Codex／Claude 原控制；界面验证合并后来源配置保留、连接计数、统一 Select、键盘、返回及中英文宽窄布局。最终交接、原始结果、截图和构建摘要均从专项链接，不用开发期结果替代准确候选的 Windows、安装或真实账号验收。

标准交接期间共用详情分区更新，首轮出现新旧结构混用的界面断言失败，原件保留。合并后的目录／来源选择 29 项及真实渲染已重新通过，最终交接状态见专项所链接的新回执。

