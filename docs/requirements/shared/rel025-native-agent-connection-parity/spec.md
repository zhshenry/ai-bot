# REL025 · 技术方案与逐 Agent 连接改造规格

## Codex 双来源适配与运行总览

宿主负责授权、连接身份、RPC、审批和状态判定。Codex 1.2.0 签名包在现有 API 上提供可选字段映射，旧包沿用原读取方式。跨来源只合并同一账户配置、项目、会话与回合的可信执行。审核会话按原生类型排除，普通子会话按父 ID 和项目折叠。历史和插件事件不能证明正在执行。仅在全部在用来源完成兼容验证、旧包退出支持且回滚验证通过后移除旧路径。

[选择、验证与尚未覆盖的场景](evidence/codex-rc5.md)

入口：[proposal.md](proposal.md) · 原型：[本机 AI 应用订阅额度与原生会话](prototype/local-ai-apps-quota-and-sessions/index.html)

> **合规要求**：对照或改编自 Orca（`https://github.com/stablyai/orca`，MIT License）的源码文件，必须在文件头注明上游 commit、源路径与 MIT 版权声明，并同步更新 [third_party/orca/README.md](../../../../third_party/orca/README.md)；项目安装包已通过 `electron-builder.yml` 随附 [third_party/orca/LICENSE](../../../../third_party/orca/LICENSE)。

---

## 一、跨 Agent 共性规格

### 1.1 登记确认的既有 Bug：Codex `newConversation: true` 误隔离（待排期修复）

- **问题定位**：
  - [server/native-cli-apps.ts](../../../../server/native-cli-apps.ts) 在显式创建持久化原生会话（`creating === true`）时传 `ephemeral: false`，并在结束后调用 `readCodexConversations(input.config.cli, input.environment, { action: "inspect", threadId: createdSession })` 回查用户真实 `~/.codex`。
  - [server/drivers/codex.ts](../../../../server/drivers/codex.ts) 第 415 行当前为：
    `if (ownLogin && !turn.codexExistingThread) keepChatsOutOfCodexHistory(env, instanceId);`
    它仅排除了续聊已有会话，漏排除了 `input.nativeConfig && turn.ephemeral === false`。
  - 当 `~/.codex/auth.json` 存在且操作系统允许创建文件符号链接（如开启开发者模式的 Windows、macOS/Linux）时，`keepChatsOutOfCodexHistory` 会将 `CODEX_HOME` 与 `CODEX_SQLITE_HOME` 重定向至 `DATA_DIR/providers/codex-own/<hash>/codex`，导致新建的持久化会话未写入用户 `~/.codex`、Codex Desktop 看不到，且回查返回 `history: "unverified"`；未开开发者模式的 Windows 因软链 `EPERM` 退回 `~/.codex`，造成跨环境行为分裂。
- **修复约定（已在「三、第 2 站 Codex」完整收口）**：
  - 当 `input.nativeConfig === true`（原生工具模式，覆盖 `ephemeral: false` 持久化与 `ephemeral: true` 一次性委派）时，不再调用 `keepChatsOutOfCodexHistory`，统一直连用户真实 `~/.codex`；一次性委派依靠 `thread/start { ephemeral: true }` 不落盘，同时恢复用户 `~/.codex/AGENTS.md`（此前被 `codex-shared-home.ts` 显式排除）。
  - 在 `server/codex-conversations.test.ts` 补入带 `auth.json` 与 `AGENTS.md` 的夹具测试，覆盖“开启符号链接权限环境下新建原生会话落盘到真实 `~/.codex`、回查 `verified`，且一次性委派不污染历史并继承 `AGENTS.md`”。

### 1.2 「应用」界面：订阅额度透出与原生会话轻调度规格

严格遵守新版 [DESIGN.md](../../../../DESIGN.md)（含 [REL026](../../desktop/rel026-app-detail-connection-status/proposal.md) 落地的 `.ui-button-xs` 22px 行内紧凑按钮、`control-scale.test.ts` 高度守卫与 `[data-connection-card]` 容器规则）与 [UX-CONTRACT.md](../../../../UX-CONTRACT.md) 的界面语言，所有详情新增区块**直接复用 [DesktopConnections.tsx](../../../../src/components/DesktopConnections.tsx) 既有原件（`ConnectionHeader`、`ConnectionList`、`ConnectionBlock`、`ConnectionRow`、`ConnectionValue`、`ConnectionPill`、`RowAction`、`HeroAction`）与 `ConnectorActions plain` / `Gate.stateNote` / `ProductWays`**，绝不另造一套割裂卡片风格（对应离线原型见 [index.html](prototype/local-ai-apps-quota-and-sessions/index.html)）：

1. **目录列表保持紧凑（`AppCatalogRow`）**：本机 AI 应用目录行维持 40px 图标 + 单行名称 + 副标题 + 已连接/连接状态，不放进度条、版本号或会话列表；仅在订阅额度 ≥80%、触顶或登录失效时显示轻量预警圆点；`WorkBuddy`（桌面办公与签到）与 `WorkBuddy Code`（编程 CLI，兼容搜 `CodeBuddy`/`cbc`）按第 8 站拆分为并列两行。
2. **顶栏「订阅额度」快览弹窗（`CatalogCounts` 旁）**：在「应用」弹窗顶栏 `已连接 N` / `可更新 N` / `需要处理 N` 旁新增同尺寸（`h-8`）轻量「订阅额度」触发按钮，点开快览 Popover 展示各已连接本机 AI 应用的最紧窗口、剩余比例、余额或签到状态，点击某项直达对应应用详情。
3. **详情「当前连接状态：」既有 `ConnectionBlock` 内行内升级**：
   - 多来源产品（Codex / Claude Code / Grok Build / DSH / TRAE CN / Qoder CN）沿用新版多 `ConnectionBlock` 堆叠结构（无顶部总按钮，首条未连接来源取行内黑底 `.connection-primary` 22px 按钮）；单来源产品（WorkBuddy / WorkBuddy Code / Pi / Hermes / CodeAI / 果办）保留右上角 36px `HeroAction`；
   - 在既有 `ConnectionValue` 行内就地升级 REL025 能力：缺失/过旧 CLI 的 `状态` 行提供 22px `.ui-button-xs`「安装官方版」/「npm 安装 LATEST」按钮；`登录` / `状态` 展示真实认证与托管状态；Hermes 补 `Profile` 行、CodeAI 补 `引擎与模型` 行、果办去 `1.11.0` 硬锁并补 `云端服务` 与 `按需唤醒` 行。
4. **应用详情「订阅额度 / 账户余额 / 签到积分 / 运行态摘要」区块**：置于「当前连接状态：」下方，采用同款 `[data-connection-card]` + `ConnectionBlock` 结构（避免多来源应用在桌面与 CLI 两个 Block 中重复展示同一账号额度）：
   - Claude Code / Codex / Grok Build：展示套餐标签、采集渠道、上次更新时间与 22px 刷新按钮，双细进度条展示 5 小时窗口与每周窗口，`ConnectionRow` 折叠展示按模型分项及 Credits / Individual Limit，显式区分 **API Key 按量计费**、**登录过期**（附登录命令复制）、**429 冷却**；
   - DeepSeek Harness (DSH)：展示 CNY/USD 预付费余额与充值/赠送明细（0.3 账号登录无独立 Key 时清晰提示不误报失效）；
   - WorkBuddy / Qoder CN / TRAE CN Desktop：展示每日签到状态、奖励积分与例行任务摘要；
   - Pi CLI / Hermes / WorkBuddy Code / CodeAI Desktop / 果办 OfficeAce：仅展示脱敏运行态、引擎/供应商或协议边界摘要，**绝不编造假订阅额度条**。
5. **应用详情「原生会话」轻调度台区块**：位于摘要区下方，同样采用 `[data-connection-card]` + `ConnectionBlock` 结构，标题行右侧放 22px `.connection-primary` 按钮「+ 新建会话」：
   - 展开区内提供行内筛选（全部 / 运行中 / 已绑定 Bot）、紧凑搜索、会话列表行与遵循新版 `ui-modal` 规范的「新建原生会话」弹窗（选已授权 Bot 及当前 3 档审批模式、绝对路径目录、按能力显隐的模型/推理深度、首条指令，提交后走 `run_cli(newConversation: true, ...)` 落盘并绑定该 Bot）；
   - 行内全部使用 22px `.ui-button-xs` 按钮：已绑定会话支持「在 XX Bot 中继续」（带上下文跳回该 Bot 单主聊天），未绑定支持「绑定给 Bot」，支持窗口定位的应用提供「在原应用打开」，`⋯` 菜单按能力提供重命名、分叉、压缩、单会话停止（均需二次确认）及复制终端恢复命令；果办会话带「本地」/「云端」/「等待确认」角标；
   - 底部诚实提示历史落盘与 Desktop 窗口侧栏刷新相互独立，不宣称控制外部 Desktop 界面。

### 1.3 审批档位、统一交互卡片、流式工具进度与通用 ACP 分叉约定

1. **统一保持 Bot 三档审批入口**：界面维持 Pi Bot 既有的 **请求批准（`ask`）**、**代我批准（`auto`）**、**自动执行（`full`）** 3 档选择，不在应用详情额外新增按应用覆盖权限的选项；`run_cli` 委派时将当前 Bot 档位透传给 Claude Code / Codex / Grok Build / DeepSeek Harness (DSH) / Pi CLI / Hermes / Qoder CN / WorkBuddy Desktop / WorkBuddy Code / TRAE CN CLI / CodeAI Desktop 映射到各自原生权限模式或受控审核/扩展门控，驱动层已有的 `edits` 与 Codex `custom` 仅保留历史兼容（TRAE CN Desktop、果办 OfficeAce 等未开放远程代批 API 的桌面端坚持原应用内确认 + 等待卡片一键唤起自动续跟）。
2. **统一 AI Bot 内联 Elicitation 卡片（直接复用既有聊天卡片壳）**：Claude Code（SDK `onElicitation`）、Codex（`mcpServer/elicitation/request`）、Grok Build（`_x.ai/mcp/elicit`）、DeepSeek Harness (DSH)（标准 ACP `elicitation: { form: {} }`）、Pi CLI（`extension_ui_request` 的 `confirm`/`select`/`input`/`editor`）、Hermes（`clarify-*`/`model-confirm-*` 决策卡与标准 ACP `elicitation: { form: {} }`）、Qoder CN（标准 ACP `elicitation: { form: {} }` 激活 `AskUserQuestion`）、WorkBuddy Desktop（`questionRequest` 表单与自由输入）、WorkBuddy Code（`ExitPlanMode` 计划审批卡与标准提问/表单）、TRAE CN CLI（标准 ACP `elicitation: { form: {} }` 激活 `AskUserQuestion` / `request_user_input`）以及 CodeAI Desktop（`/ws/chat` 推送的 `AskUserQuestion`、`ExitPlanMode` 及非标准提问）十一类来源统一翻译为 AI Bot 内部标准交互事件（纯确认 / 选择题 / 结构化表单 / 多行输入 / URL 授权跳转 / 计划审批），穿透 `run_cli` 在 Bot 主聊天流内**直接复用现有 `AskCard` / `QuestionCard` / `PendingApproval`（无顶栏分割线与灰底脚栏、`AskKickerRow` 标明来源应用、36px 圆角胶囊按钮、处理后折叠为 `AskSettledLine`）**，不再各行其是、默认拒绝或被 `full` 模式误自动通过。
3. **跨 Agent 流式工具进度透传（`item.updated`）与桌面端 `waiting-user` 态（直接复用既有 `ApplicationTaskCard`）**：扩展 `server/native-cli-apps.ts` 的 `NativeCliActivity` 与 `server/drivers/pi-agent.ts` 的转发逻辑，除 `item.started` / `item.completed` 外同步放行 `item.updated`（含限流/截断保护），让 Claude Code、各 ACP 驱动、Pi CLI、WorkBuddy Desktop、CodeAI Desktop 以及共用 `peer-coding.ts` 的 TRAE CN Desktop / Qoder CN Desktop / 果办 OfficeAce 在长任务执行期间的中间进度与增量输出实时嵌入**既有「发起应用对话」卡片（`ApplicationTaskCard`）**的正文区，并在桌面端等待用户确认（`waiting-user` / `wait_user`）时直接切换该卡片状态为琥珀色「等待原应用处理」并将底部主按钮切为「在原应用中打开 ↗」，不另造割裂卡片壳。
4. **ACP 通用按能力探测原生分叉（`session/fork`）**：改编 Orca `acp-fork-support.ts` 与 `acp-conversation-copy.ts`，在 `acp/core.ts` 握手 `initialize` 时观测 `agentCapabilities.sessionCapabilities.fork` 并按 CLI 版本号缓存（升级后自动失效重测）；仅当当前版本显式声明支持时才在界面开放「分叉」入口并调用标准 ACP RPC `session/fork`（强校验返回新 `sessionId` 非空且不等于原 ID），未声明时干净隐藏，绝不硬拼易错的 CLI `--fork-session` 参数去强撬。

### 1.4 连接器包版本、宿主守门与交接契约（遵循 `docs/standards/connectors.md`）

