# REL012 · 实际验收

2026-12-20 · [v0.2.4-rc.10](../rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) 本机旧任务核对授权与进度，在待办处理例外。自动化日历展示执行 Bot，任务审批、进度和结果集中显示。

## 在自动化处理旧任务

| 原有体验 | 本次调整 | 保留的行为 | 测试及结果 |
| --- | --- | --- | --- |
| 更新亮点打开右侧待办 | 弹窗和待办提醒均进入自动化待处理列表 | 关闭提示后仍能找回待办，打开页面不授权 | UpgradeHighlights、RoutineUpgradeNotice 和 Chrome 通过 |
| 在待办里展开进度与授权 | 在任务下选择导入或从下次开始，缺少授权时再确认指令 | 选择文件后可取消，保留旧文件和已有进度，拒绝过期操作 | RoutineUpgradeNotice、RoutineStatePanel、RoutineAuthorization 和隔离服务通过 |
| 自动化展示全部任务 | 从待处理列表可返回全部任务 | 从名称打开详情，按 Bot 筛选，切换日历 | RoutineCalendarPage 和 Chrome 通过 |

2026-12-19 · Windows 开发源码，生产构建通过。13 个测试文件共 465 项通过，覆盖升级、待办入口、任务筛选、旧指令确认、导入或从下次记录、版本过期、请求失败与重试、常规列表和日历。初次隔离重启端口冲突，另有两条用例依赖旧版任务标题和筛选器。重新启动独立服务，按当前的可见按钮名称、描述和实际筛选结果复测通过。

使用 Chrome 和生产前端，连接独立的可重启服务。模拟桌面偏好桥接与仅桌面进程提供的启动诊断回执，任务接口走真实隔离服务。构造两项需处理的旧任务，重启后新增一项普通任务。从[更新亮点](evidence/routine-review-20261219/update-cta.png)点击「去确认」，或按 Esc 关闭弹窗后在[待办提醒](evidence/routine-review-20261219/inbox-reminder.png)按 Enter，均打开[自动化](evidence/routine-review-20261219/review-tasks.png)，只显示两项。1400×900 和 1280×800 浅色、[390×800 深色窄窗](evidence/routine-review-20261219/review-narrow.png)无横向溢出。最终四组浏览器检查无控制台报错。

打开、浏览和选择文件均未写入任务或记忆。确认导入后单独回读进度为 7。另用一组临时任务验证取消文件后选择「从下次开始记录」，回读进度为空对象。两种路径下指令仍待确认。逐项确认后列表和侧栏数量从 2 变为 1 再归零。查看全部任务后可见第三项，切换日历和列表正常。未操作实际用户任务，真实安装升级与发布待验。额外切换到总 Bot 时，在欢迎页观察到已停用的手机接口返回 410，与任务跳转分开记录。

2026-12-20 · 四项更新弹窗接入后复验。生产构建与 13 个文件共 469 项定向测试通过。Chrome 在 1400 × 900、1280 × 800 和深色 390 × 800 下通过弹窗、窄屏、待办与导入检查。进入页面和浏览均未写入任务，导入进度后仍需单独确认旧指令。

功能和文档快照的交接检查通过。共享文件的集成检查仍有独立问题。以 `108c50db7` 为基线运行 `src/components/lazy-screens.test.ts`，原分支和包含任务入口的界面分别通过 22 项。仅加入并行变更中的 `LoginForm.tsx` 和 `shared/logins.ts` 后，登录模块在启动时加载，触发第 339 行的断言。另一次隔离验证混用了旧保险库界面与新文案，导致主机范围文案断言失败。使用配套的当前保险库界面复测，保险库与任务用例均通过，启动包检查仍失败。保留相关断言，合入前需解决启动依赖并按最终文件重新验证共享资源。完整 Windows 和安装包升级待验。

## 自动化列表与日历

2026-12-19，Windows 开发源码。10 个文件共 197 项 Vitest 定向测试通过，包含历史失败、查看详情不写已读、团队和 Bot 筛选、同一时刻分组与拆分、选择组内任务和账户菜单。TypeScript 和本次改动范围的 oxlint 检查通过。

