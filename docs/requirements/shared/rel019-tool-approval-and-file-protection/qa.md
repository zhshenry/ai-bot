# REL019 验收

2026-12-19 · [v0.2.4-rc.9](../rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) 浏览器填写缺陷单时检查关键字段、重复提交和单号，Windows 无头浏览器减少终端弹窗。真实企业环境待验。

## 浏览器缺陷单检查

2026-12-18 · 开发实现，未发布。依据用户提供的缺陷管家事故报告，未接触内网系统。

- `snapshot.inspect` 在单一 CSS 范围读取可见行数、明确标记的总数、每页容量和指定筛选字段。最多返回 20 行。按编号查询只允许精确命中一行。分页总数未知、结果不全、已读取的状态或人员筛选未清除时不能据此建单。
- `field` 要求目标控件唯一并与标签对应。识别为 CloudReq 或 newbug 的页面限制脚本、按键和刷新。用 `click.checkpoint` 确认提交内容并在操作前读回标题、描述、附件、提出人、责任人和严重程度。既有记录需要编号。无法识别的控件交回用户，不猜测厂商 DOM。
- 同浏览器会话及站点的查重结果保留 10 分钟。已尝试的操作和待核对记录用摘要在进程内防重 24 小时。创建后要求按单号核对同一行的标题、责任人及实际状态。命中仅代表列表可见。点击、超时、同标题均不能证明写入归属。程序重启、其他客户端写入、未展示的筛选和页面在核验后变化仍有风险。
- 隔离回归覆盖新旧单混排、容量 20 实际 3 行、错填提出人、控件只读、重复点击、未知结果、筛选缩小范围、逐次确认及检查后流转。无头 Chrome 验证了模拟表单的字段读取、错人拦截、单次保存与重复拦截。本机记录在 `.aibot-scratch/verify-evidence/browser-flow-1218/`。
- 内网须先用脱敏页面确认人员选择、附件清单及上传完成、编辑器和单号标识。测试项目中应核对建单前后的独立编号、流转锁定和原错误单保留。不得用生产单据验证。未验证权限次数、耗时降幅或跨重启防重。

## Windows 内置浏览器静默启动

2026-12-18 在 Windows x64 使用独立临时主目录、随机会话和回环网页验证。agent-browser 0.45.0 和 Chrome Headless Shell 153.0.8010.47 的散列与 rc.8 固定值一致。仅构建浏览器资源，未安装或发布。

| 场景 | 原行为 | 本地结果 |
| --- | --- | --- |
| 两次冷启动和一次重开 | 三次均出现标题含 chrome-headless-shell 的 Windows Terminal | 在含中文和空格的资源目录运行 `scripts/smoke-browser-bundle.mjs`，三次打开后的窗口检查均通过，额外轮询 600 次未观察到新终端 |
| 图形与日志 | 原参数及 `--disable-gpu` 均在资源目录产生 Vulkan 扩展缺失、EGL 和 GPU 退出日志，测试网页取不到 WebGL 上下文 | `--use-angle=default` 在本机选择 Intel Direct3D 11，WebGL 可用。最终测试后 305 项资源清单校验通过，无新增日志。其他显卡和无硬件加速环境待验 |
| 页面操作与隔离 | 弹窗时功能检查仍可通过 | 读取、输入、点击、截图、会话间存储隔离和关闭清理通过 |
| 启动器和进程归属 | 直接启动，缺少中间进程识别 | 资源校验覆盖 x64 GUI 子系统。用独立进程验证中文、空格、引号、反斜杠和空参数、标准输出和错误、退出码 23。进程测试覆盖保留活跃会话、父进程退出和 PID 复用 |

自动窗口检查按窗口类和浏览器标题与启动前的句柄比较，不能覆盖自定义终端标题或两次采样间的瞬时窗口。实际安装、内网页面和历史工具失败原因未验证。

