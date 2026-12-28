# REL025 · 本机 AI 应用连接能力对标与调度体验升级

[v0.4.0-rc.6](../rel002-release-and-issue-workflow/release-v0.4.0-rc.6-20261229.md#rc-发行结果) 已发布 Windows 预发布版。应用运行概览已支持按项目分组和收起会话。

[v0.4.0-rc.5](../rel002-release-and-issue-workflow/release-v0.4.0-rc.5-20261228.md#rc-发行结果) 已发布 Windows 预发布版，改进 Codex 运行概览、主子会话展示和连接器独立适配。公开安装及三条升级路径通过。

## 应用运行概览卡片

聊天中的运行概览每个应用独立成卡，桌面端与 CLI 保留来源。用可折叠的项目标题、数量和缩进浅底会话块显示层级。等待处理的任务优先，历史会话默认收起。卡片只呈现本次已授权查询的结果，未核实时不显示运行数为零。见[隔离验证](tasks.md#应用运行概览卡片)。

## Codex 双来源适配与运行总览

先迁移 Codex 的桌面和命令行连接。沿用原包和授权，按厂商返回的会话来源区分审核、子任务和普通会话。用户询问进度时先说明可核实的运行与等待情况，再说明独立窗口等覆盖缺口。

[选择、验证与尚未覆盖的场景](evidence/codex-rc5.md)

[v0.4.0-rc.3](../rel002-release-and-issue-workflow/release-v0.4.0-rc.3-20261228.md#rc-发行结果) 已发布 Windows 预发布版，涵盖18 个编程助手连接来源、任务状态与 Codex 桌面会话读取。完成公开安装和三条升级验收。

REL025 · [18 个编程助手来源复核](evidence/agent-host-rc3.md)完成宿主能力适配和隔离验证。厂商实机账号联调单独验收。

[v0.4.0-rc.2](../rel002-release-and-issue-workflow/release-v0.4.0-rc.2-20261228.md#rc-发行结果) 包含原生应用历史连接与自动签到授权兼容修复，厂商账号单独验收。

[v0.4.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) 已发布 Windows 预发布版，通过[完整回归](https://github.com/zhshenry/ai-bot/actions/runs/52040900992)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52047826701)和两条升级验收。企业部署、连接器分发与厂商账号联调单独验收。

2026-12-27 · 11 组均已有本地实现和隔离验证，18 个本机连接器包已在暂存目录验证。主程序已交接，厂商实机联调另验。适用范围：Windows 个人主机的跨界面与服务能力（服务端本机 AI 应用驱动、连接/额度采集与「应用」界面详情）。关联需求：[REL006 本机 CLI 与桌面端内置引擎独立连接](../rel006-native-cli-and-desktop-connections/proposal.md)、[REL007 应用目录与按应用组织连接器](../rel007-domestic-app-catalog-and-im-channels/proposal.md)。

[本机应用与连接器升级验收](evidence/rc04.md)记录了各组结果与当前限制。

RC1 后的[存量兼容复核](evidence/compatibility-review.md)覆盖 Hermes、Qoder CN、CodeAI、果办和三款签到应用。主程序修复已在本地隔离验证，待后续候选验收。后续先逐个评审 11 组编程助手，再分批检查其余 15 个连接器。

## 业务目标与范围

AI Bot 的主聊天坚持使用 Pi 运行时与「AI」页模型连接，每个 Bot 固定一条持续主聊天；Claude Code、Codex、Grok Build、DeepSeek Harness (DSH)、Pi CLI、Hermes、Qoder CN、WorkBuddy / WorkBuddy Code、TRAE CN、CodeAI、OfficeAce（果办）等本机 AI 应用继续定位为可授权工具。但对照同类开源工具 Orca（`stablyai/orca`，MIT License）及各家官方最新协议文档后，现有本机 AI 应用连接在原生能力完整度、审批链路简洁度、订阅额度可见性与原生会话快捷调度上存在明显差距。

### 核心产品原则（2026-12-22 确认）

1. **工具定位不变**：不把本机 AI 应用改为 Bot 主聊天引擎，不引入内嵌 PTY 终端模式，也不破坏「每个 Bot 固定一条持续主聊天」及按 Bot 授权的既有契约。
2. **完整保留原工具全部原生能力**：本机 AI 应用作为工具接入时，默认保留用户在原工具中的完整配置与能力（如 `CLAUDE.md`、rules、用户级 MCP、skills、原生后台任务与子智能体），消除早年“把 CLI 当主聊天引擎”时期遗留的强隔离阉割。
3. **权限边界仍由 AI Bot 把控**：应用可用范围、Bot 授权、高危操作审批（Ask / Auto / Full）和会话绑定归属仍统一在 AI Bot 内管控。

### 规划范围（逐 Agent 评审后分批落地）

- **第 1 站 · Claude Code（方案已定稿，见 [spec.md](spec.md#二第-1-站claude-code-连接改造方案已定稿)）**：
  - 协议与审批：引入官方 `@anthropic-ai/claude-agent-sdk`（或原生控制通道），淘汰外挂 `permission-proxy` 子进程与本地 socket；补全权限阶梯降级与表单/URL 类 MCP Elicitation；工具调用侧增加按连接短时热进程复用。
  - 配置与落盘：本机工具默认完整继承用户 `~/.claude`；一次性临时委派（`ephemeral: true`）补传 `--no-session-persistence`，避免污染 `~/.claude/projects/`。
  - 二进制托管兜底：采纳“本机已装优先 + 缺失/过旧时按 SHA-256 校验下载官方原生副本”。
  - 后台任务与原生会话：取消工具模式下对后台任务的一刀切禁用，透出后台任务/子智能体进度并保留外部 `claude agents` 接管；补齐原生重命名与会话分叉（不做带工作区文件快照系统的 Rewind）。
  - 订阅额度增强：继承 `~/.claude/settings.json` 代理、补分级 429/401 冷却与并发合并、补全 `limits`/重置券解析并在运行中捕获 `rate_limit_event`。
  - 保留优势：保留企业中转 Endpoint、AWS Bedrock、Vertex / Foundry 与访客受限模式。
- **第 2 站 · Codex（方案已定稿，见 [spec.md](spec.md#三第-2-站codex-连接改造方案已定稿)）**：
  - 配置与落盘：原生工具模式（`input.nativeConfig === true`）全面停止调用 `keepChatsOutOfCodexHistory`（一并修复 `newConversation: true` 误隔离 Bug 与 `~/.codex/AGENTS.md` 被排除失效的问题），直连真实 `~/.codex`，一次性临时委派依靠原生 `thread/start { ephemeral: true }` 不落盘；仅短命只读探测继续禁用 `features.plugins`，正式执行恢复用户已装的 Codex 插件。
  - 审批与 Elicitation：保留动态提权（`item/permissions/requestApproval`）、异步提问（`openAsyncQuestion`）、自定义 profile 与 `ask` 模式 `workspace-write` 默认行为；补齐审批 `acceptForSession`（含 MCP `_meta: { persist: "session" }`）、通用 MCP 表单/URL Elicitation 与 `threadSource: "user"`，并在 `full` 模式移除多余 `approvalsReviewer: "user"`。
  - 进程复用与外部会话控制：完整保留 `codex app-server proxy` 接管外部终端/桌面运行中会话（`active_list`/`status`/`queue`/`steer`/`interrupt`/`rename`）与可选 `aibot-status` 插件；修复 `native-cli-apps.ts` 用完即 `dispose()` 的冷启问题，激活热保活并引入同 `CODEX_HOME` 共享进程池（60s 空闲回收 + 按 `CODEX_HOME` 串行探测锁 + 变更淘汰）。
  - 二进制发现与免 Node 安装兜底：保留 `Codex CLI` 与 `Codex Desktop` 分卡展示；Windows 改用无子进程 `WindowsApps` alias + HKCU AppModel 注册表快扫（覆盖 `OpenAI.Codex` / `OpenAI.ChatGPT-Desktop`）；把 `openai/codex` 官方原生包免 Node.js 下载与自动跟进接入 `engine-standalone` / `ManagedRuntime`（仅作本机未装 CLI 时的兜底，外部已装仍保留 `codex update` 提示）。
  - 原生会话精准补充：在现有 70% 基础上补齐原生 `thread/fork` 分叉、改名遇 `rollout is empty` 时 `50ms / 200ms` 重试、`collabAgentToolCall` 子代理与跨轮次后台命令进展上报，并把已实现的 `thread/compact/start` 接到「应用」页原生会话菜单（不做文件级 Rewind）。
  - 订阅额度升级：保留分模型/`code_review_rate_limit` 解析；接入热连接实时 `account/rateLimits/updated` 推送与 `account/rateLimits/read` RPC / HTTP `wham/usage` 双通道（解决 Keyring 与过期 token 刷新问题），补 `spend_control.individual_limit`、429 `Retry-After`、3 次 401/403 指纹熔断，并将纯 API Key 登录明确识别为「API Key 按量模式（无订阅窗口）」不再误报登录失效。
  - 保留与延后边界：保留企业托管、自定义 Endpoint、Browser PKCE / Device Code 登录与 `planTokenBridge`；个人多号自动热切迁移、重置券消耗按钮与 Windows WSL 支持均暂不做，其中 WSL 记为后续按需扩展项。
- **第 3 站 · Grok Build（方案已定稿，见 [spec.md](spec.md#四第-3-站grok-build-连接改造方案已定稿)）**：
  - 协议、审批、Elicitation 与 Plan Mode：保留 AI Bot 从 Pi Bot 透传的权限档位（`请求批准 ask` / `代我批准 auto` / `自动执行 full`，驱动层保留 `edits` 兼容）到 Grok 原生 `--permission-mode` 的映射、`clientType: "extension"` 审批回退、会话白名单过滤与 `cancelTrigger: "ctrl_c"`；补齐 `_x.ai/mcp/elicit`（接入 REL025 统一 AI Bot 表单/URL 交互卡片）、`_x.ai/exit_plan_mode` 计划展示、`HookDenied` / `retry_state` 失败明细、原生模式 `xai.api_key` 认证兜底，以及消除 `native-cli-apps.ts` 用完即 `dispose()` 激活 `AcpHost` 热连接复用。
  - 后台任务与子智能体观测/停止：解除 `acp/core.ts` 对 `_x.ai/*` 通知的一刀切丢弃，照抄适配 Orca 追踪 `task_backgrounded` / `task_completed` 与 `subagent_spawned` / `progress` / `finished`，并接入 `_x.ai/task/kill` 与 `_x.ai/subagent/cancel` 精准单任务/单子代理停止（保留 `session/close` 兜底）。
  - 原生会话与模型目录精准补充：保留 AI Bot 领先的共享 `leader.sock` 外部会话 6 项控制（`active_list`/`status`/`rename`/`delete`/`steer`/`interrupt`）；补齐 ACP 标准 `session/fork` 原生分叉、原生会话压缩，以及从 `initialize._meta.modelState` / `x.ai/models/list` 动态读取各模型支持的推理深度（淘汰硬编码 `["low","medium","high"]`）。
  - 二进制发现与免 Node.js 安装兜底：补齐 `$GROK_HOME/bin` 发现；照抄适配 Orca 从 npm 平台包 `@xai-official/grok-<win32|linux>-<arch>` 直接 HTTP 拉取 + SHA-512 校验 + 内置 brotli 解压原生 `grok.exe` / `grok`，接入 AI Bot 现有 `engine-standalone` 底座（本机已装优先，补齐 Windows 一键安装空白）。
  - 订阅额度升级（打通 Grok Build 2.0 断层）：保留分产品用量与套餐名解析；识别 Grok Build 2.0 的 `cursor::session` 凭据并自动走带能力检测与并发合并的 `grok usage --json`；普通 xAI token 过期时先走 5 分钟冷却的 `grok sessions list` 静默续期再查 HTTP，并补齐 `x-userid` 头与 Free 账号防误判保护。
  - 旧版 Cursor 兼容与统一版过渡：保留我方 `Grok Build CLI` 与 `Grok Build (formerly Cursor)`（含 CLI + Desktop worker 识别）双入口优势，配合上述 2.0 凭据/额度兼容及 `grok update --check --json` 更新检测实现平滑过渡。
- **第 4 站 · DeepSeek Harness (DSH)（方案已定稿，见 [spec.md](spec.md#五第-4-站deepseek-harness-dsh-连接改造方案已定稿)）**：
  - 权限、沙箱与系统指令：通过启动期临时 Cordis `--patch` 插件干净注入 `ctx.systemPrompt.section`（不再污染用户首条消息），清洗宿主 `DSH_PERMISSION_MODE` 并按 Pi 3 档对齐 DSH 原生能力——`ask` 对应「工作区内修改」（`workspace-write` + `approval: ask`）、`auto` 优先启用 DSH 0.3 原生「自动审查 EXP」（临时 `--patch` 挂载 `@deepseek-ai/dsh-experimental-auto-review` 并设 `permissionPresets.set(session, 'auto')`，旧版 0.2.x 回退 AI Bot `reviewPiTool` 独立审核）、`full` 对应「完全权限」（`DSH_PERMISSION_MODE=danger-full-access` + `approval: never`）；同步修复 `acp/core.ts` 对 DSH `session/request_permission` 仅带 `toolCallId` 导致的审批卡缺命令详情问题。
  - 防历史污染与热进程复用：照抄 Orca 用临时 `--patch` 将模型探测与一次性委派（`ephemeral: true`）的 `session-persistence-jsonl.config.root` 重定向至私有临时目录并禁用 SQLite 索引，消除 `$DSH_HOME/sessions` 垃圾空会话；`native-cli-apps.ts` 按连接指纹短时复用 ACP 进程，避开每轮 ~1.6s+ 冷启动。
  - 配置继承、退役模型与表单交互：修正 `native-cli-config.ts` 按 DSH 真实 Cordis patch 顺序（`profiles/acp/cordis.patch.yml` → `cordis.patch.yml` → `profiles/desktop/cordis.patch.yml`）读取 `agent-default-model` 继承 Desktop 默认模型；默认模型更新为 `deepseek-flash` 并补退役模型自动迁移、保留空串 `""` 代表 Provider default 的 `reasoning_effort`、声明 ACP `elicitation: { form: {} }` 接入 REL025 统一交互卡片，以及精准错误分类。
  - 本地历史解码与外部控制合并双强：保留 AI Bot 领先的 `aibot-session-control` Host 实时桥接插件（`active_list`/`status`/`steer`/`queue`/`interrupt`/`rename`）与续聊前防抢写保护；淘汰绑死 `0.3.0-rc.1` 内部包的 `dsh-history-worker.ts`，照抄 Orca 改为纯本地流式解析 `$DSH_HOME/sessions/**/session(.vN)?.jsonl(.zstd)?`（支持 `v0..v4` 代次、串联 zstd、半帧容错、自动选最新代次与过滤子代理/系统注入）。
  - 账户余额查看：在 `plan-usage.ts` 与「应用」详情新增 DeepSeek 预付费余额采集（`GET https://api.deepseek.com/user/balance`），零额外配置复用 `$DSH_HOME/.credentials.yaml` / `.env` / `DEEPSEEK_API_KEY` 展示 CNY/USD 总余额及充值/赠送明细，并兼容 DSH 0.3 账号登录态不误报失效。
  - 安装与更新策略（方案 1）：保留 Windows `DSH CLI` 与 `DSH Desktop` 双发现；将现有私有 npm 一键安装（`engine-install.ts` / `engine-updates.ts`）从钉死 `0.2.2-rc.1` 升级为 `LATEST` 并把 `minNodeVersion` 同步为 `24.22.3`，改回用户本机已装优先、托管兜底；更新提示区分 npm 与 Desktop 内置版（不误导 Desktop 用户跑 npm），缺少 Node 24.22.3+ 时引导用户安装自带独立运行时的 DSH Desktop（装完自动识别）或安装 Node 24+。
- **第 5 站 · Pi CLI（`@earendil-works/pi-coding-agent`，方案已定稿，见 [spec.md](spec.md#六第-5-站pi-cli-连接改造方案已定稿)）**：
  - 配置直连、防落盘污染与系统指令：原生工具模式（`input.nativeConfig === true`）取消一次性委派的 `withOwnPiAgentDir`（`pi-own`）强隔离，统一直连真实 `~/.pi/agent` 继承用户的 `AGENTS.md`/skills/extensions/MCP；一次性委派（`ephemeral: true`）改传 `--no-session` 零落盘；系统指令改用 `--append-system-prompt <tempFile>` 干净挂载不再混入用户首条消息；模型探测补 `--no-tools --no-mcp`（Pi `>= 1.0.4`）并自动取消启动期 `extension_ui_request` 防卡死。
  - 权限三档对齐（反超 Orca 仅 Full Access）：利用 AI Bot 挂载的 `-e pi-mcp-extension.ts` 扩展在 `pi.on("tool_call")` 中按发起 Bot 当前权限档位对 Pi 内置 `bash`/`powershell`/`edit`/`write` 进行门控（`ask` 经 `ctx.ui.confirm` 弹 AI Bot 审批卡并尊重命令允许列表/会话记住、`auto` 走 AI Bot `reviewPiTool` 独立审核高危转人工、`full` 零拦截直接放行；只读工具默认放行，用户自定义扩展叠加生效）。
  - 协议补全、热复用与动态推理深度：激活按连接指纹的短时热进程复用（不再每轮 `killCliTree`）；补齐 `tool_execution_update` 流式输出、`auto_retry_start/end` 重试提示、超长帧头抢救（防止工具项卡死）、`editor` 多行弹窗接入 REL025 统一 Elicitation 卡片，以及按 `get_available_models` 返回的 `model.reasoning` / `thinkingLevelMap` 动态计算各模型推理深度。
  - 原生会话与外部控制合并双强：完整保留 AI Bot 领先的外部 Pi 终端实时控制扩展（`pi-control-extension.ts`：`active_list`/`status`/`steer`/`queue`/`interrupt`/`rename`）、树状 JSONL 读取与并发占用防抢写保护；补齐原生 `compact`（支持自定义压缩指令）、`--fork <sessionFile>` 原生分叉、`set_session_name` 重命名与 `@agegr/pi-web/session-liveness/v1` 扩展后台存活探测。
  - 凭据状态与免 Node.js 官方独立包托管（不做 macOS）：不强造 BYOK 订阅额度条，但修复 `snapshot()` 永远返回 `authenticated: true` 的误报，扫描 `~/.pi/agent/auth.json` 与环境变量识别已配置 Provider（并作目录缓存指纹）；接入上游 `earendil-works/pi` GitHub Release 发布的 `pi-windows-x64/arm64.zip`（+ Linux `.tar.gz`）与 `SHA256SUMS` 到 `engine-standalone` 底座，实现 Windows 免 Node 托管兜底（本机已装优先，同步将 `engine-versions.ts` 从 `1.5.0` 升级跟进）。
- **第 6 站 · Hermes（`hermesAgent`，方案已定稿，见 [spec.md](spec.md#七第-6-站hermes-连接改造方案已定稿)）**：
  - Windows 目录、Profile 与发现（不做 macOS）：Windows 默认主目录优先 `%LOCALAPPDATA%\hermes`（缺失才兼容回退 `~/.hermes`），解析 `active_profile` 落至真实 `profiles/<name>/`，在扫描目录中补入 `%LOCALAPPDATA%\hermes\bin` 与 `~/.local/bin`（兼顾官方 `install.ps1` 与 Hermes Desktop），并完整保留 `portable-hermes.ts` 便携版无壳直拉。
  - 零联网探针、防 `state.db` 污染与热复用：改用 `hermes acp --version` 本地秒级探活（校验 `>= 0.23.0`）；模型探测、记忆维护与 `ephemeral: true` 临时委派在私密空目录执行后调用 `hermes sessions delete --yes <id>` 清理记录（不向用户工作区写 `.hermes.md`）；启用短时热 `AcpHost` 复用消除 6–7s 冷启（保持不误杀共享 Gateway）。
  - 三档权限对齐与决策卡修复：`ask` 切 `default`、`auto` 保持 `default` 并接入 AI Bot `reviewPiTool` 独立审核（解决原退化为傻瓜 `ask` 的问题）、`full` 切 `dont_ask` + 命令安全底线；将 `clarify-*`、`model-confirm-*` 与标准 ACP `elicitation: { form: {} }` 全部收口到 REL025 统一交互卡片且在任何权限模式下绝不自动代答；补齐轮次中切 mode `-32603` 重试与超时卡自动收口。
  - 工具卡片与登录态：改编 Orca `normalizeToolUpdate` 从 `$ <cmd>` / `locations[0].path` 回填 `rawInput`（同步修复安全底线漏检）并解析 `terminal result` 输出与退出码；替换 `isAuthenticated: () => true` 为实查 `auth.json`/`.env`/`config.yaml`，并拦截未连 provider 文案转 `hermes model` / `hermes setup` 引导。
  - 历史直读、分叉压缩与保留 Gateway 实时外控：只读直查多 profile `state.db` 实现毫秒级历史列表（自动串联压缩链、折叠 `reset`、滤除子代理/工具行，ACP 列表作兜底）；补齐原生 `session/fork` 与 `/compress`（屏蔽 `/reset`）；完整保留 AI Bot 独有的 `hermes-gateway.ts` + `hermes-cli-control.ts` 6 动作实时外控（接入活跃 profile 修复）；应用详情展示活跃 Profile + Provider + 模型与上下文占比。
- **第 7 站 · Qoder CN CLI（`qoderCnAgent`，方案已定稿，见 [spec.md](spec.md#八第-7-站qoder-cn-cli-连接改造方案已定稿)）**：
  - 国内版双命令与路径修复（不做 macOS）：从 14 行 `product-cli.ts` 通用壳拆出独立国内版驱动，优先识别官网 `qoder.com.cn` 实际安装的 `qoderclicn` 并兼容 `qodercn`，Windows 扫描路径补入 `~/.qoder-cn/bin/qoderclicn`、`~/.qoder-cn/bin`、`~/.qoder-cn/entry`，配置目录支持 `QODERCN_CONFIG_DIR > QODERCN_CLI_HOME/.qoder-cn > ~/.qoder-cn`，补全安装与 `/login` 引导，同时完整保留既有 `Qoder CN Desktop` 独有连接器与活动签到能力。
  - ACP 协议补全与热复用：显式声明 `elicitation: { form: {} }` 恢复被 Qoder 静默关闭的 `AskUserQuestion`（统一接入 AI Bot 主聊天交互卡片）；将 stdio MCP 启动命令解析为绝对路径避免整轮被拒；一次性委派系统指令改走 `--append-system-prompt-file` 不污染首条消息；开启短时 `AcpHost` 热复用。
  - 模型目录、登录态与三档权限：通过 `qoderclicn --list-models` 离线建表（零历史污染）并补显示名到 ACP key 映射与 `settings.json` 监听；替换 `isAuthenticated: () => false` 为真实凭据检测；三档权限映射为 `ask` / `auto (reviewPiTool)` / `full (+ 安全底线)` 并支持已授权目录按需写入 `permissions.trustDirectories`。
  - 免冷启本地快读历史：复用 Claude JSONL 读取底座并兼容 Qoder `workspace-directories` / `runtime-config` 头记录，实现列表与预览 0 冷启动毫秒级读取，仅在本地文件异常时回退 ACP `session/list`。
- **第 8 站 · WorkBuddy（办公桌面端）与 WorkBuddy Code CLI（原 CodeBuddy）（方案已定稿，见 [spec.md](spec.md#九第-8-站workbuddy办公桌面端与-workbuddy-code-cli原-codebuddy双线拆分与升级方案已定稿)）**：
  - **官方双线拆分**：从 `NATIVE_PRODUCT_PAIRS` 解除绑定，应用目录并列展示 **`WorkBuddy`（桌面办公与签到）** 与 **`WorkBuddy Code`（编程 CLI，搜索兼容 `CodeBuddy` / `cbc`，配置沿用 `workbuddy-code`）**，互不抢占路由。
  - **产品 A · `WorkBuddy Desktop` 对标升级（WB1–WB5）**：详情页清晰区分本地只读/签到（免重启）与实时桌面控制三态；补齐 `tool_call`/`tool_call_update` 进度透传（配合跨 Agent `item.updated` 中间日志放行）、审批卡人话摘要 + `allow_always` + 对齐 Bot 三档（`ask`/`auto (reviewPiTool)`/`full (+ 安全底线)`）与统一提问卡；将全局单槽升级为按会话/任务并发 `Map`（对标 Qoder Desktop）；补 `active_list`、`openChat` 唤起原窗口、模型通道探测及签到/积分状态卡片整合。
  - **产品 B · `WorkBuddy Code CLI` 全面升级（W1–W5，不做 macOS）**：默认目录严禁显式注入 `CODEBUDDY_CONFIG_DIR` 保住 `~/.codebuddy.json` MCP；校验 `>= 2.121.0` 对齐原生 `default`/`auto`/`fullAccess`（旧版回退 `reviewPiTool`/底线）；零垃圾会话模型策略（5 稳定别名 + 真实会话动态吸收模型与 `thought_level`）；短指令走 `--append-system-prompt` 不污染工作区 + 热复用；纠偏 `Bash` 非零退出码误报成功与 `_meta` 工具名；接入 `session/steer`、`ExitPlanMode` 计划卡、`reactiveWakeups`、`/compact`、本地 JSONL 0 冷启快读与通用按 `sessionCapabilities.fork` 探测的 ACP `session/fork`。
- **第 9 站 · TRAE CN（Desktop + CLI，AI Bot 独有自查对标，方案已定稿，见 [spec.md](spec.md#十第-9-站trae-cndesktop--cli自查对标与升级方案已定稿)）**：
  - **产品 A · `TRAE CN Desktop`（TD1–TD4）**：解除 `peer-coding.ts` 对 `_activity` 的忽略透出中间进度（顺带惠及共用 `peer-coding.ts` 的 `Qoder CN Desktop`）；补 `openChat` 一键唤起原窗口并修掉遇到 `waiting-user`（审批/提问）直接中止任务的断点，改为等待提示卡自动续跟（实机若有稳定原生交互 API 则再升级直连卡片，绝不做 DOM 模拟点击）；补 `active_list` 巡检、连接状态分层与签到 `credits` 详情卡，并诚实标注双端历史独立。
  - **产品 B · `TRAE CN CLI`（T1–T4，不做 macOS）**：从 14 行 `product-cli.ts` 彻底拆出独立驱动，**修复当前错误的裸 `["acp"]` 参数为官方 `["acp", "serve"]`**（全局参数前置）+ `RUST_LOG=error`，补扫描目录与官方 `install.ps1` / 登录引导；按 `--permission-mode default` / `auto` / `auto|default + 安全底线` 对齐 Bot 三档（不盲目传 `--yolo`）；声明 `elicitation: { form: {} }` 恢复 `AskUserQuestion` 直达统一卡片；解析 `traecli.toml` 模型/推理深度与 `~/.trae/cli/` 凭据态，启用短时热复用与通用 ACP `session/fork`。
- **第 10 站 · CodeAI Desktop（`codeai-desktop`，AI Bot 独有自查对标，方案已定稿，见 [spec.md](spec.md#十一第-10-站codeai-desktopcodeai-desktop自查对标与升级方案已定稿)）**：
  - 完整保留持续连接与端口进程归属校验、7 天加密离线快照、原生 `tool_use_start/result` 与 `AskUserQuestion`、`models` 选模与 `model_fallback`、`openChat` 与侧栏同步 5 项既有优势。
  - 修复 `codeai-api.ts` 将 `agentSdkVersion` 编入 `binding.identity` 导致每次升级断绑清缓存的痛点，并补齐 `discovery.ts` 客户端版本号读取；透传 Bot 三档权限（`ask` 结构化人话摘要 / `auto` `reviewPiTool` 独立审核 / `full` 安全底线内自动放行），并将 `AskUserQuestion`、`ExitPlanMode` 及非标准提问全档位收口至统一交互卡片绝不自动通过；放宽 `codeai-models.ts` 引擎/模型限制并修复 `tool_use_result` 对象格式化 + 接入 `item.updated`；补齐 `active_list`、调研免重启深链打开通道，详情页透出脱敏版本/引擎/供应商摘要并接入原生会话轻调度台（不造假额度条）。
- **第 11 站 · 果办 OfficeAce（`officeace-desktop`，AI Bot 独有自查对标，方案已定稿，见 [spec.md](spec.md#十二第-11-站果办-officeaceofficeace-desktop自查对标与升级方案已定稿)）**：
  - 完整保留本地 + 云端双栖会话管理、云端写操作逐次人工确认与 `cloudTarget` 防竞态、以及 `trash-impact` 防误删保护。
  - 去除 `1.11.0` 三处硬编码死锁改为最低基线 + 接口契约探测与同账号升级保绑，并开放与其他桌面端一致的 `onDemand` 待机按需唤醒；修复 `peer-coding.ts` 中止任务时跳过取消果办的真 Bug（核实 `turnId + agentId` 后调用精准 `cancel`），在 `poll` 中经 `/api/threads/:id/task-progress` 透出中间进度并将长回复截断上限放宽至 `32,000`；明确 `wait_user` 等待提示卡与（实机核验后的）`openChat` 唤起边界（绝不做 DOM 模拟点击）；修复列表丢弃 `cloudState` 并补齐 `active_list`；详情页去除 `1.11.0` 硬编码，展示云端可用态/待机态并接入带「本地」/「云端」角标的原生会话轻调度台（不造假额度条）。
- **跨 Agent 公共底座与「应用」界面轻调度（已出高保真交互原型）**：
  - 公共底座补齐 `native-cli-apps.ts` 放行 `item.updated` 流式中间输出、按连接指纹短时热进程复用、统一 AI Bot 内联 Elicitation / 计划审批卡片，以及通用按 `initialize.agentCapabilities.sessionCapabilities.fork` 探测的 ACP `session/fork`。
  - 在「本机 AI 应用」详情页透出订阅额度/余额/签到状态卡片，并在「应用」弹窗顶栏提供轻量的「订阅额度」快览弹窗，保持目录列表行符合 `DESIGN.md` 紧凑规范。
  - 在「本机 AI 应用」详情页提供原生会话轻调度台：查看本机原生会话、一键新建持久化原生会话并自动绑定 Bot、在 Bot 主聊天中继续、重命名/分叉/停止与复制终端恢复命令。

### 明确不做

- 不引入内嵌 PTY 终端模式与编辑器工作区。
- 不引入跨应用重启的守护进程中继（Windows 本身不支持）。
- 不为 Claude Code、Codex 引入依赖独立文件快照系统的工作区代码 Rewind。
- 暂不引入多个人订阅账号隔离目录热切（保留后续按需单独立项的可能），不引入 Codex Reset Credit 重置券消耗操作。
- 不做 macOS 平台专属适配（包括 `.app` 发现、`darwin` 二进制分发与 Homebrew 更新渠道）。
- Windows WSL 发行版内 Codex 连接第一期暂不做，记为后续按需扩展项。

## 验收条件

| 场景 | 可观察结果 |
| --- | --- |
| Claude Code 临时委派 vs 新建/续聊原生会话 | 临时委派不往 `~/.claude/projects/` 写入残留 `.jsonl`；新建与续聊原生会话首轮起即一致继承用户 `~/.claude` 的 `CLAUDE.md`、rules、用户级 MCP 与 skills |
| Claude Code 审批、降级与 MCP Elicitation | 非 Full 模式不再额外拉起 `permission-proxy` 子进程；策略拒绝 `bypassPermissions`/`auto` 时平滑降级并提示；纯确认、表单输入与 URL 跳转类 Elicitation 均可正常交互 |
| Claude Code 本机缺失或低版本 | 本机已装合规版本时直接复用；缺失或过旧时可在应用详情确认后从官方源按 SHA-256 校验下载托管副本 |
| Claude Code 后台任务与重命名/分叉 | 工具模式下后台命令与子智能体可运行并上报状态；原生会话重命名后 `claude --resume` 与 AI Bot 列表均见新标题；分叉产生新会话 ID 且原会话不变 |
| Codex 原生配置、历史与插件 | 原生工具模式不再写入 `codex-own` 隔离目录；无论 Windows 是否开启开发者模式，`newConversation: true` 均稳定落盘真实 `~/.codex` 且回查 `history: "verified"`；临时委派传 `ephemeral: true` 不污染历史；用户 `~/.codex/AGENTS.md` 与已装插件正常生效 |
| Codex 审批、热连接池与原生会话 | 审批支持 `acceptForSession` 与通用 MCP 表单回填，`ask` 维持 `workspace-write`，保留动态提权与异步提问；连续调用与列表查询复用热进程池，外部终端会话接管不受影响；支持 `thread/fork`、空 rollout 改名重试、原生压缩及 `collabAgentToolCall` 子代理进展上报 |
| Codex 二进制发现与额度 | Windows 毫秒级识别 Codex / ChatGPT Desktop（不启 PowerShell）；未装 CLI 时可免 Node.js 下载官方校验包；Keyring 与过期 token 经 RPC 自动续期读出额度，活跃对话实时刷新，纯 API Key 账号明确标示按量模式而非报错 |
| Grok Build 协议、后台任务与原生会话 | 保留我方 `ask`/`auto`/`full` 到原生 `--permission-mode` 映射与共享 `leader.sock` 外部会话 6 项控制；补齐 `_x.ai/mcp/elicit` 统一 AI Bot 表单/URL 卡片、`_x.ai/exit_plan_mode` 计划展示、`HookDenied` 明细、`xai.api_key` 兜底与热连接复用；实时上报后台命令与子智能体进度并支持 `_x.ai/task/kill` 与 `_x.ai/subagent/cancel` 精准停止；支持 `session/fork` 与按模型动态推理深度 |
| Grok Build 安装与 2.0 额度 | Windows（及 Linux）未装 `grok` 时可免 Node.js 从官方 npm 平台包拉取并校验 SHA-512 解压原生二进制（本机已装优先）；Grok Build 2.0 `cursor::session` 经 `grok usage --json` 稳定读出额度不再 401，普通 xAI token 过期静默续期，保留 `Grok Build (formerly Cursor)` CLI/Desktop 双入口兼容 |
| DeepSeek Harness (DSH) 权限、隔离与原生历史 | 临时 `--patch` 干净挂载系统指令（不污染首条用户消息）并按 `ask`（工作区内修改）/ `auto`（DSH 0.3 原生自动审查 EXP，旧版兜底 `reviewPiTool`）/ `full`（完全权限）强制生效；审批卡按 `toolCallId` 正确展示命令详情；刷新模型与临时委派不污染 `$DSH_HOME/sessions`；Cordis patch 正确继承 Desktop 默认模型与退役模型迁移；纯本地 JSONL/`.zstd` 解码器在升级至 `0.3.0-rc.4`+ 后正常读写历史，同时保留 Host 实时控制与防抢写检查 |
| DeepSeek Harness (DSH) 余额、安装与更新 | 应用详情与顶栏弹窗零额外配置读取 DSH API Key 展示 CNY/USD 总余额及充值/赠送明细（账号登录无 Key 时清晰提示不误报）；私有 npm 一键安装升级至 `LATEST` 且本机已装优先，更新提示区分 npm 与 Desktop 内置版，缺 Node 24.22.3+ 时提供 DSH Desktop / Node 引导 |
| Pi CLI 配置、三档权限与运行体验 | 原生模式下一次性委派直连 `~/.pi/agent` 继承完整配置且传 `--no-session` 零落盘，系统指令经 `--append-system-prompt` 传入；内置 `bash`/`powershell`/`edit`/`write` 严格按 Bot 三档（`ask` 审批卡 / `auto` `reviewPiTool` 审核 / `full` 放行）生效；支持短时热复用、流式工具进度、自动重试提示、超长帧头抢救、`editor` 统一卡片与逐模型推理深度 |
| Pi CLI 原生会话、凭据与免 Node 安装 | 保留外部终端实时控制与防抢写检查，补齐原生 `compact`、`--fork` 分叉、`set_session_name` 重命名与扩展后台存活探测；应用详情准确识别 `auth.json` / 环境变量已配 Provider（空凭据明确提示未配置）；Windows（及 Linux）未装 `pi` 时可免 Node.js 下载校验 `earendil-works/pi` 官方独立包（本机已装优先） |
| Hermes Windows 发现、探针与三档权限 | Windows 优先 `%LOCALAPPDATA%\hermes` 并正确解析 `active_profile` 与 `%LOCALAPPDATA%\hermes\bin`（保留便携版直拉）；版本探测走 `hermes acp --version` 零联网；模型探测/临时委派结束后清理 `state.db` 且热连接按指纹复用；`ask`/`auto`(`reviewPiTool`)/`full`(`dont_ask`+底线) 严格生效，`clarify-*`/`model-confirm-*`/`elicitation.form` 始终走统一交互卡永不自动通过 |
| Hermes 工具卡片、登录态、历史与外控 | `$ <cmd>` 与路径自动回填 `rawInput`（展示完整且安全底线生效），`terminal result` 结构化解析；空凭据正确返回未认证且未连 provider 时给登录引导；只读 `state.db` 毫秒级列出多 profile 历史（含压缩链与子代理过滤），支持 `session/fork` 与 `/compress`，同时完整保留 Gateway 6 动作实时外控 |
| Qoder CN CLI 发现、协议、模型与历史 | Windows 准确发现 `qoderclicn` / `qodercn`（含 `.qoder-cn` 子目录与 `QODERCN_CLI_HOME`）且保留 Qoder CN Desktop 独有能力；声明 `elicitation.form` 激活 `AskUserQuestion` 直达 Bot 卡片（任何权限档位不自动代答）；stdio MCP 自动绝对路径化；`--list-models` 零污染建表与显示名映射生效；`ask`/`auto`(`reviewPiTool`)/`full`(+底线) 生效；本地只读 JSONL 列表与预览 0 冷启动 |
| WorkBuddy Desktop 对标升级（WB1–WB5） | 与 `WorkBuddy Code` 解绑独立展示且连接三态清晰；实时推送 `tool_call` 与 `item.updated` 工具进度；审批卡人话摘要 + `allow_always` + `ask`/`auto (reviewPiTool)`/`full (+ 底线)` + 兼容非选择题 `questionRequest` 统一交互卡；多会话并发驱动互不阻塞；支持 `active_list`、`openChat` 唤起原窗口与顶部签到/积分卡片整合 |
| WorkBuddy Code CLI 升级（W1–W5） | 独立入口兼容搜 `CodeBuddy`/`cbc` 且沿用老 `workbuddy-code` 配置；默认目录不注入 `CODEBUDDY_CONFIG_DIR` 保留 `~/.codebuddy.json` MCP；`ask`/`auto`/`full` 对齐原生 `default`/`auto`/`fullAccess`；不建空会话查模型；`Bash` 非零退出码正确判失败；支持 `session/steer`、`ExitPlanMode` 计划卡、`/compact`、按 `sessionCapabilities.fork` 通用分叉与本地 JSONL 0 冷启快读 |
| TRAE CN Desktop 与 CLI 升级（TD1–TD4、T1–T4） | Desktop 经 `peer-coding.ts` 实时透出进度（惠及 `Qoder CN Desktop`），遇 `waiting-user` 弹等待卡 + `openChat` 一键唤起且不中断续跟，支持 `active_list` 与签到积分卡；CLI 修复 `["acp", "serve"]` 启动命令真 Bug + `RUST_LOG=error`，`ask`/`auto`/`full` 对齐 `--permission-mode` 且不盲传 `--yolo`，声明 `elicitation.form` 激活 `AskUserQuestion`，读取 `traecli.toml` 与 `~/.trae/cli/` 凭据态并支持热复用与 `session/fork` |
| CodeAI Desktop 升级（C1–C5） | `agentSdkVersion` 变化不触发断绑清缓存并补齐发现版本号；`ask`/`auto (reviewPiTool)`/`full (+ 底线)` 严格生效，审批卡展示人话摘要，`AskUserQuestion` / `ExitPlanMode` 全档位走统一交互卡永不自动通过；放宽多引擎/模型目录且修复非字符串 `tool_use_result`；补齐 `active_list`、详情页脱敏运行态摘要与原生会话轻调度台（含 `openChat`） |
| 果办 OfficeAce 升级（O1–O5） | 解除 `1.11.0` 版本硬锁实现同账号升级保绑，开放 `onDemand` 待机按需唤醒；聊天中止时经 `turnId + agentId` 核验触发精准 `cancel`；`poll` 经 `task-progress` 实时透出进度并将正文截断放宽至 `32,000`；`wait_user` 弹等待卡 + `openChat` 不误判 `unverified`；列表保留 `cloudState` 并补 `active_list`，详情页接入带本地/云端角标的原生会话轻调度台且保留 `trash-impact` 保护 |
| 本机 AI 应用订阅额度读取与展示 | 详情页与顶栏弹窗准确区分正常、预警（≥80%）、已触顶、API Key 无订阅窗口、登录过期与 429 冷却态；不破坏目录列表行紧凑布局 |
| 本机 AI 应用原生会话快捷调度 | 可从应用详情一键新建并绑定给已授权 Bot，继续会话跳回对应 Bot 单主聊天；不绕过 Bot 审批与工具授权；诚实标注 Desktop 侧栏同步边界 |
| 既有能力回归 | 企业中转网关、AWS Bedrock、自定义 Endpoint、访客受限模式、既有 Bot 绑定与审批记录、REL007 应用目录及分组行为保持兼容 |

## 交付进展

- 11 组均已有本地实现和隔离验证，18 个本机连接器包已在暂存目录验证。实机联调、正式交接和发布按各自回执记录。
- **已完成（仅方案与原型）**：
  - [x] 确立“保留原工具全部原生能力”产品原则与不做边界。
  - [x] 登记 Codex `newConversation: true` 误隔离 Bug 与额度采集升级方向。
  - [x] 完成第 1 站 Claude Code 8 维度源码级对比与改造方案（[spec.md](spec.md)）。
  - [x] 完成第 2 站 Codex 7 维度源码级对比与改造方案（[spec.md](spec.md#三第-2-站codex-连接改造方案已定稿)）。
  - [x] 完成第 3 站 Grok Build 6 维度源码级对比与改造方案（[spec.md](spec.md#四第-3-站grok-build-连接改造方案已定稿)）。
  - [x] 完成第 4 站 DeepSeek Harness (DSH) 6 维度源码级对比与改造方案，并完成全站 macOS 范围清理（[spec.md](spec.md#五第-4-站deepseek-harness-dsh-连接改造方案已定稿)）。
  - [x] 完成第 5 站 Pi CLI 6 维度源码级对比与改造方案（[spec.md](spec.md#六第-5-站pi-cli-连接改造方案已定稿)）。
  - [x] 完成第 6 站 Hermes 6 维度源码级对比与改造方案（[spec.md](spec.md#七第-6-站hermes-连接改造方案已定稿)）。
  - [x] 完成第 7 站 Qoder CN CLI 6 维度源码级对比与改造方案（[spec.md](spec.md#八第-7-站qoder-cn-cli-连接改造方案已定稿)）。
  - [x] 完成第 8 站 WorkBuddy（办公桌面端 WB1–WB5）与 WorkBuddy Code CLI（原 CodeBuddy W1–W5）双线拆分与升级方案（[spec.md](spec.md#九第-8-站workbuddy办公桌面端与-workbuddy-code-cli原-codebuddy双线拆分与升级方案已定稿)），含跨 Agent `item.updated` 进度透传与通用 ACP `session/fork` 探测。
  - [x] 完成第 9 站 TRAE CN（Desktop TD1–TD4 + CLI T1–T4）自查对标与升级方案（[spec.md](spec.md#十第-9-站trae-cndesktop--cli自查对标与升级方案已定稿)）。
  - [x] 完成第 10 站 CodeAI Desktop（C1–C5）自查对标与升级方案（[spec.md](spec.md#十一第-10-站codeai-desktopcodeai-desktop自查对标与升级方案已定稿)）。
  - [x] 完成第 11 站果办 OfficeAce（O1–O5）自查对标与升级方案（[spec.md](spec.md#十二第-11-站果办-officeaceofficeace-desktop自查对标与升级方案已定稿)），至此全仓 11 款本机 AI 应用技术规格 100% 收口定稿。
  - [x] 完成「应用」页订阅额度与原生会话调度高保真离线原型（[index.html](prototype/local-ai-apps-quota-and-sessions/index.html)）。
- **待完成**：
  - [ ] 评审分阶段实施拆解（[tasks.md](tasks.md)），获批后按批次推进开发实现、隔离验证、完整 Windows 回归与发布验收。

## 实施资料

- 技术规则与逐 Agent 改造方案：[spec.md](spec.md)
- 分阶段实施拆解与阶段门禁：[tasks.md](tasks.md)
- 离线可交互高保真原型：[本机 AI 应用订阅额度与原生会话原型](prototype/local-ai-apps-quota-and-sessions/index.html)（启动与交互说明见 [prototype/README.md](prototype/local-ai-apps-quota-and-sessions/README.md)）
- 相关已有需求：[REL006](../rel006-native-cli-and-desktop-connections/proposal.md) · [REL007](../rel007-domestic-app-catalog-and-im-channels/proposal.md) · [需求总表](../../README.md)
