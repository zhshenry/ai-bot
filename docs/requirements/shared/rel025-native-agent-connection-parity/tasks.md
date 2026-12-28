# REL025 · 骨架前置 + 逐 Agent 纵向实施清单

[v0.4.0-rc.6](../rel002-release-and-issue-workflow/release-v0.4.0-rc.6-20261229.md#rc-发行结果) 已发布 Windows 预发布版。应用运行概览已支持按项目分组和收起会话。

[v0.4.0-rc.5](../rel002-release-and-issue-workflow/release-v0.4.0-rc.5-20261228.md#rc-发行结果) 已发布 Windows 预发布版，改进 Codex 运行概览、主子会话展示和连接器独立适配。公开安装及三条升级路径通过。

## 应用运行概览卡片

- [x] 按应用和项目展示会话。相同项目的多种连接合并展示，同名不同目录分开显示，仅显示末级名称和必要的编号。最近会话每次展开五条。
- [x] 本地隔离验证。聊天卡片、消息分页、运行概览共 63 项通过，覆盖独立折叠、仅有历史、部分超时、子会话等待审批与智能 UI 切换。浏览器用模拟数据渲染正式组件，检查中文浅色 560px、英文深色 320px、项目标题 16px、悬浮两侧 12px 和窄窗无横向溢出。
- [ ] 随后续候选验证正式安装与发行。未变更连接器采集、权限或历史数据，独立窗口的实时状态仍需单独验证。

## Codex 双来源适配与运行总览

- [x] Codex 两个来源的签名包映射、运行状态与只读快照，本地交叉验证旧包和新包，保持其他应用原路径。
- [ ] 发行前实测 Windows 安装覆盖、独立窗口与可用共享服务对照，核对升级前后的账号、绑定、权限及现有任务。
- [ ] 后续逐应用迁移和验收，所有来源具备迁移与回退证据后再移除旧路径。

[选择、验证与尚未覆盖的场景](evidence/codex-rc5.md)

[v0.4.0-rc.4](../rel002-release-and-issue-workflow/release-v0.4.0-rc.4-20261228.md#rc-发行结果) 已发布 Windows 预发布版，涵盖员工助手任务卡、办公和邮件授权提示、消息渠道与托管服务操作确认。完成公开安装和三条升级验收。

[v0.4.0-rc.3](../rel002-release-and-issue-workflow/release-v0.4.0-rc.3-20261228.md#rc-发行结果) 已发布 Windows 预发布版，涵盖18 个编程助手连接来源、任务状态与 Codex 桌面会话读取。完成公开安装和三条升级验收。

REL025 · [18 个编程助手来源复核](evidence/agent-host-rc3.md)完成宿主能力适配和隔离验证。厂商实机账号联调单独验收。

[v0.4.0-rc.2](../rel002-release-and-issue-workflow/release-v0.4.0-rc.2-20261228.md#rc-发行结果) 包含原生应用历史连接与自动签到授权兼容修复，厂商账号单独验收。

[v0.4.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) 已发布 Windows 预发布版，通过[完整回归](https://github.com/zhshenry/ai-bot/actions/runs/52040900992)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52047826701)和两条升级验收。企业部署、连接器分发与厂商账号联调单独验收。

2026-12-27 · 11 组均已有本地实现和隔离验证，18 个本机连接器包已在暂存目录验证。主程序已交接，厂商实机联调另验。

见[本机应用与连接器升级验收](evidence/rc04.md)。下方复合验收项包含外部客户端、交接或发行要求，只有整项验证后才勾选。

## RC1 后的存量兼容与评审顺序

- [x] 完成[存量兼容复核](evidence/compatibility-review.md)的本地实现与隔离回归。验证原配置恢复、CodeAI 旧身份、果办唤醒偏好、签到任务升级与重装。
- [ ] 下一候选执行 Windows 全量回归、安装升级和厂商实机验收。
- [x] 按用户授权逐一复核 11 组编程助手的 18 个包，完成宿主动作裁剪、会话读取和任务卡兼容验证。
- [x] 从 WeClaw 开始完成[其余 15 个连接器逐项复核](../rel022-connector-capabilities-and-automation-reliability/evidence/application-host-rc4.md)，保留原包与授权。

入口：[proposal.md](proposal.md) · 全 11 站技术规格：[spec.md](spec.md) · 高保真原型：[本机 AI 应用订阅额度与原生会话](prototype/local-ai-apps-quota-and-sessions/index.html)

---

## 实施总原则与通用门禁

1. **先立轻骨架，再逐 Agent 纵向闭环**：`0A` 与 `0B` 只包含跨 Agent 确定共用的底层通道与通用 UI 组件槽位，绝不掺入单家业务逻辑；封底后每个 Agent 独立开发、独立隔离验收、独立通过 `pnpm release:handoff` 登记文件哈希与 `releaseNotes.items`，做完一个即可用、可入 RC。
2. **Agent 顺序可随时按需调换**：`0A + 0B` 完成后，下表 `Agent 1`–`Agent 11` 默认按「高频主力 + P0 真 Bug 优先级」排序，你可随时按使用频率自由点菜（仅两处轻微关联：`6A WorkBuddy Code CLI` 与 `6B WorkBuddy Desktop` 共用目录双线解绑建议紧邻交付；`product-cli.ts` 在 `Agent 4 / 5 / 6A` 三家均拆出后正式删除）。
3. **开工与隔离测试红线**：
   - 每次修改主程序前先运行 `pnpm release:status --development`，仅在本地 `dev` 开发，不触碰与当前单元无关的脏文件；
   - 遵循 [docs/verification/README.md](../../../verification/README.md)，所有开发期验证均使用隔离夹具、假 CLI 与环回桩，**绝不操作用户真实客户端、真实账号或 live 数据**；
   - 改编自 Orca（`stablyai/orca`，MIT License）的文件须保留上游来源与 MIT 声明，并同步更新 [third_party/orca/README.md](../../../../third_party/orca/README.md)；
   - **连接器包版本与交接门禁（[spec.md §1.4](spec.md#14-连接器包版本宿主守门与交接契约遵循-docsstandardsconnectorsmd)）**：每完成一个 Agent 单元，须同步将 [connector-sources/apps/](../../../../connector-sources/apps) 下对应 `local-app` 连接器包从 `1.0.0` 升至 **`1.1.0`**（同步核对 `adapter.js`、写清 `changes`、按目标宿主发布版本对齐 `minHost`，保留原连接器 ID/账号/授权/任务绑定，不绕过 `localConnectorAllows` / `trackConnectorWork` 与 `REL006` `env-path.ts`/`procs.ts` 恢复逻辑），并在该单元 `pnpm release:handoff` 规范登记 `connectorImpact`（由 `handoff.mjs` 自动强校验）；
   - 全程**不做 macOS 专属适配**；改共享默认值/目录契约时同步更新 [scripts/release/preflight.mjs](../../../../scripts/release/preflight.mjs)；严格区分隔离验收、实机联调、完整 Windows 回归与公开发布。

---

## 执行总览表

| 阶段 / 单元 | 范围 | 依赖 | 一句话交付价值 | 优先级 |
| --- | --- | --- | --- | --- |
| **前置 0A** | 底层连接与交互骨架 | 无 | `item.updated` 流式进度、6 类统一内联 Elicitation/计划卡片、短时热复用管理器、ACP 通用 `session/fork` 与 `acp/core.ts` 修补 | P0（必先） |
| **前置 0B** | 「应用」页通用展示与调度组件槽位 | 0A（前端可独立并进） | 按离线原型立起顶栏「订阅额度」弹窗、通用额度/余额/签到/状态摘要卡、通用「本机原生会话」轻调度台，后续每完一个 Agent 自动点亮 | P0（推荐紧跟 0A） |
| **Agent 1** | Codex（[spec.md §3](spec.md#三第-2-站codex-连接改造方案已定稿)） | 0A + 0B | 首家标杆闭环：修 `newConversation` 误隔离 P0 + 共享热池 + 免 Node 托管 + 双通道实时额度 + `thread/fork` | P0 |
| **Agent 2** | Claude Code（[spec.md §2](spec.md#二第-1-站claude-code-连接改造方案已定稿)） | 0A + 0B | 接入 Agent SDK 淘汰 `permission-proxy` + 完整继承 `~/.claude` + 后台任务解禁 + SHA-256 托管 + OAuth 额度 | P0 |
| **Agent 3** | Grok Build（[spec.md §4](spec.md#四第-3-站grok-build-连接改造方案已定稿)） | 0A + 0B | 打通 Grok Build 2.0 `cursor::session` 额度 + 后台任务/子代理精准停止 + 免 Node SHA-512 包 + 首个落地通用 ACP `session/fork` | P0 |
| **Agent 4** | TRAE CN CLI（[spec.md §10.2](spec.md#102-产品-btrae-cn-clitraeagent官方命令-traecli改造设计t1t4)） | 0A + 0B | 拆出独立驱动，**修复裸 `["acp"]` → `["acp","serve"]` 致命启动 Bug** + 三档不传 `--yolo` + `elicitation.form` + `traecli.toml` | P0 |
| **Agent 5** | Qoder CN CLI（[spec.md §8](spec.md#八第-7-站qoder-cn-cli-连接改造方案已定稿)） | 0A + 0B | 拆出独立驱动，优先识别 `qoderclicn` + 声明 `elicitation.form` 恢复 `AskUserQuestion` + stdio MCP 绝对路径化 + 本地 JSONL 快读 | P0 |
| **Agent 6** | WorkBuddy 双线（`6A WorkBuddy Code CLI` + `6B WorkBuddy Desktop`，[spec.md §9](spec.md#九第-8-站workbuddy办公桌面端与-workbuddy-code-cli原-codebuddy双线拆分与升级方案已定稿)） | 0A + 0B | 拆离 `WorkBuddy` 与 `WorkBuddy Code` 目录（零破坏迁老配置）；CLI 禁注默认 `CODEBUDDY_CONFIG_DIR` 保 MCP + 退出码纠偏；Desktop 补进度/三档审批/并发 `Map`/`openChat` | P0 |
| **Agent 7** | DeepSeek Harness · DSH（[spec.md §5](spec.md#五第-4-站deepseek-harness-dsh-连接改造方案已定稿)） | 0A + 0B | 临时 `--patch` 对齐 0.3 自动审查 EXP + 纯本地 JSONL/`.zstd` 解码 + DeepSeek 余额卡 + npm 升至 `LATEST`/Node 24.22.3 | P1 |
| **Agent 8** | Pi CLI（[spec.md §6](spec.md#六第-5-站pi-cli-连接改造方案已定稿)） | 0A + 0B | 取消 `pi-own` 强隔离 + 扩展内三档门控 + 流式更新/超长帧抢救/`editor` 卡 + 免 Node 官方独立包托管 | P1 |
| **Agent 9** | Hermes（[spec.md §7](spec.md#七第-6-站hermes-连接改造方案已定稿)） | 0A + 0B | Windows `%LOCALAPPDATA%\hermes` 与 `active_profile` + 零联网 `hermes acp --version` + 决策卡永不自动通过 + 只读 `state.db` 快读 | P1 |
| **Agent 10** | CodeAI Desktop（[spec.md §11](spec.md#十一第-10-站codeai-desktopcodeai-desktop自查对标与升级方案已定稿)） | 0A + 0B | 剥离 `agentSdkVersion` 修复升级断绑清缓存 P0 + 补发现版本号 + 透传三档审批与 `ExitPlanMode` + 多引擎模型与 `openChat` 调度台 | P0–P1 |
| **Agent 11** | 共享 `peer-coding.ts` 桌面组（`11A 果办 OfficeAce` + `11B TRAE CN Desktop`（惠及 `Qoder CN Desktop`），[spec.md §10.1](spec.md#101-产品-atrae-cn-desktoptrae-cn-desktop对标优化设计td1td4) & [§12](spec.md#十二第-11-站果办-officeaceofficeace-desktop自查对标与升级方案已定稿)） | 0A + 0B | `peer-coding.ts` 补进度/`waiting-user` 不中断续跟/`active_list`；果办去 `1.11.0` 死锁、`onDemand` 与 `run_cli` 点停止真取消 P0；TRAE 补 `openChat` 与签到积分卡 | P0–P1 |
| **收尾门禁** | 实机受控联调、全量回归与 RC 发布 | 全部上线单元 | 单列真实厂商客户端/账号实机探针验收、`third_party/orca/README.md`、`pnpm release:notes`、完整 Windows 矩阵与安装升级验收 | 发布门禁 |

---

## 前置骨架（0A + 0B，先封底、后逐家）

### 前置 0A · 底层连接与交互骨架（[spec.md §1.3](spec.md#13-审批档位统一交互卡片流式工具进度与通用-acp-分叉约定)）
- [x] **0A.1 流式工具进度透传（`item.updated`）**：已扩展 [server/native-cli-apps.ts](../../../../server/native-cli-apps.ts) 的 `NativeCliActivity` 与 [server/drivers/pi-agent.ts](../../../../server/drivers/pi-agent.ts) 事件转发，放行 `item.updated`、`item.output`（尾截断 2,000 字符）与 `turn.progress`（120ms 节流 + 凭据脱敏 + 断连门控）。
- [x] **0A.2 统一内联 Elicitation / 决策 / 计划审批卡片**：新增 [server/drivers/elicitation.ts](../../../../server/drivers/elicitation.ts) 统一支持纯确认、选择题、JSON Schema 结构化表单、多行输入、仅限无凭据 `https://` 的 URL 授权跳转与 `ExitPlanMode` 计划审批六类交互；扩展 [shared/ask-question.ts](../../../../shared/ask-question.ts)、[shared/runtime-events.ts](../../../../shared/runtime-events.ts)、[server/request-card.ts](../../../../server/request-card.ts)、[server/drivers/chat-tool-approval.ts](../../../../server/drivers/chat-tool-approval.ts) 与 [src/components/QuestionCard.tsx](../../../../src/components/QuestionCard.tsx)（直接复用 `AskKickerRow` 标明来源应用、安全外链与已处理折叠态）；在 [server/auto-approve.ts](../../../../server/auto-approve.ts) 与 `pi-agent.ts` 加固全档位绝不自动代答或自动批计划，并保持 Pi 下委派 CLI 权限单次显式审批约束。
- [x] **0A.3 短时热进程复用管理器**：新增 [server/native-cli-warm-pool.ts](../../../../server/native-cli-warm-pool.ts) 并集成到 [server/native-cli-apps.ts](../../../../server/native-cli-apps.ts)（按 `(instanceId, driverKind, cli, environment, cwd, sessionId, approvalMode, delegatedMcp)` 指纹复用、并发独占隔离、60s 空闲回收、LRU 上限、配置/连接器变更及异常即刻淘汰，默认按驱动显式启用保持零回归）。
- [x] **0A.4 ACP 通用基础（`fork` + `core.ts`）**：
  - 新增 [server/drivers/acp/fork.ts](../../../../server/drivers/acp/fork.ts)（改编 Orca `acp-fork-support.ts` + `acp-conversation-copy.ts`，附 MIT 头并同步更新 [third_party/orca/README.md](../../../../third_party/orca/README.md)），探测 `initialize.agentCapabilities.sessionCapabilities.fork`、按 `(cliPath, cliVersion)` 缓存并强校验返回新 `sessionId !== oldId`；
  - 修补 [server/drivers/acp/turn-state.ts](../../../../server/drivers/acp/turn-state.ts)、[driver-hooks.ts](../../../../server/drivers/acp/driver-hooks.ts)、[question-requests.ts](../../../../server/drivers/acp/question-requests.ts) 与 [core.ts](../../../../server/drivers/acp/core.ts)：按 `toolCallId` 缓存 `tool_call` / `tool_call_update` 元数据自动补全稀疏权限审批卡，新增 opt-in `elicitationForm`（广告 `elicitation: { form: {} }` 并处理 `elicitation/create`）、`isDecisionRequest`（防 `full` / `allowsAlone` 误通过）与 `vendorNotification` 钩子。
- [x] **0A 隔离验收与交接**：
  - 新增单测/集成/DOM 测试：[native-cli-warm-pool.test.ts](../../../../server/native-cli-warm-pool.test.ts)、[elicitation.test.ts](../../../../server/drivers/elicitation.test.ts)、[fork.test.ts](../../../../server/drivers/acp/fork.test.ts)（含假 ACP 子进程端到端验四项钩子）、[QuestionCard.elicitation.dom.test.ts](../../../../src/components/QuestionCard.elicitation.dom.test.ts)（中英文 happy-dom 验来源 kicker、安全 `https://` 与不安全协议拦截、`ExitPlanMode` 自定义修订意见及折叠态），并补强 `pi-agent.test.ts` 与 `request-card.test.ts`；
  - 已通过 `pnpm release:handoff --snapshot` 全部 13/13 批验证（含 12 组专项单测/DOM 测试、双端 `tsc --noEmit`、21 文件 `oxlint` 0 错 0 警、`build:file-guard`、`file-size-ratchet` / `comment-history` 与自动发现的 124 + 33 个下游契约测试），回执位于 `.aibot-scratch/verify-evidence/handoffs/rel025-0a-v4/receipt.json`（`status: "passed"`，`validationKey: 26352a139293`）；真实浏览器视口视觉与完整 Windows CI 矩阵待随 `0B` 及后续批次推进。

### 前置 0B · 「应用」页通用展示与调度组件槽位（[spec.md §1.2](spec.md#12-应用界面订阅额度透出与原生会话轻调度规格)）
- [x] **0B.1 通用数据契约与接口壳**：新增 [shared/local-ai-apps.ts](../../../../shared/local-ai-apps.ts)（订阅双窗口额度 / 预付费余额 / 每日签到积分 / 诚实运行态摘要四选一联合契约、`/api/plan-usage` 适配器、目录预警级别计算、原生会话筛选与绝对路径校验）与 [src/lib/local-ai-apps.ts](../../../../src/lib/local-ai-apps.ts)（`useLocalAiQuotaOverview` 只读采集与重置倒计时/更新时间格式化），并补齐 [en.json](../../../../src/locales/en.json) / [zh.json](../../../../src/locales/zh.json) / [source-hashes.json](../../../../src/locales/source-hashes.json) 中英文键并通过 `i18n:check`。
- [x] **0B.2 顶栏「订阅额度」快览弹窗与目录行预警圆点**：新增 [LocalAiQuotaPopover.tsx](../../../../src/components/LocalAiQuotaPopover.tsx) 接入 [PluginsPanel.tsx](../../../../src/components/PluginsPanel.tsx) 顶栏（`h-8` 紧凑触发器 + 预警点 + 全部刷新 + 点击直达详情）；在 [AppCatalogRow.tsx](../../../../src/components/AppCatalogRow.tsx) 新增 `CatalogQuotaAlerts` 上下文，保持目录行紧凑，仅在偏紧（≥80%）、触顶或登录失效时显示轻量圆点。
- [x] **0B.3 通用详情摘要卡与「本机原生会话」轻调度台组件**：新增 [LocalAiSummaryBlock.tsx](../../../../src/components/LocalAiSummaryBlock.tsx)、[LocalAiSessionsDesk.tsx](../../../../src/components/LocalAiSessionsDesk.tsx)、[LocalAiNewSessionModal.tsx](../../../../src/components/LocalAiNewSessionModal.tsx) 与 [LocalAiAppSlots.tsx](../../../../src/components/LocalAiAppSlots.tsx)，并经 [AppDetailSection.tsx](../../../../src/components/AppDetailSection.tsx) 的 `AppDetailAfterStatus` 槽位接入单/多来源应用详情；100% 复用 `DesktopConnections.tsx` 原件与 22px `.ui-button-xs`（保持 `control-scale.test.ts`、`Select.guard.test.ts`、`copy-text.guard.test.ts` 与 `store-read-ratchet.test.ts` 全绿），支持 4 类诚实摘要（不造假额度条）、筛选/搜索、新建原生会话弹窗（只读展示所选 Bot 既有三档审批，不加应用级覆盖）、二次确认分叉/压缩/停止、重命名、复制恢复命令与诚实同步边界提示。
- [x] **0B 隔离验收与交接**：
  - 新增单测/DOM 测试 [shared/local-ai-apps.test.ts](../../../../shared/local-ai-apps.test.ts)（5 项）与 [src/components/LocalAiSlots.dom.test.ts](../../../../src/components/LocalAiSlots.dom.test.ts)（14 项，覆盖全部 10 种状态变体、中英文切换、空会话与交互闭环），并新增纯隔离预览入口 [dev/previews/local-ai-slots.html](../../../../dev/previews/local-ai-slots.html) / [local-ai-slots.tsx](../../../../dev/previews/local-ai-slots.tsx)；
  - 完成无头 Chrome 真实视口隔离视觉与几何校验（`360px zh daylight`、`430px zh midnight`、`620px en daylight`、`1280px en midnight`，含快览弹窗与新建会话弹窗截图）：4 档视口全部 `overflow: 0`、`popoverOverflow: 0`，全部 15 枚 `.ui-button-xs` 行内按钮精确 `22px` 高度（报告与截图留存 `.aibot-scratch/verify-evidence/rel025-0b/`）；
  - 通过官方 `pnpm release:handoff` 全部 13/13 批检查（含既有 5 组应用卡片 DOM 测试、`i18n:check`、双端 `tsc`、13 文件 `oxlint` 0 错 0 警、`build:file-guard`、全部语言/尺寸/store 守卫及下游契约回归），回执位于 `.aibot-scratch/verify-evidence/handoffs/rel025-0b-v2/receipt.json`（`status: "passed"`）。

---

## 逐个 Agent 纵向交付清单（每个单元独立验收、独立 `pnpm release:handoff`）

### Agent 1 · Codex（[spec.md §3](spec.md#三第-2-站codex-连接改造方案已定稿)）
- [ ] **1.1 [P0] 修复 `newConversation: true` 误隔离与配置直连**：`input.nativeConfig === true` 停用 `keepChatsOutOfCodexHistory`，直连真实 `~/.codex`（恢复 `~/.codex/AGENTS.md` 与正式执行用户插件，仅只读探测禁插件），临时委派走原生 `thread/start { ephemeral: true }`。
- [ ] **1.2 审批、Elicitation 与同 `CODEX_HOME` 共享热池**：保留动态提权、`openAsyncQuestion`、`ask=workspace-write` 与 `app-server proxy` 外控；补 `acceptForSession`、通用 MCP Elicitation 与 `threadSource: "user"`，在 `full` 移除多余 `approvalsReviewer`；接入共享热进程池（60s 回收 + 串行探测锁）。
- [ ] **1.3 发现、免 Node 官方托管、原生会话与双通道额度**：Windows 改无子进程 `WindowsApps` alias + HKCU AppModel 注册表快扫；接入 `openai/codex` 免 Node 官方托管（本机优先）；补 `thread/fork`、空 rollout 改名 `50ms/200ms` 重试、`collabAgentToolCall`、`thread/compact/start`；接入 RPC/HTTP 双通道额度、`account/rateLimits/updated` 实时推送、`spend_control`、429/401 冷却熔断与纯 API Key 模式，并点亮 0B 详情卡与会话调度台。
- [ ] **1.4 隔离验收与交接**：覆盖 `auth.json`+`AGENTS.md` 符号链接环境新建回查 `verified`、临时委派零落盘、Elicitation/热池/外控、`thread/fork`、双通道额度与 UI 点亮；通过 `pnpm release:handoff`。

### Agent 2 · Claude Code（[spec.md §2](spec.md#二第-1-站claude-code-连接改造方案已定稿)）
- [ ] **2.1 接入官方 Agent SDK 淘汰 `permission-proxy`**：迁移至 `@anthropic-ai/claude-agent-sdk`（`query()`），移除外挂代理子进程与 socket；补权限阶梯降级提示、全类 MCP Elicitation（接 0A 卡片）与短时热复用。
- [ ] **2.2 完整继承 `~/.claude`、免污染与 SHA-256 官方托管**：原生工具默认完整继承用户 `~/.claude`，临时委派补 `--no-session-persistence`；接入“本机优先 + SHA-256 校验官方原生副本兜底”。
- [ ] **2.3 后台任务、重命名/分叉与 OAuth 额度增强**：解禁工具模式 `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` 并透出进度（保留 `claude agents` 外控）；补原生重命名与分叉；增强 OAuth 额度（继承 `settings.json` 代理、分级 429/401 冷却、并发合并、`limits`/重置券与 `rate_limit_event`），保留企业网关/Bedrock/Vertex/Foundry 与访客模式，点亮 0B UI。
- [ ] **2.4 隔离验收与交接**：覆盖无 `permission-proxy` 残留、降级与全类 Elicitation、临时委派零 `.jsonl` 残留、SHA-256 托管、后台任务/重命名/分叉、OAuth 代理与冷却及 UI 点亮；通过 `pnpm release:handoff`。

### Agent 3 · Grok Build（[spec.md §4](spec.md#四第-3-站grok-build-连接改造方案已定稿)）
- [ ] **3.1 协议、Elicitation、Plan Mode 与后台任务停止**：保留 `--permission-mode` 映射、`clientType: "extension"`、`cancelTrigger: "ctrl_c"` 与 `leader.sock` 6 项外控；补 `_x.ai/mcp/elicit`、`_x.ai/exit_plan_mode`、`HookDenied`/`retry_state`、`xai.api_key` 兜底与热复用；解除 `_x.ai/*` 丢弃，追踪后台任务/子代理并接入 `_x.ai/task/kill` 与 `_x.ai/subagent/cancel`。
- [ ] **3.2 动态推理深度、通用 `session/fork`、免 Node 托管与 2.0 额度**：从 `initialize._meta.modelState` / `x.ai/models/list` 动态读努力度；接入 0A `acp/fork.ts` 原生分叉与压缩；补 `$GROK_HOME/bin` 并接入 `@xai-official/grok-<win32|linux>-<arch>` SHA-512+brotli 免 Node 托管与 `grok update --check --json`；打通 Grok Build 2.0 `cursor::session`（`grok usage --json`）与 5 分钟冷却静默续期、`x-userid`、Free 保护，保留 `grok`+`cursor` 双入口并点亮 0B UI。
- [ ] **3.3 隔离验收与交接**：假 Grok ACP 桩验 `_x.ai/*` 后台任务与单任务停止、`elicit`/`exit_plan_mode`、动态努力度、`session/fork`、SHA-512+brotli 解包与 2.0 额度；通过 `pnpm release:handoff`。

### Agent 4 · TRAE CN CLI（[spec.md §10.2](spec.md#102-产品-btrae-cn-clitraeagent官方命令-traecli改造设计t1t4)）
- [ ] **4.1 [P0] 拆出独立驱动并修复 `["acp","serve"]` 启动真 Bug**：新增 `server/drivers/acp/trae-cn.ts`，将裸 `["acp"]` 修正为全局参数前置 + `["acp", "serve"]` + `RUST_LOG=error`；补 `~/.local/bin` / `~/.trae/bin` 扫描、`TRAECLI_HOME`/`~/.trae`/`~/.trae/cli/` 解析与官方安装/登录引导。
- [ ] **4.2 三档权限、`AskUserQuestion`、`traecli.toml` 与分叉**：按 `--permission-mode default` / `auto` / `auto|default + 安全底线` 对齐三档（绝不盲传 `--yolo`）；声明 `elicitation: { form: {} }` 激活 `AskUserQuestion` / `request_user_input` 入 0A 统一卡片；解析 `traecli.toml` 模型/推理深度与 `~/.trae/cli/` 凭据态；接热复用、通用 `session/fork` 与 0B 原生会话调度台（不造 CLI 假额度条）。
- [ ] **4.3 隔离验收与交接**：假 `traecli` 桩验参数顺序与 `RUST_LOG=error`、三档不传 `--yolo`、`elicitation.form` 提问穿透、`traecli.toml` 读取与 `session/fork`；通过 `pnpm release:handoff`。

### Agent 5 · Qoder CN CLI（[spec.md §8](spec.md#八第-7-站qoder-cn-cli-连接改造方案已定稿)）
- [ ] **5.1 [P0] 拆出独立驱动与国内版命令/提问修复**：新增 `server/drivers/acp/qoder-cn.ts`，优先识别 `qoderclicn` 兼容 `qodercn`，补 `~/.qoder-cn/bin/*` 等扫描与 `QODERCN_CONFIG_DIR > QODERCN_CLI_HOME/.qoder-cn > ~/.qoder-cn`（保留 Qoder CN Desktop）；声明 `elicitation: { form: {} }` 激活 `AskUserQuestion`；stdio MCP 绝对路径化；系统指令走 `--append-system-prompt-file`；接热复用。
- [ ] **5.2 模型目录、真实登录态、三档权限与本地 JSONL 快读**：`qoderclicn --list-models` 离线建表 + 显示名映射 + `settings.json` 监听；替换 `isAuthenticated: () => false`；对齐三档权限（含按需 `permissions.trustDirectories`）；复用 Claude JSONL 底座兼容 Qoder 头记录实现 0 冷启快读（ACP 兜底）并点亮 0B UI。
- [ ] **5.3 隔离验收与交接**：覆双命令发现、`elicitation.form` 提问、stdio MCP 绝对路径、`--list-models` 零污染、真实登录态与本地 JSONL 快读；通过 `pnpm release:handoff`。

### Agent 6 · WorkBuddy 双线拆分（`6A WorkBuddy Code CLI` + `6B WorkBuddy Desktop`，[spec.md §9](spec.md#九第-8-站workbuddy办公桌面端与-workbuddy-code-cli原-codebuddy双线拆分与升级方案已定稿)）
- [ ] **6A.1 [P0] 目录解绑与 `WorkBuddy Code CLI` 独立驱动**：从 `NATIVE_PRODUCT_PAIRS` 拆离 `WorkBuddy` 与 `WorkBuddy Code`（搜索兼容 `CodeBuddy`/`cbc`，底层配置 ID/授权/绑定继续沿用 `workbuddy-code` 实现零破坏迁移，更新 `preflight.mjs`）；新增 `server/drivers/acp/codebuddy.ts`（并在此处与 `Agent 4 / 5` 均拆出后正式删除 `server/drivers/acp/product-cli.ts` 空壳）；**默认 `~/.codebuddy` 严禁显式注入 `CODEBUDDY_CONFIG_DIR`** 保住 `~/.codebuddy.json` MCP；补 Windows 扫描与安装引导。
- [ ] **6A.2 原生三档、Dialect 纠偏与本地快读**：`>=2.121.0` 对齐 `default`/`auto`/`fullAccess`（旧版回退 `reviewPiTool`/底线）；零污染模型策略（5 稳定别名 + 真实会话动态吸收）；`--append-system-prompt` + 热复用；引入 `codebuddy-dialect.ts`（改编 Orca，补 MIT 头与归属）纠偏 `Bash` 非零退出码与 `_meta["codebuddy.ai/toolName"]`；接 `>=2.134.0` `session/steer`、`ExitPlanMode` 计划卡、`reactiveWakeups`、`/compact`、本地 JSONL 0 冷启快读、通用 `session/fork` 与真实登录态，点亮 0B UI。
- [ ] **6B.1 `WorkBuddy Desktop` 对标升级（WB1–WB5）**：详情页明确三态连接提示；`workbuddy-renderer.ts` → `workbuddy-chat.ts` 接通 `tool_call`/`tool_call_update` + `item.updated`；审批卡改人话摘要 + `allow_always` + 对齐 Bot 三档（`ask`/`auto (reviewPiTool)`/`full (+ 底线)`）与非选择题 `questionRequest` 入 0A 统一卡片；全局单槽升级为并发 `Map`；补 `active_list`、`openChat`、模型通道探测，接入 0B 签到/积分卡与原生会话调度台。
- [ ] **6 隔离验收与交接**：验证双线解绑互不抢路由且老 `workbuddy-code` 绑定零丢失、不注入 `CODEBUDDY_CONFIG_DIR`、`Bash` 退出码纠偏、`ExitPlanMode`、Desktop 双会话并发与三档审批、`product-cli.ts` 彻底退役；可分 `6A` / `6B` 两次或合并通过 `pnpm release:handoff`。

### Agent 7 · DeepSeek Harness · DSH（[spec.md §5](spec.md#五第-4-站deepseek-harness-dsh-连接改造方案已定稿)）
- [ ] **7.1 临时 Cordis `--patch` 权限、指令与防历史污染**：临时 `--patch` 注入 `ctx.systemPrompt.section` 与三档权限（`ask`=`workspace-write`+`ask`、`auto`=DSH 0.3 `@deepseek-ai/dsh-experimental-auto-review` + `permissionPresets.set(session,"auto")`，旧版 0.2.x 回退 `reviewPiTool`、`full`=`danger-full-access`+`never`）；探测与临时委派经 `--patch` 重定向持久化且禁 SQLite 索引；接热复用。
- [ ] **7.2 配置继承、纯本地流式历史、余额卡与方案 1 安装**：按真实 Cordis patch 顺序继承 Desktop 默认模型、默认 `deepseek-flash` + 退役迁移 + `""` 保留 Provider default + `elicitation.form`；淘汰 `dsh-history-worker.ts` 改为纯本地流式解析 `session(.vN)?.jsonl(.zstd)?`（`v0..v4`）并保留 `aibot-session-control` 外控；接 DeepSeek `/user/balance` 余额卡与 0B UI；npm 一键安装升 `LATEST` / Node `24.22.3` 且本机优先，区分 npm 与 Desktop 更新提示。
- [ ] **7.3 隔离验收与交接**：覆盖 0.3 自动审查与 0.2.x 回退、`toolCallId` 审批详情、探活零残留、多代次 `.jsonl.zstd` 与半帧容错、余额卡（含无 Key 提示）与 npm/Desktop 分流；通过 `pnpm release:handoff`。

### Agent 8 · Pi CLI（[spec.md §6](spec.md#六第-5-站pi-cli-连接改造方案已定稿)）
- [ ] **8.1 配置直连与扩展内三档门控**：取消 `pi-own` 强隔离，临时委派改 `--no-session`、`--append-system-prompt <tempFile>`，探测加 `--no-tools --no-mcp` 与自动取消启动期 UI 请求；在 `pi-mcp-extension.ts` 的 `pi.on("tool_call")` 内按三档门控内置 `bash`/`powershell`/`edit`/`write`。
- [ ] **8.2 协议补全、会话外控、凭据态与免 Node 独立包托管**：接热复用，补 `tool_execution_update`、`auto_retry_start/end`、超长帧头抢救、`editor` 统一卡片与逐模型推理深度；保留 `pi-control-extension.ts` 与防抢写并补 `compact`/`--fork`/`set_session_name`/`session-liveness/v1`；修 `snapshot()` 实查 `auth.json`/环境变量；接入 `earendil-works/pi` Release Windows/Linux 压缩包 + `SHA256SUMS` 托管（本机优先），点亮 0B 运行态摘要与会话调度台。
- [ ] **8.3 隔离验收与交接**：覆盖三档内置工具门控、无 `pi-own` 零落盘、超长帧抢救、`editor` 卡、`compact`/`--fork`、空凭据未认证识别与独立包校验解包；通过 `pnpm release:handoff`。

### Agent 9 · Hermes（[spec.md §7](spec.md#七第-6-站hermes-连接改造方案已定稿)）
- [ ] **9.1 Windows 目录/Profile 与零联网探针**：Windows 默认主目录优先 `%LOCALAPPDATA%\hermes`（回退 `~/.hermes`），解析 `active_profile`（含 `.deleted` 墓碑），扫描补入 `%LOCALAPPDATA%\hermes\bin` 与 `~/.local/bin`（保留 `portable-hermes.ts`）；探活改 `hermes acp --version`（`>=0.23.0`）；探测与临时委派结束后调 `hermes sessions delete --yes <id>` 清理 `state.db`；接热复用（不误杀共享 Gateway）。
- [ ] **9.2 三档权限、决策卡豁免、工具回填与 SQLite 快读**：对齐 `ask`/`auto (reviewPiTool)`/`full (dont_ask+底线)`，将 `clarify-*`/`model-confirm-*`/`elicitation.form` 全部送 0A 统一卡片永不自动代答，补 mode `-32603` 重试；改编 Orca `normalizeToolUpdate` 从 `$ <cmd>` / `locations[0].path` 回填 `rawInput` 并解析 `terminal result`；实查 `auth.json`/`.env`/`config.yaml` 替代 `isAuthenticated: () => true`；只读多 profile `state.db` 毫秒级历史（ACP 兜底）+ `session/fork` + `/compress`（屏蔽 `/reset`）+ 保留 Gateway 外控，点亮 0B UI。
- [ ] **9.3 隔离验收与交接**：覆盖多 profile、零联网探针与清理、决策卡全档位不自动通过、`$ <cmd>` 回填过安全底线、空凭据与未连 provider 引导、SQLite 压缩链/子代理过滤与 Gateway 回归；通过 `pnpm release:handoff`。

### Agent 10 · CodeAI Desktop（[spec.md §11](spec.md#十一第-10-站codeai-desktopcodeai-desktop自查对标与升级方案已定稿)）
- [ ] **10.1 [P0] 升级保绑与版本发现**：从 `codeai-api.ts:68` `binding.identity` 哈希中剥离 `agentSdkVersion` 改为可变元数据（升级不断绑、不清空 7 天离线快照、保留 `codeai-chats.json` 绑定与 Bot 权限）；补齐 `discovery.ts:73` 客户端版本号读取。
- [ ] **10.2 三档审批、多引擎模型、格式化修复与调度台**：`codeai-coding.ts`/`codeai-chat.ts` 透传 Bot 三档权限（`ask` 人话摘要 + 普通工具会话记住 + Bash 安全底线、`auto` `reviewPiTool` 独立审核、`full` 底线内放行），将 `AskUserQuestion`/`ExitPlanMode`/非标准提问全档位豁免入 0A 统一卡片；放宽 `codeai-models.ts` 多引擎与自定义模型列表；修 `tool_use_result` 对象输出 `"[object Object]"` 并接 `item.updated`；补 `active_list`，点亮 0B 运行态摘要（版本/引擎/供应商/窗口状态，不造假额度条）与原生会话调度台（含 `openChat`）。
- [ ] **10.3 隔离验收与交接**：模拟 `fake-codeai.ts` 升级 `agentSdkVersion` 验不断绑不清缓存、三档审批与 `ExitPlanMode` 豁免、对象结果格式化、多引擎零凭据泄露、`active_list` 与 0B UI；通过 `pnpm release:handoff`。

### Agent 11 · 共享 `peer-coding.ts` 桌面组（`11A 果办 OfficeAce` + `11B TRAE CN Desktop`（惠及 `Qoder CN Desktop`），[spec.md §10.1](spec.md#101-产品-atrae-cn-desktoptrae-cn-desktop对标优化设计td1td4) & [§12](spec.md#十二第-11-站果办-officeaceofficeace-desktop自查对标与升级方案已定稿)）
- [ ] **11A.1 [P0] 果办 OfficeAce 升级（O1–O5）**：移除 `peer-bridge.ts`/`officeace-renderer.ts`/`DesktopPeerCard.tsx` 三处 `version === "1.11.0"` 硬锁改为 `>=1.11.0` + `probe` 契约探测与同账号升级保绑；开放 `onDemand` 待机按需唤醒；修复 `peer-coding.ts:88` 中止时跳过取消果办的真 Bug（核实 `turnId + agentId` 后调精准 `cancel`）；在 `peer-coding.ts` 放开 `activity(...)` 经 `/api/threads/:id/task-progress` 透出进度并放宽截断至 `32,000`；明确 `wait_user` 等待提示卡与（实机核验后的）`openChat`；列表透出 `cloudState` 并补 `active_list`（保留 `trash-impact` 保护与云端操作人工确认）；接入 0B 摘要与带「本地/云端」角标的原生会话调度台。
- [ ] **11B.1 TRAE CN Desktop 升级（TD1–TD4，顺带惠及 Qoder CN Desktop）**：复用 `peer-coding.ts` 进度透传与 `active_list`，在 `trae-renderer.ts` / `qoder-renderer.ts` 的 `poll` 提取 `streamStore` 增量进展；TRAE 复用 `TRAE_OPEN_IDE` 补 `openChat`，遇 `raw.status === "waiting"` 不再中断 `run_cli` 改为等待提示卡 +「在 TRAE 中打开」按钮并保持后台续跟（绝不做 DOM 模拟点击）；接入 0B 签到 `credits` 卡、三态分层文案与原生会话调度台（诚实标明双端历史独立）。
- [ ] **11 隔离验收与交接**：覆盖果办升至 `1.11.2` 保绑、`onDemand`、中止触发精准 `cancel`、`task-progress` 进度与 32K 回复、`cloudState`/`active_list`/`trash-impact`；覆盖 TRAE & Qoder 进度透传、`waiting-user` 不中断续跟、`openChat` 与签到积分卡；可分 `11A` / `11B` 两次独立通过 `pnpm release:handoff`。

---

## 收尾门禁 · 实机受控联调与 RC 发行验收（[docs/operations/release.md](../../../operations/release.md)）

### 实机探针与受控联调清单（隔离夹具通过后单列，绝不代替夹具）
- [ ] **CLI 组（Claude Code / Codex / Grok / DSH / Pi / Hermes / Qoder CN / WorkBuddy Code / TRAE CN）**：在独立 Windows 环境复核免 Node 托管下载校验、真实订阅额度/余额刷新、热复用切轮次耗时、`qoderclicn`/`codebuddy`（保 `~/.codebuddy.json` MCP）/`traecli acp serve` 真实 `AskUserQuestion` 与 `session/fork` 返回，以及 `~/.trae/cli/` 实际历史格式。
- [ ] **Desktop 组（WorkBuddy / TRAE CN / Qoder CN / CodeAI / OfficeAce）**：复核 TRAE 3.4.x 与果办是否存在可安全校验 `requestId` 的原生交互 API 及稳定 `openChat` 路由、CodeAI 是否支持 `codeai://` 免重启深链与 `DELETE /api/sessions/:id`、以及真实版本升级保绑与原窗口定位。

### 发布前总门禁
- [ ] 核对 [third_party/orca/README.md](../../../../third_party/orca/README.md) 全部上游引用与 MIT 头齐备，确认 [scripts/release/preflight.mjs](../../../../scripts/release/preflight.mjs) 覆盖全部新增隐式依赖。
- [ ] 汇总各单元 `releaseNotes.items` 并经 `pnpm release:notes` 审阅发布说明。
- [ ] 执行完整 Windows 回归矩阵、独立打包、真实安装与从上版升级验收；按授权先发 `X.Y.Z-rc.N` 预发布，未获明确授权不发正式版。