使用隔离服务和示例数据在 Chrome 1440 × 900 挂载真实侧栏和自动化组件。[列表](evidence/automation-calendar-20261219/list.png)与[周视图](evidence/automation-calendar-20261219/week.png)切换保留同一侧栏元素和 280px 宽度，日历任务无左侧粗色条。七天各有三项同一 Bot 的打卡任务，逐日合并，可从[清单](evidence/automation-calendar-20261219/group.png)打开第二项，[日视图](evidence/automation-calendar-20261219/day.png)分别显示。筛选打卡鸡后列表保留三项，[拖入时间格](evidence/automation-calendar-20261219/drag.png)带出正确 Bot，未保存。见[浏览器记录](evidence/automation-calendar-20261219/result.json)。未做安装或发版。

另用隔离服务、脚本化 Pi 和完整应用入口复测。先失败一次、连续成功六次，再重启两次。每次重启后，列表不再提示已恢复的失败，详情仍可查看该次失败，服务端没有收到例行任务写请求，失败记录未写入已读时间，切换日历保留同一侧栏。见[重启记录](evidence/automation-calendar-20261219/restarts.json)和[历史详情](evidence/automation-calendar-20261219/history.png)。项目 agent-browser 启动命令超时，本次使用 Playwright 直接驱动 Chrome 完成该场景。

## 统一升级管理器

2026-12-19 · REL012 和 REL018 共用开发版的本机升级管理器。按各自的 V1 记录固定初始范围，保留原文件位置、任务指纹和记忆撤销快照。任务在调度前核验，记忆在空闲时整理。记录损坏或版本未知时保留原件，不重新圈定范围。核实授权时发生异常的任务仍需确认，未处理项可在重启后重试。正常缺少凭据的任务沿用待办流程。

Windows、Node 24.16.0，临时目录和隔离服务。沙箱内回环连接报 EACCES，改在本机使用 pnpm exec vitest run 验证 local-upgrades、routine-upgrade、memory-upgrade、routine-upgrade.e2e、routes/bot-memory 和发布选测，6 个文件 138 项通过。补充任务忙碌、历史读取失败、重启恢复及撤销授权后不再自动恢复的回归后，三个升级单测文件共 15 项通过。未修改真实用户数据。开发交接结果以独立回执为准，完整 Windows、安装升级与发布待验。

## 本机旧任务静默升级

开发交接未通过。类型、文案、文件保护构建和调度检查通过。handoff1 的附加测试因 Windows 文件符号链接权限不足在 cloud-lending.test.ts 报 EPERM。handoff2 的调度文件行数问题已通过抽出回执类型修复。handoff3 的 88 个关联测试文件中 87 个通过，Composer.simple.test.ts 图片发送用例失败，单跑该文件 29 项通过。后续待办等 29 个文件单独补跑 1110 项通过、2 项跳过。发布工具测试的 pnpm 环境问题以 pnpm test:release-flow 复验 50 项通过。共享预检文件在此期间另有修改。完整候选仍需在具备文件符号链接权限的环境重新交接，独立补跑不代替通过回执。

2026-12-19 · Windows 本机开发环境，用临时数据的可重启服务及脚本模型运行 routine-upgrade、routine-authorization 与 routine-state 相关测试。验证创建确认恢复、无凭据暂缓、手动确认后重启、跳过新任务、保留系统进度。模拟时钟连续调度两次无失败，授权后只派发一次。未连接真实 GitHub，未更改日常使用数据。

无头 Chrome 用临时服务加载待办组件，在 320 和 560 像素宽度核对旧 JSON 导入、授权、完成回执、重载及关闭，无横向溢出。屏幕证据留在本地 .aibot-scratch/verify-evidence/rel012-upgrade/。尚未安装或发布。

## 单次执行的工具审批