2026-12-18 · [v0.2.4-rc.8](../rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) Pi Bot 审核远程工具时检查外发及仓库保护规则，自动审批记录可合并查看。

## 聊天里的自动审批摘要

2026-12-17，开发环境隔离验证。自动审核通知保留原因和工具名，不附加调用参数。模拟模型和 MCP 的真实 Pi 服务流程验证自动放行、转人工允许／拒绝、无效审核、历史授权、定时任务和远程工具。转人工允许时，通知和原卡的请求标识、工具名与原因一致。

审批聚合、DOM、工具步骤、应用回执和预检选择等 7 个文件 169 项测试通过，Pi 驱动 128 项及独立流程测试 1 项通过。类型检查和改动文件静态检查通过。未连接真实 CodeAI、未安装或发布。

隔离 Chrome 使用真实 ChatView 和合成消息，在 940 和 360 像素宽度下实测摘要均高 36 像素。Enter 和空格可展开四条记录，Escape 收起并归还焦点。待确认原因只出现一次，允许按钮可见。界面截图见[默认收起](evidence/approval-summary-20261217/940-closed.png)、[窄窗展开](evidence/approval-summary-20261217/360-open.png)和[待本人操作](evidence/approval-summary-20261217/pending.png)。

## 远程 MCP 工具的代我批准

2026-12-17，在 Windows 本地运行 Vitest，使用隔离验证服务、模拟模型和回环 HTTP MCP 服务，未向真实 GitHub 发送请求。

- chat-mcp-tools 的 300 工具用例先复现缺失，再确认按需读取定义与查询不存在的工具均不执行远端操作。工具目录、代理、Pi、权限与服务端文案等 9 个测试文件通过 404 项，跳过 3 项。
- pi-tool-review.e2e 通过真实 Pi 驱动复现目录调用。模拟审核器看到了 search_repositories、list_releases 的目标说明、查询参数和必填字段，各执行一次。每次询问下的创建 Issue、自动执行下的删除仓库和未解析目标均先等待人，拒绝后执行零次。允许外发并通过独立审核时，模拟评论执行一次。
- 审核、中文失败原因、发布选测与语言包等 20 个文件通过 142 项，另有 3 项待办。各组范围重叠，数量不累加。类型、共享检查及交接以对应运行记录为准。
- 首次交接的 CI 选测未通过。中文审核测试使用了服务端语言包，补齐语言选测清单和对应契约后，scripts/ci-scope.test.ts 的 113 项复测通过。pnpm typecheck、范围内 oxlint 和服务端构建通过。
- 第二次交接 8 项检查全部通过，但共享需求总表在运行期间变更，回执失效。第三次运行期间共享语言包、审批卡和选测脚本仍在更新，审批卡渲染及房间重启连接检查失败。隔离复跑审批卡、房间重启及 Pi 审核 5 个文件 85 项通过，审核、语言包与 CI 选测 21 个文件 255 项通过，另有 3 项待办。未取得同一文件版本的通过回执，须待并行修改稳定后重新交接。
- 本地专项不代表真实模型、第三方账号、Windows 完整候选或安装验收。尚未发布。

2026-12-17 · [v0.2.4-rc.7](../rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) 定时查询、内网登录与浏览器接管调整已随版本交付。实际企业登录受内网和账号条件限制。

2026-12-16 RC5 发行补记：历史授权核对、模型否决转人工、外发规则与审批栏增量已发布；原权限、准确目标和逐次确认边界保留。 [v0.2.4-rc.5 发行与认证](../rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果)。以下带日期开发状态及原始失败保持历史原样。

## 新建 Bot 默认请求批准（2026-12-15）

新 Bot 未显式选择权限时保存为 ask，创建草稿显示同一权限；普通创建、首次初始化及团队创建使用相同默认值。既有 Bot、旧记录缺少权限字段的兼容回退及显式保存的默认权限不变。