1. **每站同步升包至 `1.1.0`**：遵循 [connectors.md · 版本号规则](../../../standards/connectors.md#版本号规则)，11 款本机 AI 应用对应的 18 个公网 `local-app` 连接器包（[connector-sources/apps/](../../../../connector-sources/apps) 下当前均为 `1.0.0`、`api: 1`、`minHost: "0.3.0"`）按站随宿主改造统一升至 **`1.1.0`**，同步更新面向用户的 `changes` 摘要并核对 `adapter.js`（如 CLI 版本正则、桌面端版本提取与消息布局）；严禁同版本号换包（`scripts/release/handoff.mjs` 已强制 `checkPackageChanges` 校验包版本递增、`app.json` 注册一致及 `distribution === "package"`）。
2. **`minHost` 与宿主版本对齐 & `ActiveConnector.version`**：因 REL025 改造依赖新版宿主协议、热复用、额度与 UI 槽位能力，随实际承载 REL025 的目标宿主正式版本（去掉 `-rc.N` 后缀）同步对齐对应包的 `minHost`，确保旧版宿主稳定留在 `1.0.0` 不误拉不匹配的新包；`api` 保持 `1`，不破坏存量账号、授权与任务绑定；宿主侧按需复用 `activeConnector(id)?.version`（已在 `server/connector-packages/runtime.ts` 暴露）做版本兼容判断。
3. **保留既有 ID 与目录兼容**：第 8 站将 `WorkBuddy` 与 `WorkBuddy Code` 拆为两个并列应用时，同步拆分 `connector-sources/apps/workbuddy` 为 `workbuddy`（`workbuddy-desktop`）与 `workbuddy-code`（`workbuddy-code`，满足 `handoff.mjs` `app.id === product` 与 `app-catalog.ts` `legacy` 校验），**原封不动保留两个连接器 ID、别名及存量授权/任务绑定**。
4. **不绕过连接器运行时守门与既有 CLI 发现修复**：REL025 新增的热连接池、原生会话轻调度操作、订阅额度/余额刷新与托管发现路径，均须继续受 `localConnectorAllows` / `localConnectorGuard` 与 `trackConnectorWork`（`inUse` 升级锁）约束，停用或撤销的连接器立即阻断；各 CLI 的 Windows 目录发现扩充须叠加在 `REL006` 已落地的 `server/env-path.ts`（`NATIVE_CLIS`、`orderedPrograms`、`claudePlatformBinary`）与 `server/procs.ts`（`ERR_CLI_LAUNCHER`）之上，保留既有恢复逻辑不回退。
5. **每站交接必填 `connectorImpact`**：每个 Agent 单元执行 `pnpm release:handoff` 时必须按 [connectors.md](../../../standards/connectors.md#开发交接) 与 `handoff.mjs` 强校验 schema 填写 `connectorImpact`（`targets` 列出具体 ID 及 `1.0.0 → 1.1.0`、`distribution: "package"`、`host: true`、`permissions`、`upgrade` 与 `verification`）。

---

## 二、第 1 站：Claude Code 连接改造方案（已定稿）

### 2.0 源码核对基线
- **AI Bot**：`server/drivers/claude.ts`、`server/drivers/claude-flags.ts`、`server/drivers/claude-elicitation.ts`、`server/native-conversation-files.ts`、`server/native-cli-control.ts`、`server/native-cli-apps.ts`、`server/plan-usage.ts`。
- **Orca（`stablyai/orca@main`）**：`src/main/claude/claude-stream-json-connection.ts`、`src/main/claude/managed-runtime/claude-managed-runtime.ts`、`src/main/claude/structured/launch/claude-structured-launch-resolution.ts`、`src/main/claude/structured/permissions/claude-permission-mode-ladder.ts`、`src/main/claude/structured/permissions/claude-mcp-elicitation.ts`、`src/main/claude/transcripts/claude-provider-session-rename.ts`、`src/main/claude/background-tasks/claude-background-task-tracker.ts`、`src/main/rate-limits/providers/claude/claude-oauth-usage-request.ts`、`claude-usage-holds.ts`。

### 2.1 对比总表与决策

| 维度 | AI Bot 现状 | Orca 做法 | 决策结论 |
| --- | --- | --- | --- |
| 协议与进程生命周期 | 手动 `spawn` 双向 `stream-json` + 自维护 `CLAUDE_FLAG_FLOORS`；`run_cli` 用完即 `dispose()` | 官方 `@anthropic-ai/claude-agent-sdk` `query()`；macOS/Linux 守护进程中继；PTY 终端 | **采纳 SDK 封装 + 连接级轻量热保活**；不做守护进程中继与 PTY 终端 |
| 权限审批与 Elicitation | `--permission-prompt-tool mcp__ogb__approve` 外挂子进程 + 本地 socket；Elicitation 仅纯确认；无降级 | SDK 原生 `canUseTool` / `onUserDialog` / `onElicitation`；表单与 URL；`bypass → auto → default` 降级 | **对照/改编 Orca 全面改造**，淘汰外挂审批子进程 |
| 配置继承与临时落盘 | 仅续聊取消隔离，新建原生会话首轮仍隔离；临时委派未传 `--no-session-persistence` 污染 `~/.claude/projects/` | 默认完整继承用户 `~/.claude`；内部只读任务标 `ephemeral` | **默认完整继承用户配置 + 临时委派补 `--no-session-persistence`** |
| 二进制发现与版本管理 | 仅查本机已装 `claude`；缺失/过旧需用户手装 | 本机优先，缺失或不达标时从 `downloads.claude.ai` 按 SHA-256 自动下载托管二进制 | **直接照抄 Orca“本机优先 + 托管兜底”** |
| 后台任务与子智能体 | 强制 `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` 禁止；另用 `claude agents` 查停外部后台 | 允许会话内后台任务与子智能体，用追踪器完整透出状态与停止 | **取消工具模式下禁用限制，照抄追踪器** + 保留外部 `claude agents` 接管 |
| 原生会话管理 | 支持 `list / read / bind / resume`，缺重命名、分叉、回滚 | 支持重命名（`custom-title` + `agent-name`）、分叉（`resumeSessionAt` + `forkSession`）、带文件快照 Rewind | **照抄重命名 + 会话分叉**；不做带独立文件快照系统的 Rewind |
| 账号与企业网关 | 支持企业中转 Endpoint、AWS Bedrock、Vertex / Foundry、访客 `--restricted`；单本机账号 | 个人多 Claude 订阅号目录隔离与并发热切 | **保留企业/多网关优势**；个人多号热切暂不做 |
| 订阅额度采集 | `plan-usage.ts` 直连 OAuth 接口，缺代理继承与分级冷却 | 同 OAuth 接口 + 继承 `settings.json` 代理 + 429/401 分级冷却与合并 + `limits`/reset grants + `statusline` | **照抄 OAuth 增强 + 运行中捕获 `rate_limit_event`**；不做 `statusline` |

### 2.2 模块详细改造设计

#### 模块 C1：协议封装、原生审批与 Elicitation（P1）
- **改造目标**：淘汰非 Full 模式每次拉起 `permission-proxy` 子进程与本地 socket/named pipe 的历史方案，降低 Claude 2.1.x 版本适配成本。
- **涉及文件**：`package.json`、`server/drivers/claude.ts`、`server/drivers/claude-flags.ts`、`server/drivers/claude-elicitation.ts`、`server/permission-proxy.ts`、`server/proxy-paths.ts`、`server/native-cli-apps.ts`。
- **关键设计**：
  1. 引入 `@anthropic-ai/claude-agent-sdk`，底层通过 `query()` 驱动解析出的 `claude` 可执行文件，并传入自定义 `spawnClaudeCodeProcess` 保留 Windows 无黑框启动、进程树清理与 `bot-box` 能力。
  2. 审批接入 SDK `canUseTool`，提问接入 `onUserDialog`，直接桥接到现有聊天审批/提问卡片；不再使用 `--permission-prompt-tool mcp__ogb__approve` 和 `PERM_PROXY_PATH` 子进程。
  3. 改编 Orca `claude-mcp-elicitation.ts` 接入 `onElicitation`，支持纯确认、结构化表单字段输入和 URL 授权跳转。
  4. 改编 Orca `claude-permission-mode-ladder.ts`，遇到策略禁用 `bypassPermissions` 或模型/断路器暂拒 `auto` 时，自动按 `bypassPermissions → auto → default` 阶梯降级并在聊天卡片中说明实际运行模式。
  5. `native-cli-apps.ts` 对 Claude 连接增加按 `(instanceId, cwd, sessionId, configFingerprint)` 的短时热实例复用与空闲超时回收，避免连续委派每轮冷启动；配置变化或断开时立即释放。

#### 模块 C2：配置完整继承与临时会话防污染（P0）
- **改造目标**：对齐“保留原工具全部能力”原则，修复“新建首轮隔离、续聊继承”分裂以及“临时委派污染 `~/.claude/projects/`”两个漏洞。
- **涉及文件**：`server/drivers/claude.ts`、`server/native-cli-apps.ts`。
- **关键设计**：
  1. 当 `input.nativeConfig === true` 且非 `guestConfined` 时，默认完整继承用户 `~/.claude`（`user / project / local` 设置、`CLAUDE.md`、`rules`、用户级 MCP、skills 与 hooks），不再追加旧主聊天引擎时代的 `--strict-mcp-config`、`--setting-sources project`、`CLAUDE_OWN_MEMORY_OFF` 与 `claudeMdExcludes`。
  2. 当 `turn.ephemeral === true`（未传 `newConversation: true` 且未指定 `threadId` 的一次性委派）且 CLI `>= 2.1.0` 时，传 `--no-session-persistence`（SDK `persistSession: false`），确保不往 `~/.claude/projects/` 残留 `.jsonl` 文件。
  3. 当 `newConversation: true`（`ephemeral: false`）或续聊 `threadId` 时正常持久化，外部 `claude --resume` 可见。
  4. 访客受限模式（`guestConfined`）与非本机托管目录保持原隔离策略不变。

#### 模块 C3：二进制本机优先 + 官方托管下载兜底（P1）
- **改造目标**：已装合规 `claude` 的用户零感知直接复用；未装或版本过旧的用户可在「应用 → Claude Code」一键安装官方校验副本。
- **涉及文件**：新增 `server/drivers/claude-managed-runtime.ts`（改编自 Orca，附 MIT 声明）、`server/native-apps.ts`、`server/native-cli-provider.ts`、`server/routes/instances.ts` 及应用详情前端。
- **关键设计**：
  1. 可执行文件解析顺序：显式指定路径 > 本机 PATH / 默认安装路径（满足最低版本） > AI Bot 托管目录 `join(DATA_DIR, "agent-runtimes", "claude", <version>, "claude.exe")`。
  2. 读取 `~/.claude/settings.json` 与托管配置中的 `autoUpdatesChannel`（`latest` / `stable`），从 `https://downloads.claude.ai/claude-code-releases/<channel>` 读取版本与 `manifest.json`，下载前展示版本与大小由用户确认，下载后强校验 **SHA-256** 与文件大小并通过 `--version` 探活后才原子切换生效。
  3. 复用桌面系统代理配置，绝不覆盖用户系统 PATH 中的原有安装。

#### 模块 C4：放开原生后台任务与子智能体追踪（P1）
- **改造目标**：恢复 Claude Code 原生后台命令与子智能体能力，同时可观测、可单任务停止。
- **涉及文件**：`server/drivers/claude.ts`、新增 `server/drivers/claude-background-tracker.ts`（改编自 Orca）、`server/native-cli-control.ts`、`shared/runtime-events.ts`。
- **关键设计**：
  1. 本机工具模式（`input.nativeConfig && !turn.guestConfined`，且未挂载 AI Bot 临时浏览器凭据）下不再注入 `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`，同时默认开启 `CLAUDE_CODE_ENABLE_BG_SHELL_PRESSURE_REAP=1`。（`CLAUDE_CODE_DISABLE_CRON=1` 维持默认开启，防止生成脱离 AI Bot 例行任务管理的隐蔽定时任务。）
  2. 改编 Orca `ClaudeBackgroundTaskTracker` 追踪流式 `system` 帧中的后台命令与子智能体生命周期，透出至聊天工具进度与「应用详情 → 原生会话」。
  3. 保留现有 `claude agents --json --all`、`logs`、`stop` 外部后台任务接管能力，内外活任务在调度台统一展示。

#### 模块 C5：原生会话重命名与分叉（P1）
- **改造目标**：补齐 Claude 原生会话管理，与 Codex / Grok 对齐；不引入工作区文件快照 Rewind。
- **涉及文件**：新增 `server/claude-session-ops.ts`（改编自 Orca）、`server/native-cli-control.ts`、`server/native-conversation-files.ts`。
- **关键设计**：
  1. **原生重命名（`rename`）**：校验 `~/.claude/projects/<bucket>/<sessionId>.jsonl` 唯一性且非符号链接逃逸；通过 SDK `renameSession` 或换行安全追加 `custom-title` 与 `agent-name` 行，回读标题验证并同步 Bot 绑定；需走现有显式确认，不确定状态返回 `unverified` 且不重放。
  2. **原生会话分叉（`fork`）**：基于指定原生会话 ID（可选指定历史消息 UUID `resumeSessionAt`），传递 `resume` + `forkSession: true` 生成一条新的独立 Claude 原生持久化会话，不修改原会话，不破坏 Bot 单主聊天交互模型。
  3. **不做边界**：不实现工作区代码文件快照与文件级 Rewind。

#### 模块 C6：企业网关保留与订阅额度增强（P1）
- **涉及文件**：`server/plan-usage.ts`、`server/drivers/claude.ts`。
- **关键设计**：
  1. 完整保留自定义 Base URL / Endpoint、AWS Bedrock、Vertex / Foundry 与访客 `--restricted` 能力。
  2. 增强 `plan-usage.ts` 中 Claude OAuth（`https://api.anthropic.com/api/oauth/usage`）采集：
     - 读取并继承 `~/.claude/settings.json` 中的代理设置；
     - 同一 `configDir`/凭据的并发刷新请求合并为单次请求；
     - 429 响应执行 `5 分钟 → 15 分钟 → 30 分钟 → 60 分钟` 分级冷却退避（尊重 `Retry-After`）；
     - 400 / 401 / 403 按 token 指纹缓存失效态，待本地凭据文件更新后再重查；
     - 补解析新版 `limits` 数组分项与重置券（reset grants），并在运行中收到 `rate_limit_event` 时联动刷新缓存。

### 2.3 Claude Code 阶段隔离验证点（开工后必须全量通过）
- 隔离 `CLAUDE_CONFIG_DIR` 夹具中验证：临时委派不产生 `.jsonl`；新建与续聊原生会话首轮即读取用户 `CLAUDE.md` 与用户级 MCP。
- 验证无 `permission-proxy` 子进程下 Ask / Auto / Full 审批卡片、权限阶梯降级与三类 MCP Elicitation（确认 / 表单 / URL）。
- 环回 mock 源验证托管二进制的本机优先、SHA-256 校验、损坏拒绝与 `--version` 探活。
- 验证后台任务/子智能体状态追踪、重命名追加与回读校验、分叉生成独立新 `sessionId` 不污染原会话。
- 环回桩验证代理继承、429 阶梯退避、401 指纹缓存与并发合并。
- 检查 MIT 归属文件头、`third_party/orca/README.md` 与 `electron-builder.yml` 许可随包清单。

---

## 三、第 2 站：Codex 连接改造方案（已定稿）

### 3.0 源码核对基线
- **AI Bot**：`server/drivers/codex.ts`、`server/drivers/codex-shared-home.ts`、`server/drivers/codex-tool-surface.ts`、`server/drivers/codex-approval-config.ts`、`server/drivers/codex-app-approval.ts`、`server/drivers/codex-questions.ts`、`server/drivers/codex-warm.ts`、`server/drivers/codex-compact.ts`、`server/drivers/codex-update.ts`、`server/codex-conversations.ts`、`server/codex-desktop.ts`、`server/codex-status-plugin.ts`、`server/native-cli-apps.ts`、`server/native-cli-control.ts`、`server/engine-standalone.ts`、`server/engine-updates.ts`、`server/engine-versions.ts`、`server/plan-usage.ts`。
- **Orca（`stablyai/orca@main`）**：`src/main/codex/managed-runtime/codex-managed-runtime.ts`、`src/main/codex/app-server/shared-servers/codex-shared-server-pool.ts`、`src/main/codex/structured/launch/codex-structured-launch-resolution.ts`、`src/main/codex/structured/prompts/codex-mcp-form-elicitation.ts`、`codex-structured-prompt-replies.ts`、`codex-server-request-disposition.ts`、`src/main/codex/structured/threads/codex-structured-thread-open.ts`、`src/main/codex/structured/session-lifecycle/codex-provider-session-rename.ts`、`codex-session-account-usage.ts`、`src/main/codex/codex-conversation-copy.ts`、`src/main/codex/structured/catalog/codex-usage-limits.ts`、`src/main/codex/structured/items/codex-collab-agent-tool-call.ts`、`src/main/codex/structured/background-work/codex-background-command-tracker.ts`、`src/main/codex-cli/codex-read-only-app-server-args.ts`、`src/shared/shell/command-resolution/codex-app-launcher.ts`、`windows-codex-app-dirs.ts`、`src/shared/agent-launch/permissions/codex-permission-policy.ts`、`src/main/rate-limits/providers/codex/codex-fetcher.ts`、`codex-rpc-rate-limit-probe.ts`、`codex-backend-usage-client.ts`、`codex-usage-retry-guard.ts`、`codex-rpc-proxy-env.ts`。

### 3.1 对比总表与决策

| 维度 | AI Bot 现状 | Orca 做法 | 决策结论 |
| --- | --- | --- | --- |
| 配置、`AGENTS.md`、Plugins 与历史落盘 | 误触发 `codex-own` 隔离（丢 `AGENTS.md` + 新建会话不进 `~/.codex`）；无条件传 `-c features.plugins=false` | 直连真实 `~/.codex`；临时任务用原生 `ephemeral: true`；仅短命探测关 `features.plugins` | **照抄 Orca 原则**：原生工具模式去隔离、保留 `AGENTS.md` 与用户插件 |
| 协议审批与 MCP Elicitation | 有动态提权、异步提问、自定义 profile；`ask` 用 `workspace-write`；缺 `acceptForSession`、通用 MCP 表单一律拒绝、`full` 多传 `approvalsReviewer` | 支持 `acceptForSession`（含 MCP session 持久化）、通用 MCP 表单、`threadSource: "user"`、`full` 不传 `approvalsReviewer`；`ask` 用 `read-only`；拒动态提权 | **融合**：保留我方动态提权、异步提问与 `ask` 的 `workspace-write`；吸收 Orca 记住审批、通用表单、`threadSource: "user"` 与 `full` 字段修正 |
| 进程复用与跨客户端控制 | 驱动层已写 `codexWarmSessions` 但 `run_cli` 用完即 `dispose()`；**独有** `app-server proxy` 接管外部终端运行中会话与 `aibot-status` 插件 | 同 `CODEX_HOME` 共享进程池（60s 空闲回收 + Windows Job Object + 变更淘汰）；默认隔离外部 daemon | **结合**：完整保留我方外部会话控制；打通内部热进程复用与共享连接池 |
| 二进制发现与托管安装兜底 | CLI / Desktop 双卡清晰；但 Windows 启 PowerShell 慢扫且漏 ChatGPT Desktop；CLI 安装依赖 npm 且钉死 `0.167.0` | Windows 无子进程读 `WindowsApps` alias + HKCU 注册表；`openai/codex` 官方原生包免 Node 安装与自动更新 | **照抄适配**：保留双卡；换 Windows 快发现（不做 macOS）；把官方原生 CLI 包接入 `engine-standalone` / `ManagedRuntime`（外部已装保留 `codex update` 提示） |
| 原生会话操作与子代理观测 | 已有全来源列表/读/改名/原生压缩/排队纠偏；缺 `thread/fork`、改名空 rollout 重试，且静默忽略 `collabAgentToolCall` 与跨轮次后台命令 | 支持原生 `thread/fork`、改名 `50ms/200ms` 重试、子代理与后台命令追踪、文件级 Rewind | **精准补充 4 块**（不推倒重抄，不做文件级 Rewind） |
| 订阅额度采集（Plan Usage） | 仅静态读 `auth.json` 调 `wham/usage`，已解析分模型与 `code_review_rate_limit`；Keyring / 过期 token / API Key 直接报错；不收实时推送 | 热连接实时收 `account/rateLimits/updated` + `account/rateLimits/read` RPC / HTTP 双通道 + 3 次 401/403 熔断 + 系统代理 + 识别 API Key 与月度预算 | **吸收升级**：保留我方细粒度模型窗口解析；接入双通道、实时推送、熔断与 API Key 清晰态 |
| 多账号、企业路由与 WSL | 已有企业托管、自定义端点、多 ChatGPT 账号 PKCE/Device Code 与 `planTokenBridge`；无 WSL、无多号热切迁移 | 极致个人多号自动热切+会话迁移、Windows WSL；无企业托管路由 | **保留我方企业路由**；个人多号热切与重置券暂不做；**WSL 记为后续按需扩展项** |

### 3.2 模块详细改造设计

#### 模块 X1：原生目录直连、`AGENTS.md` 与用户 Plugins 恢复（P0）
- **涉及文件**：`server/drivers/codex.ts`、`server/drivers/codex-shared-home.ts`、`server/drivers/codex-tool-surface.ts`、`server/codex-conversations.ts`。
- **关键设计**：
  1. 当 `input.nativeConfig === true`（原生工具模式）时，跳过 `keepChatsOutOfCodexHistory(env, instanceId)`，无论新建持久化会话（`ephemeral: false`）还是一次性临时委派（`ephemeral: true`）均直连用户真实 `~/.codex`；一次性任务完全依赖 Codex 原生 `thread/start { ephemeral: true }` 不写入持久历史，彻底解决 Windows 开发者模式差异、`history: "unverified"` 以及 `~/.codex/AGENTS.md` 被排除失效的问题。
  2. 将 `codexToolSurfaceArgs()` 拆分为**短命探测参数**（保留 `-c features.plugins=false` 与 `-c approval_policy=on-request`，避免列表/改名/额度探测触发插件商店同步）与**正式执行参数**：原生工具模式正式执行时不再强制关闭 `features.plugins`，仅保留无桌面窗口 CLI 不可用的 `browser_use` / `computer_use` 处理（仅在 `guestConfined` 或显式裁剪 `toolScope` 时关闭 plugins）。

#### 模块 X2：审批机制融合与通用 MCP Elicitation（P1）
- **涉及文件**：`server/drivers/codex.ts`、`server/drivers/codex-approval-config.ts`、`server/drivers/codex-app-approval.ts`、`server/drivers/codex-questions.ts`。
- **关键设计**：
  1. **保留既有强项**：保留 `item/permissions/requestApproval` 动态提权审批、`openAsyncQuestion` 异步提问、`custom` 模式 `default_permissions` profile 与 `withResolvedSandbox` 校验；**`ask` 模式继续维持 `sandbox: "workspace-write"`**（工作区内改文件不弹窗，越界或执行命令时审批）。
  2. **补齐本会话记住（`acceptForSession`）**：在审批卡片与回复路径中支持 `acceptForSession`，对应命令/文件审批回 `{ decision: "acceptForSession" }`，MCP 工具审批回 `{ action: "accept", content: null, _meta: { persist: "session" } }`。
  3. **修正 `full` 模式字段**：参考 Orca `codex-permission-policy.ts`，`full` 模式仅传 `approvalPolicy: "never"` 与 `sandbox: "danger-full-access"`，省略 `approvalsReviewer: "user"`，避免企业托管策略下冲突被拒。
  4. **补齐通用 MCP 表单/URL Elicitation**：在持久化/用户原生会话的 `thread/start` 与 `thread/fork` 中显式传入 `threadSource: "user"`（使 Full Access 下也能透出 MCP 表单），并将非“应用授权”类的 `mcpServer/elicitation/request` 接入 REL025 统一表单/URL 问答卡片，不再一律 `decline`。

#### 模块 X3：激活热进程复用、同 `CODEX_HOME` 共享连接池与保留外部会话接管（P1）
- **涉及文件**：`server/native-cli-apps.ts`、`server/drivers/codex-warm.ts`、`server/codex-conversations.ts`、`server/native-cli-control.ts`。
- **关键设计**：
  1. **完整保留对外能力**：保留 `codex app-server proxy`（WebSocket 连入本机 `~/.codex/app-server-control/app-server-control.sock`）对外部终端/桌面运行中会话的 `active_list`、`status`、`queue`、`queue_status`、`steer`、`interrupt`、`rename` 控制与可选 `aibot-status` 插件。
  2. **消除 `run_cli` 用完即杀**：`native-cli-apps.ts` 按连接配置指纹缓存并复用 `ProviderInstance`，不再每轮结束后立即 `instance.dispose()`，让 `codex-warm.ts` 既有的热保活与 `config/read` 变更检测真正生效。
  3. **引入轻量共享连接池**：参考 Orca `CodexSharedServerPool`，针对同一 `(cli, args, CODEX_HOME, account)` 且无自定义 `toolScope` 隔离的原生调用与只读查询，复用同一个常驻 `codex app-server` 进程（空闲 60s 自动退出，账号/配置/CLI 版本变化立即标记 draining 淘汰；Windows 通过进程树/Job Object 清理防孤儿进程），并按 `CODEX_HOME` 增加轻量探测串行锁，减少 SQLite busy 争用。

#### 模块 X4：Windows 快发现与官方原生 CLI 免 Node.js 兜底安装（P1）
- **涉及文件**：`server/codex-desktop.ts`、`server/native-apps.ts`、`server/engine-standalone.ts`、`server/standalone-releases.ts`、`server/engine-updates.ts`、`server/engine-versions.ts`、`server/drivers/codex.ts`、`server/drivers/codex-update.ts`、新增 `server/drivers/codex-managed-runtime.ts`（改编自 Orca，附 MIT 声明）。
- **关键设计**：
  1. **保留双卡分工**：维持 `Codex CLI` 与 `Codex Desktop` 独立应用入口；托管下载**仅面向 `Codex CLI`**，不代装桌面端。
  2. **升级 Windows Desktop 自动发现**：参考 Orca `windows-codex-app-dirs.ts`，优先无子进程直接解析 `%LOCALAPPDATA%\Microsoft\WindowsApps` 下符号链接，兜底查 `HKCU\...\AppModel\Repository` 注册表，同时覆盖 `OpenAI.Codex` 与 `OpenAI.ChatGPT-Desktop`，淘汰慢速 PowerShell `Get-AppxPackage`（不做 macOS `.app` 发现）。
  3. **免 Node.js 官方原生 CLI 托管兜底**：参考 Orca `codex-managed-runtime.ts`，对接 AI Bot 现有 `engine-standalone` / `ManagedRuntime` 底座：本机 PATH 已装 `codex` 时始终优先复用；未装时允许用户在应用详情一键从 `openai/codex` GitHub Release（`rust-vX.Y.Z`）下载官方完整原生包 `codex-package-<target>.tar.gz`（Windows 含 `codex.exe`、`rg.exe`、`codex-command-runner.exe`、`codex-windows-sandbox-setup.exe`），强制校验 `codex-package_SHA256SUMS` 与 `--version` 探活，并可跟随最新正式版自动更新（支持取消/重试/卸载，绝不覆盖用户外部安装）；外部已装 CLI 继续保留 `codex update` 更新提示。

#### 模块 X5：原生会话能力精准补充（4 块）（P1）
- **涉及文件**：`server/codex-conversations.ts`、`server/native-cli-control.ts`、`server/native-cli-apps.ts`、`server/drivers/codex.ts`、`server/drivers/codex-compact.ts`。
- **关键设计**：
  1. **原生分叉（`fork`）**：参考 Orca `codex-conversation-copy.ts`，通过 `codex app-server` 原生 RPC `thread/fork`（支持可选 `lastTurnId` 截断、`excludeTurns: true`、`threadSource: "user"` 及原模型继承），并在返回新线程 ID 后回读校验轮次前缀一致；需二次确认。
  2. **改名防竞态重试**：在现有 `renameCodexConversation` 调用 `thread/name/set` 时，捕获 `rollout at ... is empty` 错误并按 `50ms / 200ms` 重试两次（参考 Orca `codex-provider-session-rename.ts`）。
  3. **子代理与跨轮次后台命令进展上报**：参考 Orca `codex-collab-agent-tool-call.ts` 与 `codex-background-command-tracker.ts`，在 `codex.ts` 补齐对 `collabAgentToolCall`（`spawnAgent`/`sendInput`/`wait`/`closeAgent` 等）及跨轮次后台命令的帧解析与状态追踪，透出到聊天工具活动流与「应用详情 → 原生会话」。
  4. **暴露既有原生压缩**：将已实现的 `codex-compact.ts`（`thread/compact/start`）接入「应用详情 → 原生会话」操作菜单。
  5. **不做边界**：不推倒重抄 Orca `structured/` 体系，不引入文件级 Rewind。

#### 模块 X6：订阅额度双通道采集、实时推送与 API Key 清晰态（P1）
- **涉及文件**：`server/plan-usage.ts`、`server/drivers/codex.ts`、`server/codex-credits.ts`。
- **关键设计**：
  1. **保留既有细粒度解析**：保留 `code_review_rate_limit`、`additional_rate_limits`（分模型窗口）及 `credits` 判断。
  2. **热连接实时推送 + 直读**：在 `codex.ts` 中捕获 `account/rateLimits/updated` 通知，实时回写/刷新对应连接的额度缓存；存在存活热连接时，主动刷新优先直接在其上调用 `account/rateLimits/read`。
  3. **空闲查询快慢双通道**：
     - 先读取 `auth.json` 检查 JWT `exp` 与 `last_refresh`（参考 Orca `isCodexAuthFreshForAppServer`）：若为未临近过期的 ChatGPT 订阅 token，先走毫秒级 HTTP `GET https://chatgpt.com/backend-api/wham/usage`（附 `OpenAI-Beta: codex-1` 与系统代理支持，零进程开销）；
     - 若为 Keyring 登录（`auth.json` 无 token）、token 临近/已过期、或 HTTP 返回 401，则自动切换至短命 `codex app-server` 执行 `account/read` + `account/rateLimits/read` 完成原生续期与读取（受同 `CODEX_HOME` 进程锁保护）。
  4. **完整状态与防刷守卫**：
     - 通过 `account/read` 或 `auth.json` 识别纯 API Key 账号（`account.type === "apiKey"`），界面明确展示为「**API Key 按量模式（无订阅窗口）**」，不再误报「请重新登录 Codex」；
     - 补解析企业/团队个人预算 `spend_control.individual_limit`（无 5 小时/7 天窗口时展示月度额度）；
     - 改编 Orca `codex-usage-retry-guard.ts` 与 `codex-backend-usage-client.ts`：429 解析 `Retry-After` 退避，401/403 按登录态 HMAC 指纹连续失败 3 次自动熔断暂停后台轮询，直至用户手动点刷新或本地凭据变更后恢复。

#### 模块 X7：保留优势与后续按需扩展项
- **完整保留**：企业托管（`config.managed`）、自定义 Endpoint、`chatgpt-plan` 浏览器 PKCE / Device Code 登录与 `planTokenBridge`。
- **暂不做 / 后续按需扩展**：
  - 个人多 ChatGPT 账号自动热切与跨账号 rollout 迁移（暂不做）；
  - Codex Reset Credit 重置券消耗操作（暂不做）；
  - **Windows WSL 发行版内 Codex 连接**（`\\wsl.localhost\<distro>` 路径、账号、进程与额度路由）——**第一期不做，记为后续按需扩展项**。

### 3.3 Codex 阶段隔离验证点（开工后必须全量通过）
- 隔离 `CODEX_HOME` 夹具（含 `auth.json`、`AGENTS.md` 与测试插件）下验证：无论是否允许文件符号链接，`newConversation: true` 均落盘至真实 `CODEX_HOME` 且回查 `verified`；`ephemeral: true` 不产生持久历史记录且正常读取 `AGENTS.md` 与用户插件。
- 验证审批卡 `acceptForSession`、通用 MCP 表单回填、`threadSource: "user"`、`full` 模式省略 `approvalsReviewer`，且保留 `ask` 的 `workspace-write`、动态提权审批与异步提问。
- 验证 `run_cli` 连续调用复用共享热 `app-server` 进程池（冷启次数与耗时显著下降），配置/账号变更自动淘汰，且外部 `app-server proxy` 会话控制不受影响。
- 验证 Windows `WindowsApps` alias / 注册表发现逻辑；环回 mock Release 源验证免 Node.js 官方原生包下载、SHA-256 校验、损坏拒绝与 `--version` 探活。
- 验证 `thread/fork` 分叉及轮次校验、改名 `rollout is empty` 重试、`thread/compact/start` 原生压缩，以及 `collabAgentToolCall` 子代理进展上报。
- 环回桩验证热连接 `account/rateLimits/updated` 实时刷新、JWT 未过期走 HTTP、Keyring/过期切 RPC 续期、纯 API Key 显示按量态、429 退避与 3 次 401/403 指纹熔断。
- 检查 MIT 归属文件头与 `third_party/orca/README.md` 同步更新。

---

## 四、第 3 站：Grok Build 连接改造方案（已定稿）

### 4.0 源码核对基线
- **AI Bot**：`server/drivers/acp/grok.ts`、`server/drivers/acp/grok-signals.ts`、`server/drivers/acp/grok-sign-in.ts`、`server/drivers/acp/grok-follow-up.ts`、`server/drivers/acp/cursor.ts`、`server/drivers/acp/cursor-release.ts`、`server/drivers/acp/core.ts`、`server/drivers/acp/background-work.ts`、`server/grok-cli-control.ts`、`server/grok-history.ts`、`server/native-cli-apps.ts`、`server/native-apps.ts`、`shared/native-cli.ts`、`shared/approval-mode.ts`、`server/engine-standalone.ts`、`server/plan-usage.ts`。
- **Orca（`stablyai/orca@main`）**：`src/main/acp/acp-dialects/grok-dialect.ts`、`grok-requests.ts`、`grok-background-tasks.ts`、`grok-background-task-stop.ts`、`grok-subagents.ts`、`grok-subagent-stop.ts`、`grok-model-catalog.ts`、`src/main/acp/launch/acp-launch-registry.ts`、`src/main/acp/conversation-copy/acp-conversation-copy.ts`、`src/main/grok/grok-managed-runtime.ts`、`grok-session-history.ts`、`src/main/cursor/cursor-acp-launch-spec.ts`、`src/main/agent-cli-update/grok-unified-release.ts`、`grok-update-check.ts`、`src/main/rate-limits/providers/grok/grok-fetcher.ts`、`grok-auth.ts`、`grok-cli-usage.ts`、`grok-usage-result.ts`。

### 4.1 对比总表与决策

| 维度 | AI Bot 现状 | Orca 做法 | 决策结论 |
| --- | --- | --- | --- |
| 协议、审批、Elicitation 与 Plan Mode | **强项**：支持 Pi Bot 权限档位（`ask`/`auto`/`full`，驱动保留 `edits`）到原生 `--permission-mode` 映射、`clientType: "extension"` 审批回退、会话白名单过滤与 `cancelTrigger: "ctrl_c"`；**短板**：不接 `_x.ai/mcp/elicit` 与 `_x.ai/exit_plan_mode`（返 `-32601`）；漏 `xai.api_key`；`run_cli` 用完即杀 | 完整接通 MCP 表单/URL Elicitation、`_x.ai/exit_plan_mode` 计划展示、`HookDenied`/重试明细、`xai.api_key` 兜底与热复用；仅 2 档权限开关 | **融合**：保留我方权限映射与取消信号，补齐 Orca 的 5 项缺口并统一接入 AI Bot Elicitation 交互卡片 |
| 后台任务与子智能体观测/停止 | `acp/core.ts` 丢弃所有 `_x.ai/*` 通知，完全看不到后台命令与子智能体；停止只能 `session/close` 关整个会话 | 追踪 `task_backgrounded/completed` 与 `subagent_spawned/progress/finished`，支持 `_x.ai/task/kill` 与 `_x.ai/subagent/cancel` 精准单杀 | **照抄适配**：补全追踪与精准单任务/单子代理停止（保留 `session/close` 兜底） |
| 原生会话管理、外部控制与模型目录 | **独有优势**：连共享 `leader.sock` 对外部会话支持 `active_list/status/rename/delete/steer/interrupt`；**短板**：缺 `session/fork`；推理深度硬编码 3 档 | 支持 ACP 标准 `session/fork`、原生压缩，从 `initialize._meta.modelState` / `x.ai/models/list` 动态读取各模型推理深度 | **精准补充**：保留我方外部 leader 6 项控制，补 `session/fork`、原生压缩与动态推理深度 |
| 二进制发现与免 Node 安装 | 仅提供 Linux bash 脚本，Windows 无法一键安装；未扫 `$GROK_HOME/bin` | 直接 HTTP 拉取 npm 平台包 `@xai-official/grok-<os>-<arch>`（免 Node.js），校验 SHA-512 + brotli 解压原生 `grok.exe` | **照抄适配**：接入 `engine-standalone` 底座，实现 Windows（及 Linux）免 Node 托管兜底（本机已装优先，不做 macOS） |
| 订阅额度采集（Plan Usage） | 已解析 `productUsage` 分产品用量与套餐名；但 Grok Build 2.0（`cursor::session`）直接 401，token 过期不刷新、缺 `x-userid`、Free 账号可能误判 0% | 识别 `cursor::session` 走并发合并的 `grok usage --json`；过期 xAI token 经 5 分钟冷却的 `grok sessions list` 静默续期，再调 HTTP + `x-userid` | **融合升级**：保留分产品用量解析，补齐 2.0 CLI 采集、静默续期、并发合并与 Free 保护 |
| 旧版 Cursor 兼容与 2.0 统一版过渡 | 拆分为 `grok` 与 `cursor`（含 CLI + Desktop worker 发现），已兼容 2.x 版本号；但 2.0 凭据/额度与更新检测未打通 | 双入口均为纯 CLI，不扫 Desktop；已打通 `cursor::session` 额度与 `grok update --check --json` | **保留双入口及 Desktop 发现**，补齐 2.0 凭据/额度与 `grok update --check --json` 检测 |

### 4.2 模块详细改造设计

#### 模块 G1：协议补全、统一 Elicitation 卡片、Plan Mode 与热连接复用（P1）
- **涉及文件**：`server/drivers/acp/grok.ts`、`server/drivers/acp/grok-signals.ts`、`server/drivers/acp/core.ts`、`server/native-cli-apps.ts`。
- **关键设计**：
  1. **保留我方权限与信号优势**：保留 Pi Bot 权限档位（`请求批准 ask` → `default`、`代我批准 auto` → `auto` + `clientType: "extension"`、`自动执行 full` → `bypassPermissions`，驱动层继续保留 `edits` → `acceptEdits` 兼容）与 `grokPermissionRequest` 会话白名单过滤、`cancelTrigger: "ctrl_c"`。
  2. **接入 `_x.ai/mcp/elicit` 与 `_x.ai/mcp/elicit_complete`**：改编 Orca `grok-requests.ts`，把 Grok 转发的 MCP 表单与 URL 授权请求映射到 AI Bot 统一 Elicitation 交互卡片（与 Claude Code、Codex 共用同一前端交互卡片组件），回传 `{ outcome, content }` / `{ outcome }`。
  3. **接入 `_x.ai/exit_plan_mode`**：参考 Orca `grokSettleRequest`，在 Grok 结束规划模式时将 `planContent` 完整展示在聊天回复中，并回传 `{ outcome: "abandoned", feedback }` 让 Grok 暂停等待用户下一轮确认，不再返 `-32601` 打断流程。
  4. **透出 Hook 拒绝与重试细节**：在 ACP 通知分发层解析 `HookDenied`（`cancellationContext.reason`）、`retry_state`（`type === "failed"`）与 `x.ai/models/update` 的 `totalContextTokens` 上下文窗口大小。
  5. **原生模式 `XAI_API_KEY` 认证兜底与热复用**：当 `input.nativeConfig === true` 且环境变量含 `XAI_API_KEY`、`initialize` 广告了 `xai.api_key` 时，优先选用 `xai.api_key`，否则按 `cached_token` / `grok.com` 回退；`native-cli-apps.ts` 对 Grok 连接按指纹短时复用 `ProviderInstance`，激活 `acp/core.ts` 既有的 `AcpHost` 进程复用。

#### 模块 G2：后台任务与子智能体追踪及精准单停（P1）
- **涉及文件**：`server/drivers/acp/core.ts`、`server/drivers/acp/grok.ts`、新增 `server/drivers/acp/grok-activity-tracker.ts`（改编自 Orca，附 MIT 声明）、`server/drivers/acp/background-work.ts`。
- **关键设计**：
  1. 在 `acp/core.ts` 增加面向驱动方言的厂商扩展通知钩子，不再一刀切忽略所有非 `session/update` 通知。
  2. 改编 Orca `grok-background-tasks.ts` 与 `grok-subagents.ts`，解析 `_x.ai/task_backgrounded`、`_x.ai/task_completed`、`BackgroundTaskStarted` / `TaskOutput` / `KillTask`，以及 `subagent_spawned`、`subagent_progress`（含 token 消耗）、`subagent_finished`、`SubagentCompleted`，统一上报到 AI Bot 工具活动流与「应用详情 → 原生会话」。
  3. 改编 Orca `grok-background-task-stop.ts` 与 `grok-subagent-stop.ts`，在运行中会话内支持按任务/子代理 ID 分别调用 **`_x.ai/task/kill`** 与 **`_x.ai/subagent/cancel`** 精准单停（先探活/判 `-32601` 兼容旧版），保留 `session/close` 作为整体清理兜底。

#### 模块 G3：原生会话分叉、压缩与动态推理深度目录（P1）
- **涉及文件**：`server/drivers/acp/grok.ts`、`server/drivers/acp/core.ts`、`server/grok-cli-control.ts`、`server/native-cli-control.ts`。
- **关键设计**：
  1. **保留外部共享 Leader 6 项控制**：保留 `grok-cli-control.ts` 经 `leader.sock` 实现的 `active_list` / `status` / `rename` / `delete` / `steer` / `interrupt` 能力与 `importGrokHistory`。
  2. **补齐 ACP 标准 `session/fork`**：参考 Orca `acp-conversation-copy.ts`，校验 `agentCapabilities.sessionCapabilities.fork` 后调用 `session/fork` 复制独立新原生会话 ID（校验非原 ID），需二次确认；同步在「应用详情 → 原生会话」暴露原生压缩入口。
  3. **动态读取各模型推理深度**：参考 Orca `grok-model-catalog.ts`，从 `initialize._meta.modelState`（兜底扩展 RPC `x.ai/models/list`）直接读取模型列表与每个模型的 `supportsReasoningEffort` / `reasoningEfforts` / 默认值，淘汰 `grok.ts` 中硬编码的 `effortLevels: ["low", "medium", "high"]`，同时省去每次拉模型都建临时 `session/new` 的开销。

#### 模块 G4：Windows / Linux 免 Node.js 托管安装与统一更新检测（P1）
- **涉及文件**：新增 `server/drivers/acp/grok-managed-runtime.ts`（改编自 Orca，附 MIT 声明）、`server/drivers/acp/grok.ts`、`server/engine-standalone.ts`、`server/standalone-releases.ts`、`server/engine-updates.ts`、`server/native-apps.ts`、`server/drivers/acp/cursor.ts`。
- **关键设计**：
  1. **发现顺序**：显式配置路径 > 本机 PATH 与 `$GROK_HOME/bin` > AI Bot 托管目录 `join(DATA_DIR, "agent-runtimes", "grok", <version>, "bin", "grok.exe")`。
  2. **免 Node.js 官方原生包托管下载**：改编 Orca `grok-managed-runtime.ts`，直接通过 HTTP 查询 `https://registry.npmjs.org/@xai-official/grok/latest` 及对应平台子包 `@xai-official/grok-<win32|linux>-<x64|arm64>`（不做 macOS / `darwin`），强校验官方公布的 **`sha512` integrity**，用 Node 内置 `zlib.createBrotliDecompress()` 解压 `bin/grok(.exe).br` 并经 `--version` 探活后原子生效；**不调用 npm、不依赖 Node.js**，彻底补齐 Windows 一键安装空白（本机已装优先，绝不覆盖外部安装）。
  3. **外部更新检测与 Cursor 兼容**：参考 Orca `grok-update-check.ts`，对本机已装 `grok` 通过 `grok update --check --json`（加 1 小时缓存与配置指纹）检测新版；保留 `Grok Build (formerly Cursor)` 的 CLI + Desktop worker 双发现优势，对旧版 `cursor-agent` 探测/非必要调用参考 `keepsEverySession: true` 避免污染用户历史。

#### 模块 G5：订阅额度双通道与 Grok Build 2.0 兼容（P0）
- **涉及文件**：`server/plan-usage.ts`、新增 `server/grok-usage-cli.ts`（改编自 Orca，附 MIT 声明）。
- **关键设计**：
  1. **保留既有解析优势**：继续保留对 `productUsage`（按产品/模型分项用量）与 `settings.subscription_tier_display` 的解析。
  2. **分级识别 `~/.grok/auth.json`**：改编 Orca `grok-auth.ts`，优先匹配 `https://auth.x.ai`（及其子键），并显式识别 Grok Build 2.0 合并 Cursor 后的 **`cursor::session`** 凭据。
  3. **Grok Build 2.0 走 `grok usage --json`**：命中 `cursor::session` 时，先通过 `grok --help` 门控并缓存能力，再走带并发合并（`joinSharedRun`）的 **`grok usage --json`** 读取套餐、周期与已用百分比，避免直连 `cli-chat-proxy.grok.com` 报 401。
  4. **xAI OAuth 静默续期与 HTTP 增强**：检测到普通 xAI token 过期（5 分钟提前量）时，先触发带 **5 分钟冷却** 与并发合并的 `grok sessions list` 静默续期，再重读 `auth.json`；请求 `cli-chat-proxy.grok.com/v1/billing?format=credits`、`billing`、`settings` 时补上 `x-userid` 头；改编 Orca `grok-fetcher.ts` 防止把 Free 账号或未上报百分比的月度账单误算成 0%，仅需 CLI 续期时提示“运行 `grok` 刷新”而非误导重新登录。

### 4.3 Grok Build 阶段隔离验证点（开工后必须全量通过）
- 环回/假 ACP 桩验证：保留 `ask`/`auto`/`full` 映射与 `extension` 审批；验证 `_x.ai/mcp/elicit` 表单/URL 接入统一卡片、`_x.ai/exit_plan_mode` 正常展示并暂停、`HookDenied` 透出、`XAI_API_KEY` 认证与热连接复用。
- 验证 `_x.ai/task_backgrounded` / `task_completed` 与 `subagent_spawned` / `progress` / `finished` 状态上报，以及 `_x.ai/task/kill` 与 `_x.ai/subagent/cancel` 精准停止与 `-32601` 旧版回退。
- 验证 ACP `session/fork` 生成独立新会话、`initialize._meta.modelState` 动态推理深度目录，以及既有 `leader.sock` 外部会话 6 项控制无回归。
- 环回 mock registry 验证 `@xai-official/grok-win32-x64` 免 Node.js 下载、SHA-512 校验失败拒绝、brotli 解压与 `--version` 探活。
- 隔离 `GROK_HOME` 夹具验证：`cursor::session` 走 `grok usage --json` 不触发 401；过期 xAI token 经 5 分钟冷却静默续期；`x-userid` 头透传与 Free 账号不误判 0%。
- 检查 MIT 归属文件头与 `third_party/orca/README.md` 同步更新。

---

## 五、第 4 站：DeepSeek Harness (DSH) 连接改造方案（已定稿）

### 5.0 源码核对基线
- **AI Bot**：`server/drivers/acp/deepseek.ts`、`server/drivers/acp/core.ts`、`server/drivers/acp/turn-state.ts`、`server/drivers/acp/config-options.ts`、`server/dsh-conversations.ts`、`server/dsh-history-worker.ts`、`server/dsh-control-plugin.ts`、`server/native-live-control.ts`、`server/native-cli-config.ts`、`server/native-desktop.ts`、`server/env-path.ts`、`server/native-cli-apps.ts`、`server/engine-install.ts`、`server/engine-updates.ts`、`server/engine-versions.ts`、`server/plan-usage.ts`。
- **Orca（`stablyai/orca@main`）**：`src/main/dsh/dsh-acp-launch-spec.ts`、`src/main/acp/acp-dialects/dsh-dialect.ts`、`src/main/dsh/dsh-configured-model.ts`、`src/main/dsh/dsh-session-transcript.ts`、`src/main/dsh/dsh-transcript-import.ts`、`src/main/ai-vault/scanners/dsh/session-scanner-dsh-source.ts`、`session-scanner-dsh-parser.ts`、`src/shared/dsh-session-log.ts`、`src/main/rate-limits/providers/deepseek/deepseek-fetcher.ts`、`src/main/agent-cli-update/agent-cli-update-agents.ts`。
- **上游 DSH 运行时核实（`@deepseek-ai/dsh@0.3.0-rc.4`）**：`@deepseek-ai/dsh-base/cordis.patch.yml`、`@deepseek-ai/dsh-acp-app/cordis.patch.yml`、`@deepseek-ai/dsh-acp/src/index.ts`、`@deepseek-ai/dsh-permission-presets/src/index.ts`、`@deepseek-ai/dsh-experimental-auto-review/src/index.ts`、`@deepseek-ai/dsh-user-approval/src/index.ts`。

### 5.1 对比总表与决策

| 维度 | AI Bot 现状 | Orca 做法（及 DSH 0.3 原生能力） | 决策结论 |
| --- | --- | --- | --- |
| 权限、沙箱、系统指令与审批卡详情 | 启动参数固定 `--profile acp`，不清洗 `DSH_PERMISSION_MODE`、不约束沙箱/审批；`turn.system` 直接拼进用户消息正文；`acp/core.ts` 未按 `toolCallId` 缓存前序工具详情，DSH 仅传 `{ toolCallId }` 导致审批卡缺命令详情 | Orca 用启动期临时 Cordis `--patch` 清洗环境变量、注入 `ctx.systemPrompt.section` 并强制校正 `sandbox/mode` + `approval/policy`（仅 2 档）；DSH 0.3 原生具备 4 档，其中第 4 档「自动审查 EXP (`auto`)」由 `@deepseek-ai/dsh-experimental-auto-review` 提供 | **吸收并超越 Orca**：采用临时 Cordis `--patch` 挂载系统指令与权限策略，将 Pi 3 档对齐 DSH 原生能力（`ask`→工作区内修改、`auto`→DSH 0.3 原生自动审查 EXP + 旧版兜底 `reviewPiTool`、`full`→完全权限），并补 `toolCallId` 审批详情回填 |
| 防历史污染 & 温进程复用 | DSH 无 `session/delete`；`fetchDeepSeekCatalog()` 刷新模型和一次性 `run_cli` 均写入真实 `$DSH_HOME/sessions` 留下垃圾会话；`run_cli` 每次结束 `dispose()` 杀进程（重启 ~1.6s+） | 临时 `--patch` 将 `session-persistence-jsonl.config.root` 重定向至私有临时目录并禁用 `session-query-sqlite`；常驻复用 ACP 进程 | **直接照抄**临时目录 `--patch` 隔离 + 接入短生命周期热进程池 |
| 模型配置继承、退役迁移与 Elicitation | `native-cli-config.ts` 误读不存在的 `config.yaml`；静态默认模型仍为已退役 `deepseek-v4-flash`；`config-options.ts` 丢弃空串 `""` effort；未声明 `elicitation`；缺错误分类 | 按 `profiles/acp/cordis.patch.yml` → `cordis.patch.yml` → `profiles/desktop/cordis.patch.yml` 读 `agent-default-model`；退役模型迁至 `deepseek-flash`；规范化 `""` effort；声明 `elicitation: { form: {} }` 并做精准错误分类 | **全部吸收**（Elicitation 接入 REL025 统一 AI Bot 内联卡片） |
| 本地历史读取 & 外部会话实时控制 | **独有优势**：可选装 `aibot-session-control` 插件通过 `typertGateway` 对外部 DSH Host 会话执行 `active_list/status/steer/queue/interrupt/rename`，续聊前做 `assertDshHostNotAttached` 防抢写；**致命暗坑**：`dsh-history-worker.ts` 写死 `version !== "0.3.0-rc.1"`，升级即失效 | 无外部 Host 实时控制；纯本地流式解码 `$DSH_HOME/sessions/**/session(.vN)?.jsonl(.zstd)?`（不依赖本机 DSH npm 包，支持 `v0..v4`、串联 zstd、半帧容错、挑最新代次、过滤子代理与系统注入） | **合并双强**：保留 AI Bot 的 Host 实时控制插件与防抢写检查；历史读取替换为 Orca 式纯本地 JSONL/`.zstd` 流式解码器 |
| 账户余额查看 | `plan-usage.ts` 无 DeepSeek 提供方 | 调官方 `GET https://api.deepseek.com/user/balance` 展示 CNY/USD 余额明细，但需用户单独再填一次 Key | **补齐并更省心**：零额外配置复用 `$DSH_HOME/.credentials.yaml` / `.env` / `DEEPSEEK_API_KEY` 查余额，兼容 DSH 0.3 账号登录态 |
| 安装、更新与发现（不做 macOS） | 区分 Windows `DSH CLI` 与 `DSH Desktop`（能解析 `dsh.cmd` 免 shell 启动）；已有私有 npm 一键安装，但 `engine-versions.ts` 钉死 `0.2.2-rc.1`、私有目录排在用户 PATH 前面、Node 下限仍为 `24.9.0` | Orca 对 DSH 无一键托管安装，仅提供手动 npm 命令与区分 npm / Desktop 内置版的更新提示 | **采纳方案 1**：升级现有私有 npm 一键装至 `LATEST`（`minNodeVersion: 24.22.3`），改为本机已装优先、托管兜底；更新区分 npm 与 Desktop 内置版；无合规 Node 时引导安装自带运行时的 DSH Desktop 或 Node 24+；**不做 macOS** |

### 5.2 模块详细改造设计

#### 模块 D1：临时 Cordis `--patch` 权限/沙箱强制对齐、原生自动审查 EXP 与审批卡回填（P0）
- **涉及文件**：`server/drivers/acp/deepseek.ts`、`server/drivers/acp/core.ts`、`server/drivers/acp/turn-state.ts`、`server/drivers/pi-agent.ts`、新增 `server/drivers/acp/dsh-launch-patch.ts`（改编自 Orca `dsh-acp-launch-spec.ts`，附 MIT 声明）。
- **关键设计**：
  1. **清洗环境变量**：启动 `dsh --profile acp` 前统一清洗宿主/配置中大小写不敏感的 `DSH_PERMISSION_MODE` 与非法 env 键名，防止外部环境变量静默放宽沙箱。
  2. **启动期临时 Cordis `--patch` 插件（零持久化污染，退出自动清理）**：
     - 通过 `ctx.systemPrompt.section({ name: "aibot-instructions", order: 900, text, interpolate: false })` 干净挂载系统指令，彻底停止将 `turn.system` 拼进用户消息文本前（不再污染用户于 DSH Desktop 看到的首条消息）。
     - 在 `agent/created` 钩子中按 AI Bot 当前 Bot 权限档位强制落地并校验策略（校验不一致直接 fail-closed 报错，防止复用旧提权会话时静默越权）：
       - **请求批准（`ask`）**：不设 `DSH_PERMISSION_MODE`，禁用/覆盖持久提权 preset，将 `sandbox/mode` 校准为 `workspace-write`、`approval/policy` 校准为 `ask`（若旧会话曾为 `danger-full-access` / `never` 则追加降级事件）。
       - **代我批准（`auto`）**：优先挂载 DSH 0.3 自带的 **`@deepseek-ai/dsh-experimental-auto-review`**（在临时 `--patch` 中保留 `permission` 预设服务并插入该插件），对根会话调用 `permissionPresets.set(session, "auto")` 启用 DSH 原生「自动审查 EXP」（`sandbox: danger-full-access` + `approval: ask` + 前置 LLM 风险分级：低风险直通、中风险验授权、高风险拦截；审查拒绝时因 `approval: ask` 自动走 `session/request_permission` 弹回 AI Bot 人工审批卡）。若检测到本机 DSH 为旧版（`0.2.x` 不含该包），则按 `workspace-write` + `ask` 启动并平滑降级至 AI Bot 侧的 `reviewPiTool` 独立审核。
       - **自动执行（`full`）**：显式传入 `DSH_PERMISSION_MODE=danger-full-access`，并在 `agent/created` 校验 `sandbox === "danger-full-access"` 且根会话 `approval === "never"`。
     - *(DSH 的「仅可查看 `read-only`」不在 Pi 3 档菜单暴露，仅在访客受限/只读场景按需下发。)*
  3. **修复 DSH 审批卡缺命令详情**：`@deepseek-ai/dsh-acp` 发送 `session/request_permission` 时仅携带 `toolCall: { toolCallId }`（工具名与参数在前序 `session/update` `tool_call` 中已发出）。在 `acp/turn-state.ts` 中为当前 turn 缓存 `toolCallId → { title, kind, rawInput }`，并在 `acp/core.ts` 处理 `session/request_permission` 时按 `toolCallId` 自动回填缺失字段，确保审批卡片和 `reviewPiTool` 完整可见命令与参数。
  4. **不碰用户全局配置**：不照抄 Orca 的 `DshHookService`（不改写用户 `~/.dsh/cordis.patch.yml`）。

#### 模块 D2：防 `$DSH_HOME/sessions` 历史污染与短时热进程复用（P0）
- **涉及文件**：`server/drivers/acp/deepseek.ts`、`server/drivers/acp/dsh-launch-patch.ts`、`server/native-cli-apps.ts`。
- **关键设计**：
  1. **临时目录 `--patch` 隔离**：改编 Orca `dshSessionFolderArgs`，为模型目录探测（`fetchDeepSeekCatalog`）、后台摘要（`generateMemoryText`）和一次性委派任务（`turn.ephemeral === true`）自动创建私有临时运行目录并生成 `session-persistence.patch.json`：
     `[{ "id": "session-persistence-jsonl", "config": { "root": "<temp>/sessions" } }, { "id": "session-query-sqlite", "disabled": true }]`，经 `--patch` 传入，用完随进程清理。仅当明确 `newConversation: true` 或续聊绑定 `threadId` 时才落盘至真实 `$DSH_HOME/sessions`。
  2. **热进程复用**：`native-cli-apps.ts` 对 DSH 连接按 `(instanceId, cli, envFingerprint, approvalMode, ephemeral)` 缓存并短时复用 `ProviderInstance` 与底层的 `AcpHost`，避开每轮 ~1.6s+ 冷启；切换权限档位（如 `ask` ↔ `auto` ↔ `full`）或连接配置变化时自动重启进程以应用新 `--patch`。

#### 模块 D3：Cordis 默认模型继承、退役模型迁移、Elicitation 与错误分类（P1）
- **涉及文件**：`server/native-cli-config.ts`、`server/drivers/acp/deepseek.ts`、`server/drivers/acp/config-options.ts`、`server/drivers/acp/core.ts`、新增 `server/drivers/acp/dsh-configured-model.ts`（改编自 Orca，附 MIT 声明）。
- **关键设计**：
  1. **修复 Cordis 配置读取与 Desktop 默认模型继承**：修正 `native-cli-config.ts` 中 `deepseekAgent` 分支，停止读取不存在的 `config.yaml` / `profiles/acp/config.yaml`；改编 Orca `readDshConfiguredModel`，按 `profiles/acp/cordis.patch.yml` → 全局 `cordis.patch.yml`（先检显式 `acp` route，再查 `agent-default-model`）→ `profiles/desktop/cordis.patch.yml` 的优先级解析默认模型，并把上述文件纳入 `modelScope` 变更指纹。
  2. **更新默认模型与退役模型自动迁移**：将 `DEEPSEEK_MODELS.default` 从已退役的 `deepseek-official/deepseek-v4-flash` 更新为 `deepseek-official/deepseek-flash`；改编 Orca `dsh-dialect.ts`，将旧绑定/已存配置中的退役 ID（`deepseek-v4-flash`、`deepseek-v4-flash-vision-exp`）自动映射至当前已列出的继任模型 `deepseek-flash`。
  3. **保留 Provider 默认推理深度（`""`）**：修复 `acp/config-options.ts` 用 `nonempty(entry.value)` 误丢空字符串选项的问题，在 DSH 方言中将线上的 `""` 与 UI 的 `default`（Provider default）双向映射。
  4. **统一 ACP Form Elicitation 与精准错误分类**：在 `acp/core.ts` 支持驱动按方言声明 `clientCapabilities.elicitation = { form: {} }`，收到标准 ACP 表单请求时接入 REL025 统一 AI Bot 内联交互卡片；为 `deepseekSupport` 补齐 `classifyError`（精确识别无 API Key / 未登录、`session cwd does not match`、`session is already active`、`unknown session:` 以及 `mcp-client(<name>): initial connection or tool synchronization failed`）。

#### 模块 D4：保留外部 Host 实时控制 + 升级纯本地 JSONL/`.zstd` 历史解码器（P0）
- **涉及文件**：`server/dsh-conversations.ts`、退役或重写 `server/dsh-history-worker.ts`、新增 `server/dsh-session-transcript.ts`（改编自 Orca `dsh-session-transcript.ts`、`dsh-session-log.ts`、`session-scanner-dsh-parser.ts`、`dsh-transcript-import.ts`，附 MIT 声明）；保留 `server/dsh-control-plugin.ts` 与 `server/native-live-control.ts`。
- **关键设计**：
  1. **完整保留我方外部控制优势**：保留可选装的 `aibot-session-control` Cordis 插件（经 `typertGateway` 控制外部运行中 DSH Host 会话的 `active_list` / `status` / `steer` / `queue` / `interrupt` / `rename`）以及 `run_cli` 续聊前的 `assertDshHostNotAttached` 防抢写检查。
  2. **彻底解除 `0.3.0-rc.1` 版本死锁**：不再动态 `import` 用户本地 DSH npm 内部包来读历史；改为直接读取 `dshPersistenceConfig` 确认的 `$DSH_HOME/sessions/<cwd-slug>/<session-id>/session(.vN)?.jsonl(.zstd)?`：
     - 按代次上限（当前 `v0..v4`）校验，同会话目录自动择优最高代次且优先最新 canonical 文件；
     - 支持明文 `.jsonl` 与串联 Zstandard `.jsonl.zstd` 流式解压（容忍写入中末尾半帧，保留已提交记录）；
     - 过滤子智能体（`origin === "subagent"` 或 `delegationDepth > 0`）与非直接用户输入（`source.kind !== "user"` 的系统/上下文注入）；
     - 解析标题（`session/title` 区分正式标题与 fallback）、最近模型路由、累计 token 与用户/助手/工具消息，保持只读安全边界与读取预算。

#### 模块 D5：DeepSeek 预付费余额采集与零额外配置展示（P1）
- **涉及文件**：`server/plan-usage.ts`、新增 `server/deepseek-usage.ts`（改编自 Orca `deepseek-fetcher.ts`，附 MIT 声明）及「应用」详情余额组件。
- **关键设计**：
  1. **零额外配置复用 DSH 凭据**：复用 `deepseek.ts` 已有的多层凭据解析顺序（`$DSH_HOME/.credentials.yaml` v1 `refs:` 及旧版扁平键 → `DEEPSEEK_API_KEY` 环境变量 → `$DSH_HOME/.env`），无需用户重复粘贴 API Key。
  2. **调用官方余额接口**：`GET https://api.deepseek.com/user/balance`（`Authorization: Bearer <key>`，15s 超时、32KB 响应上限、禁止重定向、复用桌面系统代理），用严格校验解析 `is_available` 与去重排序后的多币种 `balance_infos`（CNY / USD 的 `total_balance`、`topped_up_balance`、`granted_balance`）。
  3. **异常与账号登录兼容**：正确处理 401/403（按 Key 指纹缓存失效态）、429（解析 `Retry-After` 冷却）与并发合并；若用户仅在 DSH 0.3 使用了 `deepseek-account` 账号登录而未配置独立 API Key，明确展示「已通过 DeepSeek 账号登录（无独立 API Key 余额查询）」，不误报登录失效。仅展示余额，不提供充值按钮。

#### 模块 D6：方案 1 安装、更新与 Windows 双发现收口（P1，不做 macOS）
- **涉及文件**：`server/engine-versions.ts`、`server/engine-install.ts`、`server/engine-updates.ts`、`server/drivers/acp/deepseek.ts`、`server/native-desktop.ts`、`server/env-path.ts`、`server/native-apps.ts`。
- **关键设计**：
  1. **保留 Windows 双卡与免 shell 启动**：维持 `DSH CLI` 与 `DSH Desktop` 独立入口，保留 Windows 扫描 `%LOCALAPPDATA%\Programs\DeepSeek Harness` 与 `%ProgramFiles%\DeepSeek Harness` 下的 `resources\runtime\cli\bin\dsh.cmd` 及 `ELECTRON_RUN_AS_NODE=1` + `app.asar` 免 shell 启动；不做 macOS `.app` 或 Homebrew 适配。
  2. **升级私有 npm 一键安装并改回本机优先**：
     - 将 `ENGINE_VERSIONS.deepseekAgent.target` 从过时的 `0.2.2-rc.1` 升级为 `LATEST`，`minNodeVersion` 同步更新为 `24.22.3`；
     - 调整 `registerEnginesBinDir` / `dsh` 查找顺序，落实「用户本机已装全局 CLI / Desktop 优先 > AI Bot `DATA_DIR/tools/npm` 托管兜底」，不覆盖用户自有安装。
  3. **区分来源的更新提示与缺 Node 引导**：
     - AI Bot 私有目录安装的副本走既有 `engine-updates.ts`（空闲旁路升级 + `dsh --profile acp` `initialize` 探活切换）；
     - 外部安装只做提示不代改：全局 npm 提示运行 `npm install -g @deepseek-ai/dsh@latest`，DSH Desktop 内置版提示前往官方下载页更新 Desktop（不误导跑 npm）；
     - 本机缺少 Node.js `>= 24.22.3` 或 npm 时，在应用详情直接给出「安装 DeepSeek Harness Desktop（自带独立运行时，免装 Node，装完自动识别）」与「安装 Node.js 24+ 后一键安装 CLI」两条清晰引导（不代装 Desktop，现阶段不自建便携 Node 24 托管器）。

### 5.3 DeepSeek Harness (DSH) 阶段隔离验证点（开工后必须全量通过）
- 隔离 `DSH_HOME` 夹具验证：临时 Cordis `--patch` 干净注入系统指令（不污染首条用户消息）；`ask`（工作区内修改）、`auto`（DSH 0.3 原生自动审查 EXP 及旧版回退 `reviewPiTool`）、`full`（完全权限）均正确清洗环境变量、生效且跨降级不越权。
- 假 ACP 桩验证：DSH 仅发送 `{ toolCallId }` 的 `session/request_permission` 能按前序 `tool_call` 准确回填命令与参数展示在审批卡；声明 `elicitation: { form: {} }` 后表单请求正常渲染 AI Bot 统一交互卡片。
- 验证 `fetchDeepSeekCatalog()` 与一次性委派（`ephemeral: true`）通过临时目录 `--patch` 隔离，真实 `$DSH_HOME/sessions` 零残留；连续委派复用热进程且切换权限档位自动重启。
- 验证 `readDshConfiguredModel` 正确解析 `profiles/acp/cordis.patch.yml` → `cordis.patch.yml` → `profiles/desktop/cordis.patch.yml`、迁移退役 `deepseek-v4-flash` 至 `deepseek-flash` 并保留 `""` effort 选项。
- 夹具验证纯本地 JSONL / 串联 `.zstd` 解码器在 DSH `0.3.0-rc.4`（及 `v0..v4`、末尾半帧、子代理日志）下正常列出与读取历史，且既有 `aibot-session-control` 实时控制与 `assertDshHostNotAttached` 无回归。
- 环回桩验证 DeepSeek `/user/balance` 复用 `.credentials.yaml` / `.env` / 环境变量读取多币种余额、401 指纹缓存、429 `Retry-After` 退避及无 Key 账号登录态清晰展示。
- 验证 Windows `DSH CLI` / `DSH Desktop` 双发现、本机优先于 `DATA_DIR/tools/npm`、区分来源更新提示与缺 Node 24.22.3+ 引导文案。
- 检查 MIT 归属文件头与 `third_party/orca/README.md` 同步更新。

---

## 六、第 5 站：Pi CLI 连接改造方案（已定稿）

> 说明：本站针对「应用」页作为外部工具接入的本机 `pi` CLI（`@earendil-works/pi-coding-agent`，`server/drivers/pi.ts`），不影响 AI Bot 内部驱动 Bot 主聊天的内置 `pi-agent.ts` 运行时。

### 6.0 源码核对基线
- **AI Bot**：`server/drivers/pi.ts`、`server/drivers/pi-agent-dir.ts`、`server/drivers/pi-session.ts`、`server/drivers/pi-mcp-extension.ts`、`server/drivers/pi-control-extension.ts`、`server/drivers/pi-rpc.ts`、`server/drivers/pi-catalog.ts`、`server/drivers/pi-usage.ts`、`server/pi-session-occupancy.ts`、`server/native-conversation-files.ts`、`server/native-live-control.ts`、`server/native-cli-apps.ts`、`server/engine-standalone.ts`、`server/engine-versions.ts`。
- **Orca（`stablyai/orca@main`）**：`src/main/pi/rpc-agent-definition.ts`、`src/main/pi/rpc/launch/rpc-launch.ts`、`rpc-launch-resolution.ts`、`src/main/pi/rpc/rpc-protocol.ts`、`rpc-extension-dialogs.ts`、`rpc-turns.ts`、`rpc-retry-activity.ts`、`rpc-compaction.ts`、`rpc-session-adapter.ts`、`src/main/pi/rpc/background-work/rpc-background-work-bridge-source.ts`、`src/main/pi/rpc/options/rpc-model-catalog-probe.ts`、`rpc-model-options.ts`、`src/main/pi/pi-stored-credential-providers.ts`、`src/main/pi/transcripts/pi-session-history.ts`。
- **上游 Pi Release 核实（`earendil-works/pi@v1.11.0`）**：官方 GitHub Release 发布免 Node.js 独立二进制包 `pi-windows-x64.zip`、`pi-windows-arm64.zip`、`pi-linux-x64.tar.gz`、`pi-linux-arm64.tar.gz` 及 `SHA256SUMS`。

### 6.1 对比总表与决策

| 维度 | AI Bot 现状 | Orca 做法（及上游 Pi `v1.11.0`） | 决策结论 |
| --- | --- | --- | --- |
| 配置继承、防历史污染与系统指令 | 一次性委派（`ephemeral: true`）仍走 `pi-agent-dir.ts` 重定向到 `pi-own`（丢用户 `AGENTS.md`/skills/extensions/MCP）并写 `DATA_DIR/pi-sessions/`；系统指令拼在首条用户消息前 | 始终直连真实 `~/.pi/agent`；用 `--append-system-prompt <file>` 干净挂载系统指令；模型探测传 `--no-session --no-tools --no-mcp` 并自动取消启动期扩展弹窗 | **照抄 Orca**：原生模式去 `pi-own` 隔离，一次性委派传 `--no-session` 零落盘，系统指令改用 `--append-system-prompt <file>` |
| 权限审批（挂钩 Bot 三档） | `pi-mcp-extension.ts` 只拦 `local-computer`/`custom` MCP，对 Pi 内置 `bash`/`powershell`/`edit`/`write` 零拦截（选 `ask`/`auto` 仍裸奔） | Pi 无内置权限开关，Orca 直接拒绝非 Full Access 启动 | **AI Bot 反超 Orca**：在已挂载的 `-e pi-mcp-extension.ts` 的 `tool_call` 钩子按发起 Bot 的 `approvalMode` 门控内置写/执行工具（`ask` 审批卡 / `auto` `reviewPiTool` 独立审核 / `full` 放行） |
| 热复用、流式进度、弹窗与模型目录 | 每轮结束 `killCliTree` 零复用；丢 `tool_execution_update` 与 `auto_retry_*`；漏 `editor` 弹窗；超长帧整行丢弃易卡死；推理深度全局硬编码 6 档 | 常驻热复用；完整处理流式工具输出、自动重试、`editor` 弹窗与超长帧头抢救；按 `model.reasoning` / `thinkingLevelMap` 算逐模型推理深度 | **全部吸收**：补短时热复用、流式输出、自动重试、超长帧头抢救、`editor` 接入统一卡片与动态推理深度 |
| 原生会话管理与外部实时控制 | **独有优势**：有 `pi-control-extension.ts` 实时控制外部 Pi 终端、树状 JSONL 读取与 `pi-session-occupancy.ts` 防抢写；缺主动 `compact`、`fork`、离线/自有 `rename` 与扩展后台存活探测 | 无外部终端实时控制；支持原生 `compact`（含自定义指令）、`--fork <sessionFile>`、`set_session_name` 与 `@agegr/pi-web/session-liveness/v1` | **合并双强**：保留外部控制与防抢写，补齐 `compact`、`--fork`、`rename` 与扩展后台存活探测 |
| 凭据状态与额度 | BYOK 无订阅额度；但 `snapshot()` 无条件返回 `authenticated: true`，空凭据仍报已就绪 | 同无订阅额度；扫 `auth.json` provider 键作缓存指纹，并在 `provider === "unknown"` 时明确提示未配置 | **补齐清晰态**：不强造额度条，准确识别已配置 Provider 与空凭据态 |
| 安装与更新（不做 macOS） | 仅支持 npm 且 `engine-versions.ts` 钉死 `1.5.0`（最新已到 `1.11.0`） | Orca 对 `pi` 无托管安装（仅 `omp` 有托管） | **反超 Orca**：接入上游 `earendil-works/pi` 官方独立二进制（`pi-windows-x64/arm64.zip` + Linux + `SHA256SUMS`）到 `engine-standalone` 实现免 Node 托管兜底（本机已装优先，不做 macOS） |

### 6.2 模块详细改造设计

#### 模块 P1：真实 `~/.pi/agent` 直连、`--no-session` 零落盘与干净系统指令（P0）
- **涉及文件**：`server/drivers/pi.ts`、`server/drivers/pi-agent-dir.ts`、`server/drivers/pi-session.ts`。
- **关键设计**：
  1. **原生模式彻底去 `pi-own` 隔离**：当 `input.nativeConfig === true` 且非 `guestConfined` 时，无论持久化原生会话还是 `ephemeral: true` 一次性委派，均直连用户真实 `~/.pi/agent`（不再调用 `withOwnPiAgentDir`），完整继承用户 `AGENTS.md` / `CLAUDE.md` / `SYSTEM.md` / skills / extensions / packages / `mcp.json`。
  2. **一次性委派零落盘**：`turn.ephemeral === true` 时改传 `--mode rpc --no-session`，不再在 `DATA_DIR/pi-sessions/` 写入无用会话目录。
  3. **干净系统指令挂载**：将非空的 `turn.system` 写入本轮临时指令文件（`0600`，退出清理），通过 Pi 原生 `--append-system-prompt <file>` 传入，彻底停止拼在用户消息正文前污染原生聊天记录。
  4. **快速安全探测**：`fetchPiModels` 在 Pi `>= 1.0.4` 时追加 `--no-tools --no-mcp`（参考 Orca `piSessionlessToolLimit`），并自动对启动期冒出的 `extension_ui_request` 回复 `{ cancelled: true }` 防止用户扩展弹窗卡死目录探测。

#### 模块 P2：通过 `-e` 扩展补齐 Pi 内置工具三档权限对齐（P0）
- **涉及文件**：`server/drivers/pi-mcp-extension.ts`、`server/drivers/pi.ts`、`server/drivers/pi-agent.ts`。
- **关键设计**：
  1. **统一挂钩 Bot 三档审批**：不在应用详情新增独立权限选项，由 `run_cli` 透传发起 Bot 当前 `approvalMode`（`ask` / `auto` / `full`）至 `AI_BOT_MCP_CONFIG`。
  2. **内置工具 `tool_call` 门控**：在 `pi-mcp-extension.ts` 的 `pi.on("tool_call", async (event, ctx) => ...)` 中对 Pi 内置高影响工具（`bash`、`powershell`、`edit`、`write` 等非只读工具）实施门控（`read`/`grep`/`find`/`ls` 等只读工具放行）：
     - **`ask`（请求批准）**：调用 `ctx.ui.confirm` 附带工具名与结构化参数摘要（命令/目标路径）回调 AI Bot 弹出审批卡片（尊重 Bot「命令允许列表」与本会话记住）；用户拒绝或超时返回 `{ block: true, reason }`。
     - **`auto`（代我批准）**：同上经 `extension_ui_request` 回调至 AI Bot，交由 **`reviewPiTool`（AI 独立审核）** 自动判断——安全操作自动回 `{ confirmed: true }` 并写审计日志，高危或存疑动作转人工审批卡片。
     - **`full`（自动执行）**：扩展对内置工具零拦截直接放行（仍保留 `local-computer` 与 AI Bot 安全底线）。
  3. **兼容用户扩展**：用户自行安装于 `~/.pi/agent` 的安全/工具扩展原样加载叠加生效。

#### 模块 P3：短时热复用、流式进度、自动重试、超长帧抢救与动态推理深度（P1）
- **涉及文件**：`server/drivers/pi.ts`、`server/drivers/pi-rpc.ts`、`server/drivers/pi-catalog.ts`、`server/native-cli-apps.ts`。
- **关键设计**：
  1. **按指纹短时热进程复用**：在 `pi.ts` 与 `native-cli-apps.ts` 中按 `(instanceId, cli, cwd, sessionPath/ephemeral, approvalMode, envFingerprint)` 保留空闲热 Pi RPC 进程（空闲超时自动回收），不再每轮 `settle` 无条件 `killCliTree` 强杀重起；切换权限档位、项目目录或凭据变更时自动淘汰重启。
  2. **流式进度与自动重试**：解析 `tool_execution_update` 持续上报长命令增量输出；改编 Orca `rpc-retry-activity.ts` 处理 `auto_retry_start` / `auto_retry_end`，在聊天活动流提示自动重试原因并在最终失败时透出 `finalError`。
  3. **超长帧头抢救**：改编 Orca `piRpcSkippedEvent`，当单行 RPC 输出超过长度上限被跳过时，先从帧前缀提取 `type` / `toolCallId` / `toolName` / `role` / `success` 以正确闭合进行中的工具或回合，并在聊天中提示内容截断，避免前端永久转圈。
  4. **统一 Elicitation 弹窗与动态推理深度**：补齐 `extension_ui_request` 的 `editor`（多行输入+预填）并统一接入 REL025 AI Bot 内联交互卡片；改编 Orca `readPiRpcModelOptions`，依据 `get_available_models` 返回的 `model.reasoning` 与 `thinkingLevelMap` 精准计算每个模型实际支持的推理深度，淘汰全局硬编码 6 档。

#### 模块 P4：原生 `compact`、`--fork`、重命名与扩展后台存活探测（P1）
- **涉及文件**：`server/drivers/pi.ts`、`server/native-cli-control.ts`、`server/native-conversation-files.ts`、`server/pi-session-occupancy.ts`、`server/drivers/pi-control-extension.ts`、新增 `server/drivers/pi-background-work-bridge.ts`（改编自 Orca `rpc-background-work-bridge-source.ts`，附 MIT 声明）。
- **关键设计**：
  1. **保留外部控制与防抢写优势**：完整保留 `pi-control-extension.ts` 的外部 Pi 终端 6 项实时控制与 `assertPiSessionIdle` 占用保护（可后续进一步优化 Windows 进程探测性能），并保留树状 `parentId` 活跃分支读取。
  2. **补齐原生会话操作**：
     - **原生压缩（`compact`）**：在「应用详情 → 原生会话」暴露主动压缩，调用 RPC `compact`（支持可选 `customInstructions`，处理「会话过小无需压缩」提示，发送新消息时自动等待压缩完成）。
     - **原生分叉（`fork`）**：基于源 `sessionFile` 启动 `--fork <sessionFile>`（或跨目录打开时自动分叉），校验返回新文件路径且不改写原文件，需二次确认。
     - **原生重命名（`rename`）**：热会话直接调用 RPC `set_session_name`，离线会话按 Pi 树状日志规范追加 `session_info` 记录并回读校验，同步 Bot 绑定。
  3. **扩展后台存活探测**：改编 Orca `rpc-background-work-bridge-source.ts` 接入 Pi 共享存活注册表（`@agegr/pi-web/session-liveness/v1`），在空闲回收热进程前先探测扩展是否有后台任务在运行，防止误杀后台任务。

#### 模块 P5：BYOK 凭据清晰态与 Windows/Linux 免 Node.js 官方独立包托管（P1，不做 macOS）
- **涉及文件**：`server/drivers/pi.ts`、`server/native-cli-config.ts`、`server/engine-standalone.ts`、`server/standalone-releases.ts`、`server/engine-versions.ts`、新增 `server/drivers/pi-managed-runtime.ts`。
- **关键设计**：
  1. **准确识别凭据状态**：不强造订阅额度条；修改 `pi.ts` `snapshot()` 与 `native-cli-config.ts`，扫描 `~/.pi/agent/auth.json` 的 Provider 键列表（参考 Orca `piStoredCredentialProviders`，仅以键集合入缓存指纹，避免 OAuth token 刷新触发无意义缓存失效）及受支持环境变量，在应用详情展示已配置 Provider 标签；若未配置任何凭据或 `get_state` 返回 `provider === "unknown"`，明确提示「尚未配置模型凭据（运行 `pi` 后执行 `/login` 或配置 API Key）」，不再误报 `authenticated: true`。
  2. **免 Node.js 官方独立二进制兜底（不做 macOS）**：对接 `https://github.com/earendil-works/pi/releases/latest` 的官方独立包（Windows：`pi-windows-x64.zip` / `pi-windows-arm64.zip`；Linux：`pi-linux-x64.tar.gz` / `pi-linux-arm64.tar.gz`）与 `SHA256SUMS`，接入 AI Bot 现有 `engine-standalone` 底座，校验 SHA-256 并 `--version` 探活后原子生效；**始终坚持本机已装 `pi` 优先、托管仅作兜底**，同步将 `ENGINE_VERSIONS.piAgent.target` 从旧版 `1.5.0` 升级跟进（最低 RPC 版本要求 `>= 0.84.0`，有限工具模式要求 `>= 1.0.4`）。

### 6.3 Pi CLI 阶段隔离验证点（开工后必须全量通过）
- 隔离 `PI_CODING_AGENT_DIR` 夹具验证：原生模式下 `ephemeral: true` 直连真实目录继承 `AGENTS.md`/skills/extensions 且传 `--no-session` 零落盘；系统指令经 `--append-system-prompt <file>` 传入不污染首条用户消息；目录探测传 `--no-tools --no-mcp` 且自动取消启动期扩展弹窗。
- 验证 `-e pi-mcp-extension.ts` 在 `ask` / `auto` / `full` 下对内置 `bash`/`powershell`/`edit`/`write` 的门控生效（`read`/`ls` 放行，`ask` 弹审批卡并拒阻断，`auto` 走 `reviewPiTool` 独立审核高危转人工，`full` 零拦截）。
- 假 Pi RPC 桩验证：热进程按指纹复用；`tool_execution_update` 流式输出、`auto_retry_start/end` 重试提示、超长帧头抢救闭合工具、`editor` 多行卡片与按 `thinkingLevelMap` 动态推理深度均正常。
- 验证原生 `compact`、`--fork` 分叉、`set_session_name` 重命名、`session-liveness/v1` 后台存活防误杀，以及既有 `pi-control-extension.ts` 外部终端 6 项控制与 `assertPiSessionIdle` 无回归。
- 验证 `snapshot()` 准确区分已配 Provider 与空凭据态；环回 mock GitHub Release 验证 `pi-windows-x64.zip` 免 Node.js 下载、SHA-256 校验、损坏拒绝与 `--version` 探活，且本机已装 `pi` 优先于托管副本。
- 检查 MIT 归属文件头与 `third_party/orca/README.md` 同步更新。

---

## 七、第 6 站：Hermes 连接改造方案（已定稿）

### 7.0 源码核对基线
- **AI Bot**：`server/drivers/acp/hermes.ts`、`server/drivers/acp/core.ts`、`server/drivers/acp/session-modes.ts`、`server/drivers/acp/conversations.ts`、`server/drivers/permission-command.ts`、`server/hermes-gateway.ts`、`server/hermes-cli-control.ts`、`server/portable-hermes.ts`、`server/native-cli-config.ts`、`server/native-cli-apps.ts`、`server/env-path.ts`、`shared/approval-mode.ts`、`server/auto-approve.ts`。
- **Orca（`stablyai/orca@main`）**：`src/main/hermes/hermes-acp-launch-spec.ts`、`src/main/acp/acp-dialects/hermes-dialect.ts`、`src/main/hermes/hermes-default-home.ts`、`src/shared/hermes/hermes-active-profile-home.ts`、`src/main/ai-vault/scanners/hermes/hermes-state-db-conversations.ts`、`src/main/ai-vault/scanners/hermes/hermes-state-db-activity.ts`、`src/main/ai-vault/scanners/hermes/session-scanner-hermes-sources.ts`、`src/main/hermes/hermes-transcript-import.ts`、`docs/site/content/docs/agents/hermes.mdx`。
- **上游 Hermes 源码核验（`NousResearch/hermes-agent@v1.0.8`）**：`acp_adapter/entry.py`（`hermes acp --version` 零联网本地输出版本号）、`acp_adapter/server.py`（`session/fork`、`session/close`、`session/set_mode`、`session/set_config_option(edit_approval_policy)`、`usage_update`、`/compress`）、`acp_adapter/model_catalog.py`、`acp_adapter/elicitation.py`（`elicitation.form` 表单提问）。

### 7.1 对比总表与决策

| 维度 | AI Bot 现状 | Orca 做法（含上游 `v1.0.8` 实况） | 决策结论 |
| --- | --- | --- | --- |
| Windows 目录、Profile 与发现 | `windowsKnownDirs()` 未扫 `%LOCALAPPDATA%\hermes\bin`；`native-cli-config.ts` 与 `hermes.ts` 写死 `~/.hermes` 且不认 `active_profile`；**独有** `portable-hermes.ts` 便携版直拉 | Windows 默认主目录优先 `%LOCALAPPDATA%\hermes`（不存在才回退 `~/.hermes`），自动扫 `%LOCALAPPDATA%\hermes\bin` 与 `~/.local/bin`，解析 `active_profile` 落到 `profiles/<name>/` | **照抄 Orca 路径与 profile 解析** + 保留 `portable-hermes.ts`（不做 macOS） |
| 版本探测、防 `state.db` 污染与冷启复用 | 裸 `hermes --version` 会先联网查更新；模型拉取、记忆维护、临时任务 `session/new` 永久污染 `state.db`；每轮 `dispose()` 每次冷启 6–7s | 用 `hermes acp --version` 零联网秒出（校验 `>= 0.23.0`）；探测/临时会话跑完调 `hermes sessions delete --yes <id>` 清除记录；长连复用 | **全面吸收 Orca**（不向用户项目写 `.hermes.md`，避免污染 git 工作区） |
| 权限映射、代我批准与决策/提问卡 | `ask`/`auto`/`full` 全设 `default`；`auto` 退化成每次弹人工卡；`core.ts` 仅认 `interaction_` 为提问，`full` 会把 `clarify-*`/`model-confirm-*` 误当普通权限自动批准 | 识别 ACP mode 仅控文件编辑（`default`/`accept_edits`/`dont_ask`），命令仍由 profile 规则发回；将 `clarify-*`/`model-confirm-*` 独立路由给人；处理轮次中切 mode `-32603` 与超时卡清理 | **融合并超越 Orca**：保持 3 档 Bot 菜单，`auto` 接入 `reviewPiTool` 独立审核；修 `clarify-*`/`model-confirm-*` 误答并接入 `elicitation.form` |
| 工具卡片、登录态与错误分类 | Hermes `tool_call` 不填 `rawInput` 导致展示残缺且 `acpAnswersAlone` 漏检安全底线；`isAuthenticated` 写死 `true` | 从 `$ <cmd>` 与 `locations[0].path` 回填 `rawInput`，结构化解析 `terminal result` 输出与退出码；拦截未配置 provider 固定文案转登录引导；实查 `auth.json`/`.env`/`config.yaml` | **直接照抄适配 Orca** |
| 历史读写、分叉压缩与实时外控 | 读历史每次冷起 `hermes acp` 慢且只看单 profile；缺 `session/fork` 与 `/compress`；**独有** `hermes-gateway.ts` + `hermes-cli-control.ts` 6 动作实时外控 | 只读直查 `state.db` 毫秒级列多 profile 历史（自动串联 `compression` 压缩链、折叠 `reset`、滤子代理/工具行）；支持 `/compact → /compress`；无外部实时控管 | **合并双强**：直查 `state.db` + 补 `session/fork` & `/compress` + **完整保留 Gateway 6 动作实时外控** |
| 安装、更新与状态/额度 | 已内置 Linux `install.sh` + Windows `install.ps1`；无额度条 | 同样不做托管二进制（Python + `uv` 源码生态）；无专属额度条；Windows 另有 MSIX 版 Hermes Desktop 共用 `%LOCALAPPDATA%\hermes` | **保持现状并补齐自动发现**；应用详情展示活跃 Profile + Provider + 模型与上下文占比 |

### 7.2 模块详细改造设计

#### 模块 H1：Windows 主目录、活跃 Profile 与可执行文件发现（P0，不做 macOS）
- **涉及文件**：新增 `server/drivers/acp/hermes-home.ts`（改编自 Orca `hermes-default-home.ts` 与 `hermes-active-profile-home.ts`，附 MIT 声明）、`server/env-path.ts`、`server/native-cli-config.ts`、`server/drivers/acp/hermes.ts`、`server/hermes-gateway.ts`、`server/hermes-cli-control.ts`。
- **关键设计**：
  1. **Windows 默认主目录解析**：当 `HERMES_HOME` 未显式设置时，Windows 优先返回 `%LOCALAPPDATA%\hermes`；仅当 `%LOCALAPPDATA%\hermes` 不存在且 `%USERPROFILE%\.hermes` 存在时兼容回退老目录（与官方 `install.ps1` 及 Hermes Desktop 一致）；Linux 保持 `~/.hermes`。
  2. **粘性 `active_profile` 解析**：若根目录（非 `profiles/<name>`）下存在 `active_profile` 文件且指向有效命名 profile（目录存在且无 `profiles/.deleted/<name>` 墓碑），配置读取、历史主归属、`hermes-gateway.ts` 的 `profile_id` 校验与 `HERMES_HOME` 传递统一解析至 `<root>/profiles/<name>/`，修复切换 profile 后配置错读与 Gateway 外控校验失败的 Bug。
  3. **可执行文件扫描与便携版保留**：在 `env-path.ts` `windowsKnownDirs()` 中补入 `%LOCALAPPDATA%\hermes\bin`（及显式 `$HERMES_HOME\bin`）与 `~/.local/bin`，同步发现通过 `install.ps1` 与 Windows Hermes Desktop (MSIX) 提供的 `hermes` 命令；完整保留 `server/portable-hermes.ts` 对绿色便携版 `hermes.bat` 的嵌入式 Python 无壳直拉能力。

#### 模块 H2：零联网探针、消除 `state.db` 垃圾会话与短时热复用（P0）
- **涉及文件**：`server/drivers/acp/hermes.ts`、`server/drivers/acp/core.ts`、`server/native-cli-apps.ts`。
- **关键设计**：
  1. **零联网版本探测**：`snapshot()` 改走 `hermes acp --version`（跳过裸 `hermes --version` 的联网更新检查），直接读取 `get_version_info().derived_version` 并校验最低可用 ACP 版本 `>= 0.23.0`（过旧给出 `hermes update` 提示）。
  2. **探测与临时轮次零污染清理**：`fetchHermesAcpModels`、`generateMemoryText` 以及 `ephemeral: true` 的一次性委派在私密空临时工作目录运行，回合/探测完成后主动在对应活跃 profile 的 `HERMES_HOME` 下调用 `hermes sessions delete --yes <sessionId>` 删除该临时会话（容错：删除失败仅记日志不阻断主结果），避免污染 `state.db`；不向用户项目目录写入 `.hermes.md`，避免弄脏用户 git 工作区。
  3. **按指纹短时热进程复用**：在 `native-cli-apps.ts` 与 `acp/core.ts` 中对 Hermes 连接启用按 `(instanceId, cli, activeProfileHome, cwd, sessionId, mcpFingerprint)` 的短时热 `AcpHost` 复用与空闲回收（MCP 变更仍按 `restartOnMcpChange: true` 重启，回收单会话时保持既有的“不误杀共享 Gateway”契约），消除每轮 6–7 秒 `session/new` 冷启动开销。

#### 模块 H3：三档 Bot 权限精准映射、AI 独立审核与统一决策/提问卡片（P0）
- **涉及文件**：`server/drivers/acp/hermes.ts`、`server/drivers/acp/core.ts`、`server/drivers/acp/session-modes.ts`、`server/auto-approve.ts`、`shared/approval-mode.ts`、`server/drivers/acp/hermes.test.ts`。
- **关键设计**：
  1. **严格对齐 Pi Bot 三档审批菜单（不新增应用级覆盖 UI）**：
     - **`请求批准（ask）`**：`session/set_mode("default")`（文件编辑与受控命令均发回 AI Bot 弹人工审批卡）。
     - **`代我批准（auto）`**：保持 `session/set_mode("default")` 使所有待审文件编辑与受控命令回流 AI Bot，在收到非决策类 `session/request_permission` 时接入 AI Bot 既有的 **`reviewPiTool`（AI 独立审核器）** 自动审核（安全操作自动放行、高危/越界/外发/事务类转人工审批卡，彻底消除当前 `auto` 退化为每次弹窗的体验落差）。
     - **`自动执行（full）`**：切至 `session/set_mode("dont_ask")` 免去文件编辑的逐次 RPC 往返；Hermes 依 profile 规则发回的命令审批经 AI Bot 安全底线（`acpAnswersAlone` + 禁令表，先经 H4 还原 `rawInput.command`）校验后自动放行，命中安全底线仍强制人工确认。
     - 驱动层继续保留 `edits -> accept_edits` 历史兼容。
  2. **修复 `clarify-*` / `model-confirm-*` 决策卡误答并接入 `elicitation.form`**：
     - 扩展 `acp/core.ts` 的决策请求识别（除 `interaction_` 外，通过 Hermes 方言钩子识别 `^(?:clarify|model-confirm)-` 前缀的 `session/request_permission`）并在 `initialize.clientCapabilities` 声明标准 `elicitation: { form: {} }`。
     - 所有 `clarify-*`、`model-confirm-*` 与 `elicitation.form` 均路由至 REL025 统一 AI Bot 内联交互卡片，**在任何权限模式（含 `full` 与 `auto`）下绝不自动代答**。
  3. **协议竞态与超时卡清理**：参考 Orca `hermes-dialect.ts`，识别轮次进行中切换 mode 报 `-32603`（`when the session is idle`）并延后至空闲重试而非直接判会话损坏；对于未主动发 `$/cancel_request` 的超时审批/提问卡（不含 `model-confirm-*`），在对应 `session/prompt` 结算时自动关闭挂起卡片。

#### 模块 H4：工具卡片结构化还原与真实登录态检测（P1）
- **涉及文件**：`server/drivers/acp/hermes.ts`、新增 `server/drivers/acp/hermes-dialect.ts`（改编自 Orca `src/main/acp/acp-dialects/hermes-dialect.ts`，附 MIT 声明）、`server/drivers/acp/core.ts`、`server/native-cli-config.ts`。
- **关键设计**：
  1. **工具调用卡片与安全底线数据补全**：改编 Orca `normalizeToolUpdate`，在 `tool_call` / `tool_call_update` 进入 `core.ts` 和审批处理前：
     - `execute` 类若无 `rawInput`，从 `content` 的 `$ <command>` 预览提取 `rawInput: { command }` 并移除重复预览块（使工具卡片与 `acpAnswersAlone` 安全底线都能拿到完整命令！）；
     - 其余工具无 `rawInput` 时依次从 `locations[0].path` 或 `<tool>: <preview>` 标题提取参数与干净工具名；
     - 完成态若为标准 `terminal result\n- **output:** ...\n- **exit_code:** N` 块（且输出不含伪造退出码行），结构化还原为 `rawOutput: { stdout, exitCode }`。
  2. **真实认证态与未配置引导**：淘汰 `isAuthenticated: () => true` 写死逻辑，改为在活跃 profile 目录下综合检查 `auth.json` 有效凭据、`.env` 非空 Provider Key、`config.yaml` 有效模型/本地 Provider 配置或受支持环境变量；同时在 ACP 消息流中捕获 Hermes 固定拒绝文案（`Hermes is not connected to any AI provider yet.`），将其归类为 `notSignedIn` / `auth_required` 并展示 `hermes model` / `hermes setup` 登录引导卡片，不再报模糊失败。

#### 模块 H5：只读 `state.db` 毫秒级历史、`session/fork`、`/compress` 与保留 Gateway 实时外控（P1）
- **涉及文件**：新增 `server/hermes-conversations.ts`（改编自 Orca `hermes-state-db-conversations.ts`、`hermes-state-db-activity.ts` 与 `session-scanner-hermes-sources.ts`，附 MIT 声明）、`server/native-cli-apps.ts`、`server/native-cli-control.ts`、`server/drivers/acp/hermes.ts`、`server/hermes-gateway.ts`、`server/hermes-cli-control.ts`。
- **关键设计**：
  1. **只读 `state.db` 毫秒级历史列表与预览**：原生会话列表与内容预览优先以只读 SQLite 直查 Hermes 根目录及各 `profiles/<name>/state.db`（使用 `INDEXED BY idx_messages_session_active` 避免全表扫描），严格对齐 Hermes 原生语义：
     - 沿 `parent_session_id` 与 `end_reason = 'compression'` 串联完整压缩链（`compressionChain`）；
     - 读取 `state_meta` 中 `gateway.local_policy.v1:*` 折叠 `session_reset` 旧段；
     - 自动过滤 `_delegate_from` 子代理、`source = 'tool'`、`hidden != 0`、`archived != 0` 记录；
     - 仅当数据库缺失、损坏或只读打开失败时回退既有 `readAcpConversations`（ACP `session/list`）。
  2. **完整保留 AI Bot 领先的 Gateway 实时外控**：保留 `hermes-gateway.ts`（`hermes gateway attach --json` 一次性票据 + `hermes-gateway-v1` WebSocket 校验 `instance_id`/`authority_epoch`/`profile_id`）与 `hermes-cli-control.ts` 的 6 项实时动作（`active_list`、`status`、`steer`、`interrupt`、`rename`、`delete` 含并发版本锁），仅接入 H1 的活跃 profile 路径解析以消除切 profile 后的错位。
  3. **补齐原生 `session/fork` 与 `/compress`**：
     - 接入上游 `v1.0.8` 原生 ACP `session/fork`，在「应用详情 → 原生会话」支持从既有 Hermes 会话安全分叉出新会话 ID（不改动原会话，需二次确认）；
     - 暴露原生压缩动作，通过 `/compress [自定义指令]` 触发 Hermes 原生上下文压缩，解析 Orca 同款 `COMPRESSION_SKIPPED` / `COMPRESSION_FAILED` 回执（同时屏蔽危险的 `/reset` 防止误清空当前对话）；
     - 保留 `hermesSteerAnswer`、推理重放去重（`isHermesReasoningReplay`）及 `usage_update` 上下文窗口上报；应用详情展示活跃 **Profile + Provider + 默认模型 + 上下文占比**，暂不硬解析不稳定终端文本额度表（待上游 `hermes usage --json` 契约稳定后按需接入）。

### 7.3 Hermes 阶段隔离验证点（开工后必须全量通过）
- Windows 隔离夹具验证：`HERMES_HOME` 未设置时优先 `%LOCALAPPDATA%\hermes`、缺失时兼容回退 `~/.hermes`；根目录存在 `active_profile` 时正确落至 `profiles/<name>/`（已删除带 `.deleted` 墓碑时回退）；扫描目录覆盖 `%LOCALAPPDATA%\hermes\bin` 且 `portable-hermes.ts` 无回归。
- 假 Hermes CLI / ACP 桩验证：`snapshot()` 仅调 `hermes acp --version`（不触发裸 `--version` 联网）；模型探测、记忆维护与 `ephemeral: true` 委派结束后均调用 `hermes sessions delete --yes <sessionId>` 清除临时记录；热进程按指纹复用且关闭单会话不误杀共享 Gateway。
- 权限与决策卡验证：`ask` 切 `default`、`auto` 走 `default` + `reviewPiTool` 独立审核（高危转人工）、`full` 切 `dont_ask` + 命令安全底线；`clarify-*`、`model-confirm-*` 与 `elicitation.form` 在 `ask`/`auto`/`full` 三档下均弹统一交互卡片且绝不自动代答；轮次中切 mode 遇 `-32603` 不误杀会话；超时审批卡随轮次结束自动关闭。
- 工具卡片与认证验证：缺失 `rawInput` 的 `$ <cmd>` 与 `locations[0].path` 被正确回填（且安全底线拦截生效），`terminal result` 正确提取 `stdout` 与 `exitCode`；空凭据目录 `isAuthenticated` 返回 `false`，运行期 `not connected to any AI provider` 转为带 `hermes model` / `hermes setup` 的认证引导错误。
- SQLite `state.db` 夹具验证：多 profile 列表、压缩链串联、`state_meta` reset 折叠、子代理/隐藏/归档过滤与只读失败回退 ACP 均通过；验证 `session/fork`、`/compress` 回执分类，以及既有 `hermes-gateway.ts` / `hermes-cli-control.ts` 6 动作外控在活跃 profile 下全部通过。
- 检查 MIT 归属文件头与 `third_party/orca/README.md` 同步更新。

---

## 八、第 7 站：Qoder CN CLI 连接改造方案（已定稿）

### 8.0 源码核对基线
- **AI Bot**：`server/drivers/acp/product-cli.ts`、`shared/native-cli.ts`、`server/env-path.ts`、`server/native-cli-config.ts`、`server/native-cli-apps.ts`、`server/native-conversation-files.ts`、`server/desktop-apps/discovery.ts`（既有 Qoder CN Desktop 独有连接器保持不变）。
- **Orca（`stablyai/orca@main`）**：`src/main/qoder-cn/qoder-cn-acp-launch-spec.ts`、`src/main/acp/acp-dialects/qoder-cn-dialect.ts`、`src/main/qoder/qoder-config-dir.ts`、`src/main/qoder/workspace-trust.ts`、`src/main/ai-vault/scanners/qoder/session-scanner-qoder-parser.ts`。

### 8.1 对比总表与决策

| 维度 | AI Bot 现状（14 行通用空壳） | Orca 做法（国内版 `qoder-cn` 专项） | 决策结论 |
| --- | --- | --- | --- |
| 命令名、Windows 路径与配置目录 | `native-cli.ts` 仅找 `qodercn`；`windowsKnownDirs()` 未扫 `.qoder-cn` 子目录；`native-cli-config.ts` 仅认 `QODERCN_CONFIG_DIR` | 主命令 `qoderclicn`（国内版 `qoder.com.cn/install.ps1` / `@qodercn-ai/qoderclicn` 实装命令）；Windows 扫 `~/.qoder-cn/bin/qoderclicn`、`~/.qoder-cn/bin`、`~/.qoder-cn/entry`；支持 `QODERCN_CONFIG_DIR` 与 1.2.0 `QODERCN_CLI_HOME` | **全面吸收 Orca**（仅针对国内版 `qoder-cn`，优先 `qoderclicn` 并兼容 `qodercn`；不做 macOS；保留现有 Qoder CN Desktop 独有能力） |
| 协议细节：提问、MCP 与系统指令 | 未声明 `elicitation.form`（Qoder 直接禁用 `AskUserQuestion`）；相对路径 stdio MCP 被 ACP 拒；`turn.system` 拼首条消息；每轮 `dispose()` 不复用 | 声明 `clientCapabilities.elicitation.form` 恢复提问；stdio MCP 命令强制解析绝对路径；系统指令走 `--append-system-prompt-file`；长连复用 | **全面吸收 Orca** + 接入 REL025 统一交互卡 |
| 模型目录与登录态 | 模型写死 `Agent default`；`isAuthenticated` 写死 `false`，`native-cli-config.ts` 仅看目录非空 | `qoderclicn --list-models` 离线建表（零历史污染）；`unlistedChatModel` 映射显示名到 ACP key；监听 `settings.json` 失效缓存 | **全面吸收 Orca** |
| 权限映射（对齐 3 档 Bot 菜单） | 无专门权限模式与审核逻辑，`auto` 退化成每次弹人工卡；无目录信任处理 | 提供 `ask` / `full-access`；另有 `workspace-trust.ts` 将已授权目录写入 `settings.json` 的 `permissions.trustDirectories` | **对齐 3 档并超越 Orca**：`auto` 接入 `reviewPiTool` 独立审核 + 可选目录信任 |
| 原生会话历史 | 走通用 ACP `readAcpConversations`，每次列历史冷起进程 | 本地 JSONL 与 Claude 格式一致（额外带 `workspace-directories` 和 `runtime-config` 头），可免冷启毫秒级只读快扫 | **合并优化**：本地只读 JSONL 扫描为主（0 冷启动）+ ACP `session/list` 兜底 |
| 安装引导与额度 | 无安装引导、无额度 | 无托管二进制与专属额度接口；提供官方 Windows `install.ps1` / Linux `install` 与 `qoderclicn` 登录引导 | **补齐安装/登录引导**，不强造不稳定额度条 |

### 8.2 模块详细改造设计

#### 模块 Q1：国内版双命令兼容、Windows 扫描路径与配置根目录解析（P0，不做 macOS）
- **涉及文件**：`shared/native-cli.ts`、`server/env-path.ts`、`server/native-cli-config.ts`、新增 `server/drivers/acp/qoder-cn.ts`（从 `product-cli.ts` 拆出独立驱动，改编自 Orca，附 MIT 声明）。
- **关键设计**：
  1. **主命令与别名双兼容（仅限国内版 `qoder-cn`）**：可执行文件查找按 `qoderclicn` 优先、`qodercn` 兼容兜底，不误扫国际版 `qodercli`。
  2. **Windows 与 Linux 扫描目录**：`windowsKnownDirs()` 补入 `%USERPROFILE%\.qoder-cn\bin\qoderclicn`、`%USERPROFILE%\.qoder-cn\bin`、`%USERPROFILE%\.qoder-cn\entry`（Linux 补 `~/.local/bin`、`~/.qoder-cn/bin`、`~/.qoder-cn/entry`）。
  3. **配置目录优先级**：按 Qoder 1.2.0 规则解析 `QODERCN_CONFIG_DIR` > `join(QODERCN_CLI_HOME, ".qoder-cn")` > `join(home, ".qoder-cn")`（不做 `~` 展开以对齐原生行为）。
  4. **安装与登录引导**：内置 Windows（`irm https://qoder.com.cn/install.ps1 | iex`）与 Linux（`curl -fsSL https://qoder.com.cn/install | bash`）官方安装命令，登录引导提示运行 `qoderclicn` 并执行 `/login`（或配置 `QODERCN_PERSONAL_ACCESS_TOKEN`）；同时完整保留既有 `Qoder CN Desktop` 桌面端连接器与活动签到体系。

#### 模块 Q2：恢复 `AskUserQuestion`、绝对路径 MCP、系统指令文件与短时热复用（P0）
- **涉及文件**：`server/drivers/acp/qoder-cn.ts`、`server/drivers/acp/core.ts`、`server/native-cli-apps.ts`。
- **关键设计**：
  1. **激活 `AskUserQuestion`**：在 `initialize.clientCapabilities` 中显式声明 `elicitation: { form: {} }`，将 Qoder CN 提问表单统一接入 REL025 内联交互卡片（穿透 `run_cli` 直达用户当前 Bot 主聊天流，任何权限档位绝不自动代答）。
  2. **stdio MCP 绝对路径化**：在发送 `session/new` / `session/load` 前，将 stdio MCP 的非绝对命令（如 `npx`、`node`）经 `whichWin` / `augmentedPath()` 解析为绝对路径；无法解析者安全略过并记录日志，避免整轮被 Qoder ACP 拒绝。
  3. **系统指令与短时热复用**：一次性委派（`ephemeral: true`）通过 `--append-system-prompt-file <tempFile>` 挂载系统指令（临时文件由启动器清理，不污染首条用户消息也不改动用户工作区）；按 `(instanceId, cli, configDir, cwd, sessionId, mcpFingerprint)` 启用短时 `AcpHost` 热复用。

#### 模块 Q3：`--list-models` 离线模型发现、名称映射与真实登录态（P1）
- **涉及文件**：`server/drivers/acp/qoder-cn.ts`、`server/native-cli-config.ts`。
- **关键设计**：
  1. **无会话污染模型发现**：改编 Orca `parseQoderCnModelListing`，调用 `qoderclicn --list-models` 解析 `Display Name (model-id)` 与裸 `model-id`（去 ANSI、表头、省略截断行与警告行，将 `auto` 标为默认，不创建会话、不污染历史）。
  2. **显示名到 ACP 模型 ID 映射**：改编 Orca `QODER_CN_ACP_DIALECT.unlistedChatModel`，当 `--list-models` 输出仅含显示名而 ACP 需要内部 key 时按去 `(default)` 后唯一匹配映射，并携带默认 `fastMode: "false"` / `thinking: "false"`。
  3. **配置指纹与登录态**：监听 `<QODERCN_CONFIG_DIR>/settings.json` 变更作为目录缓存指纹；综合检查 `settings.json` / 本地登录凭据 / `QODERCN_PERSONAL_ACCESS_TOKEN` 识别登录态，取代 `isAuthenticated: () => false` 硬编码与“目录非空即放行”粗判。

#### 模块 Q4：对齐 3 档 Bot 权限菜单、可选目录信任与免冷启 JSONL 快读历史（P1）
- **涉及文件**：`server/drivers/acp/qoder-cn.ts`、`server/native-conversation-files.ts`、`server/native-cli-apps.ts`、新增 `server/drivers/acp/qoder-workspace-trust.ts`（改编自 Orca `workspace-trust.ts`，附 MIT 声明）。
- **关键设计**：
  1. **严格对齐 Pi Bot 三档审批菜单**：
     - **`请求批准（ask）`**：默认 ACP 模式，敏感操作发回 AI Bot 弹审批卡。
     - **`代我批准（auto）`**：默认 ACP 模式回流 AI Bot，接入自家 **`reviewPiTool`（AI 独立审核器）** 自动审核，安全放行、高危/越界转人工审批卡。
     - **`自动执行（full）`**：默认 ACP 模式在 AI Bot 侧经安全底线（`acpAnswersAlone` + 禁令表）校验后自动批准（不盲目传 `--yolo` 绕过安全底线），且对 `elicitation.form` 提问卡永不自动代答。
  2. **目录信任辅助**：在用户明确授权某项目目录后，按需调用 `markQoderWorkspaceTrusted` 将规范化绝对路径幂等写入 `<QODERCN_CONFIG_DIR>/settings.json` 的 `permissions.trustDirectories`，避免首次执行卡在目录信任确认。
  3. **免冷启本地只读 JSONL 历史扫描**：在 `native-conversation-files.ts` 中复用 Claude JSONL 解析器并兼容 Qoder 独有的 `workspace-directories`（补全 `cwd`）与 `runtime-config`（补全 `model` 与时间轴）记录，实现**列表与预览 0 冷启动毫秒级直读**，仅在本地文件缺失或损坏时回退 ACP `readAcpConversations`。

### 8.3 Qoder CN 阶段隔离验证点（开工后必须全量通过）
- Windows 隔离夹具验证：仅存在 `qoderclicn.exe`（位于 `~/.qoder-cn/bin/qoderclicn` 等目录）时自动发现，仅存在 `qodercn` 时保持兼容；`QODERCN_CONFIG_DIR` > `QODERCN_CLI_HOME/.qoder-cn` > `~/.qoder-cn` 优先级正确；既有 `Qoder CN Desktop` 连接器无回归。
- 假 Qoder CN ACP 桩验证：`initialize` 声明 `elicitation.form` 且提问表单直达 Bot 主聊天卡片（`ask`/`auto`/`full` 均不自动代答）；相对命令 stdio MCP 自动转绝对路径、不可解析项安全跳过；系统指令通过 `--append-system-prompt-file` 传入且退出清理；热连接按指纹复用。
- 验证 `parseQoderCnModelListing` 对 ANSI/表头/截断行/重复项/报错输出的鲁棒性、`unlistedChatModel` 映射、`settings.json` 指纹刷新与真实登录态判定。
- 验证 `ask` / `auto (reviewPiTool)` / `full (+ 安全底线)` 权限行为与 `permissions.trustDirectories` 幂等写入；验证本地只读 JSONL 扫描免冷启列出并预览包含 `workspace-directories` / `runtime-config` 的会话，损坏时回退 ACP 列表。
- 检查 MIT 归属文件头与 `third_party/orca/README.md` 同步更新。

---

## 九、第 8 站：WorkBuddy（办公桌面端）与 WorkBuddy Code CLI（原 CodeBuddy）双线拆分与升级方案（已定稿）

### 9.0 源码核对基线
- **AI Bot（产品 A · WorkBuddy Desktop）**：`server/desktop-apps/workbuddy-bridge.ts`、`server/desktop-apps/workbuddy-chat.ts`、`server/desktop-apps/workbuddy-coding.ts`、`server/desktop-apps/workbuddy-control.ts`、`server/desktop-apps/workbuddy-renderer.ts`、`server/desktop-apps/workbuddy-history.ts`、`server/desktop-apps/workbuddy-api.ts`、`server/desktop-apps/qoder-renderer.ts`（并发 `Map` 参考）、`server/desktop-apps/codeai-coding.ts`（`openChat` 参考）。
- **AI Bot（产品 B · WorkBuddy Code CLI）**：`server/drivers/acp/product-cli.ts`、`shared/native-cli.ts`、`shared/native-products.ts`、`server/env-path.ts`、`server/native-cli-config.ts`、`server/native-cli-apps.ts`、`server/native-conversation-files.ts`、`src/components/PluginsPanel.tsx`、`src/components/WorkBuddyCard.tsx`、`src/components/NativeCliAppCard.tsx`。
- **Orca（`stablyai/orca@main`）**：`src/main/codebuddy/codebuddy-acp-launch-spec.ts`、`src/main/acp/acp-dialects/codebuddy-dialect.ts`、`src/main/acp/acp-dialects/codebuddy-dialect.test.ts`、`src/main/ai-vault/scanners/codebuddy/session-scanner-codebuddy-parser.ts`、`src/shared/agent-session/options/catalog-providers/agent-session-option-catalog-codebuddy.ts`、`src/main/acp/capabilities/acp-fork-support.ts`、`src/main/acp/conversation-copy/acp-conversation-copy.ts`。

### 9.1 官方产品边界决议

> **官方产品划分核验**：腾讯已将原 `CodeBuddy` 正式更名为 **`WorkBuddy Code`**（WorkBuddy Code 5.0），与办公桌面端 **`WorkBuddy`** 同属 WorkBuddy 品牌但分属两条独立产品线：
> - **产品 A · `WorkBuddy`（桌面办公智能体，`workbuddy-desktop`）**：数据目录 `~/.workbuddy/`，主打办公自动化、桌面会话桥接与每日签到（Orca 未接入，全为 AI Bot 独有能力）。
> - **产品 B · `WorkBuddy Code`（研发编程线，当前接入 CLI `workbuddy-code` / `codebuddy --acp`）**：数据目录 `~/.codebuddy/` + `~/.codebuddy.json`，与 WorkBuddy Desktop 会话不互通；未来若接入 WorkBuddy Code IDE 桌面端则归入 `WorkBuddy Code` 组。
>
> AI Bot 决定从 `NATIVE_PRODUCT_PAIRS` 解除两者绑定，在「应用」目录并列展示 **`WorkBuddy`** 与 **`WorkBuddy Code`**（搜索兼容 `CodeBuddy` / `cbc`，老 `workbuddy-code` 配置与授权无缝沿用），并分产品完成各自连接升级。

---

### 9.2 产品 A：`WorkBuddy Desktop`（`workbuddy-desktop`）对标优化设计（WB1–WB5）

#### 模块 WB1：独立入口、路由解绑与连接三态清晰化（P0）
- **涉及文件**：`shared/native-products.ts`、`src/components/PluginsPanel.tsx`、`src/components/WorkBuddyCard.tsx`。
- **关键设计**：
  1. 解除 `workbuddy-desktop` 与 `workbuddy-code` 的配对绑定，消除双端连接时编程 CLI 抢占桌面办公路由的问题；
  2. 在「WorkBuddy」详情页明确区分「本地只读历史 / 每日签到（免重启即可用）」与「实时桌面控制（首次接管已手动打开的窗口需退出重连一次，连接后稳定保活）」，避免用户误以为完全不可用。

#### 模块 WB2：实时工具进度透出、审批卡人话化与三档权限对齐（P0）
- **涉及文件**：`server/desktop-apps/workbuddy-renderer.ts`、`server/desktop-apps/workbuddy-chat.ts`。
- **关键设计**：
  1. **消除黑盒执行**：在 `workbuddy-renderer.ts` 监听并缓存 ACP 格式的 `tool_call` / `tool_call_update` 事件，在 `workbuddy-chat.ts` 轮询中推送到 `input.activity(...)`（配合 §1.3 放行 `item.updated`），与 Claude Code / Codex / CodeAI Desktop 拉齐实时工具进度体验；
  2. **审批卡人话化与 `allow_always`**：不再把 `JSON.stringify(raw)` 原始 JSON 直接塞进审批卡 `summary`，提取可读工具名、命令或路径摘要；在 `workbuddy-renderer.ts` 支持匹配并下发 `allow_always`（本会话记住）；
  3. **三档权限对齐与统一提问卡**：移除写死的 `requiresExplicitApproval: true`，改为按发起 Bot 当前权限档位执行：`ask` 每次弹人工审批卡、`auto` 接入 `reviewPiTool` 独立审核（高危/外发转人工）、`full` 在安全底线保护下自动放行；将 `questionRequest` 接入 `REL025 §1.3` 统一交互卡片（兼容自由输入与表单，不再一遇非选择题就报错中断，且全档位永不自动代答）。

#### 模块 WB3：多会话并发追踪（对标 Qoder Desktop）（P1）
- **涉及文件**：`server/desktop-apps/workbuddy-renderer.ts`、`server/desktop-apps/workbuddy-bridge.ts`、`server/desktop-apps/workbuddy-chat.ts`。
- **关键设计**：参照 `qoder-renderer.ts` 将 `globalThis[key]` 全局单槽改造为按 `jobId` / `sessionId` 索引的并发 `Map`（保留同一 `sessionId` 串行互斥锁），允许 AI Bot 同时驱动多个不同 WorkBuddy 会话互不阻塞。

#### 模块 WB4：实时会话总览（`active_list`）、唤起原窗口（`openChat`）与模型探测（P1）
- **涉及文件**：`server/desktop-apps/workbuddy-renderer.ts`、`server/desktop-apps/workbuddy-coding.ts`、`server/native-cli-control.ts`。
- **关键设计**：
  1. 新增 `active_list` 控制动作，枚举桌面端当前运行中 / 等待人工确认的会话列表，支持 Bot 一键巡检状态；
  2. 参照 `codeai-coding.ts` 新增 `openChat`，允许用户从 AI Bot 原生会话列表一键切回 WorkBuddy 原窗口并定位到指定会话；
  3. 探测 WorkBuddy 渲染进程是否暴露模型列表/切换通道：若有则支持在新建/续聊时显式选模型，否则诚实保持应用默认不伪造。

#### 模块 WB5：签到/积分状态与原生会话调度台整合（P1）
- **涉及文件**：`server/desktop-apps/workbuddy-api.ts`、`src/components/WorkBuddyCard.tsx` 及 REL025 应用详情组件。
- **关键设计**：将已有 `workbuddy-api.ts` 的每日签到与奖励积分状态（若官方同域 `/v2/billing/meter/*` 可查真实余额则一并透出，否则仅展示真实签到与今日奖励，绝不造假）整合进 `REL025` 应用详情顶部状态/额度卡，并接入统一原生会话轻调度台。

---

### 9.3 产品 B：`WorkBuddy Code CLI`（`workbuddy-code`，原 CodeBuddy）改造设计（W1–W5）

| 维度 | AI Bot 现状（14 行通用壳） | Orca 做法（`codebuddy --acp` 专项） | 决策结论 |
| --- | --- | --- | --- |
| 入口、防丢 MCP 与发现 | 与 `workbuddy-desktop` 耦合；未避开 `CODEBUDDY_CONFIG_DIR` 陷阱；缺安装引导 | 独立接入；默认 `~/.codebuddy` 严禁注入 `CODEBUDDY_CONFIG_DIR`（防丢 `~/.codebuddy.json` MCP）；扫 `~/.local/bin` | **拆出独立 `WorkBuddy Code` 入口** + 禁注默认环境变量 + 补 Windows/Linux 安装与登录引导（不做 macOS） |
| 权限映射、模型与指令 | 无权限映射；模型写死 `Agent default`；指令拼首条消息；无热复用 | `2.121.0+` 原生 4 档（`default`/`acceptEdits`/`auto`/`fullAccess`）；因无 `session/delete` 不主动冷启查模型，用稳定别名 + 会话内回填；写 `CODEBUDDY.local.md` | **全面吸收权限与零污染模型策略**；指令改走 `--append-system-prompt` 不污染 git 工作区 + 短时热复用 |
| 工具输出与 `_meta` 解析 | `Bash` 非零退出码仍报 `completed`；参数流式片段污染内容；无工具名 | 滤除流式参数噪声；从 `_meta["codebuddy.ai/rawResponse"].exitCode` 纠偏失败态；从 `_meta["codebuddy.ai/toolName"]` 还原工具名 | **直接照抄适配 Orca** |
| 插话、计划卡、唤醒与压缩 | 全缺失 | `2.134.0+` 接 `session/steer`；`_meta["codebuddy.ai/plan"]` 计划确认卡；`reactiveWakeups`；`/compact`（屏蔽 `clear`/`new`/`fork`/`branch`） | **全面吸收 Orca** + 计划卡入统一交互卡 |
| 历史、分叉与登录态 | 走 ACP 列表每次冷起；`isAuthenticated` 写死 `false` | 本地只读 JSONL 扫描（`summary` > `ai-title` > 首条用户消息，跳过 `skipRun`）；分叉统一走按 `initialize` 能力探测的标准 ACP `session/fork`（不用 `--fork-session` 硬拼） | **本地 JSONL 0 冷启快读 + ACP 兜底** + 真实登录态 + 复用 §1.3 通用按能力探测 `session/fork` |

#### 模块 W1：独立 `WorkBuddy Code` 入口、防 MCP 丢失与发现引导（P0，不做 macOS）
- **涉及文件**：`shared/native-products.ts`、`shared/native-cli.ts`、`server/env-path.ts`、`server/native-cli-config.ts`、新增 `server/drivers/acp/codebuddy.ts`（从 `product-cli.ts` 拆出，改编自 Orca，附 MIT 声明）。
- **关键设计**：
  1. 在应用目录独立展示 **`WorkBuddy Code`**（搜索兼容 `CodeBuddy` / `cbc` / `codebuddy-code`，老 `workbuddy-code` 配置、Bot 授权与绑定原地无缝沿用；未来若接 WorkBuddy Code IDE 归入此组）。
  2. 改编 Orca `CODEBUDDY_ACCOUNT`：当目标配置目录为默认 `~/.codebuddy` 且用户未显式覆盖时，**严禁向子进程注入 `CODEBUDDY_CONFIG_DIR`**（防止 CodeBuddy 放弃读取 `~/.codebuddy.json` 导致用户已有 MCP 全部丢失）。
  3. 扫描命令 `codebuddy`（兼容已安装路径中的 `codebuddy-code` / `cbc`）；Windows 扫描 `%USERPROFILE%\.local\bin`（原生安装器）与 `%APPDATA%\npm`（npm 全局包）；内置官方安装与登录引导（Windows：`irm https://www.codebuddy.cn/cli/install.ps1 | iex` 或 `npm install -g @tencent-ai/codebuddy-code`；Linux：`install.sh` 或 npm；登录：`codebuddy` 支持国内站/国际站/企业 iOA；不做 AI Bot 自托管下载）。

#### 模块 W2：原生三档权限对齐、零污染模型目录、干净指令与热复用（P0）
- **涉及文件**：`server/drivers/acp/codebuddy.ts`、`server/drivers/acp/core.ts`、`server/drivers/acp/session-modes.ts`、`shared/approval-mode.ts`、`server/native-cli-apps.ts`。
- **关键设计**：
  1. **对齐 Pi Bot 三档审批菜单（校验 `>= 2.121.0`）**：`ask -> default`、`auto -> auto`（腾讯原生自动审核，低版本回退 `default` + AI Bot `reviewPiTool`）、`full -> fullAccess`（保留 AI Bot 外发/事务/安全底线守门，低版本回退 `default` + 底线）；驱动层保留 `edits -> acceptEdits` 兼容。
  2. **无污染模型与思考深度目录**：因 CodeBuddy 无 `session/delete` 且无 `--list-models`，**禁止**为查模型单独调用 `session/new` 污染 `~/.codebuddy` 历史；默认提供官方 5 个稳定别名（`default-model` / `fast-model` / `balanced-model` / `primary-model` / `deep-model`）与 `thought_level`，真实会话打开后顺带动态缓存实际 `availableModels` 与 `_meta.effortOptions`（改编 Orca `modelEfforts`，不覆写用户已保存的 CLI 级别）。
  3. **指令注入与热复用**：一次性委派短前言走 `--append-system-prompt`（超长回退消息前缀），**不往用户项目写 `CODEBUDDY.local.md`**；按 `(instanceId, cli, configDir, cwd, sessionId, mcpFingerprint)` 开启短时 `AcpHost` 热复用。

#### 模块 W3：Bash 非零退出码纠偏、流式参数去噪与 `_meta` 还原（P1）
- **涉及文件**：新增 `server/drivers/acp/codebuddy-dialect.ts`（改编自 Orca `codebuddy-dialect.ts`，附 MIT 声明）、`server/drivers/acp/codebuddy.ts`。
- **关键设计**：丢弃无 `status`/无 `rawOutput` 的流式参数 JSON 碎片；解析 `Bash` 的 `_meta["codebuddy.ai/rawResponse"].exitCode` 与 `Stdout/Stderr` 文本，将 **`exitCode !== 0` 纠偏为 `status: "failed"`** 并移除重复文本块；从 `_meta["codebuddy.ai/toolName"]` 还原真实工具名、从 `_meta.type === "skill"` 提取技能描述。

#### 模块 W4：`session/steer` 实时插话、`ExitPlanMode` 计划卡、后台唤醒与 `/compact`（P1）
- **涉及文件**：`server/drivers/acp/codebuddy.ts`、`server/drivers/acp/codebuddy-dialect.ts`、`server/drivers/acp/core.ts`。
- **关键设计**：`>= 2.134.0` 接入原生 `session/steer`（处理 `steered` / `reason === "idle"`，旧版 `-32601` 优雅回退）；从 `_meta["codebuddy.ai/plan"]` 与 `planFilePath` 渲染完整计划确认卡入统一交互卡（任何权限档位不自动批准）；支持 `reactiveWakeups` 后台命令唤醒与 `/compact`（支持自定义压缩指令，屏蔽 `clear`/`new`/`fork`/`branch` 防止底层换会话）。

#### 模块 W5：免冷启本地 JSONL 历史、按能力探测分叉与真实登录态（P1）
- **涉及文件**：`server/native-conversation-files.ts`、`server/native-cli-apps.ts`、`server/drivers/acp/codebuddy.ts`、`server/native-cli-config.ts`。
- **关键设计**：
  1. 改编 Orca `session-scanner-codebuddy-parser.ts`，只读扫描 `~/.codebuddy/projects/**/*.jsonl` 实现 0 冷启毫秒级列表与预览（`summary` > `ai-title` > 首条真实用户消息，过滤 `providerData.skipRun === true` 注入轮次，兼容 `input_text`/`output_text`/`text`），仅在本地异常时回退 ACP `readAcpConversations`；
  2. **原生分叉**：严格复用 §1.3 通用按能力探测机制（检查 `initialize.agentCapabilities.sessionCapabilities.fork` 后调用标准 ACP `session/fork`），**不硬拼 CLI `--fork-session` 参数**，随上游版本升级自动解锁；
  3. 替换 `isAuthenticated: () => false` 为真实凭据判定（支持国内站 / 国际站 / 企业 iOA）；CLI 侧暂不强造 Credits 额度条。

### 9.4 第 8 站隔离验证点（开工后必须全量通过）
- **产品 A（WorkBuddy Desktop）**：独立入口与 `workbuddy-code` 路由解绑验证；模拟渲染进程推送 `tool_call` / `tool_call_update` 经 `activity` 与 `item.updated` 实时显示；审批卡可读摘要、`allow_always`、`ask`/`auto (reviewPiTool)`/`full (+ 安全底线)` 与非选择题 `questionRequest` 统一交互卡均通过；双会话并发驱动互不堵车；`active_list`、`openChat` 与顶部签到/积分卡片验证通过，既有 `REL020` 能力零回归。
- **产品 B（WorkBuddy Code CLI）**：独立入口（兼容搜 `CodeBuddy`/`cbc`、沿用老 `workbuddy-code` 配置）；默认 `~/.codebuddy` 启动时 env **不含** `CODEBUDDY_CONFIG_DIR`；`ask`/`auto`/`full` 映射 `default`/`auto`/`fullAccess`（低版回退）；零空会话模型策略与真实会话吸收模型/`thought_level`；短指令走 `--append-system-prompt` 且不写 `CODEBUDDY.local.md`；`Bash` `exitCode !== 0` 纠偏为 `failed`、`session/steer`、`ExitPlanMode` 计划卡、`reactiveWakeups`、`/compact`、按 `sessionCapabilities.fork` 探测分叉与本地 JSONL 0 冷启快读全部通过。
- 检查 MIT 归属文件头与 `third_party/orca/README.md` 同步更新。

---

## 十、第 9 站：TRAE CN（Desktop + CLI）自查对标与升级方案（已定稿）

### 10.0 源码与官方基线核对
- **说明**：经核对 Orca 仓库树，Orca 仅将 `Trae`（`traecli --yolo`）注册为纯 PTY 黑框终端预设，**未做**任何 ACP 结构化聊天适配，也未接入 `TRAE CN Desktop`。本站系对照 **TRAE 官方文档（`docs.trae.cn`）与 `REL025` 统一标准** 对 AI Bot 独有双端接入进行的源码体检与补齐。
- **AI Bot（产品 A · TRAE CN Desktop）**：`server/desktop-apps/trae-renderer.ts`、`server/desktop-apps/peer-coding.ts`、`server/desktop-apps/peer-bridge.ts`、`server/desktop-apps/peer-connection.ts`、`server/desktop-apps/peer-checkin-api.ts`。
- **AI Bot（产品 B · TRAE CN CLI）**：`server/drivers/acp/product-cli.ts`、`shared/native-cli.ts`、`server/env-path.ts`、`server/native-cli-config.ts`、`server/native-cli-apps.ts`、`server/drivers/acp/core.ts`。

---

### 10.1 产品 A：`TRAE CN Desktop`（`trae-cn-desktop`）对标优化设计（TD1–TD4）

#### 模块 TD1：消除黑盒执行，补齐中间进度透传（顺带惠及 Qoder CN Desktop）（P1）
- **涉及文件**：`server/desktop-apps/trae-renderer.ts`、`server/desktop-apps/peer-coding.ts`、`server/desktop-apps/qoder-renderer.ts`。
- **关键设计**：解除 `peer-coding.ts` 对 `_activity` 参数的忽略；在 `trae-renderer.ts`（及共用 `peer-coding.ts` 的 `qoder-renderer.ts`）的 `poll` 中提取 `streamStore` / 增量回复与工具执行状态，通过 `activity(...)`（配合 §1.3 `item.updated`）实时推回 Bot 聊天流，消除长任务黑盒等待。

#### 模块 TD2：`openChat` 一键唤起原窗口 + `waiting-user` 不中断续跟（含权限与 `AskUserQuestion` 分层策略）（P0）
- **涉及文件**：`server/desktop-apps/trae-renderer.ts`、`server/desktop-apps/peer-coding.ts`。
- **关键设计**：
  1. **补齐 `openChat` 一键切回原窗口**：复用已有的 `TRAE_OPEN_IDE` / `commandService` 机制，参照 `codeai-coding.ts` 提供 `openChat` 动作，覆盖「等待原窗口审批/提问」「当前窗口未打开该项目文件夹」以及应用详情原生会话行的「在 TRAE 中打开」；
  2. **修复 `waiting-user` 直接中止任务的体验断点**：`peer-coding.ts` 检测到 `raw.status === "waiting"`（原窗口等权限确认或等 `AskUserQuestion` 回答）时，不再直接报错退出当前 `run_cli`；改为从最新消息/流状态提取等待原因（审批确认 / 回答问题），在 Bot 聊天流推送等待提示卡 +「一键唤起 TRAE 原窗口处理」按钮并保持后台轮询续跟，用户在原窗口确认或回答后自动接回最终执行结果；
  3. **实机进阶边界（诚实不造假）**：开工阶段在实机 TRAE CN 3.4.x 核查 `@byted-icube/ai-modules-chat` 是否存在可安全校验 `sessionId` + `requestId` 的原生权限/提问提交 RPC——若有则按 WorkBuddy Desktop 同标准接入三档审批与统一提问卡片，若无则坚持「原窗口确认 + 一键唤起 + 自动续跟」，绝不做脆弱的 DOM 模拟点击。

#### 模块 TD3：补齐 `active_list` 巡检与连接状态清晰分层（顺带惠及 Qoder CN Desktop）（P1）
- **涉及文件**：`server/desktop-apps/peer-coding.ts`、`server/desktop-apps/trae-renderer.ts`、`server/native-cli-control.ts` 及应用详情前端。
- **关键设计**：复用 `trae-renderer.ts`（与 `qoder-renderer.ts`）已有 `listSessions` 返回的 `status`（`running`/`waiting`/`pending`）在 `peer-coding.ts` 暴露 `active_list`，支持 Bot 一键巡检桌面端活跃与卡住的会话；详情页清晰分层呈现「独立 HTTP 每日签到（免重启即可用）」与「桌面会话与实时控制（首次接管已手动打开窗口需重启 TRAE 一次，连上后稳定保活）」。

#### 模块 TD4：签到积分卡、原生会话调度台与双端历史边界说明（P1）
- **涉及文件**：`server/desktop-apps/peer-checkin-api.ts`、`src/components/DesktopAppCard.tsx` 及 REL025 应用详情组件。
- **关键设计**：将已有 `/trae/api/v2/ug/checkin_credits/status` & `claim` 的每日签到与 `credits` 奖励整合进 `REL025` 应用详情顶部状态/积分卡，下方接入统一原生会话轻调度台；继续保留 `TRAE CN` 单入口内切 `CLI / Desktop`（同属编程产品），并在详情页诚实标明两者共享 `~/.trae` 规则但会话历史各自独立。

---

### 10.2 产品 B：`TRAE CN CLI`（`traeAgent`，官方命令 `traecli`）改造设计（T1–T4）

#### 模块 T1：修复 `["acp"]` 启动命令真 Bug、目录发现与安装引导（P0，不做 macOS）
- **涉及文件**：新增 `server/drivers/acp/trae-cn.ts`（从 14 行 `product-cli.ts` 彻底拆出，淘汰 `product-cli.ts` 通用空壳）、`server/env-path.ts`、`server/native-cli-config.ts`。
- **关键设计**：
  1. **修复致命启动参数 Bug**：将当前错误的裸 `["acp"]` 修正为官方标准 **`["acp", "serve"]`**，并确保全局参数（`--permission-mode`、`-c`、`--profile`）严格置于 `acp serve` **之前**；默认注入 `RUST_LOG=error` 防 stderr 日志噪音；
  2. **目录发现与环境解析**：Windows 扫描路径补入 `~/.local/bin`、`~/.trae/bin` 等默认安装目录；正确识别 `TRAECLI_HOME`、`~/.trae`（共享根目录）与 `~/.trae/cli/`（CLI 私有凭据/历史目录）；
  3. **安装与登录引导**：内置官方安装命令（Windows：`irm https://trae.cn/trae-cli/install.ps1 | iex`；Linux：`sh -c "$(curl -fsSL https://trae.cn/trae-cli/install.sh)"`）与 `traecli` 登录引导（支持个人版 / 企业版 / PAT，不做 AI Bot 自托管下载）。

#### 模块 T2：原生三档权限对齐、激活 `AskUserQuestion` 与短时热复用（P0）
- **涉及文件**：`server/drivers/acp/trae-cn.ts`、`server/drivers/acp/core.ts`、`server/native-cli-apps.ts`、`shared/approval-mode.ts`。
- **关键设计**：
  1. **对齐 Pi Bot 三档审批菜单（全在 AI Bot 聊天框内闭环）**：
     - **`请求批准（ask）`**：`--permission-mode default`（高危文件修改与命令均发回 AI Bot 弹审批卡）；
     - **`代我批准（auto）`**：`--permission-mode auto`（TRAE 原生安全边界内自动执行，命中需审操作回流 AI Bot 时叠加 `reviewPiTool` 兜底）；
     - **`自动执行（full）`**：保持 `--permission-mode auto`（或 `default`）并在 AI Bot 侧经安全底线（`acpAnswersAlone` + 禁令表）后自动批准，**绝不盲目传 `-y` / `--yolo` 关闭沙箱绕过安全底线**。
  2. **激活 `AskUserQuestion`**：在 `initialize.clientCapabilities` 显式声明 `elicitation: { form: {} }`（官方 `docs.trae.cn` 要求声明后才会把 `AskUserQuestion` / `request_user_input` 映射为结构化单选/多选/自由文本表单），穿透 `run_cli` 接入 `REL025 §1.3` 统一交互卡片（全档位绝不自动代答）。
  3. **短时热复用与中间日志**：按 `(instanceId, cli, home, cwd, sessionId, approvalMode, mcpFingerprint)` 启用短时 `AcpHost` 热复用，共享 §1.3 的 `item.updated` 流式中间日志透传。

#### 模块 T3：`traecli.toml` 配置/模型/推理深度解析与真实登录态（P1）
- **涉及文件**：`server/drivers/acp/trae-cn.ts`、`server/native-cli-config.ts`。
- **关键设计**：解析 `~/.trae/traecli.toml`（及 `<PROFILE>.traecli.toml`）读取默认 `model` 与 `model_reasoning_effort` 并纳入缓存指纹；支持通过 `-c 'model=...'` / `-c 'model_reasoning_effort=...'` 或 ACP `session/set_model` 传递选定模型；综合检查 `~/.trae/cli/` 登录凭据状态替代 `isAuthenticated: () => false` 硬编码。

#### 模块 T4：原生 `session/fork`、会话历史读取与额度边界（P1）
- **涉及文件**：`server/drivers/acp/trae-cn.ts`、`server/native-conversation-files.ts`、`server/native-cli-apps.ts`。
- **关键设计**：
  1. **原生分叉**：直接复用 §1.3 通用按 `initialize.agentCapabilities.sessionCapabilities.fork` 探测的标准 ACP `session/fork`（TRAE CLI 2.0 ACP 原生支持，握手探测即自动解锁）；
  2. **会话历史**：开工期核实 `~/.trae/cli/` 本地会话格式，若为标准可读 JSONL/SQLite 则免冷启只读快扫、ACP `session/list` 兜底，若为私有格式则复用热 `AcpHost` 执行 `session/list`；
  3. **额度边界**：CLI 侧无公开稳定 JSON 额度接口，不强造 CLI 额度条（每日签到与 `credits` 展示归属同入口的 `TRAE CN Desktop`）。

### 10.3 第 9 站隔离验证点（开工后必须全量通过）
- **产品 A（TRAE CN Desktop）**：模拟 `trae-renderer.ts` 轮询验证 `streamStore` 进度经 `peer-coding.ts` 与 `item.updated` 实时透出（且共用 `peer-coding.ts` 的 `Qoder CN Desktop` 同步生效）；验证 `raw.status === "waiting"` 不中断任务而弹等待卡 + `openChat` 按钮，原窗口恢复完成后自动接回结果；验证 `active_list`、三态分层文案与顶部签到 `credits` 卡片无回归。
- **产品 B（TRAE CN CLI）**：假 `traecli` ACP 桩验证启动参数为全局参数前置 + `["acp", "serve"]` 且带 `RUST_LOG=error`；验证 `ask`/`auto`/`full` 对应 `--permission-mode` 且不盲目传 `--yolo`；验证 `initialize` 声明 `elicitation.form` 后 `AskUserQuestion` 表单直达 Bot 卡片（全档位不自动代答）；验证 `traecli.toml` 读取、`~/.trae/cli/` 凭据态、热复用与按 `sessionCapabilities.fork` 探测执行 `session/fork`。

---

## 十一、第 10 站：CodeAI Desktop（`codeai-desktop`）自查对标与升级方案（已定稿）

### 11.0 源码基线与保留优势
- **说明**：Orca 未接入 CodeAI。AI Bot 中的 CodeAI 为纯桌面端连接器（`codeai-desktop`，无独立 CLI），基于本机 HTTP (`/api/*`) + WebSocket (`/ws/chat`) 与可选 Electron 私有管道窗口桥接实现，是目前全站工程成熟度最高的桌面端适配器。
- **涉及源码**：`server/desktop-apps/codeai-api.ts`、`codeai-connection.ts`、`codeai-chat.ts`、`codeai-coding.ts`、`codeai-models.ts`、`codeai-history.ts`、`codeai-window.ts`、`server/desktop-apps/discovery.ts`、`server/native-cli-control.ts`、`src/components/CodeAICard.tsx`。
- **必须完整保留的 5 项既有优势**：
  1. 持续连接、端口变化时的 Windows 监听进程路径/SID 归属核验与按需唤醒；
  2. 7 天加密离线历史快照（`codeai-history.enc`）及采集时间/覆盖限制的诚实标注；
  3. 原生 `tool_use_start` / `tool_use_result` 活动事件、`permission_request` 与 `AskUserQuestion` 穿透回传；
  4. `coding_threads(action: "models")` 选模与 `model_fallback` 回报（保留 `effortVerified: false` 诚实标注与「不造临时替代会话」边界）；
  5. `openChat` 原会话定位、新建会话侧栏同步及来源/撤权/端口劫持防护。

### 11.1 改造设计（C1–C5，不做 macOS）

#### 模块 C1：修复 CodeAI 升级断绑清缓存痛点 + 补齐发现版本号（P0）
- **涉及文件**：`server/desktop-apps/codeai-api.ts`、`server/desktop-apps/codeai-connection.ts`、`server/desktop-apps/discovery.ts`、`shared/codeai.ts`。
- **关键设计**：
  1. **剥离 `agentSdkVersion` 出身份哈希**：修正 `codeai-api.ts:68` 的 `identity()`，使 `binding.identity` 仅锚定 `[installation, profile, hostname, authMode]`，将 `agentSdkVersion` 作为可变元数据单独存储与透出；CodeAI Desktop 正常版本更新后自动保留持久连接、7 天离线缓存、Bot 授权与 `codeai-chats.json` 会话绑定（对齐 WorkBuddy / Qoder CN 升级保绑策略），仅在真实安装/账号变化或接口协议不兼容时报错。
  2. **补齐发现版本号**：补全 `discovery.ts:73` 对 `CodeAI.exe` 的客户端版本读取（未连接前即可识别版本，连上后同步展示 `agentSdkVersion`）。

#### 模块 C2：对齐 Pi Bot 三档权限 + 审批卡可读性 + `ExitPlanMode` / 提问卡统一收口（P0）
- **涉及文件**：`server/desktop-apps/codeai-coding.ts`、`server/desktop-apps/codeai-chat.ts`、`server/drivers/pi-agent.ts`。
- **关键设计**：
  1. **透传发起 Bot 权限档位（与 WorkBuddy Desktop WB2 同构）**：解除 `codeai-chat.ts:114` 无条件写死 `requiresExplicitApproval: !questions` 导致的 `auto`/`full` 失效问题：
     - **`请求批准（ask）`**：弹 AI Bot 审批卡，将原始 `JSON.stringify` 替换为**结构化人话摘要**（命令、文件路径、操作说明）；普通工具支持本会话记住，同时保留对缺真实 `cwd` 的 `Bash` 命令的安全审慎原则（必过安全底线、不伪造目录白名单）。
     - **`代我批准（auto）`**：接入 AI Bot 既有 `reviewPiTool` 独立审核（含安全底线拦截），通过则自动回传 `permission_response: allow` 并在聊天流记录精简审核回执，高危/不确定再转人工卡。
     - **`自动执行（full）`**：经 `floorBlockForToolCall` + `delegatedStorageRefusal` 安全底线校验通过后自动回传 `allow`（命中底线仍拦截）。
  2. **交互决策类全档位豁免**：将 `AskUserQuestion`、`ExitPlanMode`（CodeAI 内置 Claude/CodeAI 引擎的计划确认）以及解析失败的非标准提问全部纳入 `REL025 §1.3` 统一内联交互/计划卡片，**在任何权限模式下绝不自动代答或自动批计划**。

#### 模块 C3：多引擎模型目录放宽、`tool_use_result` 对象格式化修复与流式进度（P1）
- **涉及文件**：`server/desktop-apps/codeai-models.ts`、`server/desktop-apps/codeai-chat.ts`。
- **关键设计**：
  1. **多引擎与模型列表兼容**：放宽 `codeai-models.ts:23` 仅限 `engine === "codeai"` 的硬拦截（识别当前实际引擎 `codeai`/`claude`/`pi` 并按能力说明或返回可用目录）；在保留 `sonnet`/`opus`/`haiku` 三档别名映射基础上，兼容 `/api/system/providers` 返回的自定义显式模型列表数组（继续严格脱敏，绝不暴露 `apiKey`）。
  2. **对象结果序列化修复与流式进度**：修正 `codeai-chat.ts:104` `String(p.result ?? "")` 对非字符串结果输出 `"[object Object]"` 的展示缺陷；接入 §1.3 `item.updated` 放行通道，兼容透传 CodeAI 工具执行中的增量进度事件。

#### 模块 C4：补齐 `coding_session_control` 巡检与窗口联动摩擦缓解（P1）
- **涉及文件**：`server/desktop-apps/codeai-coding.ts`、`server/desktop-apps/codeai-window.ts`、`server/native-cli-control.ts`。
- **关键设计**：
  1. **巡检与控制补齐**：在 `codeai-desktop` 补齐 `active_list`（至少统一列出 AI Bot 自身正在运行的 CodeAI 任务）；开工阶段实机核查新版 CodeAI 是否开放真实运行态查询、`DELETE /api/sessions/:id` 或 `steer`/`queue`，有实机证据再按需开放带确认的 `status`/`interrupt`/`delete`，未核实前严格保留诚实的 `status: "unknown"` 契约。
  2. **窗口打开降级通道调研**：针对 Electron `--remote-debugging-pipe` 无法事后附加已手动启动进程导致的「先开 CodeAI 无法一键打开」摩擦，开工期实机核查 CodeAI 是否注册了 `codeai://` URL Protocol 或单实例深链命令行参数（类似 Codex `codex://threads/<id>`），若支持则作为 `windowLinked === false` 时的免重启降级打开路径；不支持则优化详情页恢复提示，**绝不强杀用户已打开的 CodeAI 进程**。

#### 模块 C5：详情页运行态摘要与 REL025 原生会话轻调度台集成（P1）
- **涉及文件**：`shared/codeai.ts`、`server/routes/codeai.ts`、`src/components/CodeAICard.tsx` 及 REL025 应用详情组件。
- **关键设计**：
  1. **诚实摘要替代假额度条**：CodeAI 属自配供应商宿主，无统一公开订阅窗口，**不编造假额度条**（后续实机若核实新版提供余额/用量接口再按需挂载）；在详情页顶部摘要区透出现已采集的脱敏元信息：**客户端/SDK 版本 + 当前引擎（`codeai`/`claude`/`pi`）+ 活跃供应商名 + 默认模型档位 + 窗口联动状态**。
  2. **原生会话轻调度台**：直接对接 CodeAI 现成的 `list` / `create` / `rename` / `openChat` 能力，在详情页支持一键查看会话、新建持久化原生会话并绑定 Bot、跳回 Bot 主聊天继续、重命名与「在 CodeAI 中打开」。

### 11.2 第 10 站隔离验证点（开工后必须全量通过）
- 模拟 `fake-codeai.ts` 将 `agentSdkVersion` 从 `1.6.8` 升级至 `1.6.9`，验证持久连接不断绑、7 天离线加密快照不清空、已有 `codeai-chats.json` 绑定与 Bot 权限保持有效；验证安装路径或 `authMode` 变更仍准确触发 `changed`。
- 模拟 `permission_request` 覆盖 `ask`（结构化人话摘要 + 普通工具会话记住 + Bash 安全底线）、`auto`（`reviewPiTool` 独立审核自动放行安全操作、高危转人工卡）、`full`（安全底线内自动放行、命中禁令拦截），以及 `AskUserQuestion` / `ExitPlanMode` / 非标准提问在全档位均走统一交互卡片且绝不自动通过。
- 验证 `tool_use_result` 为对象时不输出 `"[object Object]"`；验证非 `codeai` 引擎与自定义模型列表兼容且仍零凭据泄露；验证 `active_list` 与详情页顶部运行态摘要 / 原生会话轻调度台（含 `openChat`）无回归。

---

## 十二、第 11 站：果办 OfficeAce（`officeace-desktop`）自查对标与升级方案（已定稿）

### 12.0 源码基线与保留优势
- **说明**：Orca 未接入果办 OfficeAce。AI Bot 中 `officeace-desktop` 通过 Electron 私有管道访问果办渲染进程同源代理的 REST `/api/*`（`/api/islogin`、`/api/threads`、`/api/messages`、`/api/threads/:id/queue`、`/api/threads/:id/task-progress`、`/api/invocations/:turnId`、`/api/cloud-chat/status` 等）。
- **涉及源码**：`server/desktop-apps/officeace-renderer.ts`、`server/desktop-apps/peer-bridge.ts`、`server/desktop-apps/peer-connection.ts`、`server/desktop-apps/peer-coding.ts`、`server/desktop-apps/peer-control-query.ts`、`server/desktop-apps/peer-host.ts`、`src/components/DesktopPeerCard.tsx`。
- **必须完整保留的既有优势**：
  1. 本地 + 云端双栖会话管理（本地 `list`/`read`/`create`/`start`/`poll`/`rename`/`status`/`interrupt` 与云端 `cloud_create`/`cloud_send`/`cloud_stop`），以及云端写操作的逐次人工确认和 `sessionKey`/`runtimeKey`/`cloudTarget` 防竞态校验；
  2. `delete` 经 `trash-impact` 核查定时任务与 hub 绑定的防误删拦截保护（除非新版果办修复全量关联影响查询，否则继续保留拦截）。

### 12.1 改造设计（O1–O5，不做 macOS）

#### 模块 O1：解除 `1.11.0` 版本死锁（升级保绑）+ 补齐 `onDemand` 待机按需唤醒（P0）
- **涉及文件**：`server/desktop-apps/peer-bridge.ts`、`server/desktop-apps/officeace-renderer.ts`、`server/desktop-apps/peer-connection.ts`、`src/components/DesktopPeerCard.tsx`。
- **关键设计**：
  1. **去除固定版本硬锁**：移除 `peer-bridge.ts:28`、`officeace-renderer.ts:6` 与 `DesktopPeerCard.tsx:129` 三处 `version === "1.11.0"` 死锁，改为「最低版本基线（`>= 1.11.0`）+ `probe` 阶段实测 `/api/islogin` 与 `/api/threads` 接口契约」的升级兼容策略；同安装目录、同账号升级自动保留 `revision`、Bot 授权与既有会话绑定（不再因 `saved.source.version` 变化而触发 `changed` 断绑）。
  2. **开放 `onDemand` 待机按需唤醒**：解除 `peer-connection.ts:72,83,106` 对 `officeace-desktop` 的 `onDemand` 排除限制，使果办与其他桌面应用一致——退出后保留连接与绑定进入待机，后续发任务或续聊时按需自动拉起并复核原账号；若检测登录失效或换号则停止自动启动并提示重新登录确认。

#### 模块 O2：修复 `run_cli` 点停止不触发真取消的 Bug + `task-progress` 进度透传与长文本上限提升（P0）
- **涉及文件**：`server/desktop-apps/peer-coding.ts`、`server/desktop-apps/officeace-renderer.ts`。
- **关键设计**：
  1. **补通精准取消链路**：修复 `peer-coding.ts:88` 中 `id !== "officeace-desktop"` 跳过取消的真 Bug；当用户在 Bot 聊天框中止正在运行的果办任务时，先调用 `inspect({ includeProgress: true })` 核实当前唯一运行中的 `turnId === receipt.turnId` 且 `agentId` 匹配，再调用 `officeace-renderer.ts` 已有的精准 `cancel`（`POST /api/threads/:id/cancel/:agentId` 并回查 `invocation.status === "canceled"`），明确回报 `stopped` 或 `unverified`。
  2. **透出 `task-progress` 中间进度与放宽长回复截断**：在 `poll` 中同步读取 `/api/threads/:id/task-progress` 提取阶段/活跃智能体进展，通过 `peer-coding.ts` 的 `activity(...)` 与 §1.3 `item.updated` 实时推回 Bot 聊天流消除 2.5s 黑盒等待；将 `officeace-renderer.ts:221` 过紧的 `10,000` 字符截断阈值放宽至 `32,000`（继续保留 `truncated` 诚实标记与分片 `read` 兜底）。

#### 模块 O3：`wait_user` 等待态明确化 + `openChat` 一键唤起原窗口与交互边界（P1）
- **涉及文件**：`server/desktop-apps/officeace-renderer.ts`、`server/desktop-apps/peer-coding.ts`、`server/desktop-apps/peer-host.ts`。
- **关键设计**：
  1. 开工期实机核查果办本地 `invocation.status` / `task-progress` 的等待态枚举，以及前端是否存在安全的会话跳转路由或 `desktopBridge.invoke` 聚焦窗口接口；核实支持后补齐 `openChat`。
  2. 遇到本地或云端 `wait_user` 状态时，不再归入模糊的 `"unverified"` 直接退出，而是采用与 `TRAE CN Desktop (TD2)` 一致的策略：在 Bot 聊天流推送**等待处理提示卡 +「在果办中打开」按钮**，本地任务保持后台轮询续跟直至完成（若实机核查出带 `requestId` 校验的原生审批/提问 API 再升阶直连统一交互卡片，否则坚守原窗口确认，**绝不做脆弱 DOM 模拟点击**）。

#### 模块 O4：补齐 `active_list` 巡检 + 修复列表丢弃云端 `cloudState`（P1）
- **涉及文件**：`server/desktop-apps/peer-coding.ts`、`server/desktop-apps/peer-control-query.ts`、`server/desktop-apps/officeace-renderer.ts`。
- **关键设计**：
  1. 修复 `peer-coding.ts:34` `thread(row)` 静默丢弃 `officeace-renderer.ts:36` 已解析 `cloudState`（`running`/`executing`/`wait_user`/`end`）的缺陷，在会话列表与查询中准确透出云端活跃状态。
  2. 在 `officeControlActions` 补齐 `active_list`，统一汇总 AI Bot 正在运行的本地果办任务与 `cloudState` 处于 `running`/`executing`/`wait_user` 的活跃云端会话；严格保留 `trash-impact` 防误删保护与云端写操作逐次确认。

#### 模块 O5：详情页去硬编码与 REL025 原生会话轻调度台（本地 / 云端角标）（P1）
- **涉及文件**：`src/components/DesktopPeerCard.tsx` 及 REL025 应用详情组件。
- **关键设计**：
  1. 移除详情页硬编码的 `1.11.0` 文案，顶部摘要展示：**账号 + 实测版本 + 云端服务状态（`/api/cloud-chat/status`）+ 连接态（已就绪 / 待机按需唤醒 / 需重登）**（不编造假额度条）。
  2. 接入 REL025 统一「本机原生会话」轻调度台，使用清晰 **「本地」/「云端」** 角标区分会话来源，支持列表查看、新建本地/云端会话、跳回 Bot 主聊天继续、改名、停止及（实机核验后的）一键打开原窗口。

### 12.2 第 11 站隔离验证点（开工后必须全量通过）
- 模拟果办版本由 `1.11.0` 升级至 `1.11.2`（契约兼容），验证不再报 `version` 拒绝连接，且同账号升级保留 `revision`、Bot 授权与既有绑定；验证退出后进入 `onDemand` 待机，新任务触发自动拉起并在换号/登出时中止拉起。
- 模拟 `run_cli` 运行中触发取消，验证 `peer-coding.ts` 先核对 `turnId + agentId` 再发精准 `cancel` 并回查终态（不再跳过果办）；验证 `poll` 经 `task-progress` 推送 `item.updated` 中间进度，且长正文在 `32,000` 字符内不被 10KB 截断。
- 验证 `wait_user` 状态弹出等待提示卡 + `openChat` 且不误判 `unverified`；验证列表保留 `cloudState`、`active_list` 返回活跃本地/云端会话、`trash-impact` 删除拦截与云端操作人工确认无回归；验证详情页去硬编码并正确渲染本地/云端会话调度台。