2026-12-19 使用隔离数据渲染 ChatView，检查中文浅色、中文深色窄窗和英文窄窗。每种布局覆盖六个状态。先收起三条已处理记录，再逐次允许两条不同的请求，核对每次只响应对应请求，卡片及执行记录入口各一个。完成后重新展开可见五条操作。使用模拟响应，未调用真实工具或更改权限，未安装或发布。

[待授权](evidence/routine-approval-20261219/chat-open.png) · [收起历史](evidence/routine-approval-20261219/chat-folded.png) · [运行中](evidence/routine-approval-20261219/chat-running.png) · [完成](evidence/routine-approval-20261219/chat-completed.png) · [失败](evidence/routine-approval-20261219/chat-failed.png) · [深色窄窗](evidence/routine-approval-20261219/narrow-open.png) · [检查数据](evidence/routine-approval-20261219/result.json)

2026-12-19 · [v0.2.4-rc.9](../rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) 减少定时任务失败后的重复通知，支持核对审批超时及确认重新运行。

## 失败提醒与重跑

2026-12-18 开发工作区使用隔离服务和模拟模型。先复现首次失败后大总管后台出现额外用户轮次，再核对修复后的消息和通知。证据在 `.aibot-scratch/verify-evidence/routine-failure-1218/`。

- 最终定向合并回归 16 个文件共 434 项通过，类型检查与中英文语言包校验通过。`server/incidents.e2e.test.ts` 核对首次失败、重复提醒、三次同类故障、故障变化、跨 Bot 汇总、静默任务、旧版本和重复重跑。
- `server/routine-unattended-approval.e2e.test.ts` 使用隔离审批时钟，核对原始失败记录、执行 Bot 通知与聊天正文。首轮服务回归 242 项通过。
- `server/routine-failure-report.test.ts` 和 `src/components/routines/RoutineFailureActions.dom.test.ts` 覆盖超时分钟数、中文说明、确认与取消、失效操作。首轮组件和逻辑回归 190 项通过。
- 隔离浏览器用真实回执组件和模拟数据，在 760 px 浅色和 360 px 深色核对默认、核对指令、重跑确认三种状态，六张截图及宽度记录已保存。未使用真实 GitHub 账号，未改现有任务或授权。完整发布验收待做。

2026-12-18 · [v0.2.4-rc.8](../rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) 任务卡显示首次进度的保存方式、授权依据与运行步骤。已有任务及其自建文件未自动迁移。

## 对话创建任务的进度

2026-12-17 · Windows 本地隔离服务、合成任务和模拟模型。先复现辅助文件被接受、初始进度不受支持两个问题。验证单项和批量创建、修改拒绝、手动批准与代审初始化、重启后进度隔离、进度工具跨轮去重及回滚。既有任务、应用签到及用户要求的文件输出仍使用原有执行和审批流程。

Chrome 加载真实卡片组件与模拟的待确认和已保存数据，检查[窄窗](evidence/managed-progress-20261217/cards-320.png)和[宽窗](evidence/managed-progress-20261217/cards-600.png)。两种状态下，说明均在详情外可见。未接入真实账号，未改写既有任务、角色和文件。安装与完整 Windows 验收待执行。

## 本机任务的授权来源

2026-12-17 · Windows 临时服务与模拟模型。新增测试先复现历史任务没有确认接口，随后确认旧版本提交遭拒、确认不改任务、服务重启后仍有效，以及聊天创建任务、批量确认和独立审核创建的登记。5 个端到端测试文件共 6 项通过。7 个界面、服务及选测测试文件共 205 项通过。

隔离 Chrome 打开真实任务详情，在 310 像素宽度下[确认旧任务](evidence/owner-authorization-20261217/confirm.png)，刷新后显示[任务指令已确认](evidence/owner-authorization-20261217/confirmed.png)。使用合成任务，无真实账号和仓库访问。没有修改已安装的任务或迁移其进度。未安装或发布。

## 定时任务回执与回复