定向验证：`pnpm exec vitest run server/store.test.ts server/approval-mode.test.ts server/new-bot-defaults.test.ts src/lib/bot-creation-draft.test.ts src/lib/new-bot.test.ts server/new-bot-defaults.e2e.test.ts`，6 文件、224 项通过、1 项跳过。新增回归先在旧实现复现 4 项失败，再验证修改后通过。真实 HTTP 用例通过 `launchVerificationServer` 创建独立临时数据和服务，覆盖无默认值创建、显式 full 默认值、跳过保存模板及已有 Bot 权限保持。

范围 Lint 使用 `pnpm exec oxlint --deny-warnings` 检查本次 9 份源码及测试文件，通过。开发交接按 schema 3 明确安排冻结候选的 Windows 完整八片：本次执行必跑守卫、受影响的关键契约、新增／修改测试及 Node 检查，将未修改的自动发现消费者交给准确候选的完整矩阵；消费回执时仍须重新认证该候选的完整 Windows run／attempt。实际状态、检查命令、文件哈希和日志见[代码与需求正文交接](../../../../.aibot-scratch/verify-evidence/rel019-new-bot-ask-20261215-checked/receipt.json)；共享总表因其他任务持续写入而[单独交接](../../../../.aibot-scratch/verify-evidence/rel019-new-bot-ask-20261215-register/receipt.json)，就绪须同时核对两份回执和最终指纹。

[第二次交接](../../../../.aibot-scratch/verify-evidence/rel019-new-bot-ask-20261215-final/receipt.json)的关键回归为 1,221 项通过、1 项平台跳过、2 项失败：数据导出和模拟推送夹具仍依赖旧的 Full 默认值，在新的 Ask 下正确等待审批。已将这两处夹具的所需权限显式设为 full，单独复测 2 项通过、14 项因筛选未运行；保持产品新建默认 Ask。

[首次交接](../../../../.aibot-scratch/verify-evidence/rel019-new-bot-ask-20261215-first/receipt.json)中的 CI 契约、源码守卫及 file-guard 准备通过；共享需求总表在运行期间被其他任务修改，文件指纹失效后主动终止其关联测试，原日志保留，不作为就绪凭证。完整 Windows 候选、构建安装和发布不在本次验证范围内。原发行结果及下方历史验收保持原记录。

