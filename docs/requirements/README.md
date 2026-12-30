# AI Bot 需求文档规范与总表

[v0.4.0-rc.7](shared/rel002-release-and-issue-workflow/release-v0.4.0-rc.7-20261230.md#rc-发行结果) 已发布 Windows 预发布版。本轮更新浏览器、电脑面板、应用连接、Codex 会话和聊天审批。生产连接器目录独立发布。

2026-12-30 · REL006 [Codex 会话选择与回执同步](shared/rel006-native-cli-and-desktop-connections/proposal.md#codex-会话选择与回执同步)已在本地主程序实现。新请求独立处理，前台和后台创建的持久会话按原生编号同步到动态。真实桌面与发布待验。

2026-12-30 · REL019 [Windows 浏览器统一体验](shared/rel019-tool-approval-and-file-protection/proposal.md#windows-浏览器统一体验)本地已实现。桌面默认启用 Chrome 控制引擎，独立 Bot 配置下验证了原帖、登录、表单、反馈与性能。集成和 RC 另验。

2026-12-30 · REL019 [人工审批保留原卡](shared/rel019-tool-approval-and-file-protection/proposal.md#聊天里的自动审批摘要)及 REL006 [续聊审批与归档回执](shared/rel006-native-cli-and-desktop-connections/proposal.md#续聊审批与归档回执)已本地开发和隔离验证，未发布。

2026-12-29 · REL007 [应用列表再次打开](shared/rel007-domestic-app-catalog-and-im-channels/qa.md#应用列表再次打开)时先显示近期连接状态，后台核对变化。已在本地隔离环境验证，未发布。

2026-12-29 · REL005 [电脑面板原位切换](shared/rel005-upstream-retirement-and-identity/proposal.md#切换-bot-时保持右侧栏展开)已在本地验证。切换 Bot 时保留已展开的电脑面板，各自恢复标签页。尚未发布。

[v0.4.0-rc.6](shared/rel002-release-and-issue-workflow/release-v0.4.0-rc.6-20261229.md#rc-发行结果) 已发布 Windows 预发布版。本次更新包括 Codex 连接管理、浏览器控制、例行任务授权和智能 UI。已通过公开安装与三条升级验收。

REL019 · [浏览器选择与网页来源](shared/rel019-tool-approval-and-file-protection/proposal.md#浏览器选择与网页来源)已在本机 Pi 单聊接入。复查网页优先用所选浏览器，电脑操作独立授权，待答不再靠截图轮询。原页未核实与公开预览分开标注。已做本地隔离验证，未发布。[第二版方案](shared/rel019-tool-approval-and-file-protection/browser-routing-and-page-sources.md#第二版方案)已在 dev 接入。Windows 随包浏览器切换驱动时复用同一内置配置，移除统一账号核对。原帖不可读时，仅有同帖公开预览的有效读取记录才询问是否补看。真实站点和候选安装另验。

REL019 · [浏览器下拉选择与临时连接](shared/rel019-tool-approval-and-file-protection/proposal.md#浏览器下拉选择与临时连接)已在本机单聊接入。首次连接无须先建配置，Computer Use 仍单独授权。开发版隔离验证，未发布。

REL019 · [Windows 桌面开发环境自动准备内置浏览器](shared/rel019-tool-approval-and-file-protection/proposal.md#桌面开发环境自动准备内置浏览器)已完成本地开发及隔离验证，仅影响开发启动，未发版。

REL019 · [Windows 内置浏览器双引擎适配](shared/rel019-tool-approval-and-file-protection/proposal.md#内置浏览器双引擎适配)已随 RC6 发布。已接入聊天操作卡片、切换后账号确认、调度隔离、个人 Chrome 临时授权和失败恢复。安装升级已验收，企业内网实号另验。

[v0.4.0-rc.5](shared/rel002-release-and-issue-workflow/release-v0.4.0-rc.5-20261228.md#rc-发行结果) 已发布 Windows 预发布版，改进 Codex 运行概览、主子会话展示和连接器独立适配。公开安装及三条升级路径通过。

[v0.4.0-rc.4](shared/rel002-release-and-issue-workflow/release-v0.4.0-rc.4-20261228.md#rc-发行结果) 已发布 Windows 预发布版，涵盖员工助手任务卡、办公和邮件授权提示、消息渠道与托管服务操作确认。完成公开安装和三条升级验收。

REL022 · [15 个应用逐项复核](shared/rel022-connector-capabilities-and-automation-reliability/evidence/application-host-rc4.md)完成宿主权限、任务卡和连接状态适配及隔离验证。厂商实号与生产环境单独验收。

[v0.4.0-rc.3](shared/rel002-release-and-issue-workflow/release-v0.4.0-rc.3-20261228.md#rc-发行结果) 已发布 Windows 预发布版，涵盖18 个编程助手连接来源、任务状态与 Codex 桌面会话读取。完成公开安装和三条升级验收。

REL025 · [应用运行概览卡片](shared/rel025-native-agent-connection-parity/tasks.md#应用运行概览卡片)已完成本地隔离验证，按应用分卡、按项目折叠，已随 RC6 发布。

REL025 · [Codex 运行总览与独立升级验证](shared/rel025-native-agent-connection-parity/evidence/codex-rc5.md)覆盖桌面与 CLI。安装版已通过发行验收，独立窗口仍需按实际服务核实。

REL025 · [18 个编程助手来源复核](shared/rel025-native-agent-connection-parity/evidence/agent-host-rc3.md)完成宿主能力适配和隔离验证。厂商实机账号联调单独验收。

[v0.4.0-rc.2](shared/rel002-release-and-issue-workflow/release-v0.4.0-rc.2-20261228.md#rc-发行结果) 已发布 Windows 预发布版，通过公开安装和三条升级验收。包含 Codex 详情去重、存量应用兼容、更新检查和 BETA 设置。

REL002 · Windows 0.4.0-rc.2 的[应用架构与智能 UI 更新亮点](shared/rel002-release-and-issue-workflow/proposal.md#应用架构与智能-ui)已在独立候选副本完成界面验证，安装与升级另验。

REL006 · [Codex 连接详情刷新](shared/rel006-native-cli-and-desktop-connections/qa.md#codex-连接详情刷新)已完成隔离回归。

REL028 · [33 个来源的逐应用对比、取舍和独立升级边界](shared/rel028-app-capability-composition/design/application-migration.md)已在 dev 实施。[本地验收](shared/rel028-app-capability-composition/evidence/application-migration-dev.md)与内外网发布分开记录。

REL028 · 0.4.0-rc.2 候选的[公网多版本分发和网页版增强](shared/rel028-app-capability-composition/evidence/rc2-distribution.md)已本地实现。公网签发、安装包升级和企业部署分别验收。

[v0.4.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) 已发布 Windows 预发布版，通过[完整回归](https://github.com/zhshenry/ai-bot/actions/runs/52040900992)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52047826701)和两条升级验收。企业部署、连接器分发与厂商账号联调单独验收。

REL028 · [Codex 连接能力与历史预览](shared/rel028-app-capability-composition/proposal.md#codex-连接能力与历史预览)已接入桌面客户端和命令行工具。详情顶部固定，页签下方独立滚动。桌面端按侧栏 Bot 授权展示派发、会话管理、续聊和任务跟踪，保留只读弹窗。已做隔离回归，真实多窗口仍待验，未发布。

2026-12-27 · REL028 [应用通用能力组合与动态化架构升级](shared/rel028-app-capability-composition/proposal.md)已完成 P1 交接和 [P2 终审](shared/rel028-app-capability-composition/evidence/p2-implementation-verification-20261226.md)，已实现并验证[统一审批、开放式网页和应用授权界面](shared/rel028-app-capability-composition/tasks.md)。未发布，未更新线上目录。

2026-12-25 · REL027 [侧边栏连接器更新提示与快览升级](desktop/rel027-sidebar-connector-update-indicator/proposal.md)已完成 `dev` 本地实现、隔离验证（19 项新增单测/DOM 测试 + Daylight/Midnight/ONOSAN/窄栏/英文无头 Chrome 截图，见 [qa.md](desktop/rel027-sidebar-connector-update-indicator/qa.md)）、经授权写入 [DESIGN.md](../../DESIGN.md) 视觉规范并完成官方 `pnpm release:handoff` 交接；未改动连接器包，真实公网/内网目录更新、完整 Windows 回归与公开安装发布待验。

2026-12-24 · REL002 [更新亮点菜单入口](shared/rel002-release-and-issue-workflow/proposal.md#本地开发版回看更新亮点)去掉右侧版本号，保留手动回看与弹窗内的版本切换。已随 RC6 发布。

[v0.3.0-rc.6](shared/rel002-release-and-issue-workflow/release-v0.3.0-rc.6-20261224.md#rc-发行结果) 已公开预发布。Windows 安装及从 v0.3.0-rc.4、v0.2.4 升级均通过。本批涉及 REL002、REL003、REL007，仅覆盖各项交接列出的主程序改动。

2026-12-24 · [REL022 WeLink 会话巡检与消息刷新](shared/rel022-connector-capabilities-and-automation-reliability/proposal.md#welink-会话巡检与消息刷新)由主程序和企业包 1.1.0 配套提供统一消息查询、时间范围翻页和任务增量去重。[隔离验收](shared/rel022-connector-capabilities-and-automation-reliability/qa.md#welink-会话巡检与消息刷新)通过，主程序已随 RC6 发布，企业包分发与真实内网另验。

2026-12-24 · REL012 [聊天修改后的任务授权](shared/rel012-routine-scheduling-alignment/proposal.md#聊天修改后的任务授权)同步已批准的任务变更，在触发与重试时核实旧授权。证据不足时可选「仅运行一次」或「总是允许」。[隔离验收](shared/rel012-routine-scheduling-alignment/qa.md#聊天修改后的任务授权)通过，已随 RC6 发布。

2026-12-24 · [REL021 连续工具调用时的工作便笺](shared/rel021-model-context-budget/proposal.md#连续工具调用时的工作便笺)已随 RC6 发布，真实模型另验。

2026-12-24 · REL007 · 统一 RC6 改用 enterprise-prod-v2，旧生产身份已停用。试点目录保持不变，内网签发、部署及实际安装待验。

2026-12-24 · REL007 · 内网已确认 Fix5 覆盖安装、自动首启、冷启动、重启及三个连接器保留通过。下一版统一 Windows RC 使用独立的生产目录与 enterprise-prod-v1 公钥，等待内网签发、部署、VPN 及覆盖验收，未公开发布。

2026-12-24 · REL007 · Fix5 企业目录自动检查与手动刷新均直查预设 OpenX，W3 仅用于其他环境判断。保留静态源限制和离线安装。隔离验证见 [REL007 验收记录](shared/rel007-domestic-app-catalog-and-im-channels/qa.md)，待内网复测，未发布。

2026-12-24 · REL003 / REL007 暂停 HiWen 探测，企业网络自动判断只使用 W3，保留独立公网健康检查和手动选择。OpenX 试点可手动刷新签名目录。已通过隔离网络单测，真实 VPN 和整机重启待验，未发布。

2026-12-24 · REL007 [OpenX Fix4](shared/rel007-domestic-app-catalog-and-im-channels/spec.md#openx-pages-与-release) 试点安装包同时使用公网和内置企业源。已完成本地专项，真实内网重启与 Catalog 3 原位升级待验。试点公钥不进入正式构建。

2026-12-24 · REL007 OpenX Fix3 改为只读打开配置并验证句柄，配置不可用时主程序继续启动。Fix2 试点整机重启未通过，Fix3 待内网复测，未发布。

2026-12-23 · REL007 OpenX 试点 Fix1 在 Windows 整机重启后缺失配置。Fix2 增加启动重试与诊断，测试版配置检查失败时等待用户操作，内网整机复测待完成，未发布。

2026-12-23 · REL007 [应用与连接器规范](../standards/connectors.md)覆盖所有应用。内网反馈 Pages 与三个包首次安装已通过。修复企业源启动配置和 Windows 系统 CA 传递，待内网复验，未发布。

2026-12-23 · REL007 [企业连接器 OpenX 分发](shared/rel007-domestic-app-catalog-and-im-channels/spec.md#openx-pages-与-release)已接入两条安装路径，本地模拟验证与真实内网验收分开记录，尚未发布。

[v0.3.0-rc.4](shared/rel002-release-and-issue-workflow/release-v0.3.0-rc.4-20261222.md#rc-发行结果) 已公开预发布。Windows 安装及从 v0.3.0-rc.3、v0.2.4 升级均通过。本批涉及 REL002、REL007、REL022，仅覆盖各项交接列出的主程序改动。

2026-12-23 · REL026 [应用详情「当前连接状态」重排](desktop/rel026-app-detail-connection-status/proposal.md)已完成本地开发与隔离验证，未发布。多种连接方式同页并列、各块独立折叠，连接器的更新和 ⋯ 回到所属方式的块头，行内按钮新增 22px 一档。真实连接器源、真实账号和发行另验。

2026-12-22 · REL022 [签到审批保存失败](shared/rel022-connector-capabilities-and-automation-reliability/qa.md#自动签到授权恢复)已在本地隔离验证。单项授权未保存时结束等待并提供应用入口，未发布。

2026-12-27 · REL025 [本机 AI 应用连接与调度](shared/rel025-native-agent-connection-parity/proposal.md)11 组均已有本地实现和隔离验证，18 个本机连接器包已在暂存目录验证。实机联调、正式交接和发布按各自回执记录。

2026-12-22 · REL022 [自动签到授权恢复](shared/rel022-connector-capabilities-and-automation-reliability/proposal.md#自动签到授权恢复)已完成本地开发与隔离专项验证，晚于 RC3。真实账号、安装升级和发布另验。

2026-12-22 · REL007 [内置连接器迁移与一键升级](shared/rel007-domestic-app-catalog-and-im-channels/qa.md#内置连接器迁移与一键升级)已在开发版完成隔离界面验证。该改动晚于 RC3，尚未发布。

[v0.3.0-rc.3](shared/rel002-release-and-issue-workflow/release-v0.3.0-rc.3-20261222.md#rc-发行结果) 已公开预发布。Windows 安装及从 v0.3.0-rc.2、v0.2.4 升级均通过。本批涉及 REL002、REL007，仅覆盖各项交接列出的主程序改动。

[v0.3.0-rc.2](shared/rel002-release-and-issue-workflow/release-v0.3.0-rc.2-20261221.md#rc-发行结果) 已公开预发布。Windows 安装及从 v0.3.0-rc.1、v0.2.4 升级均通过。本批涉及 REL002、REL003、REL005、REL006、REL007、REL009、REL018、REL019、REL020、REL021、REL022、REL023，仅覆盖各项交接列出的主程序改动。

2026-12-22 · REL002 [应用管理与六种连接方式](shared/rel002-release-and-issue-workflow/proposal.md#应用管理与六种连接方式)已在 dev 接入并通过隔离验证，沿用 0.3.0 的展示记录。待与 REL007 一同验收，未发布。

2026-12-22 · REL007 [按应用组织连接器](shared/rel007-domestic-app-catalog-and-im-channels/application-catalog-v3.md)已完成本地开发与[隔离验证](shared/rel007-domestic-app-catalog-and-im-channels/qa.md#按应用组织连接器)。内网仓已打包，真实内部署和上线另验。未纳入冻结的 RC2。

2026-12-21 · REL002 [本地开发版回看更新亮点](shared/rel002-release-and-issue-workflow/proposal.md#本地开发版回看更新亮点)已通过隔离验证。仅供本机开发预览，未纳入已冻结的 v0.3.0-rc.2。

2026-12-21 · REL007 [下载失败原因提示](shared/rel007-domestic-app-catalog-and-im-channels/qa.md#下载失败原因提示)已完成隔离验证。仅开发版，未纳入 v0.3.0-rc.2 候选。

2026-12-21 · REL007 [应用详情与代理下载](shared/rel007-domestic-app-catalog-and-im-channels/qa.md#应用详情与代理下载)已完成本地隔离验证。连接器版本先读本机，公网下载支持桌面系统代理与腾讯会议组件续传。公司代理实机及发布另验。

2026-12-21 · REL002 [0.3.0 连接器更新与后台任务](shared/rel002-release-and-issue-workflow/proposal.md#030-连接器更新与后台任务)已完成本地界面验证，回看可切换 0.2.4。REL006 跟踪交接通过，两张卡已接入开发版。未发布。

2026-12-21 · REL002 [RC1 发布复盘与防返工](shared/rel002-release-and-issue-workflow/proposal.md#rc1-发布复盘与防返工)已在本地增加候选范围检查、按文件补验、演练原件认证复用与后台归档，并稳定 REL020 心跳测试。真实云端流程与耗时待部署后验证。

2026-12-21 · REL002 [Windows 更新与自有电脑控制驱动](shared/rel002-release-and-issue-workflow/proposal.md#windows-应用内更新与任务保护)已在开发版调整重启前的停止和恢复顺序，保留外部占用检查。Windows 隔离验证通过，真实安装升级待验，未发布。

2026-12-21 · [REL019 Windows 内置浏览器静默启动补充](shared/rel019-tool-approval-and-file-protection/proposal.md#显式指定内置浏览器的静默启动)已完成本地开发。开发验证与资源包启动均未观察到新终端或 GPU 初始化错误，见[隔离验收](shared/rel019-tool-approval-and-file-protection/qa.md#显式指定内置浏览器的静默启动)。完整 Windows 回归与发布待验。

2026-12-21 · [REL019 浏览器表单保护与接管](shared/rel019-tool-approval-and-file-protection/proposal.md#表单入口与失败接管)及 [REL021 浏览器操作草稿](shared/rel021-model-context-budget/proposal.md#浏览器操作草稿)已完成本地开发和隔离验证。真实内网、模型网关及发布验收待办。

2026-12-21 · REL007 [桌面开发版公网源](shared/rel007-domestic-app-catalog-and-im-channels/qa.md#桌面开发版公网源)已在 Windows x64 本地核对全部 27 个可安装版本，仅调整开发启动默认值。

2026-12-21 · REL006 [编程任务跟踪与桌面会话发现](shared/rel006-native-cli-and-desktop-connections/proposal.md#编程任务跟踪与桌面会话发现)已按确认的交互完成本地开发，见[分阶段隔离验收](shared/rel006-native-cli-and-desktop-connections/qa.md#编程任务跟踪与桌面会话发现开发验收)。真实厂商及安装另验。

2026-12-21 · REL022 [GitHub 查询超时与自动重连](shared/rel022-connector-capabilities-and-automation-reliability/proposal.md#github-查询超时与自动重连)已在开发版隔离审批说明超时，支持失效会话恢复和失败查询去重。真实账号和发行待验。

2026-12-21 · REL002 [从个人菜单回看更新亮点](shared/rel002-release-and-issue-workflow/proposal.md#从个人菜单回看更新亮点)已完成隔离验证。0.3.0 可手动回看标注 0.2.4 的五张卡，记忆合并为一页，不补弹。未进入冻结的 RC1，未发布。

2026-12-21 · REL003 [本机反馈历史逐条删除](shared/rel003-private-feedback-and-welink-handoff/proposal.md)已在开发版接入。删除只移除本机记录，组件与服务测试通过，见[验证记录](shared/rel003-private-feedback-and-welink-handoff/feedback-history-delete-20261220.md)。Linux 隔离桌面、安装和发布另验。

2026-12-21 · REL020 [TRAE CN 空启动日志与签到](shared/rel020-desktop-app-connections-and-checkin/proposal.md#trae-cn-空启动日志与签到)已修复开发版空日志导致的误报，并区分本机识别失败、授权失效及平台拒绝。隔离验证通过，真实平台及发行待验。

2026-12-21 · REL006 [本机 AI 应用按产品连接](shared/rel006-native-cli-and-desktop-connections/qa.md#本机-ai-应用按产品连接)已在开发源码合并四组应用入口。安装包、授权和会话来源保持独立。[委派审批和续聊保护](shared/rel006-native-cli-and-desktop-connections/qa.md#委派审批和续聊保护)已通过隔离验证，真实厂商与发行待验。

2026-12-21 · REL022 [员工助手会话收发与状态](shared/rel022-connector-capabilities-and-automation-reliability/qa.md#员工助手会话收发与状态)修复首发、查询、停止回查和重复卡片，已做隔离验证，真实内网待验，未发布。

2026-12-21 · REL005 [中文流式回复与工具动效](shared/rel005-upstream-retirement-and-identity/proposal.md#中文流式回复与工具动效)已在开发版实现。中文连续显示，工具步骤原位更新，聊天视图平滑跟随。未发布。

2026-12-21 · REL018 [记忆导航与历史回查](shared/rel018-bot-memory-simplification/proposal.md#记忆导航与历史回查) 已在开发版实现，完成隔离用例验证。未包含在 v0.2.4，语义检索仍待评估。

2026-12-21 · [v0.2.4 正式版](shared/rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) 已发布，沿用 RC12 已验收的功能范围。

2026-12-21 · [v0.2.4-rc.12](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.12) 已预发布。浏览器接管、对话摘要、记忆整理、反馈和应用会话改动见[验收记录](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果)。

2026-12-21 · REL009 [操作回执详情开合动效](shared/rel009-bot-profile-and-collaboration-permissions/qa-operation-receipts-20261205.md#详情展开与收起动效)与自动批准一致。已完成本地实现和隔离验证，尚未发布。

2026-12-21 · REL002 [RC12 精简已有亮点](shared/rel002-release-and-issue-workflow/proposal.md#rc12-精简已有亮点)撤下五张卡片，保留应用管理和原有已看记录。未发布。

2026-12-21 · REL012 [单项例行任务回执](shared/rel012-routine-scheduling-alignment/proposal.md#例行任务编辑页精简)已移除保存后的「详情」，可从「编辑」查看当前配置。已隔离验证，未发布。

2026-12-21 · REL007 [企业连接器交付](shared/rel007-domestic-app-catalog-and-im-channels/enterprise-deployment.md)含三个 1.0.0 试验包、独立签发工具与受管源接入。已在本机隔离验证，待内网签发、真实账号与客户端发布验收。

2026-12-21 · REL007 [连接器独立安装与更新](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#连接器独立安装与更新)开发中。首阶段含全部公网连接器、消息渠道和桌面集成，第二阶段实施[内网分发与迁移](shared/rel007-domestic-app-catalog-and-im-channels/plan.md#内网实施方案)。[27 个公网签名包](shared/rel007-domestic-app-catalog-and-im-channels/qa.md#正式公网包与独立业务脚本)已发布并匿名回读，其中 20 个包含业务脚本。主程序待发行。

2026-12-21 · REL018 [压缩与长期记忆衔接](shared/rel018-bot-memory-simplification/proposal.md#压缩与长期记忆衔接)在开发版接入后台补提取和偏好更新，语义召回评估待办，未发布。

2026-12-20 · REL016 [上下文摘要展开与收起](shared/rel016-context-compaction-fidelity/proposal.md#上下文摘要展开与收起)与自动批准明细共用动效，已在隔离环境验证，未发布。

2026-12-20 · REL002 [开发交接选测与并发](shared/rel002-release-and-issue-workflow/proposal.md#开发交接选测与并发)默认采用 Windows 八片计划，共享清单继承计划，分开调度快照准备和测试。本地选测超过 200 个文件时先诊断。已在开发分支隔离验证，云端实际运行和整批耗时另验。

2026-12-20 · REL020 [应用会话右键菜单](shared/rel020-desktop-app-connections-and-checkin/proposal.md#应用会话右键菜单)支持查看、跳转、定位、复制会话 ID 和本机移除。已在隔离环境验证，未发布。

2026-12-20 · REL019 [内置浏览器接管与交还](shared/rel019-tool-approval-and-file-protection/proposal.md#内置浏览器接管与交还)支持点击、滚动和底栏接管，阅读时保留控制权。已在开发版隔离验证，未发布。

2026-12-20 · REL016 [续聊摘要与来源](shared/rel016-context-compaction-fidelity/proposal.md#续聊摘要与来源)改进分段合并与工具状态校验，展开可读摘要后可按需查看来源。开发版已通过隔离验证，未发布。

2026-12-20 · REL018 [记忆整理与操作记录](shared/rel018-bot-memory-simplification/proposal.md#记忆整理与操作记录)减少创建回执，支持预览合并、精简和更新，并在本机补做一次保守整理。开发版已接入，未发布。

2026-12-20 · REL005 [紧凑搜索名录](shared/rel005-upstream-retirement-and-identity/proposal.md#紧凑搜索名录)将 Bot 名称和头像与侧栏对齐。已在隔离环境验证，未发布。

2026-12-20 · REL009 [新建 Bot 的默认头像](shared/rel009-bot-profile-and-collaboration-permissions/proposal.md#新建-bot-的默认头像)随机选择角色造型，优先避开已使用的造型。已通过本地专项验证，未发布。

2026-12-20 · REL002 [交接按测试文件去重](shared/rel002-release-and-issue-workflow/proposal.md#交接按测试文件去重)已接入开发分支，覆盖批量补验、历史耗时分配与逐项回执。RC11 沿用冻结流程，实际提速待后续发版验证。

2026-12-20 · [v0.2.4-rc.11](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.11) 已预发布。任务中心、例行任务、应用连接、浏览器与 Windows 更新改动见[验收记录](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.11-20261220.md#rc-发行结果)。

2026-12-20 · REL007 [应用中心首页与 MCP 管理](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#应用中心首页与-mcp-管理)支持按功能和连接状态查找应用，已在隔离环境验证。真实账号、安装和发布另验。

2026-12-20 · REL007 [MCP 应用详情分项展示](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#mcp-应用详情分项展示)覆盖七个内置服务和自定义 MCP，已完成隔离验证。真实账号、安装和发布另验。

2026-12-20 · REL005 [切换 Bot 时保持右侧栏展开](shared/rel005-upstream-retirement-and-identity/proposal.md#切换-bot-时保持右侧栏展开)已通过隔离验证，手动开合保留动效。安装与发布另验。

2026-12-20 · REL002 [RC11 应用管理与 GitHub](shared/rel002-release-and-issue-workflow/proposal.md#rc11-应用管理与-github)已在开发版接入两页更新亮点，跳过 RC10 时合并八项，旧任务待确认时优先。隔离验证通过，候选安装与发行另验。

2026-12-20 · REL012 [例行任务编辑页精简](shared/rel012-routine-scheduling-alignment/proposal.md#例行任务编辑页精简)在首屏编辑指令和时间，左下角可勾选静默运行。已有任务可点「让 Bot 修改」，带着引用到聊天中说明要求。已完成[隔离验证](shared/rel012-routine-scheduling-alignment/qa.md#让-bot-修改)，安装与发布另验。

2026-12-20 · REL012 [自动化机器人筛选](shared/rel012-routine-scheduling-alignment/proposal.md#自动化列表与日历)在列表和日历中按团队显示机器人。已完成[专项验证](shared/rel012-routine-scheduling-alignment/qa.md#机器人筛选按团队分组)，未发布。

2026-12-20 · REL007 [应用详情分项展示](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#应用详情分项展示)覆盖两批连接器与本机应用。已完成[隔离验证](shared/rel007-domestic-app-catalog-and-im-channels/qa.md#应用详情分项展示)，真实账号与安装发行另验。

2026-12-20 · REL012 [任务回执与聊天回复](shared/rel012-routine-scheduling-alignment/proposal.md#单次执行的工具审批)将 Bot 回复放在卡片下方，系统提示留在卡内。[隔离验证](shared/rel012-routine-scheduling-alignment/qa.md#任务回执与聊天回复)通过，安装与发布待验。

2026-12-20 · REL020 [WorkBuddy 与 TRAE CN 连接详情](shared/rel020-desktop-app-connections-and-checkin/proposal.md#workbuddy-与-trae-cn-连接详情)沿用 Qoder CN 的按项展开布局，保留独立权限和断开确认。[隔离验证](shared/rel020-desktop-app-connections-and-checkin/qa.md#workbuddy-与-trae-cn-连接详情)已通过，真实账号、安装与发行待验。

2026-12-20 · REL020 [WorkBuddy 冷启动与未执行提示](shared/rel020-desktop-app-connections-and-checkin/proposal.md#workbuddy-冷启动与未执行提示)已延长桌面就绪等待并区分未执行和回执丢失。[隔离验证](shared/rel020-desktop-app-connections-and-checkin/qa.md#workbuddy-冷启动与未执行提示)已通过，真实客户端和发行待验。

2026-12-20 · REL020 [Qoder CN 详情按项展开](shared/rel020-desktop-app-connections-and-checkin/proposal.md#qoder-cn-详情按项展开)分别显示签到和桌面会话，精简提示并增加断开确认。[隔离验证](shared/rel020-desktop-app-connections-and-checkin/qa.md#qoder-cn-详情按项展开)已通过，真实账号、安装和发布待验。

2026-12-20 · REL002 [Windows 更新时安装目录被占用](shared/rel002-release-and-issue-workflow/proposal.md#windows-更新时安装目录被占用)已在开发源码修正外部应用的工作目录，增加重启前检查和更新失败提示。隔离回归通过，实际新版本安装升级待验。

2026-12-20 · REL002 [后续 RC 交接与发版](shared/rel002-release-and-issue-workflow/cloud-rc-20261219.md#范围和等待条件)已调整增量补验、发布分流及后台归档。新流程线上耗时与安装验收待验证。

2026-12-20 · [v0.2.4-rc.10](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.10) 已预发布。保险库、旧任务、记忆整理、应用连接、审批和浏览器等变更及实测范围见[验收记录](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果)。

2026-12-20 · REL019 [Windows 浏览器引擎 0.45.1](shared/rel019-tool-approval-and-file-protection/qa.md#windows-浏览器引擎-0451)已在开发包验证控件观察、可见文字反馈与会话隔离，未发布。

2026-12-20 · REL002 [侧栏更新下载进度](shared/rel002-release-and-issue-workflow/proposal.md#侧栏更新下载进度)已在开发源码中显示进度环、百分比和就绪对勾，隔离界面已验证，安装与发布待验。

2026-12-20 · REL002 [更新弹框固定尺寸](shared/rel002-release-and-issue-workflow/proposal.md#发布说明与更新弹窗)已在开发版实现。说明与运行中任务可独立滚动，三种窗口下的隔离验证通过，未发布。

2026-12-20 · REL007 [腾讯会议目录分类](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#腾讯会议目录分类)已在开发版将腾讯会议从「公司」移到「会议」，列表和详情使用官方图标。[隔离验证](shared/rel007-domestic-app-catalog-and-im-channels/qa.md#腾讯会议目录分类)，未发布。

2026-12-20 · REL022 [GitHub 仓库可见范围与浏览器切换](shared/rel022-connector-capabilities-and-automation-reliability/proposal.md#github-仓库可见范围与浏览器切换)已做源码调整和[隔离验证](shared/rel022-connector-capabilities-and-automation-reliability/qa.md#github-仓库可见范围与浏览器切换)，真实账号、公司代理和安装版待验。

2026-12-20 · REL012 [旧任务升级确认](shared/rel012-routine-scheduling-alignment/proposal.md#旧任务升级确认)已在开发源码区分进度选择和本人授权。修改指令可先核对，待办与任务列表均可继续确认。[验收记录](shared/rel012-routine-scheduling-alignment/qa.md#旧任务升级确认)，未发布。

2026-12-20 · REL019 [允许一次的提交反馈](shared/rel019-tool-approval-and-file-protection/qa.md#允许一次的提交反馈)已在开发源码改为原按钮内显示，未发布。

2026-12-20 · REL005 [Bot 侧栏标题遮挡](shared/rel005-upstream-retirement-and-identity/qa-bot-overview-20261215.md#侧栏首行标题)已在开发源码修复，吸顶标签的渐变止于首行前。未发布。

2026-12-20 · REL019 [自动审批摘要动效](shared/rel019-tool-approval-and-file-protection/qa.md#自动审批摘要动效)已在开发源码实现。展开和收起时箭头与明细同步过渡，减少动态效果时即时切换。未发布。

2026-12-20 · REL018 [长期记忆筛选](shared/rel018-bot-memory-simplification/proposal.md#长期记忆筛选)已在开发源码统一 Bot 写入与手动整理对配置、连接状态和操作回执的判断。[隔离验证](shared/rel018-bot-memory-simplification/qa.md#长期记忆筛选)与真实模型、安装和发布分开记录。

2026-12-20 · REL006 [Codex 会话状态与可选插件](shared/rel006-native-cli-and-desktop-connections/qa.md#codex-会话状态与可选插件)已在开发源码区分最近轮次、活动线索与实时状态。隔离验证通过，真实账号和发行待验。

2026-12-20 · REL019 [GitHub 查询与本轮审批](shared/rel019-tool-approval-and-file-protection/proposal.md#github-查询与本轮审批)已接入本人仓库查询、同批只读操作的授权复用和可展开的审批摘要。[隔离验收](shared/rel019-tool-approval-and-file-protection/qa.md#github-查询与本轮审批)与真实账号、安装、发版分开记录。

2026-12-20 · REL020 [首次授权与按需恢复](shared/rel020-desktop-app-connections-and-checkin/proposal.md#首次授权与按需恢复)已接入三款应用。旧授权按原范围保留，桌面请求中检测到登录失效或换号时暂停自动启动。真实厂商和发行待验。

2026-12-20 · REL020 [连接诊断与签到授权](shared/rel020-desktop-app-connections-and-checkin/proposal.md#连接诊断与签到授权)已更新开发源码。连接查询和签到分开说明，审批详情隐藏空参数。真实模型及发行待验。

2026-12-20 · REL019 [内置浏览器稳定性与连续操作](shared/rel019-tool-approval-and-file-protection/proposal.md#内置浏览器稳定性与连续操作)已在本地实现，两套引擎均通过[隔离验证](shared/rel019-tool-approval-and-file-protection/qa.md#内置浏览器稳定性与连续操作)。保留默认引擎。服务重启用例超时，交接未通过，安装、内网和发布待验。

2026-12-20 · REL020 [三应用统一连接](shared/rel020-desktop-app-connections-and-checkin/proposal.md#三应用统一连接)支持一次选择签到与会话、按需启动及 WorkBuddy 主聊天只读授权。已做隔离验证，真实账号和发行待验。

2026-12-20 · REL014 [跨 Bot 审批动态行](shared/rel014-bot-exchange-timeline/proposal.md#跨-bot-审批动态行)在发起方聊天内更新审批结果，关联的超时重试提醒合并显示。已隔离验证，未发布。

2026-12-20 · REL020 [CodeAI 持续连接](shared/rel020-desktop-app-connections-and-checkin/codeai-window-20261218.md#codeai-持续连接)在关闭应用后保留权限，支持按需启动和离线回看。同源恢复和隔离验证已完成，真实客户端、安装与发行待验。

2026-12-19 · REL002 [云端 RC 期间的开发](../standards/README.md#云端-rc-期间的开发)已接入本地状态查询及交接提示。隔离测试已覆盖候选替换、快照损坏与开发分支前进，真实并行发版待验。

2026-12-20 · REL002 [升级后的更新亮点](shared/rel002-release-and-issue-workflow/proposal.md#升级后的更新亮点)已在本机开发版扩至七项，新增应用连接、Codex 状态、记忆筛选。固定页签配合动态「更多」，跨版时合并符合条件的未看亮点。独立服务与模拟桌面桥接已验证跳转、键盘、窄窗和重载去重，真实安装升级与发行待验。

2026-12-19 · REL012 [自动化列表与日历](shared/rel012-routine-scheduling-alignment/proposal.md#自动化列表与日历)已在开发版标明执行 Bot，保留聊天侧栏，取消自动化未读红点。[隔离验收](shared/rel012-routine-scheduling-alignment/qa.md#自动化列表与日历)不含安装或发布。

2026-12-19 · REL005 [保险库联系信息与逐次授权](shared/rel005-upstream-retirement-and-identity/proposal.md#保险库联系信息与逐次授权)已移除表单中的 Bot 选择区。本机 Pi 单聊中，所有 Bot 都可申请，每次使用仍需确认。隔离验收已通过，未发布。

2026-12-19 · REL012、REL018 共用[本机升级管理器](shared/rel012-routine-scheduling-alignment/qa.md#统一升级管理器)，沿用任务授权和记忆整理的既有记录。开发版专项隔离验证通过，安装与发行待验。

2026-12-19 · REL005 [聊天表格附件默认预览](shared/rel005-upstream-retirement-and-identity/proposal.md#聊天表格附件默认预览)已在本地实现。CSV 和 TSV 文件卡片主区域打开预览，右侧单独下载。隔离宽窄窗验证通过，未发布。

2026-12-19 · REL005 [保险库登录名称与子域名隔离](shared/rel005-upstream-retirement-and-identity/proposal.md#保险库登录名称与子域名隔离)已接入本地新增、编辑、搜索和填写流程，完成隔离账号验证，未发布。

2026-12-19 · REL005 [待发送图片内嵌输入框](shared/rel005-upstream-retirement-and-identity/proposal.md#待发送图片内嵌输入框)已在本地实现，完成单图、多图、悬浮移除和窄窗隔离验证，未发布。

2026-12-19 · REL018 [升级时一次性整理](shared/rel018-bot-memory-simplification/proposal.md#升级时一次性整理)已在开发源码接入，支持跳过首发版本后补做和 30 天内撤销。隔离服务与界面已验证，安装包及发行待验。

2026-12-19 · REL012 [本机旧任务静默升级](shared/rel012-routine-scheduling-alignment/proposal.md#本机旧任务静默升级)已在开发源码实现。可核实的旧任务在启动时恢复授权。更新亮点和待办提醒均进入「自动化」，仅列出需核对的任务，逐项接续进度和确认指令。[入口验收](shared/rel012-routine-scheduling-alignment/qa.md#在自动化处理旧任务)与[升级验收](shared/rel012-routine-scheduling-alignment/qa.md#本机旧任务静默升级)不含真实安装升级或发布。

2026-12-19 · REL012 [例行任务工具审批](shared/rel012-routine-scheduling-alignment/proposal.md#单次执行的工具审批)已在本地实现。同一次执行的审批、进度及最终报告共用一张卡片。隔离界面已验证，未发布。

2026-12-19 · REL002 [云端 RC 与发布提速](shared/rel002-release-and-issue-workflow/cloud-rc-20261219.md)已通过只读环境检查。[冻结后并行开发](shared/rel002-release-and-issue-workflow/cloud-rc-20261219.md#何时可以开发下一版)已隔离验证，完整候选演练、真实安装升级及并行收尾仍待发版验收。未开放跨 SHA 放行。

REL007 [应用详情中的连接器安装与存量升级](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#连接器独立更新原型)已在原应用面板的离线原型验证下载前确认与已有 CLI 复用提示，后续见[正式需求](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#连接器独立安装与更新)。未迁移或发布连接器。

2026-12-19 · [v0.2.4-rc.9](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.9) 已预发布。后台更新、记忆整理、飞书私聊、腾讯会议和桌面交互等变更及实测范围见[验收记录](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果)。

2026-12-18 · REL009 [技能操作回执](shared/rel009-bot-profile-and-collaboration-permissions/proposal.md#技能操作回执)已在本地实现。五种自动生效的技能操作使用独立卡片，保留原有审批、共享和撤销条件。隔离界面验证通过，未发布。

2026-12-18 · REL005 [单聊图标对齐](shared/rel005-upstream-retirement-and-identity/proposal.md#单聊图标对齐)已在本地实现。三种宽度下表情、审批盾牌、状态头像与输入框加号中心对齐，未发布。

2026-12-18 · REL005 [资料库文件移除与删除](shared/rel005-upstream-retirement-and-identity/proposal.md#资料库文件移除与删除)已在本地实现。移除只隐藏本机列表项，确认删除只清理未被其他消息或任务使用的 Bot 附件副本。191 项测试和隔离页面验证通过，未发布。

2026-12-18 · REL019 [浏览器缺陷单检查](shared/rel019-tool-approval-and-file-protection/qa.md#浏览器缺陷单检查)、REL021 [中文操作草稿](shared/rel021-model-context-budget/qa.md#中文操作草稿)已进入开发源码，真实内网和发行另验。

2026-12-18 · REL019 [Windows 内置浏览器静默启动](shared/rel019-tool-approval-and-file-protection/proposal.md#windows-内置浏览器静默启动)已在本地修复。隔离冷启动和重开均未发现新终端，真实内网、安装和发版待验。

2026-12-18 · REL012 [定时任务失败由执行 Bot 汇报](shared/rel012-routine-scheduling-alignment/proposal.md#定时任务失败由执行-bot-汇报)已在开发源码实现。审批超时可核对任务指令并单独确认重跑。大总管仅对持续或跨 Bot 故障作本地汇总。[隔离验收](shared/rel012-routine-scheduling-alignment/qa.md#失败提醒与重跑)，尚未安装或发布。

2026-12-18 · REL018 [整理记忆](shared/rel018-bot-memory-simplification/memory-review-20261218.md)已在开发源码支持本 Bot 记忆的移除建议、勾选确认与撤销。隔离服务和界面已验证，真实模型、安装和发布待验。

2026-12-18 · REL020 [CodeAI 详情页单按钮连接](shared/rel020-desktop-app-connections-and-checkin/codeai-window-20261218.md#详情页单按钮连接)已在开发源码合并连接入口。真实客户端、安装及发布待验。

2026-12-18 · REL005 [多条引用逐条批注](shared/rel005-upstream-retirement-and-identity/proposal.md#多条引用逐条批注)已在单聊、群聊实现，定向测试和隔离组件预览通过，未发布。

2026-12-18 · RC8 后，REL020 [CodeAI 窗口定位修复](shared/rel020-desktop-app-connections-and-checkin/codeai-window-20261218.md#启动后窗口定位修复)覆盖原卡片打开和项目历史补查。已在隔离窗口验证，真实客户端、安装与发布待验。

2026-12-18 · [REL006 Codex 会话名称与窗口可见性](shared/rel006-native-cli-and-desktop-connections/qa.md#codex-会话名称与窗口可见性)已开发，区分共享运行状态、历史保存和桌面显示。真实窗口同步与发布待验。

2026-12-18 · REL005 [例行任务整行悬浮](shared/rel005-upstream-retirement-and-identity/proposal.md#例行任务整行悬浮)已完成隔离验证，未发布。

2026-12-18 · [REL007 飞书主动私聊与定时通知](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#飞书主动私聊与定时通知)已实现并隔离验证，真实投递和发行待验。

2026-12-18 · REL024 [待办列表滚动条占位](desktop/rel024-bot-action-inbox/qa.md#待办列表滚动条占位)已修复，隔离验证通过，未发布。

2026-12-18 · REL005 [主管异常报告未读](shared/rel005-upstream-retirement-and-identity/proposal.md#主管异常报告未读)已修复内部报告导致头像常驻蓝点的问题，含旧标记清理。隔离验证通过，未发布。

2026-12-18 · REL002 [应用内准备更新与任务保护](shared/rel002-release-and-issue-workflow/update-stage-20261218.md)已接入开发源码，完成隔离界面、模拟更新源和小型 NSIS 夹具验证。完整候选、真实跨版本安装与发行待验。

2026-12-18 · REL005 [聊天表格复制按钮留白](shared/rel005-upstream-retirement-and-identity/proposal.md#表格复制按钮留白)已修复并通过隔离界面验证，未发布。

2026-12-18 · RC8 后，REL007 [华为云桌面接入验证](shared/rel007-domestic-app-catalog-and-im-channels/qa.md#华为云桌面接入验证)停留在隔离原型。REL020 [果办云端会话操作](shared/rel020-desktop-app-connections-and-checkin/qa.md#果办云端会话操作)已接入开发源码并用模拟数据验证，未发布。

2026-12-18 · REL005 [单聊初始化期间的引导](shared/rel005-upstream-retirement-and-identity/proposal.md#单聊初始化期间的引导)已在 Pi 首次请求前接收本轮文字追问，保留主动排队和取消。已完成隔离验证，未随 RC8 发布。

2026-12-18 · REL005 [例行任务右键删除确认](shared/rel005-upstream-retirement-and-identity/proposal.md#例行任务右键删除确认)在 Bot 详情「动态」页使用应用内弹框，已做隔离验证，未发布。

2026-12-18 · REL005 [始终允许管理弹框](shared/rel005-upstream-retirement-and-identity/proposal.md#始终允许管理弹框)在 Bot 侧栏汇总已有工具和命令授权，支持查看范围并确认撤销。已做隔离验证，未随 RC8 发布。

2026-12-18 · [v0.2.4-rc.8](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.8) 已预发布。待办、审批、记忆、定时任务和连接应用等变更及实测范围见[验收记录](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果)。

2026-12-18 · REL020 [CodeAI 窗口与 Codex 原会话跳转](shared/rel020-desktop-app-connections-and-checkin/codeai-window-20261218.md)已完成开发与隔离验证，CodeAI 窗口按能力适配升级。真实桌面客户端、新版升级及发行待验。

2026-12-18 · REL020 [果办云端只读与本地停止](shared/rel020-desktop-app-connections-and-checkin/qa.md#果办云端只读与本地停止)已在源码实现并通过隔离测试。回收站因关联影响无法确认而拦截。尚未真实联调或发布。

2026-12-18 · REL007 [华为云 WeLink 桌面核查与会议原型](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#华为云-welink-桌面核查与会议原型)已完成本机协议登记核对及模拟群路由、会议验证，未接入真实服务。

2026-12-18 · REL005 [简洁模型菜单第二次收窄](shared/rel005-upstream-retirement-and-identity/qa-model-menu-compact-20261215.md#第二次收窄)从 288px 调整到 256px。209 项定向测试及五组隔离界面通过，未发布。

2026-12-17 · REL012 [对话创建任务的进度](shared/rel012-routine-scheduling-alignment/proposal.md#对话创建任务的进度)支持保存初始进度，拦截常见的辅助文件写入，任务卡显示存储说明。已在本机隔离环境验证，未发布。

2026-12-17 · REL005 [添加授权草稿](shared/rel005-upstream-retirement-and-identity/qa-working-folder-dialog-20261215.md#添加授权草稿)已在本地实现。工作文件夹可回到当前 Bot 聊天预填只读申请，保留原草稿，用户手动发送。204 项定向测试及三种窗口隔离验证通过，未发布。

2026-12-17 · REL007 [飞书多维表格](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#飞书多维表格)接入本地 Pi Bot 和指定飞书私聊。隔离验证通过，真实权限、安装和发行待验。

2026-12-17 · REL005 [发送气泡稳定性](shared/rel005-upstream-retirement-and-identity/proposal.md#发送气泡稳定性)已在本地修复。隔离 Chrome 确认单条消息仅播放一次入场动画，未发布。

2026-12-17 · REL005 [新 Bot 设置引导](shared/rel005-upstream-retirement-and-identity/proposal.md#新-bot-设置引导)已区分自由输入和明确设置。专项测试和隔离浏览器验证通过，未安装或发布。

2026-12-17 · REL007 [应用目录标题](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#应用目录标题)移除重复说明，调整搜索框高度和聚焦外圈，定向测试通过，未发布。

2026-12-17 · REL012 [本机任务的授权来源](shared/rel012-routine-scheduling-alignment/proposal.md#本机任务的授权来源)已在开发环境实现，新建时登记已确认的任务，旧任务可在详情逐项确认。隔离验证通过，未发布。

2026-12-17 · REL020 [果办 OfficeAce 独立连接](shared/rel020-desktop-app-connections-and-checkin/qa.md#果办-officeace-独立连接) 已在开发源码接入本地会话和任务回查，隔离验证通过。真实厂商窗口与发布待验。

REL020 · 2026-12-17 [CodeAI 新会话任务结果与登记](shared/rel020-desktop-app-connections-and-checkin/codeai-outcomes-20261217.md)已实现并隔离验证，待真实客户端与发行验收。

2026-12-17 · REL019 [聊天里的自动审批摘要](shared/rel019-tool-approval-and-file-protection/qa.md#聊天里的自动审批摘要)已在开发环境实现。连续的已处理审批可展开查看，待确认的操作保持单独展示，未发布。

2026-12-17 · REL007 [飞书扫码与本人配对](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#飞书扫码与本人配对)进入开发源码。飞书保留手动配置，微信与飞书在可核验时配对扫码人。真实平台授权与发行另验。

2026-12-17 · REL005 [新 Bot 设置提示](shared/rel005-upstream-retirement-and-identity/proposal.md#新-bot-设置提示)已更新简体中文标签和输入框提示，隔离验证通过，未发布。

2026-12-17 · REL018 [记忆阅读与编辑](shared/rel018-bot-memory-simplification/memory-editor-20261217.md)已在开发源码实现。常用内容与主题分区阅读，私有文档和共享条目均可直接编辑并确认保存。范围说明移至页签旁的问号，两个阅读页共用「完成」按钮。定向测试和隔离界面验证通过，未安装或发布。

2026-12-17 · REL012 [定时任务回执与回复](shared/rel012-routine-scheduling-alignment/proposal.md#定时任务回执与回复)已在开发源码实现。任务状态和 Bot 回复分开呈现，可在主聊天展开执行时间线。[隔离验证](shared/rel012-routine-scheduling-alignment/qa.md#定时任务回执与回复)已完成，未安装或发布。

2026-12-17 · REL005 [工具来源与授权回执](shared/rel005-upstream-retirement-and-identity/proposal.md#工具来源与授权回执)区分连接器、本机工具及浏览器，单条回执可直接展开。本地实现与隔离验证通过，尚未发布。

2026-12-17 · REL007 [飞书长连接启动](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#飞书长连接启动)已修复打包产物中的 SDK 加载并细分错误提示。隔离打包验证通过，真实平台与发行另验。

2026-12-17 · REL007 [消息渠道状态查询](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md#消息渠道状态查询)已在开发源码实现。桌面聊天可查询 QQ、微信、飞书的连接及当前 Bot 接待情况。隔离验证通过，真实平台和发版另验。

2026-12-17 · REL005 [跨页面授权提醒](shared/rel005-upstream-retirement-and-identity/proposal.md#跨页面授权提醒)已在本地接入浮窗、离开补提醒、桌面通知与收件箱计数。隔离验证通过，未发布。

2026-12-17 · REL007 [应用详情精简](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md)移除通用 Bot 使用名单，保留 CodeHub 原授权区及已有访问限制。已做隔离验证，尚未发布。

2026-12-17 · REL007 [QQ 消息扩展](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md)已在开发源码接入群聊 @、多媒体及私聊例行结果推送。已做隔离验证，真实平台与发行另验。

2026-12-17 · REL005 [单条工具授权详情](shared/rel005-upstream-retirement-and-identity/proposal.md#单条工具授权详情)已在本地实现。已处理的单条工具回执点一次「详情」即可查看原始记录，保留卡片样式和授权规则。隔离验证通过，尚未发布。

2026-12-17 · REL022 [远程 MCP 网络诊断与恢复](shared/rel022-connector-capabilities-and-automation-reliability/mcp-network-20261217.md)和[工具卡片修复](shared/rel022-connector-capabilities-and-automation-reliability/mcp-card-20261217.md)已做隔离验证，尚未发版。

2026-12-17 · REL002 [发布验证与返工记录](shared/rel002-release-and-issue-workflow/proposal.md#发布验证与返工记录)已在开发工作区接入[并行开发交接](shared/rel002-release-and-issue-workflow/proposal.md#并行开发交接)、推送前核对、CI 并行和耗时记录，补充了[项目规范保护](../standards/README.md#项目规范保护)要求。远端执行与下次实际发布待验。

2026-12-17 · [v0.2.4-rc.7](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.7) 已预发布。Git 操作回执、未读提醒、定时任务和连接应用等变更及实测范围见[验收记录](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果)。

2026-12-17 · REL022 [GitHub MCP 网络](shared/rel022-connector-capabilities-and-automation-reliability/github-mcp-network-20261217.md)已在开发源码支持 Windows 系统代理与 PAC、区分认证和网络异常、保留已保存密钥重新检测。已做隔离验证，未发布。

2026-12-17 · REL022 [Git 操作回执](shared/rel022-connector-capabilities-and-automation-reliability/git-receipts-20261217.md)已在个人聊天接入本地 Git 拉取、推送和冲突结果。隔离验证通过，真实远端与发行另验。

2026-12-16 · REL005 [未读提醒浮条](shared/rel005-upstream-retirement-and-identity/qa.md#未读提醒浮条)已本地实现并完成隔离验证。主聊天用一行回顾上次提问，保留原未读分割线，未安装或发布。

2026-12-16 · REL021 [Pi 回复中的操作草稿](shared/rel021-model-context-budget/proposal.md#pi-回复中的操作草稿)已在本地增加流式前缀识别，复用无正文补答，并修复 CLI 检查期间过期回执遗漏。[隔离验收](shared/rel021-model-context-budget/qa.md#操作草稿与流式正文)通过，原模型现场未复验，未发布。

2026-12-16 · REL018 [记忆写入与任务状态](shared/rel018-bot-memory-simplification/internal-write-20261216.md)已在开发源码分开处理，普通文件工具保护内部路径，指定主题复用记忆工具。已用隔离 Pi 会话验证，未发布。

2026-12-16 · REL012 [主聊天任务交互卡](shared/rel012-routine-scheduling-alignment/proposal.md#主聊天任务交互卡)已在本地实现。任务提问和授权卡内显示来源与处理状态，保留原地展开的执行记录。[隔离验收与截图](shared/rel012-routine-scheduling-alignment/qa.md#主聊天任务交互卡)已记录，尚未发布。

2026-12-16 · REL006 [Codex 续接与写入占用](shared/rel006-native-cli-and-desktop-connections/qa.md#codex-续接与写入占用)已进入开发源码。任务卡区分未发送、执行失败和状态未核实。Desktop 内置引擎已在隔离目录复现占用并验证释放后续接，真实账号和发行另验。

2026-12-16 · REL022 [WeLink 邮件原地展开](shared/rel022-connector-capabilities-and-automation-reliability/welink-query-cards-20261216.md#邮件原地展开)已进入开发源码并完成隔离验证。正文在原条目中展开，同一邮件串共用标题。真实内网及发行待验。

2026-12-16 · REL012 [定时任务回到 Bot 主聊天](shared/rel012-routine-scheduling-alignment/proposal.md#2026-12-16-定时任务回到-bot-主聊天)已在本地实现。侧栏在原 Bot 行显示任务状态，主聊天卡片内查看进度、结果和执行记录。[隔离验收](shared/rel012-routine-scheduling-alignment/qa.md#定时任务的侧栏与主聊天)完成，尚未发布。

2026-12-16 · REL005 [流式回复稳定性](shared/rel005-upstream-retirement-and-identity/evidence/stream-stability-20261216/README.md)已在本地实现，改善文字换行、滚动跟随和表格、代码块生成时的跳动。256 项定向测试及隔离 Chrome 采样通过，尚未发布。

2026-12-16 · REL022 [WeLink 多会话嵌套卡片与补查](shared/rel022-connector-capabilities-and-automation-reliability/welink-query-cards-20261216.md#白底嵌套结果与补查)已实现并通过隔离专项验证。单会话、邮件保持独立，尚未发布。

2026-12-16 · REL005 [Daylight 下的 Bot 回复气泡](shared/rel005-upstream-retirement-and-identity/evidence/daylight-bubble-20261216/daylight.png)按参考图调整灰色渐变，顶部 `#F2F2F2`、中部 `#F0F0F0`、底部 `#EFEFEF`。保留原有聊天背景、用户气泡及其他主题。43 项定向测试和[隔离 Chrome 检查](shared/rel005-upstream-retirement-and-identity/evidence/daylight-bubble-20261216/result.json)通过，尚未发布。

2026-12-16 · [REL012 通用例行任务变更卡](shared/rel012-routine-scheduling-alignment/proposal.md)已进入开发源码。本机同一 Bot 可分组新建和修改，待确认时工具等待决定，结果按项管理。[隔离验收](shared/rel012-routine-scheduling-alignment/qa.md)，尚未发版。

2026-12-16 · REL005 [Grok Bot 本地迁移](shared/rel005-upstream-retirement-and-identity/evidence/grok-local-import-20261216/README.md) 已实现中英文迁移提示词并移除在线迁移和桌面 cloudflared 依赖。已通过隔离 Windows 打包与迁移专项验证，尚未发布。

2026-12-16 · REL002 [发布说明与更新弹窗](shared/rel002-release-and-issue-workflow/proposal.md#发布说明与更新弹窗)已在本地接入开发交接、清单复核、正文与应用内历史生成、分类展开及发布前渲染检查。隔离验证通过，真实候选和发行另验。

2026-12-16 · [v0.2.4-rc.6](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.6) 已预发布。Bot 动态与主题、WeLink 会话、员工助手、签到启动与反馈网络的 Windows 和安装升级结果见[验收记录](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.6-20261216.md#rc-发行结果)。正式版仍为 v0.2.3。

2026-12-16 · REL020 [安装版代理启动检查](shared/rel020-desktop-app-connections-and-checkin/qa.md#安装版代理启动检查)修复 TRAE CN、Qoder CN 在工具挂载前退出和旧失败缓存的问题。已验证隔离双查询和签到例行，尚未发布。

2026-12-16 REL022 [WeLink 多会话查询与正文](shared/rel022-connector-capabilities-and-automation-reliability/welink-query-cards-20261216.md)已完成服务端及隔离联合验证，保留原聊天卡片和审批流程。内网、安装及发行另验。

2026-12-16 · REL022 [WeLink 会话卡片与正文](shared/rel022-connector-capabilities-and-automation-reliability/communication-threads-ui-20261216.md)已在本地支持单会话折叠、跨会话汇总、邮件串和按需查看正文。草稿独立确认，内网验收与发布另计。

2026-12-16 · REL005 [「我的主题」配色与材质](shared/rel005-upstream-retirement-and-identity/qa-my-themes-20261216.md) 已在本地实现。隔离 Chrome 已检查 8 款主题的 24 种材质组合、左栏与多行输入效果。尚未发布。

2026-12-16 · REL005 [Bot 右栏四页签](shared/rel005-upstream-retirement-and-identity/evidence/bot-four-tabs-20261216/README.md) 已在本地拆分动态、资料库、电脑与设置。默认进入动态，例行任务与应用会话集中展示。已通过定向测试和中英文隔离验证，尚未发布。

2026-12-16 · REL002 [开发交接与发布收尾](shared/rel002-release-and-issue-workflow/release-reliability-20261207.md#rc5-后的开发交接与收尾)补充跨模块选测、权限夹具及并行验证服务隔离，增加 Windows 批量暂存、范围校验和推送后接续。隔离验收结果见专项记录，未执行新版本发布。

2026-12-16 REL022 [WeClaw 桌面会话与任务](shared/rel022-connector-capabilities-and-automation-reliability/weclaw-desktop-20261216.md)已增加当前账号历史、模型偏好、网关事件及等待项取消。隔离验证与内网实机、发行分开记录。

2026-12-16：[v0.2.4-rc.5](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.5) 已公开为预发布；设置与聊天、通讯、独立签到、记忆、用量和审批增量的准确候选、Windows、安装及双来源升级见[发行结果](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果)。表格原型、未开放邮件和真实企业环境边界继续单列，正式 latest 保持 v0.2.3。

2026-12-16 · REL005 [应用任务卡首轮产品验证](shared/rel005-upstream-retirement-and-identity/evidence/application-tasks-20261216/README.md) 已接入聊天卡、概览已加载会话及只读详情。原应用精确跳转和控制待核验，尚未发布。

2026-12-16：REL005 [应用任务卡与会话入口高保真](shared/rel005-upstream-retirement-and-identity/design/application-session-card-20261216/README.md)完成聊天任务卡、概览会话列表及统一详情设计，覆盖 Coding Agent、WorkBuddy、TRAE、员工助手四种示例状态。七组隔离原型流程、宽窄与深浅主题及范围 Lint 通过；待用户评审，未修改产品、创建真实会话或发布，原型不作为连接器生产能力证明。

2026-12-16 · REL005 已确认[会话详情的原应用入口](shared/rel005-upstream-retirement-and-identity/design/application-session-card-20261216/open-original-session.md)。查看会话保留在 AI Bot 内，精确跳转入口位于详情标题栏，产品待实施。

2026-12-16：REL005 [网页链接单行浮层方案](shared/rel005-upstream-retirement-and-identity/design/url-hover-card-20261216/README.md)已按用户要求记录 GrokBot 风格的紧凑地址、地球图标与外链箭头，保留原悬停／键盘／触屏、定位和真实链接，继续仅本地解析 URL。当前仅文档和既有参考图，待开发；未制作新原型、未修改产品或开展实施验收。

2026-12-16：REL005 [聊天生成文件卡片](shared/rel005-upstream-retirement-and-identity/design/file-attachment-card-20261216/README.md)已在本地接入。普通附件单独纵向展示，优先显示交付时的实际大小。旧消息缺失大小时显示类型。详见[实测和未通过项](shared/rel005-upstream-retirement-and-identity/evidence/file-attachment-card-20261216/README.md)。本机文件符号链接权限阻断两项服务端用例，尚未完成整体验收或发布。

2026-12-16：[v0.2.4-rc.5 准备与验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md)已获授权，指定 UI 聊天完成。整合已实现增量，表格卡片原型和未开放的生产邮件能力不算交付；完整 Windows、安装及 RC4／v0.2.3 升级尚待本轮认证，尚未发布。

2026-12-16：REL005 [全局设置与右栏独立](shared/rel005-upstream-retirement-and-identity/qa-settings-right-panel-20261216.md)去掉打开设置时关闭右栏的四项状态联动。272 项相关回归和五组真实浏览器通过，保留页签、展开、滚动和聊天宽度；完整交接以专项结果和摘要为准。未更新安装版或发布。

2026-12-16：REL005 [Markdown 表格独立卡片方案与高保真](shared/rel005-upstream-retirement-and-identity/design/markdown-table-card-20261216/README.md)完成 GrokBot 参考分析及可点击原型：正文气泡与白色表格卡片分开。复制方式按用户确认只保留表格富文本与 Markdown，去掉 HTML 源码复制，CSV 与固定展开保留；已同步方案和高保真。七项隔离原型流程、宽窄界面及范围 Lint 见专项记录；[正式组件与隔离验证](shared/rel005-upstream-retirement-and-identity/evidence/markdown-table-card-implementation-20261216/README.md)已接入分体菜单和本地剪贴板后备。未安装或发布。

2026-12-16：REL022 [WeLink 通信卡片](shared/rel022-connector-capabilities-and-automation-reliability/communication-cards-20261216.md)已完成四场景本地实现、119 项关联回归、最终 20 项专项、八组实际浏览器及独立 UI 构建，保留原确认与能力限制。标准交接受两处本轮未修改的 UI 文件三项守卫阻断，准确范围和指纹见专项原件；内网所需材料见[五项清单](shared/rel022-connector-capabilities-and-automation-reliability/welink-mail-evidence-request-20261216.md)。未更新安装版或发布。

2026-12-16 · REL007 [微信、QQ、飞书迁入「应用 → 即时通讯」](shared/rel007-domestic-app-catalog-and-im-channels/qa.md#即时通讯入口)，设置搜索保留跳转。三家登录与配对已在隔离环境复验，真实账号和发行待验。

2026-12-15 界面精简：REL007／REL003 根据截图反馈减少默认扫码操作，将三行 CLI 路径及手动转交默认折叠；[宽窄窗及登录全流程复验](shared/rel007-domestic-app-catalog-and-im-channels/welink-login-compact-20261215.md)已完成，未发布，标准交接以专项实际结果为准。

2026-12-15 追加：REL007／REL003 [一键扫码登录](shared/rel007-domestic-app-catalog-and-im-channels/welink-login-20261215.md)同步 EchoBuddy 新增流程，正式反馈入口支持图片二维码、独立复核、重生成／取消、浏览器／命令行后备与过期恢复。真实 Windows 替身与 Electron 截图已完成，登录不自动发送反馈；交接回执及真实公司网络／账号待验范围见专项，未发布。

2026-12-15：REL020 [独立签到与个人文件任务分离](shared/rel020-desktop-app-connections-and-checkin/independent-checkin-implementation-20261215.md)已接入 TRAE／Qoder 的浏览器授权、凭据轮换和 HTTP 签到，同卡分别连接签到与 Desktop。三家移除内置 CSV 写入和补写，保留个人指令与既有文件。三家 Pi 隔离链路、24 组最终界面、类型及实际服务包启动通过；标准交接受三项并行 UI 公共守卫阻断，余下检查和真实厂商／安装边界见[验收记录](shared/rel020-desktop-app-connections-and-checkin/qa-independent-checkin-20261215.md)。未更新安装版或发布。

2026-12-15：REL009 [角色设定更新提示明确化](shared/rel009-bot-profile-and-collaboration-permissions/qa-receipt-role-status-20261215.md)单独更新角色设定时明确显示「角色设定已更新」，原文与差异继续在详情中；其他字段、主标题计数及撤销保留。31项定向、四组中英文宽窄实际组件流程及语言检查通过；准确标准交接和未验边界见专项记录，未更新安装版或发布。

2026-12-15：REL018 [内部记忆读取](shared/rel018-bot-memory-simplification/internal-read-20261215.md#当前结论)补齐指定主题正文、分页与版本校验，调整 Pi／原生 MCP 指引，并在电脑授权前纠正内部记忆误调用。实现、真实 Pi／MCP、最终工具 267 项、类型和独立服务打包通过；24 文件收尾记录保留，3 条公共界面守卫阻塞整体交接，完整 Windows／安装另验。本增量未更新安装版或发布。

2026-12-15：REL009 [资料更新回执移除职务副标题](shared/rel009-bot-profile-and-collaboration-permissions/qa-receipt-job-label-20261215.md)仅在对象区保留头像和名称，实际职务数据、变更详情、撤销和创建介绍保留。27项定向与四组独立前端流程通过；完整服务启动失败、加载失败原件及标准交接见专项记录，未更新安装版或发布。

2026-12-15：REL007／REL003 [WeLink CLI 定位与安装同步](shared/rel007-domestic-app-catalog-and-im-channels/welink-cli-20261215.md)已补齐两个入口的自定义安装发现、手动选择／回退和内网固定来源安装，并记录 AIHUB 的安装与扫码分析。22 项 Node、八组真实组件、Windows 合成 exe 与独立服务包通过；33 文件交接受独立 UI 的三项公共守卫失败阻断，未就绪。真实内网下载、账号、安装和发布另验。

2026-12-15：REL009 [资料回执执行者去重](shared/rel009-bot-profile-and-collaboration-permissions/qa-receipt-executor-20261215.md)按 Bot ID 隐藏自身修改的底部重复身份行及分隔线，保留跨 Bot 来源、详情与撤销。25项定向与四组实际界面通过；标准交接及公共守卫失败以专项回执为准，未更新安装版或发布。

2026-12-15：REL005 [文本附件内嵌输入框](shared/rel005-upstream-retirement-and-identity/qa-pasted-text-composer-20261215.md)按确认高保真实施窄条、单一外框及浅底色，保留完整草稿、展开、独立移除和原发送。109 项定向、五组中英文宽窄实际流程及设计对照通过，窄屏摘要已修正；准确标准交接及公共守卫失败见专项回执。未更新安装版或发布。

2026-12-15：REL022 [WeLink 邮件工具与存储](shared/rel022-connector-capabilities-and-automation-reliability/welink-mail-20261215.md)已实现结构化预览／正文、累计预算、原 Bot 确认、持久发送记录和受管附件。最新 53 项专项、实际 Pi／MCP、新进程备份恢复、类型／Lint、独立邮件包及补验完整服务启动通过；34 文件与六份依赖指纹稳定。准确交接仍受三项公共 UI 守卫阻塞，原失败及补验分别保留。生产发送、下载和后台读取仍待[内网协议核查](shared/rel022-connector-capabilities-and-automation-reliability/welink-mail-intranet-check-20261215.md)，本批不发版。

2026-12-15：REL010 [Token用量构成](settings/rel010-token-usage/qa-composition-20261215.md)已按选定图稿实现Bot选择、统一周期、构成条及模型占比；93项定向、八组隔离布局与几何／状态验证通过。源码交接在独立WeLink服务端测试返回类型处停止，文档交接另有其他文件的剪贴板及大小守卫失败，未就绪；中间类型通过与历史失败各留原件，本项未更新安装版或发布。

2026-12-16 · REL019 [定时查询、内网登录与浏览器交接](shared/rel019-tool-approval-and-file-protection/qa-browser-20261216.md)已完成本地实现与隔离检查。真实内网、安装和发行待验证。

2026-12-15：REL019 [历史授权与模型否决转人工](shared/rel019-tool-approval-and-file-protection/qa-auto-review-20261215.md)补全 Pi 的用户指令来源、工具定义和审核期间变更检查；模型未通过时交还人工单次决定，既有保护保留。283 项定向、隔离五场景、类型与范围 Lint 通过；附件组件大小守卫独立失败保留，标准交接以专项最终回执为准。未更新安装版或发布。

2026-12-15：REL005 [审批卡操作栏与 Codex 来源核对](shared/rel005-upstream-retirement-and-identity/qa-approval-action-footer-20261215.md)将取消本轮放左、原决定放右，只在有实际记录时显示详情。104 项定向与四组真实组件验证通过；只读核对确认截图请求混用电脑文件与 Codex 连接器，真实权限含义保留。当前交接和模拟／真实边界见专项最终状态，未更新安装版或发布。

2026-12-15：REL022 [WeClaw 原生协议续接](shared/rel022-connector-capabilities-and-automation-reliability/weclaw-protocol-20261215.md)补齐分组 requestContext、实际受理／排队回执和创建登记区分。1,145 项关联及其他关键契约、类型／Lint／构建／服务包十项通过，23 文件指纹稳定；标准交接仍受三项独立 UI 公共守卫阻断。生产 Chat 身份、后台触发及真实厂商写入待核查，未更新安装版或发布。

2026-12-15：REL005／REL018 [记忆范围同窗页签](shared/rel005-upstream-retirement-and-identity/qa-memory-scope-tabs-20261215.md)将本 Bot／所有 Bot 放在固定标题区，默认本 Bot，保留两侧草稿和滚动，复用原共享管理器及访问范围。59 项定向、四组实际窗口流程通过；标准交接及准确范围指纹以专项最终状态为准，原始失败保留。未更新安装版或发布。

2026-12-15：REL005／REL018 [记忆说明后续精简](shared/rel005-upstream-retirement-and-identity/qa-memory-header-20261215.md#后续去掉重复范围标题--2026-12-15)去掉「仅这个 Bot」重复可见行，正文从「常用内容」开始，保留私有无障碍名称、编辑与共享。42 项定向及两组中英文宽窄界面通过；当前范围交接及待验边界见专项后续最终状态，旧原件保留。未更新安装版或发布。

2026-12-15：REL005 [记忆说明移至标题区](shared/rel005-upstream-retirement-and-identity/qa-memory-header-20261215.md)将原说明放在 Bot 名称下方并随标题固定，正文去重。37 项定向、完整类型、范围 Lint 及四组中英文宽窄／短窗实测通过；标准交接仍被两处并行 UI 文件的三项公共守卫阻断，未就绪。原件及当前范围以专项最终状态为准，未更新安装版或发布。

2026-12-15：REL022 [WeClaw Desktop 兼容修复](shared/rel022-connector-capabilities-and-automation-reliability/weclaw-desktop-compatibility-20261215.md)已补可信宿主发现、复合分组映射及准确错误；1,038 项相关回归、类型、Lint、独立 bundle 通过，15 文件指纹稳定。标准交接受另外两处 UI 文件的三项公共守卫失败阻塞，未就绪。多组发送与当前厂商原生登记仍待[内网协议核查](shared/rel022-connector-capabilities-and-automation-reliability/weclaw-intranet-check-20261215.md)，未更新安装版或发布。

2026-12-17 · REL005 [工作文件夹弹窗尺寸](shared/rel005-upstream-retirement-and-identity/proposal.md#概览工作文件夹弹窗--2026-12-15)已固定。授权列表展开和收起时外框与按钮不移动，两段说明可悬停或聚焦标题旁的问号查看。四种窗口隔离验证通过，尚未发布。

2026-12-15：REL005 [概览工作文件夹弹窗](shared/rel005-upstream-retirement-and-identity/qa-working-folder-dialog-20261215.md)复用原文件／授权编辑器，保留背景概览、聊天和滚动，修复遮罩关闭的焦点返回。111 项定向及六组实际界面通过；标准交接前置已知桌面消费者仍有一项独立失败，后续必需检查未执行，源码未就绪。后续已修复原型清理 Lint，完整 Lint 与三个清理场景通过，两处并行资料库菜单守卫的只读复核及补充回执见[清理补记](shared/rel005-upstream-retirement-and-identity/evidence/working-folder-dialog-20261215/cleanup-lint-fix-20261215/result.md)。原记录保留；未更新安装版或发布。

2026-12-15：REL005 [概览例行任务右键菜单](shared/rel005-upstream-retirement-and-identity/qa-routine-context-menu-20261215.md)按参考图加入暂停／继续、编辑及分隔后的红色删除，保留原开关、编辑与删除确认。32 项定向及六组实际界面通过；关联回归 2,768 项通过，一项此前独立桌面文案断言失败，源码标准交接未就绪。实际回执和当前指纹见专项最终状态；未更新安装版或发布。

2026-12-15：REL005 [模型菜单收窄与连接图标](shared/rel005-upstream-retirement-and-identity/qa-model-menu-compact-20261215.md)将简洁菜单由 324px 收至 288px，恢复连接图标及原有图标覆盖，保留模型、图片状态、勾选和账号管理。140 项定向及五组实际界面通过；固定副本关联回归 2,968 项通过，一项独立桌面状态断言失败，同环境撤回菜单改动仍复现，源码标准交接未就绪。原件及当前文件指纹见专项最终状态；未更新安装版或发布。

2026-12-15：REL005 [资料库移除「主聊天」标签](shared/rel005-upstream-retirement-and-identity/qa-library-main-label-20261215.md)仅隐藏持续聊天的来源说明，保留文件、历史来源、下载及表格预览。七项定向、四组实际界面及九项标准源码检查通过，关联批次 208 文件／2,756 项通过；文档与最终文件指纹以专项最终状态为准，本项未更新安装版或发布。

2026-12-15：[v0.2.4-rc.4](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.4) 已公开为预发布，正式 latest 保持 v0.2.3。Bot 概览／搜索、Coding Agent 原会话、桌面连接、记忆上下文和明确授权签到增量的准确候选、Windows 与安装／双来源升级见 [本次发行](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。真实账号及未实现能力继续另列。

2026-12-15：[v0.2.4-rc.4 准备与验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md)已获授权，三个指定聊天均结束。整合当前已交接增量；尚未发布，完整 Windows、真实安装及 RC3／v0.2.3 自动升级由本轮认证，原失败证据保留。

2026-12-15：REL005 [Bot 概览与统一弹窗](shared/rel005-upstream-retirement-and-identity/qa-bot-overview-20261215.md)按用户选定「任务在前」本地实施：三页签、统一外置小标题／圆角分组框、任务名称／真实时间／独立开关及共同编辑弹窗，保留头像与配色。141 项定向回归、14 组隔离浏览器、类型／Lint／文案及设计对照通过，含任务关闭和新增后的焦点恢复；完整开发交接以正文回执和文件指纹为准。未更新安装版、部署或发布，完整候选与安装另验。

2026-12-14：REL006 [Coding Agent 会话查询、目标与权限一致性](shared/rel006-native-cli-and-desktop-connections/session-query-consistency-20261214.md)修复已知 ID 复用、内部续聊关联、只读权限及历史／实时证据，覆盖 CLI 和受支持 Desktop；保留写入确认、自定义角色与原生规则。开发就绪以专项准确快照交接为准，同时收口 Pi／DSH 原终端控制；真实厂商边界、完整 Windows、安装与发行另验，未发布。

2026-12-14：REL022 [员工助手 Desktop 只读核查清单](shared/rel022-connector-capabilities-and-automation-reliability/weclaw-desktop-evidence-request-20261214.md)已整理，供另一台已安装电脑补充原生接口、聊天登记与数据库结构。网关适配正在开发，不能用隔离夹具代替厂商证明；本增量未完成开发交接或发布，WeLink 不在范围。

2026-12-14：REL005 [Bot 详情与动态融合](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-详情与动态融合--2026-12-14)按用户最新反馈完成[第二轮高保真](shared/rel005-upstream-retirement-and-identity/design/bot-overview-merge-20261214/revision-2/README.md)：统一 GrokBot 的外置小标题／圆角分组框、编辑弹窗及例行任务名称／时间／开关列表，保持头像、身份区与配色。首轮未采纳并保留；三张新版仅比较分组顺序，已查看、保存并核对副本摘要，等待选稿。图中任务和配置值为示例，响应式及交互尚未实施或发布。

2026-12-14：REL005 [团队菜单批量设置入口移除](shared/rel005-upstream-retirement-and-identity/proposal.md#团队菜单批量设置入口移除--2026-12-14)移除「为此团队的所有机器人设置…」及孤立弹窗／工具，保留其他菜单及单 Bot 设置。41 项定向回归、12 组隔离交互、类型／Lint／脚本语法通过；两项删除文件守卫修复复验通过，完整守卫等前三项门禁通过后因共享任务文档并行漂移而中断，完整交接未就绪，原件见正文。未更新安装版或发布。

2026-12-14：REL005 [Bot 名录式搜索弹窗](shared/rel005-upstream-retirement-and-identity/qa-search-directory-20261214.md)按所选第二稿统一桌面放大镜、图标栏搜索与 Ctrl+K，保留 Bot／群聊／消息定位及保存顺序。10 文件 143 项回归、五组中英文宽窄／短窗和第二轮视觉对照通过，背景／按钮／Esc 关闭均恢复入口焦点；八份代码／测试、三份共享语言文件和专项文档分范围交接，就绪以各实际回执及最终指纹核对为准，未更新安装版或发布。

2026-12-14：REL005 [团队菜单暂停入口移除](shared/rel005-upstream-retirement-and-identity/proposal.md#团队菜单暂停入口移除--2026-12-14)移除省略号和右键菜单的暂停／恢复团队项，保留共享等其他操作；6 项定向回归、范围 Lint、前端类型及 12 组隔离菜单交互通过。标准交接前三项通过后因三份共享文档并行漂移而停止，源码与测试摘要不变，完整交接未就绪，原件见正文。未更新安装版或发布。

2026-12-14：REL006 [Pi／DSH 原终端控制与 Hermes 实机核查](shared/rel006-native-cli-and-desktop-connections/cli-live-control-20261214.md)接入原生扩展／同 Host Gateway，保留 Bot 连接权限与逐次确认。Pi 1.6.0 和本机 DSH 0.3.0-rc.1 已用独立数据与回环假模型验证；Hermes 本机程序不可用，真实网关另验。开发就绪以专项交接回执为准，未发版。

2026-12-14：REL020 [Qoder CN / TRAE CN 签到与 Desktop 会话](shared/rel020-desktop-app-connections-and-checkin/qoder-trae-connectors-20261214.md)已接入原卡、Bot 权限、会话控制、自然语言定时签到及独立 CSV。新增真实厂商 schema 验证、隔离 Electron 与 8 组界面检查；最终准确范围门禁以增量内交接回执为准。原生审批留在原应用，真实账号、原窗口同步、完整 Windows、安装与发行未验收。

2026-12-14：REL006 [Pi、Hermes 与 DSH CLI 会话接入](shared/rel006-native-cli-and-desktop-connections/pi-hermes-dsh-sessions-20261214.md)已实现并完成定向验证；Pi 新建／占用保护、Hermes 会话管理和运行控制、DSH 0.3.0-rc.1 原生只读历史／原模型核验分别记录，最终开发交接以链接回执为准。未发版，完整 Windows、其他厂商版本、真实账号和安装另验。

2026-12-14：REL005 [应用详情三块说明](shared/rel005-upstream-retirement-and-identity/qa-app-detail-sections-20261214.md)将 CodeAI 和其他应用统一为能力、当前连接状态与使用 tips，保留原连接、配置与权限流程。当前源码 294 项回归及三组环境 75 次详情浏览通过，3 项既有 todo 保留；源码交接因并行 WorkBuddy／语言文件漂移失效，已保留中断与补验原件，完整交接未就绪，未更新安装版或发布。

2026-12-14：REL020 [WorkBuddy 原会话控制](shared/rel020-desktop-app-connections-and-checkin/workbuddy-control-20261214.md)已接入私有桌面桥接、新建／续聊／停止／改名／删除和原生审批，保留签到与 CSV；隔离 Electron／Pi、原卡宽窄交互及实际服务包已有验证，交接见[验收](shared/rel020-desktop-app-connections-and-checkin/qa-workbuddy-control-20261214.md)。[Qoder CN／TRAE CN 分析](shared/rel020-desktop-app-connections-and-checkin/qoder-trae-connection-analysis-20261214.md)已完成，两家仍待接入；真实厂商账号、完整 Windows、安装及发行另验。 最新停止补修 49 项定向通过；标准交接受并行 Pi CLI 守卫及共享文件变更影响尚未就绪，旧快照原样保留。

2026-12-14：REL006 [Grok CLI 统一入口与共享会话控制](shared/rel006-native-cli-and-desktop-connections/grok-cli-control-20261214.md)完成源码与隔离专项：保留原来源配置，补改名／删除、原任务追加与停止，修正追加后停止回执的对应关系。真实 Grok 1.0.30、Pi 工具权限／确认、双语宽窄界面及服务包已有证据；开发交接以专项回执为准，未更新安装版或发布，完整 Windows 与真实账号现场另验。

2026-12-14：REL002 [更新入口精简](shared/rel002-release-and-issue-workflow/proposal.md#交接续接2026-12-14)保留帮助菜单、设置页和全局更新图标，仅移除公告页安装按钮并保留版本说明。旧公共守卫及类型阻塞已消除；完整前后端类型、范围 Lint、3 组当前隔离界面及 225 文件 2,933 项关联回归通过。源码回执 10 项全过，文档与证据独立留单；开发就绪以两份回执及文件指纹核对为准，历史失败／中止均保留，未更新安装版或发布。

2026-12-18 REL005 [侧栏 Bot 鼠标拖动](shared/rel005-upstream-retirement-and-identity/qa-sidebar-fixed-order-20261214.md#鼠标拖动复核)修复普通 Bot 拖动无响应及列表移位导致的落位偏差。保留分组权限与键盘排序。仅本地开发验证，未发布。

2026-12-14：REL005 [Bot 侧栏固定顺序](shared/rel005-upstream-retirement-and-identity/qa-sidebar-fixed-order-20261214.md)移除运行／等待的组内临时前移，保留状态提示、分组和手动排序。637 项侧栏回归、三组界面 27 次状态切换、本项 Lint／类型／构建及 1,569 项独立关联回归通过；标准交接被并行应用配置页的下拉框守卫阻断，原回执、环境复核与文档漂移分别保留，未更新安装版或发布。

2026-12-14：REL022 [WorkBuddy 对话签到](shared/rel022-connector-capabilities-and-automation-reliability/direct-checkin-20261214.md)将本人聊天里的定时签到要求直接保存为可执行安排，模型漏传参数也能补齐，并更新单条启用的原安排。隔离验证通过，开发交接因并行 CLI 界面的公共守卫失败尚未就绪；真实账号和发行另验。

2026-12-14：[v0.2.4-rc.3](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.3) 已公开为预发布，正式 latest 保持 v0.2.3。CLI 会话控制、WorkBuddy Bot 签到／CSV 及固定表格弹窗的准确候选、Windows 与安装／双来源升级见 [本次发行](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.3-20261214.md#rc-发行结果)。真实账号及其他未验范围继续另列。

2026-12-14：RC3 首轮完整 Windows 的一项旧历史诊断回归已复现修复，并补入关键预检，50 项及类型／Lint 通过。新准确候选的完整门禁仍待实测，原件见 [REL002](shared/rel002-release-and-issue-workflow/evidence/rc3-codex-history-20261214/manifest.json)。

2026-12-14：[v0.2.4-rc.3 准备与验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.3-20261214.md)已获授权；CLI 会话控制、WorkBuddy Bot 签到／CSV 和固定表格弹窗准备整合。尚未发布，准确候选完整 Windows、安装与升级另验，既有 RC2 结果保留。

2026-12-13：REL022 [WorkBuddy 由 Bot 签到](shared/rel022-connector-capabilities-and-automation-reliability/qa.md#workbuddy-由-bot-签到与-csv-补写)增加原例行的专属领取授权、连接器回执和主 CSV 补写。源码与隔离验收已完成，真实账号和发行候选另验。

2026-12-13：REL005 [表格弹窗加高并固定尺寸](shared/rel005-upstream-retirement-and-identity/qa-table-dialog-fixed-20261213.md)外框最大 1100×720px，小窗自适应，内容只在内部滚动。28 项定向回归及四组界面 124 次外框采样通过，搜索、缩放、空结果和滚动时宽高保持不变；本次源码／文档交接结果见原记录，未发版。

2026-12-13：REL005 [表格弹窗加宽](shared/rel005-upstream-retirement-and-identity/qa-table-dialog-wide-20261213.md)按后续反馈改为窗口的 92%、最大 1100px，表格铺满可用宽度；28 项定向回归与三组隔离界面通过，本次源码／文档交接结果见原记录。保持默认弹窗，未发版。

2026-12-13：REL005 [表格预览默认弹窗](shared/rel005-upstream-retirement-and-identity/qa-table-dialog-20261213.md)本地实现、三组隔离界面、类型、构建及九项源码交接检查通过，关联回归 288 文件 3,834 项通过。CSV／TSV 统一使用现有弹窗，宽窗聊天入口不再自动替换右侧面板。完整候选 Windows、真实安装与发行另验，未发版。

2026-12-13：[v0.2.4-rc.2](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.2) 已公开为预发布，正式 latest 保持 v0.2.3。无正文补答、CodeAI 正文／改名、WeLink 续期格式及引用显示的准确来源、Windows 与安装／双来源升级见 [本次发行记录](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md#rc-发行结果)。真实厂商和后续 CLI 方案继续另列。

2026-12-13：RC2 交接的 Windows 端口异常已定位为 CodeAI 夹具的 WebSocket 过早转发，监听顺序补修及 52 项验证通过。新候选仍须完整验收，见 [REL002 原件](shared/rel002-release-and-issue-workflow/evidence/rc2-codeai-port-20261213/manifest.json)。

2026-12-13：用户已批准 [RC2 环境认证调整与续发](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md#环境认证调整与续发2026-12-13)。固定 Node 完整版本并逐片保留实际镜像；准确新候选交接、完整八片、安装／升级和公开发行仍按各阶段实测登记，不将原候选失败改为通过。

2026-12-11：RC2 首轮完整候选发现仅语音回复被空正文补答逻辑误判，已本机复现并修复，5 文件 119 项语音／补答兼容及类型检查通过。[REL021 原件](shared/rel021-model-context-budget/evidence/rc2-voice-only-repair-20261211/manifest.json)与 [本次发行状态](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md)分别记录；新准确候选的完整验收和发行仍待完成。

2026-12-11：正在准备 [v0.2.4-rc.2](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md)，整合无正文补答、CodeAI 正文／改名、WeLink 续期格式及引用显示；准确冻结、完整 Windows、安装升级与公开验收通过后再记为已发布。

2026-12-10：REL020 [CodeAI 正文与改名](shared/rel020-desktop-app-connections-and-checkin/codeai-history-format-20261210.md)修复数字时间戳、原生改名优先级及明确格式错误，53 项专项／实际 Pi SDK／兼容及类型、Lint、构建／服务包通过。准确范围交接以原件为准，真实内网与完整候选／安装另验，本增量未发布。

2026-12-10：REL021 [Pi 无正文结束与一次补答](shared/rel021-model-context-budget/empty-reply-recovery-20261210.md)按用户授权修复：原轮补答一次、禁用工具，失败保留结果并阻止整轮自动重跑。233 项专项、4 个隔离模式及构建／服务包通过；完整源码交接受到本机符号链接 EPERM 阻挡，原回执与独立复现保留。本增量未发布。

2026-12-10：REL007 [WeLink 过期格式兼容](shared/rel007-domestic-app-catalog-and-im-channels/welink-auth-format-20261210.md)完成开发修复：新 Hint 可进入只读续期，首次连接与调用前复核账号，兼容非零退出诊断；123 项专项／兼容及 Electron 独立代理通过；新范围 checked handoff 以原件为准。真实 CLI／账号、完整候选和安装另验，本增量未发布。

2026-12-10：[v0.2.4-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.1) 已公开为预发布，正式 latest 保持 v0.2.3。功能范围、准确来源、完整 Windows、安装／升级及历史失败见 [本轮发行记录](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.1-20261210.md#rc-发行结果)；真实厂商与账号待验继续单列。

2026-12-10：正在准备 [v0.2.4-rc.1](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.1-20261210.md)。连接应用的源码与隔离交接已完成，真实厂商现场仍待验；候选完整 Windows、安装升级和公开发行通过后再更新发布状态。

2026-12-10：REL022 [WeClaw 剩余优化续接](shared/rel022-connector-capabilities-and-automation-reliability/weclaw-remaining-implementation-20261210.md)已整合回 dev，补齐精确任务、来源、SSE 生命周期、只读历史及 SDK／打包验证；新范围交接以专项回执为准。真实 Desktop／协议／两库 schema、完整 Windows、安装和发行仍待验，未发布。

2026-12-09：REL007 [WeLink 消息按需读取与累计预算](shared/rel007-domestic-app-catalog-and-im-channels/welink-messages-20261209.md)已完成本地实现，63 项专项、436 项兼容及真实 Pi SDK／MCP 隔离链路通过。默认预览分页、正文按需展开、同问去重及部分覆盖已接入；打包与准确范围交接见专项原件。真实账号、完整 Windows 和安装另验，本增量未发布。

2026-12-09：用户确认的REL022[工具目录与输入预算整合](shared/rel022-connector-capabilities-and-automation-reliability/tool-contracts-20261209.md)已修复REL021原交接的八项失败，13文件316项、类型／Lint和服务打包通过。Pi预算不变，Claude三档总输入各减少63字节，权限和固定授权边界保留；新交接同时核验压缩恢复与工具修复范围，实际状态以专项回执为准，未发布。下方原失败结果保留。

2026-12-09：REL021 [Pi 压缩执行与断点恢复](shared/rel021-model-context-budget/compaction-recovery-20261209.md)已完成本地实现，474项去重定向／隔离服务验证通过；分段／整体时限、断点续跑、诊断与委派暂停接入，真实测试窗口、类型、语言、构建与服务打包复核通过。开发交接以专项原始回执为准，完整 Windows、安装及真实供应商另验，本增量未发布。

REL021 最终整合：交接未就绪，关联组1214项通过、8项工具目录／快照及说明字节预算契约失败，本次未改对应目录。其余必测补验通过，原始失败及源码哈希见[最终状态](shared/rel021-model-context-budget/evidence/compaction-recovery-final-20261209/final-status.md)。

2026-12-09：[v0.2.3 正式版](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.3)及 RC7 已公开，限本轮已实现范围。准确来源、Windows 认证、安装与升级、线上反馈兼容及遗留见 [本轮发行记录](shared/rel002-release-and-issue-workflow/release-v0.2.3-20261209.md)。REL022 能力闭环与共享记忆／Webhook 新回执未纳入本次正式包，后续本地进展见下文；下方历史“未发布”描述保持各自时间与范围。

2026-12-09：REL005 [账号共享记忆与外部触发任务回执](shared/rel005-upstream-retirement-and-identity/design/shared-memory-and-webhook-receipts-20261209.md)已按确认稿完成本地实现。129 项去重回归、真实写入／变更及撤销／冲突、宽窄窗与图稿对照、本项 Lint、前端构建和最新类型通过；保留原请求、权限和历史快照。两次交接均保留真实失败；追加检查中的并行语言、文件长度、工具快照仍未通过，准确结果与 Windows 后移边界见[实施验收](shared/rel005-upstream-retirement-and-identity/memory-webhook-receipts-implementation-20261209.md#最终整合复核)。未更新安装版或发布。

2026-12-09：REL022 已实现能力诊断、WorkBuddy 固定签到授权与程序执行、业务结果、WeClaw 会话工具和原生新建；最新核心专项 29 项通过。交接前置检查通过，长关联回归因 4 个共享文件并行变化中止，未就绪；准确原件、已过检查与遗留见 [实施验收](shared/rel022-connector-capabilities-and-automation-reliability/implementation-20261209.md)。真实账号、Windows 与安装仍待验，本增量未发布。

2026-12-09：用户已更正并明确要求 v0.2.3 正式版，先发布 v0.2.3-rc.7，再从冻结 RC 重新构建正式候选。四个指定聊天均已结束；原失败／中断交接按原样保留，由本轮准确候选统一验收。范围、任务及实际发布结果见 [v0.2.3 发行](shared/rel002-release-and-issue-workflow/release-v0.2.3-20261209.md)。

REL020 WorkBuddy 本地对话增量：同一卡的独立读取连接、Bot 权限、会话列表及保存文字分页已完成源码／隔离验证；原会话续聊、回复与停止尚未完成，桌面桥接方式等待用户选择。未发布，RC6 不包含此增量，见 [WorkBuddy 会话专项](shared/rel020-desktop-app-connections-and-checkin/workbuddy-sessions-20261209.md)。

2026-12-09：REL002 [重复验证与逐项用例审查](shared/rel002-release-and-issue-workflow/test-dedup-and-case-review-20261209.md)已实现预检子集和独立评测任务去重，保留完整根测试集合；定向、隔离评测和 CLI 通过，checked handoff 的 1 项基线 MCP 时序失败保留，尚未就绪。三批逐项审查 828 项，其余 39,547 项待审；未发布。

2026-12-09：REL005 [定时任务修改回执卡](shared/rel005-upstream-retirement-and-identity/automation-change-receipts-20261209.md)已统一为与创建卡相同的表面与底部操作；93 项专项、真实修改／撤销、中英文宽窄窗／主题、构建与 2950 项关联回归通过。交接的 9 项检查均通过，但最终因共享需求总表在运行中漂移而未就绪，源码、测试和原件未变，见[补记](shared/rel005-upstream-retirement-and-identity/automation-change-receipts-handoff-status-20261209.md)。原请求撤销和保存详情保留，未更新安装版或发布。

2026-12-08：REL007 [应用详情主操作对齐](shared/rel007-domestic-app-catalog-and-im-channels/qa-app-actions-20261208.md)按现有「连接」按钮统一右上角操作的尺寸、字体与位置；五组隔离界面、75 个状态采样、196 项相关回归及定向 Lint 通过，类型／构建／交接以专项回执为准。本地未发布。

2026-12-08 交接补记：REL005 自动任务回执卡的两项界面修改与专项／实窗验证已完成，但 checked handoff 因共享夹具启动串线观察未通过，不能作为就绪交付；11087 项通过与单项失败原件见[补记](shared/rel005-upstream-retirement-and-identity/trigger-receipts-handoff-status-20261208.md)，验证工具后续范围待确认。

2026-12-08：REL021 [RC6用量刷新修复](shared/rel021-model-context-budget/budget-meter-refresh-20261208.md)已完成本地源码与隔离实窗：模型预算128K改500K后立即重算百分比，旧请求回写不使窗口回退，群聊警告同步。准确检查见专项交接回执；未更新用户安装版或发布新版本。

2026-12-08：REL007 [应用弹窗滚动稳定性](shared/rel007-domestic-app-catalog-and-im-channels/qa-app-scrollbar-20261208.md)完成最小 CSS 修复；目录及详情固定预留滚动槽，中英文／深浅主题／宽窄窗四组隔离测量均为 0px 位移，71 项相关回归通过，交接状态见专项回执。本地未发布。

2026-12-08：REL005 [自动任务创建回执卡](shared/rel005-upstream-retirement-and-identity/trigger-receipts-20261208.md)已完成本地样式统一与“已设置”翻译修正；139 项回归、隔离宽窄窗／语言／主题及任务管理交互、类型／Lint／语言／构建通过。原首次运行、管理与撤销语义保留，交接结果以独立回执为准；尚未更新安装版或发布。

2026-12-09 CodeAI 增量：REL020 [本机 CodeAI Desktop 会话管理](shared/rel020-desktop-app-connections-and-checkin/codeai-20261208.md)已接入连接、列表／历史、绑定、原会话续聊、审批和停止；用户选择跟随当前默认模型。隔离 Pi SDK 已验证写回与停止；真实账号／原窗口刷新和全部自动关联门禁仍待验收。本轮不发版，RC6 不包含此增量。

2026-12-08 RC6 复盘后续：REL002 已实现[交接检查与耗时定位](shared/rel002-release-and-issue-workflow/release-guardrails-20261208.md)的自动必测清单、本机预检配置固定、上传／收尾计时和元数据并行读取；端口故障修复后 410 项检查及 65 项发布工具契约通过。真实隔离交接仍有 5 项 Codex 失败，4 项有基线同样失败及文件链接权限证据，1 项退出时序待定位；原件与遗留见记录，未发布新版本。

2026-12-08 发行补记：本文当前已实现范围已随 [v0.2.3-rc.6](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.3-rc.6) 在 main 发布；准确候选、完整 Windows、草稿／公开真实安装及 RC5／v0.2.2 内置升级见 [RC6 发行验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.6-20261208.md). 真实账号／厂商／模型质量及尚未实现部分保持各专项边界；下文保留开发阶段原始状态与证据。

2026-12-08 RC6 准备阶段：用户要求发布新的 RC，正在整合已完成的 WorkBuddy 连接／单次签到、模型预算与长任务续跑、Data 按需发现及发布接续工具，准备 v0.2.3-rc.6。准确来源、交接、门禁和实际结果见 [REL002 RC6 记录](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.6-20261208.md)。

2026-12-08 RC5 复盘后续：REL002 [交接检查与自动接续](shared/rel002-release-and-issue-workflow/release-readiness-20261208.md)已实现预检兜底、文件与日志绑定的检查单、原发布器串联及恢复，本机隔离检查由原始回执保存；其他聊天改动保留，不发新版本。准确完整 Windows、常规 45—60 分钟与合规复用约 30 分钟仍待真实发行验证。

2026-12-08 后续：REL021 [单轮压缩与截断续跑](shared/rel021-model-context-budget/context-continuation-20261208.md)已完成本地实施与隔离验收：单轮长工具链压缩、SDK 回复余量、三种协议截断续跑与高层恢复上限已补齐，保留原逐模型设置、审批及工具结果。315 项去重回归、3 条 HTTP 场景及类型／Lint／语言／构建／服务打包通过；未更新安装版或发版，用户远端现场原因未确认。

2026-12-08：已等待「连接应用」「BOT对话」「提示词优化」三个当前任务全部完成，将获准改动整合到 main 并发布 v0.2.3-rc.5。准确候选、39,204 项完整 Windows、独立安装／升级和收尾结果见 [RC5 发行验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.5-20261208.md)；Desktop 真实账号与后续能力、提示词真实分词和模型质量继续按原边界保留。

2026-12-08：REL005 [旧事项阅读与未读同步](shared/rel005-upstream-retirement-and-identity/inbox-history-unread-20261208.md)完成本地实现与专项隔离验收；历史原文可在收件箱内阅读，单条／全部已读与 Bot 提示同步，保留待审批和新内容。293 项回归、132 项兼容复查与正文守卫后 36 项复验通过（批次有重复），类型／Lint／语言／构建／服务打包和桌面／窄窗交互通过；已随 RC5 发布，准确候选和完整发行结果见 [RC5 发行验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.5-20261208.md)；个人安装版和阅读状态未作验证目标。

2026-12-07 开发记录：REL002 [发布收尾与回执恢复保护](shared/rel002-release-and-issue-workflow/release-close-recovery-20261207.md)已完成本机实现与隔离验收：29 项相关 Node、231 项契约、统一预检、类型检查及真实 RC4 回执缓存复核通过。该开发阶段未提交或发布；后续随 RC5 整合并实际使用，两个基线环境问题和真实收尾见 [RC5 发行验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.5-20261208.md)，原始失败保留。

2026-12-07：已等待「优化 README 功能介绍」完成，将全部本地与 origin/dev、origin/main 改动整合并发布 v0.2.3-rc.4。准确候选完整 Windows、草稿／公开下载与真实安装、RC3／v0.2.2 内置升级及原数据保留通过；旧发行和正式 latest 保持，临时 main 已清理。见 [REL002 最终记录](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.4-20261207.md#最终发行结果)。

2026-12-07：REL005 [侧栏未读分组退役](shared/rel005-upstream-retirement-and-identity/sidebar-unread-section-retirement-20261207.md)已随 RC4 发布：Bot 保持原分组和顺序，保留原位未读提示及排序。开发期 744 项回归、最终 89 项复验和隔离实窗原件保留；准确候选、安装与升级见上方 RC4 最终记录。

2026-12-08：REL020 [Desktop 应用连接、会话管理与 Bot 签到](shared/rel020-desktop-app-connections-and-checkin/proposal.md)首批安装识别与待接入入口已随 RC5 发布。后续原生图标，以及 [WorkBuddy 个人账号连接、Bot 权限和单次签到](shared/rel020-desktop-app-connections-and-checkin/workbuddy-20261208.md)已完成源码／隔离验证，未发版；真实账号／活动及设备联调、每日例行、助理与原会话继续待完成。TRAE／Qoder 保持待接入，首批事实见 [实施记录](shared/rel020-desktop-app-connections-and-checkin/implementation-20261208.md)。

2026-12-07：REL002 [发布可靠性改造](shared/rel002-release-and-issue-workflow/release-reliability-20261207.md)已随 RC4 发布并实际验证认证回执衔接与下载失败后继续；补齐必跑提示词预算守卫。此前工具改造的 39,081 项完整 Windows 与本轮冻结候选的 39,145 项分别保留，不拼接证明。浏览器工具与委派的偶发根因仍待定位。

2026-12-07：REL010 [Token 单位与 Bot／模型明细](settings/rel010-token-usage/qa-bot-model-20261207.md)已随 RC4 发布：自动整数／K／M、Bot／模型历史明细。179 项开发期回归及隔离 API／界面原件保留，准确候选完整 Windows、安装与升级见上方最终记录。

2026-12-07：REL007 应用分类标题、WeClaw 模型查询／任务受理及办公错误分类已随 RC4 发布。213 项分类回归、182 项 WeClaw 回归及隔离原件分别保留；准确候选与发行验收见上方最终记录。真实内网、任务查询／取消／聊天管理仍 pending，见 [分类专项](shared/rel007-domestic-app-catalog-and-im-channels/qa-app-category-headings-20261207.md)及 [WeClaw 专项](shared/rel007-domestic-app-catalog-and-im-channels/weclaw-agent-20261207.md)。

2026-12-07：已发布 v0.2.3-rc.3 Pre-release，包含授权卡、Pi 审批与文件保护、原生会话及 WeLink 恢复。准确候选完整 Windows、草稿／公开下载和真实安装、RC2／v0.2.2 内置升级均通过，见 [REL002 RC3 最终记录](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.3-20261206.md#最终发行结果)。正式 latest 保持 v0.2.2，真实厂商账号与 WeClaw 产品接入仍按原边界保留。

2026-12-06：v0.2.3-rc.2 已在 main 冻结并公开为 RC；完整 Windows、草稿／公开下载、真实 NSIS，以及 RC1／v0.2.2 自动升级和原数据 ID 保留均通过，见 [REL002 最终发行结果](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.2-20261205.md#最终发行结果)。正式 latest 保持 v0.2.2，真实厂商账号、模型质量与未实施设计沿用原验收边界。

2026-12-06：REL005 [本机授权与工具审批卡片](shared/rel005-upstream-retirement-and-identity/qa-computer-approval-cards-20261206.md)按确认的三种状态完成本地实现与专项隔离验收：聊天内授权、已处理收起和独立工具详情；189 项回归、类型、Lint、语言、构建及文件大小门禁通过，真实 Pi 决定与隔离界面验证完成。 后续授权提交错误已去除顶部重复提示，仅留在原卡，专项复查通过。 已等待「连接应用」完成并通过 298 项兼容复验与当前构建、语言及隔离页面检查。未更新安装版或发布，原[设计稿](shared/rel005-upstream-retirement-and-identity/design/computer-approval-cards-20261205.md)保留。

2026-12-05：REL005 [Bot 设置并入「详情」标签](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-设置并入详情标签)已完成本地实现与隔离验收：设置直接放入默认「详情」，四页签、保存及中英文／主题／窄窗通过；131 项回归、最终 55 项复查、类型和 Lint 通过。范围外应用文案哈希问题单列，尚未打包或发布。

2026-12-05：REL005 [Bot 面板「动态」命名](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-面板动态命名)已完成本地文案与导航修改，语言校验及 21 项专项检查通过；中英文、桌面和窄窗页签切换通过隔离界面验证，尚未发布。

2026-12-18 REL005 [旧会话静默跳转](shared/rel005-upstream-retirement-and-identity/continuous-chat-navigation-20261205.md#静默返回持续聊天)已在本地移除成功横幅，保留失败提示、原消息和未发送草稿。定向回归与隔离页面验证通过，未发布。

2026-12-05：REL005 [通知与收件箱旧会话导航修复](shared/rel005-upstream-retirement-and-identity/continuous-chat-navigation-20261205.md)完成本地实现与专项隔离验收；旧记录入口安全返回对应 Bot 的持续聊天，131 项相关回归通过。完整 Windows、安装与发布未执行，范围外文件大小门禁单独保留。

2026-12-05：已等待「coding agent优化」完成并发布 v0.2.3-rc.1。冻结候选完整 Windows、真实 NSIS 可见安装／自动启动、公开下载及旧正式版／RC 自动升级和原数据 ID 保留均通过，见 [REL002 最终发行结果](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.1-20261205.md#最终发行结果)。正式 latest 保持 v0.2.2，真实厂商账号与模型质量的原有待验收项继续保留。

2026-12-04 后续，REL002 [自动更新开关](shared/rel002-release-and-issue-workflow/auto-update-toggle-20261204.md)：本机实现与隔离实窗验收已完成；默认开启，关闭停止后台检查／下载、保留手动更新，保存／重启、独立预发布选择及中英文／深浅色／窄窗通过。后续已于 2026-12-05 随 v0.2.3-rc.1 合入 main 并发布；下方 v0.2.2 的既有发行结果保持原范围。

2026-12-04：已按用户选择先发布 v0.2.2-rc.1，再从冻结 RC 独立构建并发布 v0.2.2 正式版。准确候选完整 Windows、18 项 UI、公开下载／真实安装，以及 v0.2.1、RC 自动重启升级和原便笺 ID 保留均通过；原 RC 保持 Pre-release。准确 SHA、单次报告及独立遗留事项见 [REL002 发行记录](shared/rel002-release-and-issue-workflow/release-v0.2.2-20261204.md)。

2026-12-03，当前本地新功能已合入 main 并正式发布 v0.2.1；完整 Windows、公开安装与 v0.2.0 跨版本更新均已通过，见[本轮记录](shared/rel002-release-and-issue-workflow/release-v0.2.1-20261202.md)。下方带日期的专项结论保留各自的验证范围。

2026-12-04，REL002 [RC 默认发布与回归优化](shared/rel002-release-and-issue-workflow/rc-release-policy-20261204.md)：预发布通道、本机开关及 RC 工具已实现，规范与 PR 模板已同步；规则候选 `690976b1b` 的完整 Windows、全部 UI、准确八片复用及真实 NSIS 安装／同版本重启见 [流水线最终验收](shared/rel002-release-and-issue-workflow/ci-optimization-20261204.md#最终候选与安装验收)。该阶段未发版；后续真实 RC 发行、重新构建正式化及自动升级见上方独立发行记录。原 [12-03 通道验收](shared/rel002-release-and-issue-workflow/prerelease-channel-20261203.md)保留其历史范围。

[文档入口](../README.md) · [开发规范](../standards/README.md) · [GitHub 工单](../issues/README.md) · [历史资料](../archive/README.md)

2026-12-04，REL002 [流水线提速](shared/rel002-release-and-issue-workflow/ci-optimization-20261204.md)已开始实施：按范围快检、同候选完整证据复用、按需安装及耗时分片已接入本机；新配置完整 Windows 与安装结果在该记录持续更新。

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
| REL001 | 桌面灵动岛的置物架与主 Bot 对话 | [proposal.md](desktop/rel001-desktop-island-shelf-and-bot-chat/proposal.md) | 🟢 调整灵动岛设置的显示器型号字号。 | [v0.2.4-rc.10 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) · [隔离实窗](../verification/island-feedback-release-20261128.md)、[图标验证](desktop/rel001-desktop-island-shelf-and-bot-chat/evidence/island-icon-verification-20261129.json)、[v0.1.0 安装](../verification/release-v0.1.0-20261129.md)、[停靠修复](desktop/rel001-desktop-island-shelf-and-bot-chat/proposal.md#首帧显示与停靠切换修复)、[独立设置页](desktop/rel001-desktop-island-shelf-and-bot-chat/proposal.md#灵动岛设置独立页)、[间距移除](desktop/rel001-desktop-island-shelf-and-bot-chat/proposal.md#移除停靠边缘间距) |
| REL002 | Windows 发版与 Issue 自动开发交接 | [proposal.md](shared/rel002-release-and-issue-workflow/proposal.md) | 🟢 精简升级引导，避免重复展示已看过的亮点。开发交接按文件补验，并在完整 Windows 回归中核对候选。 | [v0.2.4 正式验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) · [v0.2.4-rc.12 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果) · [v0.2.4-rc.11 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.11-20261220.md#rc-发行结果) · [v0.2.4-rc.10 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) · [云端 RC 本地验证](shared/rel002-release-and-issue-workflow/cloud-rc-20261219.md) · [v0.2.4-rc.9 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) · [v0.2.4-rc.8 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [v0.2.4-rc.6 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.6-20261216.md#rc-发行结果) · [v0.2.4-rc.5 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果) · [v0.2.4-rc.4 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果) · [v0.2.4-rc.3 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.3-20261214.md#rc-发行结果) · [v0.2.4-rc.2 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md#rc-发行结果) · [v0.2.4-rc.1 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.1-20261210.md#rc-发行结果) · [v0.2.3 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-20261209.md#正式版发行结果) · [交接检查与耗时定位](shared/rel002-release-and-issue-workflow/release-guardrails-20261208.md) · [RC6 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.6-20261208.md#最终发行结果) · [RC5 发行验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.5-20261208.md) · [RC4 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.4-20261207.md#最终发行结果)、[v0.2.3-rc.2 任务与验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.2-20261205.md)、[v0.2.3-rc.1 任务与验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.1-20261205.md)、[NSIS 安装进度](shared/rel002-release-and-issue-workflow/nsis-install-progress-20261204.md)、[分支整理](shared/rel002-release-and-issue-workflow/branch-consolidation-20261204.md)、[自动更新开关](shared/rel002-release-and-issue-workflow/auto-update-toggle-20261204.md)、[v0.2.2 发行验收](shared/rel002-release-and-issue-workflow/release-v0.2.2-20261204.md)、[发布规范](../operations/release.md)、[RC 实施与任务](shared/rel002-release-and-issue-workflow/rc-release-policy-20261204.md)、[交接](../operations/grokbot-handoff.md)、[更新验收](../verification/github-updates-20261129.md)、[更新界面参考](shared/rel002-release-and-issue-workflow/proposal.md#grokbot-更新界面参考暂缓实现)、[研发回归与候选验收](shared/rel002-release-and-issue-workflow/proposal.md#研发回归与候选验收) |
| REL003 | 私有反馈与 WeLink 人工转交 | [统一诊断与 WeLink 文件发送，已隔离验证](shared/rel003-private-feedback-and-welink-handoff/feedback-unified-20261220.md) · [proposal.md](shared/rel003-private-feedback-and-welink-handoff/proposal.md) | 🟡 本机反馈历史支持逐条删除。组件与服务测试通过。真实企业网络、扫码登录、安装和发布另验。 | [逐条删除验证](shared/rel003-private-feedback-and-welink-handoff/feedback-history-delete-20261220.md) · [v0.2.4 正式验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) · [v0.2.4-rc.12 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果) · [v0.2.4-rc.10 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) · [v0.2.4-rc.6 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.6-20261216.md#rc-发行结果) · [网络判断](shared/rel003-private-feedback-and-welink-handoff/network-20261216.md) · [v0.2.4-rc.5 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果) · [界面精简验收](shared/rel007-domestic-app-catalog-and-im-channels/welink-login-compact-20261215.md) · [扫码登录验收](shared/rel007-domestic-app-catalog-and-im-channels/welink-login-20261215.md) · [CLI 同步验收](shared/rel007-domestic-app-catalog-and-im-channels/welink-cli-20261215.md) · [v0.2.3 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-20261209.md#正式版发行结果) · [发版交接与源码哈希](shared/rel003-private-feedback-and-welink-handoff/handoff-20261209.md)、[正式实现与验证](shared/rel003-private-feedback-and-welink-handoff/implementation-20261209.md)、[历史真实验收](../verification/feedback-live-20261129.md)、[图片反馈设计](shared/rel003-private-feedback-and-welink-handoff/design/feedback-images-20261208.md) |
| REL004 | 需求、原型与开发文档归档规范 | [proposal.md](shared/rel004-requirements-and-documentation/proposal.md) | 🟢 已完成：入口、需求、归档与引用完整性核对通过；11-30 收尾记录已同步，历史迁移证据保持原样 | [验收记录](shared/rel004-requirements-and-documentation/qa.md) |
| REL005 | 上游残留退役与 AI Bot 身份统一 | [proposal.md](shared/rel005-upstream-retirement-and-identity/proposal.md) | 🟡 全局搜索窗口和结果更紧凑，Bot 名称与头像尺寸和侧栏一致。 | [v0.2.4 正式验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) · [v0.2.4-rc.12 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果) · [v0.2.4-rc.11 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.11-20261220.md#rc-发行结果) · [v0.2.4-rc.10 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) · [v0.2.4-rc.9 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) · [v0.2.4-rc.8 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [v0.2.4-rc.6 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.6-20261216.md#rc-发行结果) · [v0.2.4-rc.5 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果) · [v0.2.4-rc.4 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果) · [v0.2.4-rc.3 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.3-20261214.md#rc-发行结果) · [v0.2.4-rc.1 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.1-20261210.md#rc-发行结果) · [v0.2.3 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-20261209.md#正式版发行结果) · [RC5 发行验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.5-20261208.md) · [RC4 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.4-20261207.md#最终发行结果)、[应用授权](shared/rel005-upstream-retirement-and-identity/qa.md#应用授权入口统一)、[验收与残留](shared/rel005-upstream-retirement-and-identity/qa.md)、[侧栏隐藏退役](shared/rel005-upstream-retirement-and-identity/qa.md#bot-侧栏隐藏退役)、[Bot 统一审批](shared/rel005-upstream-retirement-and-identity/qa.md#bot-审批统一到持续聊天)、[图标验收](shared/rel005-upstream-retirement-and-identity/proposal.md#餐饮应用图标)、[模板名称](shared/rel005-upstream-retirement-and-identity/proposal.md#模板入口名称)、[欢迎按钮](shared/rel005-upstream-retirement-and-identity/proposal.md#首次欢迎按钮精简)、[通知列表退役](shared/rel005-upstream-retirement-and-identity/proposal.md#通知列表退役)、[欢迎重播移除](shared/rel005-upstream-retirement-and-identity/proposal.md#后续精简欢迎重播)、[关于设置页](shared/rel005-upstream-retirement-and-identity/proposal.md#设置新增关于-tab)、[设置下拉菜单](shared/rel005-upstream-retirement-and-identity/proposal.md#设置下拉菜单统一)、[欢迎消息](shared/rel005-upstream-retirement-and-identity/proposal.md#首次欢迎消息精简)、[快捷键独立页](shared/rel005-upstream-retirement-and-identity/proposal.md#快捷键设置独立页)、[侧栏底色](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-资料侧栏-tab-底色)、[详情推荐提问移除](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-详情推荐提问移除)、[欢迎技能导入](shared/rel005-upstream-retirement-and-identity/proposal.md#欢迎页技能导入入口退役)、[下拉收起对齐](shared/rel005-upstream-retirement-and-identity/proposal.md#收起状态对齐修复)、[发送按键说明](shared/rel005-upstream-retirement-and-identity/proposal.md#发送按键说明精简)、[电脑 Tab 精简](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-电脑-tab-精简)、[侧栏与电脑抽屉](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-资料侧栏与电脑抽屉)、[输入栏避让](shared/rel005-upstream-retirement-and-identity/proposal.md#电脑抽屉输入栏避让修复)、[聊天可见区](shared/rel005-upstream-retirement-and-identity/proposal.md#电脑抽屉聊天可见区)、[常用网页退役](shared/rel005-upstream-retirement-and-identity/proposal.md#常用网页退役)、[模型配置提示跳转](shared/rel005-upstream-retirement-and-identity/proposal.md#模型配置提示跳转)、[保险库重复入口移除](shared/rel005-upstream-retirement-and-identity/proposal.md#保险库重复入口移除)、[关于页面整合](shared/rel005-upstream-retirement-and-identity/proposal.md#关于页面整合)、[迁移文案](shared/rel005-upstream-retirement-and-identity/proposal.md#从agent迁移文案精简)、[私有桌面状态行](shared/rel005-upstream-retirement-and-identity/proposal.md#私有桌面重复状态行移除)、[桌面连接折叠](shared/rel005-upstream-retirement-and-identity/proposal.md#桌面连接行内折叠)、[浏览器直接展示](shared/rel005-upstream-retirement-and-identity/proposal.md#浏览器设置直接展示)、[诊断入口精简](shared/rel005-upstream-retirement-and-identity/proposal.md#诊断入口与故障排查)、[设置页标题精简](shared/rel005-upstream-retirement-and-identity/proposal.md#设置页标题精简)、[设置标题对齐](shared/rel005-upstream-retirement-and-identity/proposal.md#设置标题跨页对齐)、[模板创建身份](shared/rel005-upstream-retirement-and-identity/proposal.md#模板创建身份精简)、[模板只读预览](shared/rel005-upstream-retirement-and-identity/proposal.md#模板只读创建预览)、[模板库样式](shared/rel005-upstream-retirement-and-identity/proposal.md#模板库卡片与详情优化)、[社区模板移除](shared/rel005-upstream-retirement-and-identity/proposal.md#社区模板展示移除)、[资料与电脑并排](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-资料与电脑并排)、[桌面维护整理](shared/rel005-upstream-retirement-and-identity/proposal.md#桌面维护整理)、[左栏展开与折叠](shared/rel005-upstream-retirement-and-identity/proposal.md#左侧列表展开与自动折叠)、[测试价值盘点](shared/rel005-upstream-retirement-and-identity/test-value-audit-20261201.md)、[测试必要性与成本](shared/rel005-upstream-retirement-and-identity/test-necessity-analysis-20261201.md)、[原 13 项模板退役](shared/rel005-upstream-retirement-and-identity/ready-bot-pruning-20261201.md)、[Bot 技能页入口精简](shared/rel005-upstream-retirement-and-identity/bot-skills-entry-removal-20261201.md)、[工作文件夹合并](shared/rel005-upstream-retirement-and-identity/proposal.md#bot-工作文件夹页面合并)、[资料库单一文件入口](shared/rel005-upstream-retirement-and-identity/proposal.md#文件产出统一到资料库)、[消息处理命名](shared/rel005-upstream-retirement-and-identity/proposal.md#消息处理选项命名精简)、[本地模型入口顺序](shared/rel005-upstream-retirement-and-identity/proposal.md#接入本地模型入口移至底部)、[AI 分组小标题](shared/rel005-upstream-retirement-and-identity/proposal.md#ai-图像与决策分组标题)、[执行记录紧凑显示](shared/rel005-upstream-retirement-and-identity/proposal.md#执行记录卡片紧凑显示)、[USB 手机观看接管退役](shared/rel005-upstream-retirement-and-identity/usb-phone-viewer-retirement-20261201.md)、[工作区切换入口](shared/rel005-upstream-retirement-and-identity/qa.md#工作区切换入口命名与禁用) · [回复风格单行](shared/rel005-upstream-retirement-and-identity/qa-reply-style-one-line-20261215.md) |
| REL006 | CLI 与桌面端内置引擎独立连接 | [proposal.md](shared/rel006-native-cli-and-desktop-connections/proposal.md) | 🟡 Codex 连接核对最近轮次，提供可选的状态插件。后台任务跟踪、桌面会话发现及应用会话界面已在本地开发。[本机 AI 应用统一列表、七组应用来源选择和后台委派](shared/rel006-native-cli-and-desktop-connections/qa.md#七组应用的自动选择与后台委派)已做隔离验证，独立包分发、真实账号和发行安装另验。 | [v0.2.4-rc.10 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) · [v0.2.4-rc.9 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [Codex 会话选模](shared/rel006-native-cli-and-desktop-connections/qa.md#codex-会话选模2026-12-16) · [v0.2.4-rc.4 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果) · [v0.2.4-rc.3 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.3-20261214.md#rc-发行结果) · [本次 CLI 控制](shared/rel006-native-cli-and-desktop-connections/qa.md#cli-会话控制2026-12-13)、[其他 Agent 会话与详情](shared/rel006-native-cli-and-desktop-connections/native-conversation-management-20261206.md)、[Codex 会话管理](shared/rel006-native-cli-and-desktop-connections/conversation-management-20261205.md)、[DSH 检测](shared/rel006-native-cli-and-desktop-connections/qa.md#2026-12-05-dsh-desktop-检测与启动兼容) |
| REL007 | 国内应用目录与 IM 消息渠道接入 | [proposal.md](shared/rel007-domestic-app-catalog-and-im-channels/proposal.md) | 🟡 公网连接器已预发布，详情和代理修订仅本地验证，真实账号和内网另验 | [v0.3.0-rc.1 验收](shared/rel002-release-and-issue-workflow/release-v0.3.0-rc.1-20261221.md#rc-发行结果) · [v0.2.4-rc.11 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.11-20261220.md#rc-发行结果) · [v0.2.4-rc.9 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) · [v0.2.4-rc.8 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [v0.2.4-rc.5 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果) · [界面精简验收](shared/rel007-domestic-app-catalog-and-im-channels/welink-login-compact-20261215.md) · [扫码登录验收](shared/rel007-domestic-app-catalog-and-im-channels/welink-login-20261215.md) · [CLI 同步验收](shared/rel007-domestic-app-catalog-and-im-channels/welink-cli-20261215.md) · [v0.2.4-rc.2 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md#rc-发行结果) · [v0.2.4-rc.1 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.1-20261210.md#rc-发行结果) · [消息按需读取](shared/rel007-domestic-app-catalog-and-im-channels/welink-messages-20261209.md) · [WeLink 状态修复](shared/rel007-domestic-app-catalog-and-im-channels/welink-status-20261209.md) · [v0.2.3 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-20261209.md#最终发行结果) · [RC4 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.4-20261207.md#最终发行结果)、[技术规则](shared/rel007-domestic-app-catalog-and-im-channels/spec.md)、[分期与依赖](shared/rel007-domestic-app-catalog-and-im-channels/plan.md)、[任务](shared/rel007-domestic-app-catalog-and-im-channels/tasks.md)、[验收](shared/rel007-domestic-app-catalog-and-im-channels/qa.md) · [错误诊断（本地未发布）](shared/rel007-domestic-app-catalog-and-im-channels/office-errors-20261207.md) |
| REL008 | 所有 Bot 创建普通 Bot | [proposal.md](shared/rel008-bot-creation-for-all/proposal.md) | 🟢 当前本机实现已合入 main 并随 v0.2.1 发布；原专项隔离证据保留，完整 Windows、正式安装与升级通过，外部边界见正文 | [实际验收与证据](shared/rel008-bot-creation-for-all/qa.md) |
| REL009 | Bot 资料与协作权限对齐 | [proposal.md](shared/rel009-bot-profile-and-collaboration-permissions/proposal.md) | 🟡 新建 Bot 随机分配角色头像，优先选用未使用的造型，保留已有头像。 | [v0.2.4 正式验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) · [v0.2.4-rc.12 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果) · [v0.2.4-rc.9 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) · [v0.2.4-rc.5 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果) · [工具与参数](shared/rel009-bot-profile-and-collaboration-permissions/tools.md)、[实际验收](shared/rel009-bot-profile-and-collaboration-permissions/qa.md)、[资料命名与预览](shared/rel009-bot-profile-and-collaboration-permissions/qa.md#资料字段命名与角色预览)、[回执卡片方案](shared/rel009-bot-profile-and-collaboration-permissions/design/operation-receipts-20261205.md)、[回执卡片验收](shared/rel009-bot-profile-and-collaboration-permissions/qa-operation-receipts-20261205.md) |
| REL010 | 设置中的 Token 消耗总量 | [proposal.md](settings/rel010-token-usage/proposal.md) | 🟡 Token 用量和费用组成展示已发布；模型、周期与 Bot 筛选沿实际数据和专项范围。 | [v0.2.4-rc.5 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果) · [构成稿与验收](settings/rel010-token-usage/qa-composition-20261215.md) · [RC4最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.4-20261207.md#最终发行结果) · [原总览](settings/rel010-token-usage/qa.md) · [12-07明细验收](settings/rel010-token-usage/qa-bot-model-20261207.md) |
| REL011 | Dr Eggbot Bot 设计师模板 | [proposal.md](shared/rel011-dr-eggbot-template/proposal.md) | 🟢 当前本机实现已合入 main 并随 v0.2.1 发布；原专项隔离证据保留，完整 Windows、正式安装与升级通过，外部边界见正文 | [任务](shared/rel011-dr-eggbot-template/tasks.md)、[实际验收](shared/rel011-dr-eggbot-template/qa.md) |
| REL012 | 定时任务调度与配置精简 | [proposal.md](shared/rel012-routine-scheduling-alignment/proposal.md) | 🟡 已保存的单项例行任务可直接通过编辑查看配置，待确认任务保留详情。 | [v0.2.4 正式验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) · [v0.2.4-rc.12 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果) · [v0.2.4-rc.11 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.11-20261220.md#rc-发行结果) · [v0.2.4-rc.10 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) · [v0.2.4-rc.9 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) · [v0.2.4-rc.8 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [协议与兼容](shared/rel012-routine-scheduling-alignment/spec.md)、[实际验收](shared/rel012-routine-scheduling-alignment/qa.md) |
| REL013 | 分组整理与账号共享记忆 | [proposal.md](shared/rel013-account-shared-memory/proposal.md) | 🟢 当前本机实现已合入 main 并随 v0.2.1 发布；原专项隔离证据保留，完整 Windows、正式安装与升级通过，外部边界见正文 | [任务](shared/rel013-account-shared-memory/tasks.md) · [验收](shared/rel013-account-shared-memory/qa.md) |
| REL014 | 主聊天中的 Bot 往来与双方对话 | [proposal.md](shared/rel014-bot-exchange-timeline/proposal.md) | 🟡 发起方聊天更新跨 Bot 审批状态，合并重复的超时提醒。 | [v0.2.4-rc.10 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [高保真设计](shared/rel014-bot-exchange-timeline/proposal.md#高保真设计) · [本地验收](shared/rel014-bot-exchange-timeline/qa.md) |
| REL015 | 系统提示词与工具上下文开销优化 | [proposal.md](shared/rel015-prompt-and-tool-context-budget/proposal.md) | 基础优化及 RC5 文字精简保留；Data 按需发现随 RC6 发布，默认首轮声明减少，数据任务可能增加一次发现请求；真实分词、整项成本和模型质量继续分别核验 | [RC6 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.6-20261208.md#最终发行结果) · [数据工具按需发现](shared/rel015-prompt-and-tool-context-budget/data-discovery-20261208.md) · [RC5 发行验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.5-20261208.md) · [文字精简专项](shared/rel015-prompt-and-tool-context-budget/wording-20261208.md) · [验收记录](shared/rel015-prompt-and-tool-context-budget/qa.md) · [验收条件](shared/rel015-prompt-and-tool-context-budget/proposal.md#验收条件) · [证据与对照](shared/rel015-prompt-and-tool-context-budget/proposal.md#证据与外部对照) |
| REL016 | 对话压缩的信息保留与成本观测 | [proposal.md](shared/rel016-context-compaction-fidelity/proposal.md) | 🟡 改进对话摘要合并、来源摘录和展开收起，保留旧摘要显示。 | [v0.2.4 正式验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) · [v0.2.4-rc.12 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果) · [v0.2.4-rc.1 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.1-20261210.md#rc-发行结果) · [RC4 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.4-20261207.md#最终发行结果)、[任务](shared/rel016-context-compaction-fidelity/tasks.md) · [验收](shared/rel016-context-compaction-fidelity/qa.md) · [摘要分割线设计](shared/rel016-context-compaction-fidelity/design/context-summary-divider-20261205.md) · [分割线验收](shared/rel016-context-compaction-fidelity/qa-context-summary-divider-20261205.md) · [当前请求边界（本地未发布）](shared/rel016-context-compaction-fidelity/current-request-20261207.md) |
| REL017 | 模型图片理解能力与输入约束 | [proposal.md](shared/rel017-model-image-input/proposal.md) | 🟡 显式配置的远程 HTTP 模型地址可用于图片和电脑工具，外部服务按配置另验。 | [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [范围与任务](shared/rel017-model-image-input/proposal.md#交付进展) · [眼睛开关验收](shared/rel017-model-image-input/qa-eye-toggle-20261205.md) · [远程 HTTP 验收](shared/rel017-model-image-input/qa.md#远程-http-模型地址) · [三态历史](shared/rel017-model-image-input/qa.md) |
| REL018 | Bot 记忆统一与会话笔记退役 | [proposal.md](shared/rel018-bot-memory-simplification/proposal.md) | 🟡 改进长期记忆提取、偏好更正及整理预览。本机补做限定范围的整理，可在 30 天内撤销。语义检索评估待办。 | [v0.2.4 正式验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) · [v0.2.4-rc.12 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果) · [v0.2.4-rc.10 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) · [v0.2.4-rc.9 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) · [v0.2.4-rc.8 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [v0.2.4-rc.5 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果) · [v0.2.4-rc.4 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果) · [任务](shared/rel018-bot-memory-simplification/tasks.md) · [验收](shared/rel018-bot-memory-simplification/qa.md) · [内部读取](shared/rel018-bot-memory-simplification/internal-read-20261215.md#当前结论) · [归档显示](shared/rel018-bot-memory-simplification/archive-visibility-20261214.md) · [范围标题](shared/rel018-bot-memory-simplification/labels-and-context-view-20261214.md) · [上下文精简](shared/rel018-bot-memory-simplification/context-compaction-20261214.md) |
| REL019 | 工具审批与文件保护 | [proposal.md](shared/rel019-tool-approval-and-file-protection/proposal.md) | 🟡 内置浏览器支持手动接管和底栏交还。实际网站和企业登录状态另验。 | [v0.2.4 正式验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) · [v0.2.4-rc.12 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果) · [v0.2.4-rc.11 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.11-20261220.md#rc-发行结果) · [v0.2.4-rc.10 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) · [v0.2.4-rc.9 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) · [v0.2.4-rc.8 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [v0.2.4-rc.5 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果) · [任务](shared/rel019-tool-approval-and-file-protection/tasks.md) · [原验收](shared/rel019-tool-approval-and-file-protection/qa.md) · [本次验收](shared/rel019-tool-approval-and-file-protection/qa-outbound-segmented-20261215.md) |
| REL020 | Desktop 应用连接、会话管理与 Bot 签到 | [proposal.md](shared/rel020-desktop-app-connections-and-checkin/proposal.md) | 🟡 应用会话支持右键操作和本机移除，打开原应用等依赖对应应用能力。 | [v0.2.4 正式验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) · [v0.2.4-rc.12 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果) · [v0.2.4-rc.11 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.11-20261220.md#rc-发行结果) · [v0.2.4-rc.10 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) · [v0.2.4-rc.9 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) · [v0.2.4-rc.8 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [v0.2.4-rc.6 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.6-20261216.md#rc-发行结果) · [v0.2.4-rc.5 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果) · [独立签到实施](shared/rel020-desktop-app-connections-and-checkin/independent-checkin-implementation-20261215.md) · [本次验收](shared/rel020-desktop-app-connections-and-checkin/qa-independent-checkin-20261215.md) · [WB／Qoder 升级兼容](shared/rel020-desktop-app-connections-and-checkin/wb-qoder-upgrade-compatibility-20261215.md) · [TRAE 升级兼容](shared/rel020-desktop-app-connections-and-checkin/trae-upgrade-compatibility-20261215.md) · [独立签到可行性](shared/rel020-desktop-app-connections-and-checkin/independent-checkin-analysis-20261215.md) · [v0.2.4-rc.4 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果) · [v0.2.4-rc.2 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md#rc-发行结果) · [CodeAI 格式修复](shared/rel020-desktop-app-connections-and-checkin/codeai-history-format-20261210.md) · [v0.2.4-rc.1 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.1-20261210.md#rc-发行结果) · [v0.2.3 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-20261209.md#正式版发行结果) · [WorkBuddy 会话](shared/rel020-desktop-app-connections-and-checkin/workbuddy-sessions-20261209.md) · [CodeAI 会话](shared/rel020-desktop-app-connections-and-checkin/codeai-20261208.md) · [RC6 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.6-20261208.md#最终发行结果) · [WorkBuddy 实施](shared/rel020-desktop-app-connections-and-checkin/workbuddy-20261208.md) · [规格](shared/rel020-desktop-app-connections-and-checkin/spec.md) · [任务](shared/rel020-desktop-app-connections-and-checkin/tasks.md) · [验收](shared/rel020-desktop-app-connections-and-checkin/qa.md) |
| REL021 | 逐模型上下文预算 | [proposal.md](shared/rel021-model-context-budget/proposal.md) | 🟡 v0.4.0-rc.6 已调整连续工具调用的工作便笺。[聊天进度、工具开关与最终答复](shared/rel021-model-context-budget/proposal.md#聊天进度与最终答复)与[单聊上翻历史消息](shared/rel021-model-context-budget/proposal.md#单聊上翻历史消息)已在本地实现并通过隔离验证，未发布。 | [v0.2.4-rc.9 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [v0.2.4-rc.2 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md#rc-发行结果) · [无正文补答](shared/rel021-model-context-budget/empty-reply-recovery-20261210.md) · [v0.2.4-rc.1 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.1-20261210.md#rc-发行结果) · [工具整合与新交接](shared/rel022-connector-capabilities-and-automation-reliability/tool-contracts-20261209.md) · [压缩恢复](shared/rel021-model-context-budget/compaction-recovery-20261209.md) · [原失败状态](shared/rel021-model-context-budget/evidence/compaction-recovery-final-20261209/final-status.md) · [v0.2.3 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-20261209.md#正式版发行结果) · [RC6 最终验收](shared/rel002-release-and-issue-workflow/release-v0.2.3-rc.6-20261208.md#最终发行结果) · [规格](shared/rel021-model-context-budget/spec.md) · [高保真](shared/rel021-model-context-budget/design/README.md) · [实施验收](shared/rel021-model-context-budget/qa.md) · [单轮续跑](shared/rel021-model-context-budget/context-continuation-20261208.md) · [刷新修复](shared/rel021-model-context-budget/budget-meter-refresh-20261208.md) |
| REL022 | 连接能力与自动任务可靠性 | [proposal.md](shared/rel022-connector-capabilities-and-automation-reliability/proposal.md) | 🟡 支持按授权查询 GitHub 本人仓库，调整网页切换确认和代理处理。企业环境另验。 | [v0.2.4-rc.11 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.11-20261220.md#rc-发行结果) · [v0.2.4-rc.8 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [v0.2.4-rc.6 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.6-20261216.md#rc-发行结果) · [v0.2.4-rc.5 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果) · [WeClaw 协议续接](shared/rel022-connector-capabilities-and-automation-reliability/weclaw-protocol-20261215.md) · [UUID 核查](shared/rel022-connector-capabilities-and-automation-reliability/weclaw-uuid-check-20261215.md) · [v0.2.4-rc.4 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果) · [v0.2.4-rc.3 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.3-20261214.md#rc-发行结果) · [v0.2.4-rc.1 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.1-20261210.md#rc-发行结果) · [续接验收](shared/rel022-connector-capabilities-and-automation-reliability/weclaw-remaining-implementation-20261210.md) · [完整方案](shared/rel022-connector-capabilities-and-automation-reliability/weclaw-remaining-plan-20261209.md) · [工具契约](shared/rel022-connector-capabilities-and-automation-reliability/tool-contracts-20261209.md) · [连接器审查](shared/rel022-connector-capabilities-and-automation-reliability/connector-audit.md) · [服务发现](shared/rel022-connector-capabilities-and-automation-reliability/weclaw-discovery-20261209.md) · [任务](shared/rel022-connector-capabilities-and-automation-reliability/tasks.md) · [验收](shared/rel022-connector-capabilities-and-automation-reliability/qa.md) |
| REL023 | CodeHub 应用连接与合并请求检视 | [proposal.md](shared/rel023-codehub-app-connection/proposal.md) | 🟡 多站点已交付。登录与 MFA 误报修复已做隔离验证，待内网验收及发布。 | [v0.2.4-rc.8 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) · [v0.2.4-rc.7 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) · [验证记录](shared/rel023-codehub-app-connection/qa.md) · [任务](shared/rel023-codehub-app-connection/tasks.md) · [多站点原型，已接入开发源码，待内网验收与发布](shared/rel023-codehub-app-connection/prototype/multi-site/index.html) |
| REL024 | 跨 Bot 待办与任务通知 | [proposal.md](desktop/rel024-bot-action-inbox/proposal.md) | 🟡 任务中心集中展示待办、自动化、日历与执行记录，聊天内保留快捷待办。 | [v0.2.4-rc.11 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.11-20261220.md#rc-发行结果) · [v0.2.4-rc.9 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) · [v0.2.4-rc.8 验收](shared/rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) · [原型](desktop/rel024-bot-action-inbox/prototype/index.html) · [实现与验证](desktop/rel024-bot-action-inbox/qa.md) |
| REL025 | 本机 AI 应用连接能力对标与调度体验升级 | [proposal.md](shared/rel025-native-agent-connection-parity/proposal.md) | 11 组均已有本地实现和隔离验证，18 个本机连接器包已在暂存目录验证。[RC1 后存量兼容复核](shared/rel025-native-agent-connection-parity/evidence/compatibility-review.md)已做本地隔离验证，待后续候选和厂商实机验收。 | [隔离验收](shared/rel025-native-agent-connection-parity/evidence/rc04.md) · [技术方案](shared/rel025-native-agent-connection-parity/spec.md) · [任务拆解](shared/rel025-native-agent-connection-parity/tasks.md) · [离线高保真原型](shared/rel025-native-agent-connection-parity/prototype/local-ai-apps-quota-and-sessions/index.html) · [v0.4.0-rc.1 已发布](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) |
| REL026 | 应用详情「当前连接状态」重排 | [proposal.md](desktop/rel026-app-detail-connection-status/proposal.md) | 已完成本地开发与隔离验证。真实账号与企业源联调另验。 | [验收记录](desktop/rel026-app-detail-connection-status/qa.md) · [证据](desktop/rel026-app-detail-connection-status/evidence/README.md) · [任务](desktop/rel026-app-detail-connection-status/tasks.md) · [交互原型](desktop/rel026-app-detail-connection-status/prototype/index.html) · [v0.4.0-rc.1 已发布](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) |
| REL027 | 侧边栏连接器更新提示与快览升级 | [proposal.md](desktop/rel027-sidebar-connector-update-indicator/proposal.md) | 已实现侧栏提示与快览，联动批量升级确认，已完成本地隔离验证。 | [验收记录](desktop/rel027-sidebar-connector-update-indicator/qa.md) · [交互原型](desktop/rel027-sidebar-connector-update-indicator/prototype/index.html) · [任务清单](desktop/rel027-sidebar-connector-update-indicator/tasks.md) · [v0.4.0-rc.1 已发布](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) · [按网络区分更新提示](desktop/rel027-sidebar-connector-update-indicator/qa.md#按网络区分更新提示) · [仅在有更新时显示快览，本地已验证，待发布](desktop/rel027-sidebar-connector-update-indicator/qa.md#仅在有更新时显示快览) |
| REL028 | 应用通用能力组合与动态化架构升级 | [proposal.md](shared/rel028-app-capability-composition/proposal.md) | P1 已交接，P2 已通过终审，[P3 统一审批](shared/rel028-app-capability-composition/evidence/p3-approval-and-origins.md)、[P4 网页](shared/rel028-app-capability-composition/evidence/p4-web.md)、[P5 应用授权](shared/rel028-app-capability-composition/evidence/p5-apps.md)已本地验证，交接见分项回执。连接器分发另验。 | [技术规格](shared/rel028-app-capability-composition/spec.md) · [实施清单与专项验收](shared/rel028-app-capability-composition/tasks.md) · [P1 验收记录](shared/rel028-app-capability-composition/evidence/p1-implementation-verification-20261225.md) · [P0-B 迁移验证](shared/rel028-app-capability-composition/evidence/p0b-migration-spike-20261225.md) · [P0-A 浏览器验证](shared/rel028-app-capability-composition/evidence/p0a-browser-spike-20261225.md) · [离线高保真原型](shared/rel028-app-capability-composition/prototype/app-capability-composition/index.html) · [v0.4.0-rc.1 已发布](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) · [六种连接方式模板方案](shared/rel028-app-capability-composition/design/connection-templates.md) · [连接方式统一高保真](shared/rel028-app-capability-composition/prototype/connection-templates/index.html#apps)（[第 5 步公共框架及 Codex 已随 RC6 发布](shared/rel028-app-capability-composition/evidence/connection-templates-dev.md)，其他应用待迁移） |
| REL029 | 智能交互回答（Intelligent UI） | [proposal.md](shared/rel029-intelligent-ui/proposal.md) | 🟡 RC2 冻结后的[卡片分工、图表联动与首批迁移](shared/rel029-intelligent-ui/evidence/rollout-20261228.md)在 dev 验证。桌面单聊 Beta 默认关闭。[同题分流](shared/rel029-intelligent-ui/evidence/routing-20261228.md)从 22/30 到 25/30。追问只写草稿，手动重新生成失败卡片。[DeepSeek 直连复测](shared/rel029-intelligent-ui/evidence/rc-deepseek-20261227.md)6 题中 4 题达到预期。[新验证](shared/rel029-intelligent-ui/evidence/beta-next-20261227.md)含两模型、协议模拟和本机文件。未发布。 | [接入与决策](shared/rel029-intelligent-ui/beta.md) · [验证](shared/rel029-intelligent-ui/evidence/beta-20261227.md) · [P1 实时试用](shared/rel029-intelligent-ui/evidence/p1-live-20261227.md) · [绑定复测和 P1](shared/rel029-intelligent-ui/evidence/p0b-binding-p1-20261226.md) · [P0b 复测](shared/rel029-intelligent-ui/evidence/p0b-20261226.md) · [P0a 验证](shared/rel029-intelligent-ui/evidence/p0a-20261226.md) · [图表联动](shared/rel029-intelligent-ui/proposal.md#图表交互) · [第四版方案](shared/rel029-intelligent-ui/spec.md) · [任务清单](shared/rel029-intelligent-ui/tasks.md) · [真实模型评测](shared/rel029-intelligent-ui/evidence/p0-generation-20261226.md) · [合成测试](shared/rel029-intelligent-ui/evidence/quickjs-worker-20261226.md) |

进度：29 项需求。当前发布、分期完成与外部待验收范围按上表及各需求正文分别记录。

REL005 [平台与工具契约回归](shared/rel005-upstream-retirement-and-identity/platform-tools-batch.md)：225 项通过，完整 Windows 与安装门禁继续，WeLink 后补。

REL005 [独立数据与平台回归](shared/rel005-upstream-retirement-and-identity/data-platform-batch.md)：372 通过，3 项本机符号链接权限失败保留待 runner，完整 Windows 与安装继续。

REL005 [当前统一界面契约](shared/rel005-upstream-retirement-and-identity/current-view-contract-batch.md)：22 文件 178 项及类型、Lint 通过，完整 Windows 与安装继续。

REL005 [分片启动与本地化复查](shared/rel005-upstream-retirement-and-identity/windows-regression-20261130.md#分片启动异常与定向复查) 已通过 653 项定向检查，待完整 Windows 回归及安装确认。

REL005 [Pi 电脑、云端与权限复查](shared/rel005-upstream-retirement-and-identity/windows-regression-20261130.md#pi-电脑云端与权限复查) 的 390 项定向检查通过，待完整 Windows 回归及安装确认。

2026-12-02：REL005 已获授权退役多人云端团队与访客借用，保留历史读取、导出及权限隔离；实施与验证任务见 [REL005 方案](shared/rel005-upstream-retirement-and-identity/proposal.md#多人云端团队与访客借用退役)。REL002 v0.2.1 仍处于候选整合和回归阶段，[完整回归未通过](shared/rel002-release-and-issue-workflow/release-v0.2.1-20261202.md#完整回归与后续修复)，尚未合入 main 或发布。

2026-12-02：REL005 多人云端团队与访客借用的源码及专项隔离验证完成，保留本机终端鉴权、历史读取与导出，详见 [退役验收](shared/rel005-upstream-retirement-and-identity/workspace-retirement-20261202.md)。v0.2.1 完整 Windows、安装、升级和发布仍待完成。