| 原行为 | 本次预期 | 保留的场景 | 验证 |
| --- | --- | --- | --- |
| 结果正文嵌入任务卡 | 运行状态一行显示，原消息用聊天气泡展示 | 定时、手动、启动三种来源，部分完成、失败和待处理状态 | ChatView.automation 定向测试通过 |
| 展开即显示只读对话 | 先按步骤显示，可逐次检查参数及结果，再进完整记录 | 历史分页、未读状态、提问和审批原入口 | ChatView.automation、InboxThreadReading、QuestionCard、ToolApprovalCard 定向测试通过 |
| 运行中的卡片在底部打开历史 | 在标题行展开时间线，收到回复后撤下进度卡 | 不新增侧栏会话，草稿留在原聊天 | 隔离运行通过 |

新增组件由聊天页打包，沿用现有消息接口，无新增安装资源。预检已将时间线纳入聊天、侧栏及历史读取回归。

2026-12-17 · 开发版在隔离 Pi 测试服务中手动触发定时任务。验证运行进度、展开记录、[单条结果及原草稿](evidence/routine-receipt-20261217/result.png)、完整历史和窄窗，未切换任务。使用脚本回复，未连接真实打卡账号。

真实 ChatView 配模拟 Qoder 记录验证[收起](evidence/routine-receipt-20261217/desktop-closed.png)、[时间线](evidence/routine-receipt-20261217/desktop-open.png)、[逐次参数与结果](evidence/routine-receipt-20261217/desktop-attempts.png)和[窄窗](evidence/routine-receipt-20261217/phone-open.png)。8 个测试文件、155 项通过，覆盖任务来源、短回执、授权与提问、运行记录、未读分割线及回归选择。未安装或发版。

2026-12-17 · [v0.2.4-rc.7](../rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) 定时任务的批量变更、审批、主聊天交互和进度管理已随版本交付。

## 主聊天任务交互卡

2026-12-16 本地验收使用隔离数据，未操作用户的真实账号或任务。

- 隔离服务、脚本化 Pi 与 Chrome 完成一次「每日打卡」。选择工作账号、展开和收起记录、调整至 380 像素宽、提交答案。等待期间问题只出现一次。提交后显示已回答，任务继续运行并生成一份结果。展开只读历史后仍留在主聊天，输入框草稿保留。示例积分来自测试脚本。
- [待回答](evidence/routine-interaction-20261216/pending.png) · [窄窗问题](evidence/routine-interaction-20261216/narrow-question.png) · [已回答](evidence/routine-interaction-20261216/settled.png) · [执行结果](evidence/routine-interaction-20261216/ask-result.png) · [展开记录](evidence/routine-interaction-20261216/ask-history.png)
- 使用模拟审批数据渲染实际组件。在 740 和 370 像素视口下检查权限说明和底部按钮，无横向溢出。点击拒绝向模拟处理器发送原请求的拒绝决定。此项仅验证组件交互，未授予真实电脑权限。
- [深色授权](evidence/routine-interaction-20261216/approval-740.png) · [浅色窄窗授权](evidence/routine-interaction-20261216/approval-370.png)
- 主聊天、运行卡、问答、工具审批、收件箱只读记录和预检选择等 9 个文件共 137 项通过。构建、文案校验、相关文件静态检查通过。待候选版本 Windows 全量验证和安装验收，未发布。

## 聊天中的定时任务审批

2026-12-16 使用隔离服务、模拟模型和独立浏览器配置。以下验证有重叠。

- 本地 19 个测试文件 665 项通过，覆盖审批策略、提示词、工具协议、任务差异和审批入口。补充查询误判场景后重跑 3 个文件 154 项通过。类型检查通过。
- Pi 实际调用工具，模拟模型分别允许和拒绝改名。拒绝后任务未变，用户取消后工具拿到取消结果。自动运行尝试改名被拒，未再次调用审核模型。
- 独立会话覆盖例行任务批次、WorkBuddy 升级和新授权、Qoder CN 与 TRAE CN 签到、转发请求、定时运行和进度写回。未使用真实供应商账号。
- [浏览器实拍](evidence/routine-change-20261216/review.png)使用示例数据渲染正式组件，核对名称、时间变化及确认和取消按钮。
- 最后单独复跑定时任务审批、自动运行、进度、签到授权和卡片等 15 个文件，284 项通过。未使用本机真实任务。
- 共享工作区的开发交接未通过。首轮构建和前四项检查通过，第五项测试期间工具目录发生变化。复测工具目录快照、大小和 Pi CLI 超时通过。共用测试复跑 299 项中 296 项通过，剩余为相对路径错误提示、记忆工具说明断言和 openai-chat.ts 行数限制，均位于并行变更范围。保留失败交接记录，待共享改动稳定后重新交接。
- 待内网真实模型、账号、完整 Windows 候选及安装验收。未发布。

