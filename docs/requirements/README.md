# AI Bot 需求文档规范与总表

[文档入口](../README.md) · [开发规范](../standards/README.md) · [GitHub 工单](../issues/README.md) · [历史资料](../archive/README.md)

## 需求资料放置规则

### 归属与编号

本地产品需求使用 docs/requirements/<范围>/relNNN-<具体功能>/proposal.md。已有编号随需求保留，改名、迁移或归档继续沿用；新需求从总表已分配的最大编号接着取号。正文使用 REL001，目录使用 rel001- 这样的形式。英文目录名用小写单词与连字符，中文名称写明业务对象及交付结果。

属于一个界面的需求按 desktop、settings 等范围归类；多个界面或服务共用的能力归 shared。有独立专项时才增加功能组层级。小改动更新原需求，可以独立讨论和验收的目标另建需求。阶段与版本写入正文。

GitHub 工单从[工单入口](../issues/README.md)查阅。在本地需求中链接准确的原 Issue，讨论与处理状态在 GitHub 更新。上游历史编号保留原有含义，不占用本地新编号。

### 一个需求目录放什么

| 文件或目录 | 何时使用 | 内容 |
| --- | --- | --- |
| proposal.md | 每个需求必有 | 用户场景、目标、范围、流程、验收条件、交付进展及其他资料入口 |
| design/ | 界面需要单独评审时 | 设计稿、交互说明和视觉状态 |
| prototype/ | 有可运行原型时 | 原型、运行所需附件与启动说明 |
| spec.md | 技术规则需要单列时 | 数据、接口、权限、状态、异常与兼容约定 |
| plan.md | 需要安排阶段与依赖时 | 实施顺序和阶段交付物 |
| tasks.md | 需要拆分、分工或交接时 | 可勾选的任务、完成条件与状态 |
| qa.md | 需要专项验收记录时 | 实测环境、操作、结果、未覆盖项与证据链接 |
| evidence/ | 有长期保留价值的证据时 | 截图、测量和报告 |

proposal.md 是具体需求的唯一入口，README.md 用于总表和分类导航。小需求可以只维护 proposal.md，将简短任务与验收写在正文；按需要增加文件。

### 业务正文模板

```markdown
# RELNNN · 完整需求名称

适用范围；有关联需求或 GitHub 工单时附准确链接。

## 业务目标与范围
用户问题、交付范围、主要流程及范围边界。

## 验收条件
按场景写用户操作和可观察的结果。行为变更列出受影响的旧场景、新预期和需要继续兼容的行为。

## 交付进展
当前状态、已完成项、未完成项，以及实现、隔离验证、部署与发布各自的范围。旧用例和共用夹具的实测结果记在这里或链接 qa.md。

## 实施资料
链接实际存在的设计、原型、规格、计划、任务、验收及证据。
```

### 原型与证据

需求专属可运行原型放入所属目录的 prototype/，同时记录入口、依赖和启动方法。跨需求复用的组件预览保留在 [dev/previews/](../../dev/previews/README.md)；需求正文链接相应预览，不复制一份维护。

长期保留的证据从正文或 qa.md 链接 evidence/。临时验证输出与生成缓存按 [AGENTS.md](../../AGENTS.md)放在 .aibot-scratch/。本轮整理前已有的跨需求验收记录保留在 [verification/](../verification/README.md)，由各需求链接；保留原始证据内容和外部路径。

### 维护顺序与状态

1. 先查总表和已有 Issue，按需分配编号，建立业务正文并同步分类入口。
2. 明确目标及验收条件；界面需要评审时补设计或原型，技术规则需要单列时补规格，再按计划或任务实施。
3. 实施时更新原任务清单；验收后写实际结果、证据与未覆盖项，同步正文和总表。

状态使用：设计中、待开发、待定、开发中、测试中、待验收、已完成、待核对、已归档。「已完成」要求当前范围通过验收。源码实现、隔离验证、外部服务部署和已发布版本分别记录；存在旧方案或测试文件不代表功能当前可用。