2026-12-07 发行复核：本轮改动已随 [v0.2.3-rc.3](../rel002-release-and-issue-workflow/release-v0.2.3-rc.3-20261206.md#最终发行结果) 在 main 发布。准确候选完整 Windows 门禁、草稿与公开原件下载、真实 NSIS，以及 RC2／v0.2.2 内置 updater 自动重启与原便利贴 ID 保留通过。 本发布聊天追加发行授权；随包 file-guard 的写入、旧内容删除拒绝和有效删除实际通过。原生 CLI 按用户决定沿用原系统与项目，文件工具保护不代表所有原生 CLI 或外部 MCP 写入均进入 Pi 备份。

2026-12-06：审批、文件保护及界面专项验证通过。用户后续明确不需要新增 Windows 进程隔离，已恢复 CLI 原系统、原项目与原生历史执行，移除 AppContainer 及项目／配置副本；历史隔离失败保留记录，不再是交付阻塞，也不再要求用户复测。完整 Windows 候选门禁和安装验收尚未进行。所有变更验证使用独立临时目录、回环模型、MCP 夹具和服务，不对用户正在运行的应用或资料执行变更。

## 恢复 CLI 原系统执行

按用户本轮调整，移除 prepareProtectedNativeTask、子进程包裹、配置与项目副本、native-runs 暂存、AppContainer 和 Job Object；撤去原生委派测试中的副本模拟服务。CLI 保持原 cwd、原生配置、会话 ID、模型、审批模式及 Stop 路径。原生 CLI 的命令修改由其自身权限管理，不经过 Pi 的文件备份工具。

文件句柄校验独立为 native/file-guard/Program.cs、server/protected-file-action.ts 和 pnpm build:file-guard，保留身份／内容冲突拒绝、备份和恢复。此程序直接在原系统调用文件 API，没有启动进程或创建隔离环境的能力。打包与 CI 只构建该文件保护程序。

原目录／原生历史、进程、文件保护与打包集合：7 文件、58 通过、2 条主机条件跳过。六种原生引擎的真实服务夹具均在原项目继续原会话，服务重启后再次续聊，检查原历史文件实际出现两次任务；这些使用假 CLI 和临时配置，不代表真实厂商账号验收。[结果 JSON](evidence/20261206/original-system-tests.json)。

撤除隔离后的审批、原目录传递、CI 和文档契约：5 文件、224 通过；pnpm typecheck、pnpm lint、服务生产构建及打包服务冒烟通过。首次类型检查发现副本模拟移除后遗留的未使用 vi 导入，已移除并重跑通过。[契约结果 JSON](evidence/20261206/direct-cli-contracts.json)。两组用例有交叉，不累计为全量数字。

原有 Electron 主窗口和网页视图仍配置 sandbox、contextIsolation 及独立网页会话分区；Bot 数据与引擎配置目录分离保留。Linux bubblewrap 路线在 Windows 的 detectBox 中返回 not-linux，没有作为 Windows 系统隔离启用。本次新增的 AppContainer 已从运行代码和编译内容删除；原生 CLI 自身的权限／沙箱配置保持原样。

## 基线

项目根目录 dev 跟踪 origin/dev，HEAD 为 75477ccbeb27eee66e2737a76f79704ab50b2a31。存在其他工作留下的未提交改动，包含 Pi、原生会话和审批卡片，已保留。普通工具沙箱启动返回 CreateProcessSecurityEnvironment 0x800705AA，使用获准的限制外命令运行隔离测试；该工具错误不等于产品隔离通过。

## 已通过的专项验证

| 集合 | 实测结果 | 范围与限制 |
| --- | --- | --- |
| 主影响集合 12 文件 | 125 通过、1 条主机条件跳过 | Pi SDK、程序策略、无工具独立审核、拒绝、异常转人工、Stop；真实文件桥、恢复、私有目录及菜单和卡片 DOM。后续补充见下一行，不将重复用例累计 |
| 硬链接与确认清单补充 3 文件 | 20 通过 | FileRevisions、HostFileRecovery、ToolApprovalCard；硬链接拒绝、备份落盘、恢复原路径核对、文件列表直接可见 |
| 真实服务与审计 2 文件 | 4 通过 | 独立回环 HTTP 模型＋真实 Pi SDK＋真实 MCP 进程；允许后执行、拒绝不执行、非法审核响应出人工卡片；三种审核决定落入审计日志 |
| 进程／原生委派／打包／CI 等 15 文件 | 167 通过、3 条条件跳过 | 进程兼容、强制确认优先级、原生协议、配置复制、打包清单和 CI。原生委派协议测试显式模拟副本服务，不证明 AppContainer 能启动 |
| 菜单和设置 Esc 4 文件 | 19 通过 | 菜单放到 body 浮层，矮窗口可滚动，点击可选择，Esc 返回原按钮并保留设置 |
| 最终覆盖保护 5 文件 | 109 通过 | 三档对整份覆盖已有文件均要求单次确认，普通内容和 Base64 都不能绕过；保留审核与旧全局审批兼容 |
| 工程检查 | 通过 | pnpm typecheck、pnpm lint、pnpm i18n:check、Vite UI 构建、pnpm build:server、C# 运行器构建；构建保留 CSS highlight／分块体积提示 |
| 生产服务冒烟 | 通过 | 无 node_modules 可达时启动打包服务、13 个代理路径、MCP stdio、CLI doctor／bots、加密导出和本机信任门禁；不是 NSIS 安装验收 |

删除覆盖真实调用了 Windows 文件句柄运行器，验证备份失败不修改、越界与联接拒绝、同内容不同文件身份拒绝、独立写入者竞争时仅一个成功、恢复冲突保留用户新编辑及另存恢复。此句柄运行器与 AppContainer 进程创建是两条独立路径，前者通过不能替代后者。

证据：[主要测试 JSON](evidence/20261206/targeted-tests.json)、[最终覆盖保护 JSON](evidence/20261206/mandatory-tests.json)、[审核审计测试 JSON](evidence/20261206/audit-tests.json)、[真实服务回执](evidence/20261206/tool-review.json)。测试集合有交叉，不合计为一次全量结果。

## 界面验证

复用项目 control-ai-bot ui 的隔离服务和浏览器，URL 为 http://127.0.0.1:5173/__threads.html，标题为 Isolated AI Bot Chat。Browser plugin not available，使用仓库已有 agent-browser 夹具；未使用用户日常浏览器。已有运行器提示本地 agent-browser 0.45.0 与固定版 0.37.0 不同，本次实际操作结果单独保留。

| 检查 | 结果 |
| --- | --- |
| 页面身份、非空及错误浮层 | 页面与标题正确，实际 Bot 设置和输入控件存在，无 Vite 错误浮层 |
| 控制台 | 菜单验证时无 error／warn，仅 Vite 与 React 开发提示 |
| 视口 | 英语 1254×564、1254×900，中文 390×780，菜单均在视口内且左右与所属触发区一致；矮窗口使用内部滚动 |
| 实际交互 | Bot 设置→行动之前→代我批准，服务端 Bot 与现有工作保存为 auto；Esc 仅关闭菜单、焦点回到按钮 |
| 文件确认 | 复用真实 ToolApprovalCard 的隔离组件预览，两个虚构文件路径在按钮前直接展示；不需要展开执行详情，不产生文件操作 |

截图：[英语菜单](evidence/20261206/approval-en.png)、[中文菜单](evidence/20261206/approval-zh.png)、[文件确认组件](evidence/20261206/file-deletion-component.png)、[测量及控制台](evidence/20261206/ui-result.json)。文件确认组件预览由既有预览环境固定使用英语，中文菜单及语言目录校验另行通过。

## Windows 隔离尝试历史（已撤除）

pnpm build:file-sandbox 成功。pnpm verify:file-sandbox 在 restricted process creation 阶段返回 Win32 1450：系统资源不足，无法完成请求的服务。进程尚未启动，无普通权限回退，生成的假原件和假外部文件内容保持不变；测试的临时 ACL 已撤销。

此前分别去掉继承句柄、网络能力的诊断也未成功，Codex 自身安全环境创建亦报资源错误。尚无法据此区分工具进程限制与运行器兼容问题。[原始结果](evidence/20261206/windows-file-sandbox-result.json)保留失败，不能把「创建失败」当作「隔离已能拦住破坏」。

当时请用户在自行打开的 PowerShell 中复测，随后用户明确不需要这层隔离，已取消复测要求。原 build:file-sandbox／verify:file-sandbox 命令和对应源文件已移除；以下说明仅记录历史测试范围，不是当前操作步骤。

命令在项目 .aibot-scratch/verify-evidence 下生成假原件、工作副本和假外部文件。预期允许写副本、允许读指定假原件、拒绝删除原件和外部文件；真实资料不参与。临时输入清单只保留必要系统环境并在结束时移除。Windows AppContainer 的目录授权方式参考 [Microsoft AppContainer 实现文档](https://learn.microsoft.com/en-us/windows/win32/secauthz/implementing-an-appcontainer)。

## 待验收范围

- 真实 Codex、Claude 等 CLI 的账号、网络和项目兼容性；模型语义审核质量与超时分支的真实供应商行为。
- 完整 Windows 候选门禁和实际 NSIS 安装；本次未构建或发布新的安装版。
- 本机桌面经人工批准后仍作用于真实主机，外部 MCP 服务仍使用自己的权限；不宣称这两类动作获得了本机文件系统隔离。