## 任务进度与去重记录

2026-12-16 本地开发验证，使用隔离工作区和模拟模型。各组有重叠，数量不累加。

| 范围 | 实际结果 |
| --- | --- |
| 调度、工具接入、提示与环境 | 8 个文件 334 项通过 |
| 日历组件、导入重置交互、工具及文案契约 | 15 个文件 257 项通过 |
| 补充回归（任务状态、调度、团队备份与预检） | 5 个文件 293 项通过，含改派再改回、删除后重载、磁盘异常、过期提交和失败不推进 |
| 工具目录和按需调用 | 更新任务创建提示对应的目录快照后，关闭更新模式重跑，2 个文件 98 项通过 |
| 可视与静态检查 | Chrome 隔离预览[任务详情](evidence/routine-state-20261216/state.png)，使用模拟接口。类型、范围 lint 和语言包检查通过 |

隔离服务测试 `server/routine-state.e2e.test.ts` 启动临时服务与本地模型替身，按时触发 Pi 代我批准任务，真实调用读取、追加与更新工具。第二轮改用请求批准并手动触发同一任务，读到上轮游标，重复事件只保留一条。另验证普通列表不带进度，旧版本无法重置，重置后可导入。

没有连接内网或改动已安装应用。发布前需在目标电脑核对旧文件键与实际业务标识，再验证跨两轮不重复、失败重试和登录过期时的处理。完整 Windows 矩阵、安装及外部投递可靠性不在本地验证结论内。

## 定时任务的侧栏与主聊天

2026-12-16 在 dev 使用临时数据、隔离服务、Pi 测试模型与无头 Chrome。通过运行一次入口触发定时任务，模拟签到回报，未连接真实签到账号。未安装或发布。

1. 新增用例在旧实现上出现四项预期失败。修改后[相关测试](evidence/routine-main-chat-20261216/suite2.log)共 13 个文件、289 项通过，覆盖折叠、展开、搜索、图标、并行任务、待处理优先、指定回报位置、静默、已结束状态、记录读取与收件箱。类型检查、改动源码 Oxlint 和生产构建通过。
2. [运行中](evidence/routine-main-chat-20261216/running.png)状态在 Bot 名下，主聊天显示进度卡。展开执行记录后结束本次运行，卡片变为单条回报，侧栏恢复消息预览。
3. [展开记录](evidence/routine-main-chat-20261216/history.png)只读展示任务说明和实际回复，未请求切换会话，保留输入草稿。[380 像素窄窗](evidence/routine-main-chat-20261216/narrow.png)卡片无横向溢出。[隔离运行记录](evidence/routine-main-chat-20261216/ui3.log)
4. [中途提问](evidence/routine-main-chat-20261216/ask-waiting.png)仅显示一个问题，侧栏优先提示等待用户。选择工作账号后原任务继续并回报，收件箱保留结果，未遗留待答事项。首次浏览器验证超时，在新隔离环境延长等待后[完整通过](evidence/routine-main-chat-20261216/ask2.log)。

## 2026-12-16 通用例行任务变更卡