## 分类入口

| 范围 | 入口 |
| --- | --- |
| 桌面与灵动岛 | [desktop/](desktop/README.md) |
| 设置 | [settings/](settings/README.md) |
| 跨界面与服务能力 | [shared/](shared/README.md) |
| 上游历史需求及原型 | [archive/upstream/](../archive/README.md) |

## 需求总表

| 编号 | 需求 | 业务正文 | 当前状态 | 实施与验收 |
| --- | --- | --- | --- | --- |
| REL001 | 桌面灵动岛的置物架与主 Bot 对话 | [proposal.md](desktop/rel001-desktop-island-shelf-and-bot-chat/proposal.md) | 🟡 待验收：已有本地与 Windows 安装记录，图标统一隔离验证通过，其他边界见正文；首帧与停靠闪烁修复、独立设置页和间距移除已隔离验证；11-30 收尾：17 组最终隔离流程及重启持久化通过，候选安装待验收 | [隔离实窗](../verification/island-feedback-release-20261128.md)、[图标验证](desktop/rel001-desktop-island-shelf-and-bot-chat/evidence/island-icon-verification-20261129.json)、[v0.1.0 安装](../verification/release-v0.1.0-20261129.md)、[停靠修复](desktop/rel001-desktop-island-shelf-and-bot-chat/proposal.md#首帧显示与停靠切换修复)、[独立设置页](desktop/rel001-desktop-island-shelf-and-bot-chat/proposal.md#灵动岛设置独立页)、[间距移除](desktop/rel001-desktop-island-shelf-and-bot-chat/proposal.md#移除停靠边缘间距) |
| REL002 | Windows 发版与 Issue 自动开发交接 | [proposal.md](shared/rel002-release-and-issue-workflow/proposal.md) | 🟠 开发中：发布流程已有记录，用户转交的 GrokBot 实时回执已确认唯一主管、启用巡检及候选 17d21dc；11-30 收尾：Windows 全量回归失败，安装与已验证最终候选交付待完成，巡检提示未修订，未发版；12-01 已记录 GrokBot 更新界面参考，此项暂缓实现。12-02 候选回归复用已本地验证，GitHub 实跑待验收 | [发布规范](../operations/release.md)、[交接](../operations/grokbot-handoff.md)、[更新验收](../verification/github-updates-20261129.md)、[更新界面参考](shared/rel002-release-and-issue-workflow/proposal.md#grokbot-更新界面参考暂缓实现)、[研发回归与候选验收](shared/rel002-release-and-issue-workflow/proposal.md#研发回归与候选验收) |
| REL003 | 私有反馈与 WeLink 人工转交 | [proposal.md](shared/rel003-private-feedback-and-welink-handoff/proposal.md) | 🟡 待验收：公网接收与 GitHub 建单通过，WeLink 和 GrokBot 接管待验证；11-30 收尾：当前为公网且缺少 WeLink CLI，未激活 Grok Bot | [真实验收](../verification/feedback-live-20261129.md) |
| REL004 | 需求、原型与开发文档归档规范 | [proposal.md](shared/rel004-requirements-and-documentation/proposal.md) | 🟢 已完成：入口、需求、归档与引用完整性核对通过；11-30 收尾记录已同步，历史迁移证据保持原样 | [验收记录](shared/rel004-requirements-and-documentation/qa.md) |
| REL005 | 上游残留退役与 AI Bot 身份统一 | [proposal.md](shared/rel005-upstream-retirement-and-identity/proposal.md) | 🟠 开发中：[BETA 设置独立页](shared/rel005-upstream-retirement-and-identity/evidence/beta-settings-page-20261202/README.md)已完成 82 项定向回归与宽窄窗隔离 App 验收，技能分组单行标题另经 51 项相关回归及宽窄窗复验，技能功能名称优化经 55 项相关回归及隔离界面复验，未发布；[Antigravity／Linux 主机退役](shared/rel005-upstream-retirement-and-identity/platform-antigravity-retirement-20261202.md)已完成本地实现和专项隔离验收，全量／安装及发布待统一候选；[上下文 Tokens 常显](shared/rel005-upstream-retirement-and-identity/evidence/context-tokens-visible-20261202/README.md)已完成专项组件隔离验证；[机器人团队命名统一](shared/rel005-upstream-retirement-and-identity/evidence/team-terminology-20261201/README.md)已完成专项隔离验收（回归与并行检查限制见报告）；执行记录卡片紧凑与单行标题已完成专项隔离验收；AI 图像／决策小标题已添加并完成专项隔离验收；接入本地模型入口已移至页尾并完成专项隔离验收；引导／排队选项文案已统一并通过专项检查；文件产出已统一资料库，组件与构建验证通过，浏览器复验待补；工作文件夹页面已合并并完成专项隔离验收；侧栏隐藏已整体退役并隔离验证；应用授权入口集中及 Bot 统一审批已完成专项隔离验收，审批下拉裁切已修复并复验；平台专项已验证，Composio 内置接入已下线并保留权限验证；Windows 全量已通过，NSIS 重启待复验；餐饮应用官方图标与通知列表退役已隔离验证；欢迎重播已移除；关于设置页、统一下拉菜单和快捷键独立页已隔离验证；AI 分组说明同行已隔离验证；决策模型配置命名已隔离验证；默认通话模式已归入语音与通话并隔离验证；群组动态已退役并隔离验证，扩展测试失败见 QA；图像备用服务已退役并隔离验证，测试边界见 QA；Bot 默认分组已直接展示并隔离验证；窗口外框切换已退役并固定当前样式；首次欢迎已精简为两段；侧栏 Tab 底色已核对；欢迎技能导入入口已移除；[收件箱最近已读](shared/rel005-upstream-retirement-and-identity/proposal.md#收件箱最近已读)与欢迎过滤已隔离验证；常用网页退役已隔离验证；[AI 设置卡片层级](shared/rel005-upstream-retirement-and-identity/proposal.md#ai-设置卡片层级)已隔离验证；11-30 收尾：Windows／Linux 原生与链接、Codex home、Docker、rootful Podman 和 systemd 补验通过；Windows 全量已通过（run 46749985858），NSIS 重启待复验；当前退役边界与文档等 191 项定向、28 项原生检查通过；首次安装成功，重启验证待复跑；12-01 测试价值静态盘点已记录，清理与复验未执行；12-01 测试必要性与成本分析已记录，未改测试及 CI；12-01 USB 手机观看与人工接管已移除并隔离验证，Bot 手机工具保留；12-01 技能流程整体退役，普通技能与自动学习保留，专项隔离验收通过，扩展边界见 QA；12-01 工作区切换入口改名并按可切换项置灰，专项隔离验证通过；12-01 自动化新建 Bot 下拉已统一并隔离验收 | [应用授权](shared/rel005-upstream-retirement-and-identity/qa.md#应用授权入口统一)、[验收与残留](shared/rel005-upstream-retirement-and-identity/qa.md)、[侧栏隐藏退役](shared/rel005-upstream-retirement-and-identity/qa.md#bot-侧栏隐藏退役)、[Bot 统一审批](shared/rel005-upstream-retirement-and-identity/qa.md#bot-审批统一到持续聊天)、[图标验收](shared/rel005-upstream-retirement-and-identity/proposal.md#餐饮应用图标)、[模板名称](shared/rel005-upstream-retirement-and-identity/proposal.md#模板入口名称)、[欢迎按钮](shared/rel005-upstream-retirement-and-identity/proposal.md#首次欢迎按钮精简)、[通知列表退役](shared/rel005-upstream-retirement-and-identity/proposal.md#通知列表退役)、[欢迎重播移除](shared/rel005-upstream-retirement-and-identity/proposal.md#后续精简欢迎重播)、[关于设置页](shared/rel005-upstream-retirement-and-identity/proposal.md#设置新增关于-tab)、[设置下拉菜单](shared/rel005-upstream-retirement-and-identity/proposal.md#设置下拉菜单统一)、[欢迎消息](shared/rel005-upstream-retirement-and-identity/proposal.md#首次欢迎消息精简)、[快捷键独立页](shared/rel005-upstream-retirement-and-identity/proposal.md#快捷键设置独立页)、[侧栏底色](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-资料侧栏-tab-底色)、[详情推荐提问移除](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-详情推荐提问移除)、[欢迎技能导入](shared/rel005-upstream-retirement-and-identity/proposal.md#欢迎页技能导入入口退役)、[下拉收起对齐](shared/rel005-upstream-retirement-and-identity/proposal.md#收起状态对齐修复)、[发送按键说明](shared/rel005-upstream-retirement-and-identity/proposal.md#发送按键说明精简)、[电脑 Tab 精简](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-电脑-tab-精简)、[侧栏与电脑抽屉](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-资料侧栏与电脑抽屉)、[输入栏避让](shared/rel005-upstream-retirement-and-identity/proposal.md#电脑抽屉输入栏避让修复)、[聊天可见区](shared/rel005-upstream-retirement-and-identity/proposal.md#电脑抽屉聊天可见区)、[常用网页退役](shared/rel005-upstream-retirement-and-identity/proposal.md#常用网页退役)、[模型配置提示跳转](shared/rel005-upstream-retirement-and-identity/proposal.md#模型配置提示跳转)、[保险库重复入口移除](shared/rel005-upstream-retirement-and-identity/proposal.md#保险库重复入口移除)、[关于页面整合](shared/rel005-upstream-retirement-and-identity/proposal.md#关于页面整合)、[迁移文案](shared/rel005-upstream-retirement-and-identity/proposal.md#从agent迁移文案精简)、[私有桌面状态行](shared/rel005-upstream-retirement-and-identity/proposal.md#私有桌面重复状态行移除)、[桌面连接折叠](shared/rel005-upstream-retirement-and-identity/proposal.md#桌面连接行内折叠)、[浏览器直接展示](shared/rel005-upstream-retirement-and-identity/proposal.md#浏览器设置直接展示)、[诊断入口精简](shared/rel005-upstream-retirement-and-identity/proposal.md#诊断入口与故障排查)、[设置页标题精简](shared/rel005-upstream-retirement-and-identity/proposal.md#设置页标题精简)、[设置标题对齐](shared/rel005-upstream-retirement-and-identity/proposal.md#设置标题跨页对齐)、[模板创建身份](shared/rel005-upstream-retirement-and-identity/proposal.md#模板创建身份精简)、[模板只读预览](shared/rel005-upstream-retirement-and-identity/proposal.md#模板只读创建预览)、[模板库样式](shared/rel005-upstream-retirement-and-identity/proposal.md#模板库卡片与详情优化)、[社区模板移除](shared/rel005-upstream-retirement-and-identity/proposal.md#社区模板展示移除)、[资料与电脑并排](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-资料与电脑并排)、[桌面维护整理](shared/rel005-upstream-retirement-and-identity/proposal.md#桌面维护整理)、[左栏展开与折叠](shared/rel005-upstream-retirement-and-identity/proposal.md#左侧列表展开与自动折叠)、[测试价值盘点](shared/rel005-upstream-retirement-and-identity/test-value-audit-20261201.md)、[测试必要性与成本](shared/rel005-upstream-retirement-and-identity/test-necessity-analysis-20261201.md)、[原 13 项模板退役](shared/rel005-upstream-retirement-and-identity/ready-bot-pruning-20261201.md)、[Bot 技能页入口精简](shared/rel005-upstream-retirement-and-identity/bot-skills-entry-removal-20261201.md)、[工作文件夹合并](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-工作文件夹页面合并)、[资料库单一文件入口](shared/rel005-upstream-retirement-and-identity/proposal.md#文件产出统一到资料库)、[消息处理命名](shared/rel005-upstream-retirement-and-identity/proposal.md#消息处理选项命名精简)、[本地模型入口顺序](shared/rel005-upstream-retirement-and-identity/proposal.md#接入本地模型入口移至底部)、[AI 分组小标题](shared/rel005-upstream-retirement-and-identity/proposal.md#ai-图像与决策分组标题)、[执行记录紧凑显示](shared/rel005-upstream-retirement-and-identity/proposal.md#执行记录卡片紧凑显示)、[USB 手机观看接管退役](shared/rel005-upstream-retirement-and-identity/usb-phone-viewer-retirement-20261201.md)、[工作区切换入口](shared/rel005-upstream-retirement-and-identity/qa.md#工作区切换入口命名与禁用) |
| REL006 | CLI 与桌面端内置引擎独立连接 | [proposal.md](shared/rel006-native-cli-and-desktop-connections/proposal.md) | 🟢 已完成：来源独立、迁移及隔离验收通过，真实账号任务未覆盖；11-30 收尾：真实 Pi 到 Codex Desktop 委派通过，其他厂商账号仍未覆盖 | [验收与边界](shared/rel006-native-cli-and-desktop-connections/qa.md) |
| REL007 | 国内应用目录与 IM 消息渠道接入 | [proposal.md](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md) | 🟡 分期完成：12-01 三张出行卡片与官方图标、飞书私聊首版已隔离验收；12-02 微信原生扫码／校验与 QQ App ID／Secret 私聊首版完成，121 项定向测试、6 组隔离桌面检查及三家打包服务检查通过；整体服务端类型检查仍有两项既有测试错误；真实账号、部署与发布未验收，其余 IM 能力待做；12-02 语雀、腾讯文档、钉钉、企业微信取消接入，百度网盘、飞书办公工具、QQ 扫码 pending；CMO WeLink／员工助手两项连接已隔离及打包验证，315 项回归通过、1 项既有失败已对照，真实内网待验；New API 暂缓、CodeAI 后续统一接入，W3／PIC 和会议室本轮不迁移；公司／出行／餐饮／邮件等应用分类完成，137 项定向测试及 4 组隔离桌面检查通过；Gmail 官方 MCP 已实现，289 项定向回归、5 组隔离 Pi／桌面、打包代理及 Google 公开元数据检查通过，真实 Gmail 授权待验；GitHub 官方 MCP／开发者工具分类已实现，141 项定向测试、4 组隔离 Pi／桌面及 2 组打包代理检查通过，真实 PAT 待验；安装版未更新；Bot 连接建议卡暂缓 | [技术规则](shared/rel007-domestic-app-catalog-and-im-channels/spec.md)、[分期与依赖](shared/rel007-domestic-app-catalog-and-im-channels/plan.md)、[任务](shared/rel007-domestic-app-catalog-and-im-channels/tasks.md)、[验收](shared/rel007-domestic-app-catalog-and-im-channels/qa.md) |
| REL008 | 所有 Bot 创建普通 Bot | [proposal.md](shared/rel008-bot-creation-for-all/proposal.md) | 🟢 已完成本地实现及隔离验收；创建与管理权限分开，未提交、推送或发布 | [实际验收与证据](shared/rel008-bot-creation-for-all/qa.md) |
| REL009 | Bot 资料与协作权限对齐 | [proposal.md](shared/rel009-bot-profile-and-collaboration-permissions/proposal.md) | 🟢 已完成本地实现及专项隔离验收，追加资料命名与角色预览验收；权限扩展回归的 5 项旧／无关断言失败保留记录，未提交、推送或发布 | [工具与参数](shared/rel009-bot-profile-and-collaboration-permissions/tools.md)、[实际验收](shared/rel009-bot-profile-and-collaboration-permissions/qa.md)、[资料命名与预览](shared/rel009-bot-profile-and-collaboration-permissions/qa.md#资料字段命名与角色预览) |
| REL010 | 设置中的 Token 消耗总量 | [proposal.md](settings/rel010-token-usage/proposal.md) | 🟢 已完成本地实现、专项测试及隔离桌面验收；未提交、推送或发布 | [实际验收与边界](settings/rel010-token-usage/qa.md) |
| REL011 | Dr Eggbot Bot 设计师模板 | [proposal.md](shared/rel011-dr-eggbot-template/proposal.md) | 🟢 本地功能与50项专项、隔离桌面／Pi SDK验收完成；无自动巡检；最终全局类型复查有 6 项其他模块错误，未发布 | [任务](shared/rel011-dr-eggbot-template/tasks.md)、[实际验收](shared/rel011-dr-eggbot-template/qa.md) |
| REL012 | 定时任务调度与配置精简 | [proposal.md](shared/rel012-routine-scheduling-alignment/proposal.md) | 🟢 已完成本地实现与专项隔离验收；560 项中 558 通过、2 项既有界面断言失败；未发布 | [协议与兼容](shared/rel012-routine-scheduling-alignment/spec.md)、[实际验收](shared/rel012-routine-scheduling-alignment/qa.md) |
| REL013 | 分组整理与账号共享记忆 | [proposal.md](shared/rel013-account-shared-memory/proposal.md) | 2026-12-01：本地实现与定向隔离验收完成；历史数据保留不自动合并；全项目门禁尚有其他模块错误，未发布 | [任务](shared/rel013-account-shared-memory/tasks.md) · [验收](shared/rel013-account-shared-memory/qa.md) |
| REL014 | 主聊天中的 Bot 往来与双方对话 | [proposal.md](shared/rel014-bot-exchange-timeline/proposal.md) | 设计中，交互方案及三张桌面高保真已归档，运行实现与验收待开展 | [高保真设计](shared/rel014-bot-exchange-timeline/proposal.md#高保真设计) · [验收条件](shared/rel014-bot-exchange-timeline/proposal.md#验收条件) |
| REL015 | 系统提示词与工具上下文开销优化 | [proposal.md](shared/rel015-prompt-and-tool-context-budget/proposal.md) | 待开发：12-04 已记录方案与隔离基线；用户认定当前约 22K 固定开销不可接受，目标 8–12K、上限 12K；Android 控制退役、Pi 工具按需发现、规则统一与去重待实施 | [实施顺序](shared/rel015-prompt-and-tool-context-budget/proposal.md#实施顺序) · [验收条件](shared/rel015-prompt-and-tool-context-budget/proposal.md#验收条件) · [证据与对照](shared/rel015-prompt-and-tool-context-budget/proposal.md#证据与外部对照) |

总表已登记 14 项需求。各项设计、实现、验收和发布进展见上表及对应正文。

REL005 [平台与工具契约回归](shared/rel005-upstream-retirement-and-identity/platform-tools-batch.md)：225 项通过，完整 Windows 与安装门禁继续，WeLink 后补。

REL005 [独立数据与平台回归](shared/rel005-upstream-retirement-and-identity/data-platform-batch.md)：372 通过，3 项本机符号链接权限失败保留待 runner，完整 Windows 与安装继续。

REL005 [当前统一界面契约](shared/rel005-upstream-retirement-and-identity/current-view-contract-batch.md)：22 文件 178 项及类型、Lint 通过，完整 Windows 与安装继续。

REL005 [分片启动与本地化复查](shared/rel005-upstream-retirement-and-identity/windows-regression-20261130.md#分片启动异常与定向复查) 已通过 653 项定向检查，待完整 Windows 回归及安装确认。

REL005 [Pi 电脑、云端与权限复查](shared/rel005-upstream-retirement-and-identity/windows-regression-20261130.md#pi-电脑云端与权限复查) 的 390 项定向检查通过，待完整 Windows 回归及安装确认。
