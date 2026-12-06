# 其他 Coding Agent 原生会话管理

2026-12-07 发行复核：本轮改动已随 [v0.2.3-rc.3](../rel002-release-and-issue-workflow/release-v0.2.3-rc.3-20261206.md#最终发行结果) 在 main 发布。准确候选完整 Windows 门禁、草稿与公开原件下载、真实 NSIS，以及 RC2／v0.2.2 内置 updater 自动重启与原便利贴 ID 保留通过。 原生会话管理、连接详情和能力词已发行；真实厂商账号、CLI 版本及原窗口历史／即时刷新仍按原专项边界验收。

日期：2026-12-06。用户确认扩展已有 Codex 方案：先 Claude，再 Cursor／Grok Build，随后 pi、Hermes，DSH 单独兼容。此轮为本地源码与隔离验收，未提交、推送或发布，不属于已冻结的 v0.2.3-rc.2 安装版内容。

## 使用流程与工具契约

在应用中连接相应引擎后，与任意使用默认 Pi 运行时且拥有工具权限的 Bot 对话：列出该来源的会话、读取指定聊天、绑定用户选中的 ID，再让 Bot 继续该会话。连接不自动选择项目或聊天，不需要总 Bot 中转，不操作已有桌面窗口。

- `coding_threads` 提供 `list`、`read`、`bindings`、`bind`、`unbind`，枚举当前已连接来源。绑定／解绑沿用 Ask／Auto／Full 与审批限制；受限访客不暴露工具。
- `run_cli` 保留原调用；没有 `threadId` 仍创建独立临时任务。有 ID 时只接受当前 Bot、当前来源已绑定的精确会话，重新检查原生记录与连接，再以原目录和原模型接续。
- 原 `codex_threads`、Codex 的 App Server 路径和 `codex-conversations/` 数据保持兼容。统一工具不能绕过旧 Codex deny；统一工具被禁用时旧别名也不能反向绕过。其它引擎绑定在数据目录的 `native-conversations/`，按 Bot、连接 ID 与规范化的原生历史目录隔离。
- 解绑只删除本 Bot 的关联，不删除或改写原生聊天。历史作为不可信资料交给 Bot，不作为新指令执行。续聊不注入管理 Bot 的系统提示、记忆或应用工具；厂商登录与供应商配置仍由对应本机引擎维护，不复制账号令牌。

## 厂商适配与能力边界

| 引擎 | 当前适配 | 验证边界 |
| --- | --- | --- |
| Claude Code CLI／Desktop | 有界只读原生 JSONL 目录与消息，官方 CLI `--resume`；读取原会话模型，续聊保留本机配置目录和项目规则 | 协议夹具及本机真实 Desktop 内置 Claude 2.1.197 通过；使用本地模型服务，无真实账号请求 |
| Cursor／Grok Build | 原连接按实际版本选择 ACP 驱动；通过 `session/list` 和历史加载查询，按能力恢复 | 真实 Pi＋协议进程通过；具体桌面 IDE 历史是否出现在该引擎列表、账号与窗口刷新未验收 |
| Hermes | 复用 ACP 列表、历史回放及恢复；失败不改默认供应商或新建替代会话 | 协议进程与服务重启通过；真实版本／自定义供应商的恢复仍需实际环境验收 |
| pi | 只读原生会话 JSONL，沿 parentId 读取活动分支；RPC `switch_session` 后确认实际文件，再设置原模型、发送任务 | 协议进程及服务重启通过；原生配置目录不替换为管理 Bot 的私有目录；真实安装 CLI 尚未实测 |
| DSH | ACP 列表与 `session/resume`；列表提供原模型时才允许绑定，按已记录模型续聊 | 不提供历史回放的版本明确返回不可读取。列表不提供原模型时拒绝绑定，避免 resume 使用当前模型路由；这类版本尚不能安全接续 |

ACP 列表返回实际协议的 `capabilities.read`／`capabilities.resume`，客户端分页限制最多 50 条且保留远端页内剩余项。协议“能恢复”不等于每条记录都满足安全绑定条件。历史查询不发送 `session/prompt`，拒绝所有引擎向客户端请求的执行／授权；需要历史回放的引擎会加载会话到查询进程，DSH 的无回放版本在读历史时直接拒绝，不为读操作做无用恢复。

Claude 的读取使用其原生日志格式和已连接的 CLI，未引入另一份 SDK 或内置运行程序。大量记录只在列表读有限头尾；正文有大小、条数和单条文本上限。只返回用户／助手文字，不转发思考块或工具输入；不把 subagent 日志当成独立聊天。pi 的列表不根据不完整日志猜活动分支模型，绑定前读取完整活动分支。路径穿越、越界链接、混合会话 ID、损坏日志和取消均有回归。

恢复失败、临时会话、原模型缺失、来源／连接变化和忙碌均拒绝，不猜目标、不自动新建替代会话、不自动重发。AI Bot 内同一来源／会话互斥；查询结果中的 `notLoaded` 仅代表本查询进程，不能证明另一个 Desktop／CLI 进程空闲。使用者应先结束原窗口中的任务，再交接。已有窗口是否即时显示新消息未在本次承诺。

DSH 官方另有 `/api/session.markdown` 和 `/api/session.export`，属于带 Host／Origin 和浏览器登录校验的 Web 服务，不是当前 ACP 连接的方法。本轮未新增这一独立连接，也没有读取私有存储猜格式。当前版本如果既不回放历史、又不提供原模型元数据，实际能力限于列出会话；读取和绑定分别明确拒绝，不能视为已完成完整接续。

## 行为变化与回归契约

| 原有预期 | 本次预期与兼容边界 | 对应验证 |
| --- | --- | --- |
| 非 Codex 的 `run_cli` 仅独立临时委派 | 不传 ID 保持原行为；精确绑定后可接续原生会话，保留模型、目录和原生规则 | `native-cli-apps.test.ts`、`native-conversations.test.ts`、真实 Claude 引擎 |
| 只有 `codex_threads` 与 Codex 绑定 | 增加共用 `coding_threads`；旧入口与旧绑定不迁移，禁用任一别名不能绕过限制 | `pi-agent.test.ts`、`codex-conversations.test.ts`、Codex 完整服务回归 |
| 普通委派允许按原驱动恢复策略新建或重试 | 显式原生续聊不新建、不重发；回报错误 ID 立即停止，后续事件不能误报成功 | 六类驱动的拒绝恢复用例、错误 ID 回执回归 |
| 厂商历史格式与协议能力各自不同 | Claude 有界日志、pi 活动分支、ACP 分页与能力探测；缺历史或模型时明确报告限制 | `native-conversation-files.test.ts`、ACP 边界及服务重启用例 |

CI 继续沿用 `scripts/ci-scope.mjs` 的 server 范围：选中服务端检查与打包服务，现有 Vitest `server/**/*.test.ts` 包含新增用例。本次没有缩小流水线范围。新模块通过现有导入链打入 bundle，打包五步调用和无 `node_modules` smoke 均验证实际产物；没有新增外部依赖或发行资源。

## 任务

- [x] 按用户纠正，将能力词改为连接后的具体操作：派发、查看／继续对话、停止任务；DSH 不概括为完整历史与接续。
- [x] 同步中英文及哈希，用法写清停止仅限 AI Bot 委派；组件与后端行为保持。
- [x] 本次八条文案通过 49 项组件检查、语言和构建，44 个隔离语言／尺寸组合通过，归档结果；未发布。
- [x] 复核原连接、Codex 数据与审批路径，保持旧工具和临时任务契约。
- [x] 共用会话工具、按 Bot／来源绑定、原生历史读取、能力探测与分页。
- [x] Claude、Cursor／Grok Build、pi、Hermes、DSH 的可用会话恢复与严格失败处理；原模型／目录和管理 Bot 上下文边界。
- [x] 原生历史边界、真实驱动、实际 Pi 服务重启、Claude 真实引擎与打包产物验证，见下表。
- [ ] DSH 无回放历史／缺少原模型元数据的版本：等待可验证的只读通道或单独兼容方案，未读取其私有存储猜格式，也不切换 SDK profile 冒充兼容。
- [ ] 其它厂商真实账号、特定桌面产品既有历史可见性、窗口即时刷新，以及本增量的完整 Windows 发行、安装和升级验收。

## 连接详情说明

### 精简版（当前）

用户纠正为「对于用户来说的功能」。当前 11 个入口使用「派发任务 · 查看对话 · 继续对话 · 停止任务」，DSH 使用「派发任务 · 对话列表 · 停止任务」；英文对应 Delegate tasks、View chats／List chats、Continue chats、Stop tasks。用法补明停止仅限 AI Bot 派发的任务。查看包括列出并读取受支持的原生聊天；继续仍需明确绑定和原模型信息；停止不能接管原窗口正在执行的任务。仅改七种引擎能力、共用用法及来源哈希，原限制、布局、连接和任务行为保留。

上一版「代码编写 · 问题排查 · 测试验证 · 会话管理」是用途概括，已被本段具体操作名称取代。下方固定词验收保留原始历史证据，不代表本次修正后的界面。

本次修正通过 49 项既有组件／语言检查与 Vite 构建；实际隔离服务和 Chrome／Playwright 检查 11 项 CLI／Desktop × 中英文 × 1280／430 宽度，共 44 组。能力词、DSH 保守范围、用法中的停止边界、原限制、返回焦点和原配置入口通过；浏览不触发连接修改。仅八条文案变化，其余翻译和限制与开工快照相同，不新增测试或后端能力。见 [本次汇总](evidence/native-agent-user-functions-20261206/checks.json)、[组件](evidence/native-agent-user-functions-20261206/results.json)、[界面](evidence/native-agent-user-functions-20261206/ui-check.json)、[中文](evidence/native-agent-user-functions-20261206/deepseek-desktop-zh-1280.png)、[英文窄窗](evidence/native-agent-user-functions-20261206/claude-desktop-en-430.png)。无新页面异常或意外 HTTP 失败，历史手机 410 仍单独保留；真实账号及安装版未重验，未发布。

固定词增量验收：50 项原有相关检查通过，语言校验与 Vite 生产构建通过；实际隔离 Chrome／Playwright 遍历 11 个入口×中英文×宽窄窗，共 44 个组合，逐项验证四个功能词和 DSH 分支、原限制、列表返回与配置入口。其他翻译和主要限制均与改动前一致，原欢迎页手机接口 410 单列，未发版。见 [汇总](evidence/native-agent-capability-terms-20261206/checks.json)、[组件结果](evidence/native-agent-capability-terms-20261206/results.json)、[界面报告](evidence/native-agent-capability-terms-20261206/ui-check.json)、[当前中文效果](evidence/native-agent-capability-terms-20261206/deepseek-desktop-zh-1280.png)、[英文窄窗](evidence/native-agent-capability-terms-20261206/claude-desktop-en-430.png)与[验证器](evidence/native-agent-capability-terms-20261206/check-ui.mjs.txt)。下方精简比例与截图保留此前三行布局改造的独立范围。

用户认为首版文字过多，要求精简并突出重点。当前详情仅保留「能做什么、怎么用、主要限制」三行定义列表，标签加粗，说明原生会话、绑定步骤与引擎条件；DSH 的原模型／历史限制及 Desktop 不控制窗口的说明单独加重。去掉重复的通用委派与交接长段落，中英文同步，原连接、权限、任务、模型配置与列表行为不变。

验证沿用首版的实际组件与隔离服务，更新原用例中说明标签的语义断言。92 项相关检查、`tsc -b`、定向 Oxlint、语言校验与 Vite 生产构建通过。Browser 插件未提供，使用运行时 Playwright 和已安装 Chrome 的隔离上下文，逐项检查 11 个入口×中英文×1280／430 宽度，共 44 个组合。三行说明、重点样式、无横向溢出、原配置可滚动访问、返回／Escape 焦点及浏览不触发连接均符合要求；正文长度较首版缩减 71.6%～77.0%，平均约 75%。

检查汇总与原始结果见 [检查汇总](evidence/native-agent-details-compact-20261206/checks.json)、[组件检查](evidence/native-agent-details-compact-20261206/results.json)、[实际界面](evidence/native-agent-details-compact-20261206/ui-check.json)。原欢迎页对已退役 `/api/phones` 的 410 继续独立记录，无新增未捕获渲染错误。CI 范围、依赖与后端行为未改；未运行真实账号任务、安装版或发行验收，未发布。

当前截图：[中文宽窗三行重点](evidence/native-agent-details-compact-20261206/deepseek-desktop-zh-1280.png)、[英文深色窄窗（已滚动）](evidence/native-agent-details-compact-20261206/claude-desktop-en-430.png)、[宽窗目录](evidence/native-agent-details-compact-20261206/catalog-zh-1280.png)、[窄窗目录](evidence/native-agent-details-compact-20261206/catalog-zh-430.png)。[验证器](evidence/native-agent-details-compact-20261206/check-ui.mjs.txt)保留。下方首版截图与报告作为历史对照，不能当作精简版界面。

### 首版记录

用户于 2026-12-06 要求将各引擎的实际能力写进连接应用。11 项入口共用现有详情组件，以引擎类型选择中英文文案，模型与配置之前展示「能做什么、怎么用、当前限制」。七种 CLI 与四项 Desktop 均覆盖；没有检测到安装时也可阅读。列表不增加说明、模型或版本控件，原连接按钮、模型刷新、路径设置、返回、Escape 与焦点行为保持原契约。

- 说明可交办编程、排查与测试任务，结果回到发起 Bot，操作沿用权限与审批；新任务需要项目目录，已有会话先列出、选定并绑定再继续。
- Claude、Codex、pi 分别说明本机聊天、原项目与模型、活动分支；Grok Build、原 Cursor、Hermes 说明引擎提供的历史与恢复能力边界。
- DSH 明确没有回放时无法读取、缺少原模型时拒绝绑定和续聊；Desktop 明确调用内置引擎、不接管窗口，不承诺全部 IDE 历史或窗口即时刷新。
- 浏览说明不探测用户历史、不发起连接或任务；本次没有改变后端会话、凭据与审批行为，也没有运行厂商账号任务。

| 原预期 | 新预期与保留行为 | 验证 |
| --- | --- | --- |
| 连接详情主要显示版本、模型与配置 | 配置之前补齐三类说明；逐引擎限制与 Desktop 来源区别可读 | 现有 `PluginsPanel.native.test.ts` 增补详情说明断言；隔离生产界面逐项核对 |
| 精简列表进入详情，连接由原按钮触发 | 列表不展开说明；浏览、返回与 Escape 不发送连接修改 | 原目录／设置用例、实际列表跳转与焦点恢复检查 |
| 中文与英文沿当前语言展示 | 新说明覆盖两种语言，保留原文本与哈希；窄窗正常换行 | 语言校验、类型／Lint、宽窄窗口与实际构建 |

CI 沿用 renderer／locale 检查与现有 `src/**/*.test.ts`，本次未改变范围选择或打包依赖。该文案增量未发布，未运行真实账号任务、安装版或完整发行门禁。

验证使用 `launchVerificationServer` 的隔离 HOME／数据与当前 Vite 生产产物，先确认健康接口 PID 属于自有进程，再打开目录。Browser 插件未提供，使用系统已装 Chrome 与运行时自带 Playwright 的新上下文，不安装依赖、不接入用户浏览器。临时 URL 与 PID 见 [原始界面报告](evidence/native-agent-details-20261206/ui-check.json)，服务在验证后关闭。中文浅色／英文深色分别检查 1280×1000 和 430×960。

| 检查 | 实际结果 |
| --- | --- |
| 相关组件、语言与文件大小门禁 | 92 通过、0 失败，见 [原始报告](evidence/native-agent-details-20261206/focused-results.json)。 |
| 页面身份、有内容、无框架错误遮罩 | 通过，打开实际 AI Bot 页面与应用目录，11 个入口均存在。 |
| 逐项说明、来源与语言 | 44 个组合通过；每项三段、对应引擎正文与限制正确，Desktop 额外边界仅在对应来源显示。 |
| 交互与布局 | 目录不显示说明或配置；点击详情不连接，返回和 Escape 恢复原行焦点。宽窄窗无横向溢出，窄窗能滚动访问模型配置，保留原连接操作。 |
| 控制台与网络 | 无未捕获渲染错误。5 次页面加载各有原有 `GET /api/phones` 410；仅此路径出现网络／控制台错误，其余严格检查通过，见下方说明。 |
| 静态与构建 | `tsc -b`、定向 Oxlint、语言校验与 Vite 生产构建通过。原有构建大分块提示保留，未为文案改动做额外拆包。见 [检查汇总](evidence/native-agent-details-20261206/checks.json)。 |

原有 410 来源已核对：`SimpleHelperIntro.tsx` 欢迎页仍探测 `/api/phones`，`retiredPhonePath` 与 `server/index.ts` 明确以 410 拒绝该已退役接口。调用文件和拒绝路径与 HEAD 一致，不是新增说明触发。本次不修改欢迎页或恢复退役功能；前两轮完整原始报告保留在 scratch，最终报告只单列此精确路径，未屏蔽其他错误。不能将界面验收表述为全应用控制台零错误。

截图使用实际组件与隔离服务：[中文宽窗 DSH Desktop](evidence/native-agent-details-20261206/deepseek-desktop-zh-1280.png)、[英文深色窄窗 Claude Desktop](evidence/native-agent-details-20261206/claude-desktop-en-430.png)、[中文宽窗目录](evidence/native-agent-details-20261206/catalog-zh-1280.png)、[中文窄窗目录](evidence/native-agent-details-20261206/catalog-zh-430.png)。验证器保留为 [原始脚本](evidence/native-agent-details-20261206/check-ui.mjs.txt)。

## 实际验证

| 检查 | 结果与证据 |
| --- | --- |
| 兼容驱动回归 | 782 通过、0 失败、12 原有跳过，覆盖 Claude、pi、Cursor、Grok、DSH、Hermes、原生委派与 CI 选择。见 [原始报告](evidence/native-conversations-20261206/regression-results.json)。之后的新会话保护修正由最终专项检查覆盖，不将重叠集合相加。 |
| 最终专项 | 99 通过、0 失败：会话读取、权限别名、原生恢复拒绝、错误 ID、分页、忙碌、Codex 兼容及大小门禁，见 [最终报告](evidence/native-conversations-20261206/final-focused-results.json)。 |
| 隔离完整服务 | 7 通过、0 失败：六类 Agent 均由实际 Pi 工具执行列表／读取（按能力）、绑定、续聊，服务重启后同一 Bot 继续，再解绑；Codex 旧链另作回归。见 [最终报告](evidence/native-conversations-20261206/final-service-results.json)。 |
| 实际 Claude 引擎 | 本机 Desktop 包内 `claude.exe` 2.1.197：原生创建一轮后续聊两轮，同一 ID；默认模型改动后 3 个请求仍使用原模型，项目规则保留，管理 Bot 人设不在任何模型请求中。见 [实际结果](evidence/native-conversations-20261206/native-claude-result.json)、[清理记录](evidence/native-conversations-20261206/native-claude-cleanup.json)。 |
| 打包服务 | 实际 bundle 与 Pi 运行时通过 `coding_threads` 完成列表、读取、绑定，`run_cli` 原会话续聊后解绑；5 项工具调用成功，原模型、目录及历史保留。见 [结果](evidence/native-conversations-20261206/bundled-result.json)。 |
| 静态与构建 | 服务端生产／测试类型、定向 Oxlint、文件大小门禁、服务端构建及无仓库依赖的打包 smoke 结果见 [检查汇总](evidence/native-conversations-20261206/static-checks.json)。 |

所有服务和会话变更在隔离 HOME、数据目录及 Electron 之外的自有进程中验证。实际 Claude 引擎的 Anthropic 请求只到自有 loopback 服务；其它厂商由合成协议进程承担，不使用真实账号、模型 API 或用户历史。验证器及服务日志原件位于 `.aibot-scratch/verify-tools/native-conversations-20261206/` 和对应 `verify-evidence/`；表中报告为原始副本，原生与打包验证器另保留 [原生验证器](evidence/native-conversations-20261206/native-claude.mjs.txt) 和 [打包验证器](evidence/native-conversations-20261206/bundled.mjs.txt)。

中间结果保留在 scratch：Pi 活动分支原模型选取曾被弃用分支影响，已修正；工具别名曾受 undefined deny 的解析影响，已补权限回归；Claude 拒绝测试的模拟进程未真正退出，修正夹具后未放宽断言。真实 Claude 验证先误用了 CLI 来源指向 Desktop 程序，又把 CLAUDE.md 只当系统段检查，分别修正来源与完整请求断言。实际原生临时数据在验证进程退出后按规范路径检查清理，原始结果中的 cleanupPending 由独立清理报告闭合。打包脚本的消息提交路由修正为现有 Bot API，未为通过验收改变生产路由。

## 协议依据

- [Claude 官方会话浏览示例](https://platform.claude.com/cookbook/claude-agent-sdk-05-building-a-session-browser)：原生日志、会话读取与恢复的能力边界。
- [pi 官方 RPC](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/rpc.md)：`switch_session`、`get_state` 及原生会话文件。
- [DSH 官方 SDK 服务说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/sdk/server/README.md)：恢复与历史读取有区别，SDK 恢复会记录初始化的模型路由；本次没有切换到该 profile。
- [DSH 官方历史导出说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/session-query/session-log-export/README.md)：Web 导出与 ACP 不是同一连接；只读 Markdown 导出另有登录与宿主校验。
- ACP 查询与运行继续使用项目已有的厂商驱动和能力声明，不将 SDK、CLI、Desktop 的会话存储互通视为当然成立。