- 本机隔离服务与脚本化 Pi 回合通过。普通简报与模拟 Qoder 签到一起提交，等待期间只有一张申请，任务数为零。确认后两项保存，取消后零项，均仅有一次聊天正文回复。另验单条 WorkBuddy 授权后才继续，已授权的直接调整、只读提醒及个人 CSV 规则保留。
- 服务层覆盖重复确认、撤销一项、账号变化整组拒绝、单项写入失败后不重放成功项。中英文资源、前端与服务器类型检查通过。
- 隔离 Vite + Chrome 组件截图使用演示账号与模拟状态，点击确认切换预览并核对无横向溢出。中文 [640 待确认](evidence/routine-review-20261216/zh640pending.png)、[640 已保存](evidence/routine-review-20261216/zh640done.png)、[390 待确认](evidence/routine-review-20261216/zh390pending.png)、[390 已保存](evidence/routine-review-20261216/zh390done.png)。英文 [640 待确认](evidence/routine-review-20261216/en640pending.png)、[640 已保存](evidence/routine-review-20261216/en640done.png)、[390 待确认](evidence/routine-review-20261216/en390pending.png)、[390 已保存](evidence/routine-review-20261216/en390done.png)。
- 未操作个人数据或真实连接器。批量依赖模型一次提出，无法合并已经独立保存的调用。失败项进入任务列表核对，未做自动重试或逐行进度推送。完整 Windows、安装升级、真实模型选择批量调用和发布另验。

[需求与任务](proposal.md) · [调度与工具协议](spec.md) · [验证清单与源码哈希](evidence/20261201/verification.json)

## 结论与边界

2026-12-01，本地实现与专项隔离验收完成；没有提交、推送、安装或发布。14 个测试文件按每文件最新一次结果合并：560 项中 558 通过，2 项改动前就失败的界面断言保留。不是全仓回归全绿声明。

服务验证分别使用本任务创建的临时服务 `127.0.0.1:21704` 和 `127.0.0.1:21738`。普通执行使用真实 Pi SDK 与本地脚本模型，不使用假 CLI 代替 Pi。未操作用户真实应用、聊天、邮箱或外部账号。两个临时数据目录均已清理；最终 UI 启动器 stdin 已关闭，核实专用父子进程与 Temp 目录后结束并清理，记录见 [teardown](evidence/20261201/final-fixture-teardown.json)。

## 源码与自动化检查

| 检查 | 实际结果与证据 |
| --- | --- |
| 类型 | `node node_modules/typescript/bin/tsc -b --pretty false` 退出 0，[日志](evidence/20261201/types-final.txt) |
| 严格 lint | 本次涉及的产品与测试文件使用 `oxlint --deny-warnings`，退出 0，[日志](evidence/20261201/lint-complete.txt) |
| 翻译 | `node scripts/generate-locale.mjs --check` 退出 0，[日志](evidence/20261201/locales-final.txt)；五分钟限制英文／中文均测试 |
| 构建 | Vite 构建到 `.aibot-scratch/build/ui/routine-alignment-20261201`，退出 0；既有第三方纯注释及包体积警告保留，[日志](evidence/20261201/build-final.txt) |
| 定向测试 | [合并清单](evidence/20261201/test-summary.json)：窗口、用户时区、五分钟间隔、持久化、恢复、静默、撤销、工具参数与全局入口 |

空白检查发现 `server/index.ts:2541` 原有行尾空格，与本任务开始前快照完全相同，未改动该无关长行；其他文件的检查通过，server/index 的本次新增差异没有空白错误。[基线核对](evidence/20261201/existing-whitespace.json)。

原始报告分别为 [首次定向组](evidence/20261201/tests-final.json)、[工具／撤销／翻译最终组](evidence/20261201/last-tests.json)、[协议组](evidence/20261201/protocol-tests-final.json)、[调度器最终组](evidence/20261201/scheduler-final.json) 和 [全局自动化最终组](evidence/20261201/automations-final.json)。有重复文件时以最后一次结果覆盖，不把重复执行相加。

保留的两个失败均在 `RoutineCalendarPage.simple.test.ts`：

- `shows a routine with no thread of its own reporting into the bot's main thread`：旧断言在“更多选项”未展开时直接读取隐藏的结果选择框。
- `leaves the Advanced editor as it was`：旧断言期待已失效的 Advanced 布局和旧控件。

[改动前界面基线](evidence/20261201/ui-baseline.json) 为 32 项、29 通过、3 失败，包含上述两项；第三项旧启动配置断言已按本次退役契约更新。全局自动化原有 [31 项基线](evidence/20261201/automations-baseline.json) 全通过；追加后 32 项全通过，覆盖定时任务不显示立即运行、失败处理改为编辑，Webhook 测试按钮保留。

## 隔离服务与真实工具链

[HTTP／调度结果](evidence/20261201/server-verification.json)：

- 新重复任务默认提前／延后各 15 分钟；一次性默认准时；保存 Asia/Shanghai。
- 旧任务只改名称后，360 分钟超时、排队、连续与启动配置仍在。
- 小于五分钟的 Cron、负数窗口、无效时区均返回 HTTP 400。
- 实际到点执行的 silent 任务完成，输出留在运行记录，主聊天没有 SILENT_DONE；普通任务的 REPORT_DONE 正常进入主聊天。
- 静默成功／失败均不发对应通知由自动化报告单元测试验证；本次服务夹具未单独捕获操作系统推送或 SSE 通知传输。

[Pi 工具证据](evidence/20261201/pi-tool-verification.json) 保留真实 SDK 的 thread、instance、tool-call 绑定及事件：创建含 0／7 分钟窗口的静默任务成功；查询、切换到准时／聊天、恢复弹性／静默、暂停、最终查询五步全部成功。首次脚本查询漏了工具要求的 `action=list`，补齐验证脚本后通过，未为该脚本错误修改产品。

## 桌面与窄窗

[浏览器记录](evidence/20261201/browser-verification.json) 与 [最终全局记录](evidence/20261201/global-automation.json)：

- 桌面实际视口 1910 × 1075；保存提前 0、延后 7、silent 后刷新，三项仍保持。
- 负数窗口显示错误并禁用保存；每分钟 Cron 显示中文“两次计划运行至少间隔 5 分钟。”并禁用保存，[最终校验](evidence/20261201/cron-validation-final.json)。
- 每月／每年独立选项不再出现，仍可通过自定义 Cron 表达；没有执行 Bot 选择器、预挂附件及额外执行控制。
- 从“你 → 自动化 → 每日汇总”打开全局详情，仅有恢复、编辑、删除，没有立即运行。重复失败的操作入口打开编辑而不调用运行 API；Webhook 的测试流程保持原样。
- 实际窄窗 430 × 800，无横向溢出；取消／保存底部约 761px，均在视口内。编辑器 Escape 关闭草稿并保留 Bot 资料；全局编辑取消后回到原详情。最终控制台无 error。

浏览器 viewport 请求尺寸与当前显示缩放不同，记录以 DOM 的 `innerWidth`／`innerHeight` 为准，未把请求值当成实际尺寸。

![最终窄窗编辑](evidence/20261201/global-edit-narrow.jpg)

[窄窗测量](evidence/20261201/global-edit-narrow.json) · [全局详情截图](evidence/20261201/global-automation.jpg) · [Bot 任务编辑截图](evidence/20261201/desktop.jpg)

## Grok 对照补充

2026-12-01 核对官方 [Skills and routines](https://docs.grok.com/grok-bot/skills-routines-and-automations) 与 [Troubleshooting](https://docs.grok.com/grok-bot/troubleshooting)：公开说明包含运行频率限制、无人值守审批约 30 分钟后过期，也列出了界面 Test 操作。因此“Bot 工具没有立即运行能力”不能推导成“Grok 界面没有测试按钮”。本次按用户已明确确认的精简方案移除定时任务入口，不宣称界面完全一致；也没有证据确认 Grok 的去重账本和整轮超时守卫与我们相同。

原生应用事件和自动邮箱巡查保持退役。通用 Webhook 多事件名与密钥校验维持原机制，未新增跨应用组合监听或供应商签名校验；Slack／Teams 投递、真实账号、安装包与全天运行均未验收。
