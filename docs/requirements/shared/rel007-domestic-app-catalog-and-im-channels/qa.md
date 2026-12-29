# REL007 首批应用与 IM 私聊首版验收

## 应用列表再次打开

- 在隔离的 Chrome 页面挂载真实侧栏和应用面板。模拟渠道接口延迟 800 毫秒，图标延迟 240 毫秒。连续打开三次，修改前三次均显示三条「正在加载」。修改后首次显示「查看状态」，之后两次直接显示刚核对过的结果。第二次打开前模拟微信断开，后台检查后按钮更新为「连接」，第三次打开保持一致。
- 侧栏入口悬停 920 毫秒后打开，17 个图标位置均已显示，15 份本地图标只请求一轮。1080 和 375 像素宽窗口均无横向溢出。直接点击首次打开时，图标仍受本地资源读取速度影响。
- `ImChannelCard.dom.test.ts`、`SidebarConnectApps.dom.test.ts`、`SidebarConnectApps.test.ts` 和 `PluginsPanel.native.test.ts` 覆盖状态刷新、延迟回包、30 秒过期、不同应用实例、异常提示、侧栏入口和详情登录入口。只在内存中保留已连接或未连接的状态和时间，详情仍按原权限重新读取。
- 仅修改宿主界面，未调整连接器包、授权或已有账号。未在第三方实号、安装包和升级场景验证，未发布。

[v0.3.0-rc.6](../rel002-release-and-issue-workflow/release-v0.3.0-rc.6-20261224.md#rc-发行结果) 已包含企业连接器生产签名、在线更新和重启恢复。Windows 主程序安装和升级已验收。第三方实机、企业环境与独立连接器上架另验。

2026-12-24 · v2 验证覆盖公钥指纹、旧生产及试点身份、同名错误公钥、相同目录序号换钥、离线恢复。内网真实生产签名、附件下载及整机重启须另验。

2026-12-24 · 内网回传 Fix5 覆盖安装、自动首启、桌面冷启动及整机重启后首次启动均通过。Catalog 3 和三个 1.0.0 安装保留，未再误报 companyNetwork。此证据只覆盖试点版。生产公钥已按 SPKI DER 计算 SHA-256 并匹配交接值。生产目录签名、真实下载、VPN 恢复及生产客户端账号保留另验。

2026-12-24 · Fix5 已在隔离环境复现 W3 失败阻断目录、后台失败吞掉手动刷新和中文 ping 输出误判。修复后首轮 68 项连接器测试和 8 项网络测试通过。另验错误分类、缓存、VPN 恢复及安装包。真实 OpenX、Windows 重启、账号保留由内网复测。

2026-12-24 · 补充真实网络栈回归。Node 24 内置 fetch 与 Undici 8 的回调协议不同，企业专用请求使用 Dispatcher1Wrapper 并按需加载。回环 HTTPS 临时证书在模拟 Windows 系统根下仅企业请求通过，默认请求前后均拒绝。临时密钥生成三份序号 3 的模拟清单和三个 1.0.0 包，离线再上线后实例、启停与本地文件逐字节一致。真实验收以试点交接包内报告与内网反馈为准。

2026-12-24 · Fix3 内网复测仍失败。现场对照表明文件可见性与创建和启动环境有关，尚未定位具体驱动。Fix4 在独立试点源码中运行 9 个专项文件共 344 项通过，桌面启动 22 项通过，Windows 跳过 1 项仅适用于其他平台的测试。安装包解包 1178 个文件与构建输出逐份一致。无文件、旧默认文件无效时快捷方式启动均取得双源及 3 个企业本地状态接口。上述测试不代表线上 Catalog 3 验签或内网重启通过。

2026-12-24 · Fix2 试点整机重启后同一主进程两轮共十次 ENOENT，内网另测文件可打开。新增测试仅让目标路径的 lstatSync 抛 ENOENT，真实打开并验证句柄，旧代码失败，修复后通过。试点安装包单独验证，真实重启另验。

2026-12-23 · Fix1 收到整机重启后 missing 的报告，原配置和安装记录仍在。旧日志未记录选址，无法确定 Windows 底层诱因。两项新增回归在旧实现均失败，修复后通过。复验需覆盖无配置、晚到、持续缺失、手动重试、受管路径优先、恢复后保留三份 1.0.0 安装记录，以及真实 Windows 重启。模拟时序和试点整机重启分别记录。

2026-12-23 · 交接工具隔离用例通过，覆盖缺少更新说明、登记错误、包内容变化未升版、分发类型错误和仅修改更新说明。内网反馈新站 Catalog 3 的六项 probe 匹配，手动提供配置及系统 CA 后三个 1.0.0 均安装连接成功。新增启动回归检查，真实快捷方式、企业 CA、系统重启和原位升级待复测。CodeHub 仓库发现单独跟踪。

2026-12-23 · 企业 OpenX 使用临时密钥和模拟下载验证。首轮 6 文件 62 项通过，含企业静态目录、离线安装、签名与下载异常。补充撤销、换址和升级用例，最终统计及构建摘要以交付报告为准。内网真实 Pages、Release、历史升级和正式发布另验。

[v0.3.0-rc.4](../rel002-release-and-issue-workflow/release-v0.3.0-rc.4-20261222.md#rc-发行结果) 已包含按连接方式批量升级、内置版本迁移与使用中保护。Windows 主程序安装和升级已验收。第三方实机、企业环境与独立连接器上架另验。

## 内置连接器迁移与一键升级

2026-12-22 · RC3 后的开发版，未发布。

- 在隔离 Chrome 中使用模拟连接器接口验证 1120×880 浅色和 375×720 深色。[应用首页](evidence/batch-upgrade/01-home.png)按 4 个应用汇总 5 个包。[CodeAI 待机](evidence/batch-upgrade/04-legacy.png)可见内置版本和升级按钮。[批量确认](evidence/batch-upgrade/08-batch.png)与[窄屏](evidence/batch-upgrade/07-batch-dark.png)可独立勾选，取消后无安装请求，WorkBuddy 只升级签到来源。默认不启用新增能力。
- [后台进度](evidence/batch-upgrade/09c-background.png)验证任务占用、收起和重新打开。模拟 CodeHub 超时后[仅重试失败项](evidence/batch-upgrade/10-retry.png)，结果弹窗按 Escape 返回首页。[CodeAI 升级后](evidence/batch-upgrade/13-codeai-upgraded.png)仍可断开并显示最新版本。
- 自动化覆盖批量确认与取消、授权变化、来源失效、独立安装包、签名验证、任务占用及分源查询。真实第三方账号、内网部署及 Windows 安装升级随对应环境另验。

[v0.3.0-rc.3](../rel002-release-and-issue-workflow/release-v0.3.0-rc.3-20261222.md#rc-发行结果) 已包含按应用管理连接方式、可信目录支持及下载故障提示。Windows 主程序安装和升级已验收。第三方实机、企业环境与独立连接器上架另验。

[v0.3.0-rc.2](../rel002-release-and-issue-workflow/release-v0.3.0-rc.2-20261221.md#rc-发行结果) 已包含连接器详情、系统代理下载和企业软件源支持。Windows 主程序安装和升级已验收。第三方实机、企业环境与独立连接器上架另验。

## 按应用组织连接器

2026-12-22 · Windows x64 开发工作区。执行 pnpm typecheck 通过。将 Git 附带的 OpenSSL 加入本次验证进程 PATH，启用 AI_BOT_CDP_E2E=1。连接器、代理、Bot 工具目录和桥接、文件大小、预检、应用界面等 41 个文件 [978 项通过](evidence/application-catalog-v3/regression.log)，无跳过。使用隔离服务、模拟传输和临时目录，Chrome 使用本地模拟订单网站。

- [检查记录](evidence/application-catalog-v3/checks.json)与 [WorkBuddy](evidence/application-catalog-v3/workbuddy.png)、[窄屏](evidence/application-catalog-v3/workbuddy-cli-dark.png)、[更新列表](evidence/application-catalog-v3/updates.png)。模拟 5 个可更新包归入 4 项产品；切换与取消只作用于选中来源。
- 新建临时密钥跑公网站点签发、续签、版本冲突、混批、撤销与旧客户端验证。重建包与本地公网 dist 比较 30/30 一致。企业 ZIP 核对摘要后重新解压，4 项发布回归、3 个包和 6 个脱敏样例通过。示例源另测动态 Web/MCP，默认试验源只含 3 个原生包。
- 企业仓本地提交 601b88165093604ca762366bd508b24268fe298e。交接 ZIP SHA-256 为 `2d798d1847af891c612b58c4dc6f3078af6ee319f964d50808d78ed63b55054b`。不含正式密钥，未上传。
- 真实企业登录、系统适配和制品站仍由内网验收。没有用真实账号发起读写，没有向公网分发新版目录，没有改动 RC2 或发布主程序。

2026-12-21 · [v0.3.0-rc.1](../rel002-release-and-issue-workflow/release-v0.3.0-rc.1-20261221.md#rc-发行结果) 已预发布。Windows x64 支持在应用详情安装、更新和管理公网连接器。安装及两条升级路径已验收，第三方真实账号和任务连续性另验。

2026-12-20 · [v0.2.4-rc.11](../rel002-release-and-issue-workflow/release-v0.2.4-rc.11-20261220.md#rc-发行结果) 应用列表支持搜索、状态筛选和返回定位。应用详情区分连接与功能，MCP 服务器可单独管理。

## 下载失败原因提示

2026-12-21 · dev 独立验证，未纳入 v0.3.0-rc.2 候选。11 个文件共 174 项专项测试通过。使用本机 CONNECT 代理验证 407，使用模拟 Electron 响应验证桌面管道错误分类。隔离 HTTPS 服务验证签名异常、损坏包阻断、重试及本机状态，另测签名缺失和格式错误。只有明确识别的超时、代理连接、代理认证、证书、签名、完整性校验及企业网络问题显示具体提示。未知错误保留通用提示。

Chrome 隔离环境用模拟接口检查 4 个应用的状态行和弹窗，共 8 个场景。页面没有显示原始代理信息，取消未触发安装。公司真实网络和 Windows 安装升级另验。

[GitHub 代理认证](evidence/download-problems-20261221/github-status.png) · [腾讯会议证书异常](evidence/download-problems-20261221/tmeet-dialog.png) · [企业网络提示](evidence/download-problems-20261221/welink-status.png) · [签名异常](evidence/download-problems-20261221/codeai-desktop-dialog.png)

## 应用详情与代理下载

2026-12-21 · dev 本地隔离验证。17 个测试文件共 481 项通过，含独立服务端、签名测试源、下载与续传、界面交互及回归选择。只读状态接口未触发目录请求，拒绝 POST。全部 30 个公网入口和 3 个企业入口测试首次连接确认。此处为开发版清单，不代表线上数量。

Chrome 使用隔离数据和模拟接口检查 CodeAI、GitHub、腾讯会议和 WeLink。远程目录挂起时，本地版本可见，已装连接器可连接。取消下载确认未安装，更新完成未重新登录。检查了 1120 × 880 浅色和 375 × 720 深色布局。窄屏更新时按钮组换行，核对了标题和操作区域无重叠。

[等待目录](evidence/connector-controls-20261221/codeai-remote-pending.png) · [顶栏菜单](evidence/connector-controls-20261221/codeai-menu.png) · [窄屏更新](evidence/connector-controls-20261221/codeai-update-narrow.png) · [腾讯会议确认](evidence/connector-controls-20261221/tmeet-confirm.png) · [企业应用](evidence/connector-controls-20261221/welink-new.png) · [企业应用窄屏更新](evidence/connector-controls-20261221/welink-update.png)

Windows 命名管道使用模拟 Electron 响应，覆盖公网签名目录及包、代理绕过、断点续传和透明解压后的重新下载。未改系统设置，未用真实账号或真实代理下载，待公司网络、完整 Windows 安装升级与发布验收。此次修改未包含在 v0.3.0-rc.1。

## 桌面开发版公网源

2026-12-21 · Windows x64 下用独立数据目录启动 `pnpm dev`，GitHub 从未配置变为在线。27 个公网连接器均返回可安装的 1.0.0，已安装数为 0。未配置企业源时 WeLink 仍返回 404。启动、宿主、发布、存储及隔离 HTTPS 安装更新共 5 个测试文件 40 项通过。未对真实账号执行安装或授权，未更改安装版。

## 企业连接器隔离验证

2026-12-21 · 本地开发与可传递交付包。三个 1.0.0 试验包使用临时签发身份，未保留试验私钥。独立目录安装三个实包，QuickJS 执行 CodeHub 返回层级、WeLink 消息与邮件、员工助手模型、历史及分页共六个样例。另一隔离目录完成加密密钥初始化、签发、重签、单包 1.0.1 更新与撤销。普通公网安装不配置企业源时对企业包接口仍返回 404。用户旧版连接和原 CLI 继续按兼容路径处理。

- 8 个测试文件 179 项通过，覆盖原 27 个公网包、签名、企业安装管理与发布选测。补充回读后，4 个文件 22 项通过，覆盖本机回环 HTTPS、HTTP 200 登录页拒绝、企业及公网服务和 UI。网络探测 8 项通过。测试集合存在重叠，不累计。
- UI 13 个文件 296 项通过，模拟企业源和账号在 1060 浅色、375 深色验证确认框、取消、回焦和单次安装。CodeHub 4 个文件 26 项通过。没有给真实账号发送消息，没有批准真实项目访问。
- [待内网验收](enterprise-deployment.md#6-内网验收回传)包括企业托管、普通员工下载、外网不可读、真实客户端与旧用户迁移、正式签发及内网续签。试验包不能证明正式内网服务、完整 Windows 发行和公开版移除企业实现已经完成。

## 连接器分阶段验收

[范围和交付条件](proposal.md#连接器独立安装与更新) · [运行接口](spec.md#连接器运行接口与权限) · [实施计划](plan.md#公网实施方案) · [任务编号](tasks.md#连接器分阶段交付)

### 正式公网包与独立业务脚本

2026-12-21 · [提交 8cc95c3](https://github.com/zhshenry/ai_bot_connectors/commit/8cc95c38c9a7a9a58fd0b8928126e5840fde822f) 新增 27 个 1.0.0 版本包、签名索引和验签公钥。压缩包合计 10,283 字节。发布前解压检查源文件、凭据、路径、主机、实际网卡地址和 gzip 元数据，未发现本机信息。20 个脚本可公开阅读，另 7 个托管服务仅包含声明。未上传主程序、客户账号、内网实现或私钥。

- 通过宿主按正式公钥和固定 Raw 地址匿名取回 29 个文件。包体、目录和公钥与受审副本一致。独立目录固定宿主版本参数 0.3.0，逐项确认安装 27 个包，20 个脚本全部加载。另通过本地 HTTPS 复测断网重启。腾讯会议依赖使用隔离替身，未注册真实账号或执行写操作。
- 隔离运行覆盖直接文件、网络、进程与宿主接口不可用，输入输出限制、无限循环中断、无状态执行、脚本语法错误保留旧实现、停用和移除。腾讯会议签名版本 3 → 4 仅换脚本，固定 CLI 和宿主验证纪要解析变化。现有托管 MCP 只有用户选择并核对条目版本后才建立归属，过期选择被拒绝。
- 应用、迁移、运行时和发布专项 247 项通过，4 项条件跳过。消息 80 项通过，桌面及本机应用 179 项通过，邮箱与会议 211 项通过、12 项依赖 Docker 测试环境跳过。各组有重叠。独立工作树通过类型检查、语言资源检查、服务打包和脱离 node_modules 启动。正式发布与真实业务账号验收仍独立跟踪。

### 公网多连接器开发验证

2026-12-21 · Windows x64 开发环境。分组回归有重叠，以下数字不相加。未操作用户的账号和已安装应用。

| 范围 | 结果与边界 |
| --- | --- |
| 打包与宿主 | 同级仓库 27 个源清单本地生成 27 个声明包，压缩共 5,747 字节。另用临时 HTTPS、独立服务和模拟依赖逐包安装 27 项，验证确认、升级、移除、Gmail 归属与内网 ID 拒绝。最新专项 10 文件 234 项通过。 |
| 公网 GitHub | [首次目录](https://github.com/zhshenry/ai_bot_connectors/tree/79b878a73b2a54e55043ba08280072bc05fbd5c7/demo)与[升级目录](https://github.com/zhshenry/ai_bot_connectors/tree/62f83d36b67f07eece95742bf2cfb1ae4a702a6f/demo)按各自提交从 Raw 匿名取回。本地预置测试公钥，固定模拟宿主版本 0.3.0，同一临时目录安装 1.0.0（211 字节），再安装 1.0.1（223 字节）。取消后确认失效，升级后仅保留 get_me，未自动增加 search_repositories，拒绝旧目录，卸载通过。初次直连停滞，接入现有 HTTPS 代理后以原生 Node 启动复测通过。没有发布 AI Bot 或使用 GitHub 业务账号。 |
| 原应用详情 | 前端回归 430 项通过，另有 3 项原有待办。隔离浏览器结合模拟接口验证 [1060 像素](evidence/connector-install/1060.png)、[375 像素](evidence/connector-install/375.png)、[管理菜单](evidence/connector-install/menu.png)及 Esc、焦点、取消时零包下载。 |
| 腾讯会议 | 固定宿主与模拟 CLI，升级包后能解析同一份纪要，写权限保持关闭。真实 CLI 1.1.5 共 18,994,739 字节，下载 1,060,046 字节后中断，206 续传余下 17,934,693 字节，归档 SHA-512 与程序 SHA-256 通过，未执行。 |
| MCP、邮箱 | 远端直连和代理分组共 593 项通过、9 项条件跳过。邮箱专项 126 项通过，真实服务及 Docker 等 12 项跳过。高德模拟请求改为注入传输，原代理环境复验通过。 |
| 消息与桌面 | 飞书、微信、QQ 及桌面和 CLI 组合 36 文件 527 项通过。权限收窄、消息字段映射和本机版本识别已覆盖，未使用真实平台收发。 |

上述测试阶段仅使用测试目录和临时密钥。后续正式分发结果见[正式公网包与独立业务脚本](#正式公网包与独立业务脚本)。真实账号、断电及满盘恢复、跨版本安装升级、完整 Windows 门禁及主程序发行另验。第二阶段按[内网确认单](enterprise-confirmation.md)核验。

### 首批开发验证

2026-12-21 · 基于 `fad8a1f8f`，Windows x64、Node 24.16.0、Vitest 4.1.11。现有应用页和 MCP 相关 5 文件 190 项先通过。加入首批测试后合并复测 10 文件 **220 项通过，0 失败，0 跳过**。前端和服务端 TypeScript 检查通过。通过数包含原用例，未与基线相加。

| 覆盖 | 隔离结果 | 仍待验证 |
| --- | --- | --- |
| P1 [清单校验](../../../../src/lib/connector-inventory.test.ts) | 原应用定义与 27 个迁移入口一致，Cursor CLI 别名不重复，保留桌面入口 | 真实存量账号、路由与任务切换 |
| P2、P5 [调用与状态](../../../../server/connector-packages/store.test.ts) | 复用 GitHub 仓库查询，模拟已核实的宿主绑定。同址自建、未知归属、换号、Bot 拒绝、撤权、停用、取消后均未执行后续查询。新工具须另有宿主授权 | 正式归属写入、登录、授权持久化、插件进程和写入隔离 |
| P3、P4 [HTTPS 分发](../../../../server/connector-packages/distribution.test.ts) | 固定宿主兼容版本 0.2.4、接口 1，无 CLI。临时密钥签名，回环 HTTPS 匿名请求。确认前仅一次目录读取，取消零包体，确认后一次包体。重开状态可读，刷新后原版本仍在，确认后从 1.0.0 升到 1.0.1。全程两次目录、两次包体 | 公网签名责任人、生产目录、真实匿名下载、发布并发和 Windows 安装版验证 |
| P3、P4 异常路径 | 隔离测试拒绝目录回退、版本覆盖、错签、截断、缺包、越界字段、超限解压和不兼容版本。启停、重装、卸载、撤销和激活前取消按预期。模拟时钟持续进度 230 秒通过，停滞中止 | 用户界面、真实慢网、续传、断电和满盘恢复 |

首次运行原 GitHub 端到端用例时沙箱拦截回环就绪检查，HTTPS 用例首次因 OpenSSL 不可用跳过。在有本地回环权限并为测试进程提供 Git 自带 OpenSSL 的环境中重测通过。原端到端用例使用独立临时服务和模拟 GitHub，只证明原路径未回归。新包路径使用临时目录和模拟账号，未接入线上服务或用户资料，也没有更改已安装的应用。

### 连接器开发前基线

2026-12-19 至 20 日，Windows、Node.js 24.16.0、Vitest 4.1.11，测试开始时为 `dev` 的 `108c50db7` 加本地改动。原有连接器共 59 个文件、890 项，按文件去重复测后通过 886 项。GitHub 和共享 MCP 205 项，腾讯会议和办公界面 32 项，Gmail 和 OAuth 147 项，应用目录及其他公网集成 372 项，通用邮箱 130 项。4 项凭据代理用例按 Windows 条件跳过。原始报告保存在本机 `.aibot-scratch/verify-evidence/public-connectors-baseline-1797695050525/test-report.md`，未纳入发布证据。

- 沙箱拒绝回环连接，在允许本地模拟服务的环境复测。补充现有 OpenSSL 到测试进程后覆盖 HTTPS。邮箱模拟目录清理失败一次，重跑通过。高德模拟请求在继承代理时断言失败，仅在不继承代理的测试进程通过，保留原环境复验项。
- 腾讯会议 CLI 1.1.5 实测 18,994,739 字节，150 秒超时。单次诊断放宽至 360 秒后，225.9 秒收齐，压缩包 SHA-512 和 Windows 程序 SHA-256 均匹配。仅在内存校验，未安装或执行。测试账号和模拟服务不证明真实授权。原型另有[历史记录](#连接器独立更新原型)，此次基线未完成原型浏览器点击复验。
- 以上仅覆盖改造前的功能。以下所有项目均待开发后验证。每次记录宿主、接口、包与依赖版本、来源、环境、结果、脱敏证据及未覆盖项。隔离测试、真实服务、发布、安装与跨版本升级分开记。

### 第一阶段验收清单

- [ ] P1 对照原目录逐个核对迁移前后 ID、入口数量、既有账号、权限与任务。官方连接、用户同名自建 MCP 和兼容别名各归原处。
- [ ] P2 在隔离环境模拟越权访问文件、网络、进程、跨账号调用、伪造确认及越权例行。全部拒绝且没有业务副作用。升级新增权限默认关闭，用户拒绝后旧权限仍有效，撤权后重装不复活。
- [ ] P3 未登录仓库的干净客户端能读公网目录、取得签名包，无法取得私有源码或发布凭据。两插件并发发布不丢条目。模拟附件缺失、错误签名、过期或回退目录、平台不符、损坏及越界归档，均不激活。
- [ ] P4 以缺少组件的首次使用场景记录实际网络与登录次数。列表、详情、点「连接」后的待确认、取消、关闭及 Esc 均为零包体请求、零登录。确认后只下载缺少的项。已安装可用时直达登录，不重复下载。核对原布局、窄屏、深色、键盘焦点及关闭后返回位置。
- [ ] P4 模拟慢网持续进度超过 226 秒、真正停滞、中断续传、服务忽略分段、文件变化、空间不足及激活中断。能取消和重试，损坏内容不混用，旧可用版本不受影响。菜单无历史回退及独立日志入口。
- [ ] P5 新装、存量、有 CLI 无插件、停用、断开、跳过过渡版和离线七类用户分别验证。GitHub 更新前后令牌引用、连接和工具不重复。旧包不可用时保留数据、明确暂停原因，恢复后不重复执行。
- [ ] P6 固定主程序和腾讯会议 CLI，构造旧插件可复现的解析问题。只换新版插件后同一输入正确返回。取消会议前零写入，确认后一次写入，超时不重发。
- [ ] P7 Gmail 原账号复用、过期刷新、登录取消、换号与撤权均符合授权边界。草稿不重复创建，拒绝永久授权替代一次确认。
- [ ] P8 每个其余应用有独立证据。模拟直连和本地代理两种路径，确认高德、滴滴不泄露凭据且无未确认订单。验证餐饮授权与断开，邮箱只读授权不能发信，投递结果未知不自动重发。
- [ ] P9 飞书、微信、QQ 分别在收消息和到期任务时切换。复送同一事件只处理一次，旧实例不再投递。多账号配对、群聊规则、默认 Bot 和既有定时接收人不变。飞书业务工具权限同步回归。
- [ ] P10 WorkBuddy 等每个适配分别验证只发现未授权、关闭重开、切换账号、原会话定位和原操作确认。签到不重复，卸载插件不删除第三方应用，既有模型驱动及其他连接仍可用。
- [ ] P11 逐项记录真实服务结果。使用同一已安装 Windows 主程序从公开下载源安装并跨插件版本升级，核对实际业务变化。企业旧实现仍按原方式工作，公共目录、包和日志均无企业条目。未完成项单独列出。

### 第二阶段验收清单

- [ ] I1 分开验证管理员发布和普通员工读取。分别检查办公网、获准 VPN、未授权用户、外网。读取索引成功后必须另测附件。登录页、过期地址、业务 401、代理和证书错误均有正确提示。
- [ ] I2 双网同时可用、仅内网、仅公网、未知网络及网络切换。新装公网端不请求企业源，已装离网仅保留本机记录。企业失败时无企业包名或路径发往公网，互换签名及跨源替换被拒绝。离线包执行同等校验。
- [ ] I3 CodeHub 同账号不同站点及同站点不同项目不串权。WeLink 保留已装 CLI 和手选路径，反馈可用，发送不重放。员工助手重启和换号后重新核实会话。逐项记录其他企业适配结果。
- [ ] I4 企业用户用真实授权环境完成独立更新。覆盖未升级、暂缓、跨版本直升、旧程序目录被覆盖、外网保留及重返内网恢复。核对公开安装包和请求记录，无企业连接器代码、索引、图标、地址或业务数据泄漏后再结束过渡。

## 应用中心首页与 MCP 管理

2026-12-20 · 隔离 Chrome 使用模拟数据检查 20 个状态。覆盖 1440、800、412、375 像素窗口、中英文和明暗主题，核对部分连接、需处理、更多分类、分类内搜索、无结果添加服务器、MCP 状态筛选与折叠、返回后的滚动位置、应用详情与 GitHub 首次配置。无横向溢出、未捕获错误或写请求。22 组共 390 项相关测试通过，覆盖服务密钥丢失、授权过期、禁用、返回焦点和保留筛选。真实账号、Windows 候选、安装与发布另验。

## MCP 应用详情分项展示

2026-12-20 · 隔离 Chrome 使用模拟连接，覆盖七个内置服务和远程、本地两种自定义 MCP。965 与 375 像素窗口、连接行和提示展开、取消断开、GitHub 和 Gmail 配置及英文深色共 46 个状态，无面板横向溢出或未捕获错误。取消操作未发写请求。

开发工作区 13 个相关测试文件共 263 项通过。模拟接口核对六种密钥连接经确认后移除、Gmail 停用再退出、自定义服务器退出保留配置、移除前刷新使旧确认失效。未操作真实账号，未安装或发布。

## 应用详情分项展示

| 场景 | 结果 |
| --- | --- |
| 正常连接、折叠详情 | 隔离 Chrome 使用本地模拟状态，17 个详情入口、965 和 375 像素窗口，含站点、表格、英文深色和邮箱发件异常场景。72 个视图均无面板横向溢出，无未捕获错误。 |
| 断开范围 | UI 取消未发写请求。模拟接口覆盖单个邮箱取消和确认、CodeAI、OfficeAce、WeLink 与 Grok 多来源确认。飞书取消断开保留配对和表格入口。 |
| 权限与验证 | CodeHub 站点继续核对 Bot 和模型选择，飞书多维表格默认只读。13 个相关测试文件共 188 项、类型、静态检查及双语目录通过。真实账号、安装和发布未验证。

## 腾讯会议目录分类

2026-12-20 · 隔离组件测试 `PluginsPanel.native.test.ts` 和 `NativeOfficeCard.dom.test.ts` 共 51 项通过。覆盖「会议」单独筛选、「公司」排除、无消息渠道管理权限时搜索、已连接计数、列表与详情图标、扫码授权与取消。未使用真实账号，安装版和发布待验。

## 连接器独立更新原型

[离线原型](prototype/connector-center/index.html)使用现有应用面板与模拟数据。断网 Chromium 1000×884 下核对分类、搜索、返回、已有 CLI 与缺组件两种确认、等待不下载、取消与关闭、Esc、模拟安装及中止、扫码重登、启停、卸载保留 CLI、可选授权、升级暂缓、原站点、外网提示、远程 MCP 和桌面客户端说明。菜单仅保留启停、重新安装和卸载。390×844 浅色及 760×844 深色下检查八个场景无横向溢出。测试未观察到外部请求或页面异常。

[应用列表](evidence/connector-center/in-place/list.png) · [连接详情](evidence/connector-center/in-place/detail.png) · [已有 CLI](evidence/connector-center/in-place/confirm.png) · [首次安装](evidence/connector-center/in-place/fresh.png) · [重新登录](evidence/connector-center/in-place/login.png) · [管理](evidence/connector-center/in-place/menu.png) · [更新权限](evidence/connector-center/in-place/permissions.png) · [升级](evidence/connector-center/in-place/upgrade.png) · [外网](evidence/connector-center/in-place/offline.png) · [窄屏](evidence/connector-center/in-place/narrow.png) · [深色](evidence/connector-center/in-place/dark.png)

现有 CLI 夹具测试 `node --test electron/welink-cli.node-test.mjs electron/welink-cli-install.node-test.mjs electron/welink-cli-ipc.node-test.mjs` 共 26 项通过。[结果](evidence/connector-center/in-place/cli-tests.log)仅证明现有发现、选择和安装逻辑的测试结果。尚无真实连接器下载、登录、迁移、跨版本安装或企业网络验收。

### 首轮设计记录

首轮独立列表的模拟检查覆盖 944×824 和 390×844，以下截图仅保留为历史记录。最新方案已取消独立列表、手动回退与日志菜单。

[应用中心](evidence/connector-center/center.png) · [首次安装](evidence/connector-center/install.png) · [再次登录](evidence/connector-center/login.png) · [更多操作](evidence/connector-center/menu.png) · [版本](evidence/connector-center/version.png) · [权限](evidence/connector-center/permissions.png) · [老用户](evidence/connector-center/upgrade.png) · [公网](evidence/connector-center/offline.png)

2026-12-19 · [v0.2.4-rc.9](../rel002-release-and-issue-workflow/release-v0.2.4-rc.9-20261219.md#rc-发行结果) 飞书支持确认发送私聊文字及定时任务推送。腾讯会议日程和会后资料依赖账号权限，转写和独立入会仍为原型。

## 飞书主动私聊与定时通知

2026-12-18，前端和服务端类型、语言目录检查通过。8 个文件 173 项定向测试通过。隔离服务使用真实飞书 SDK 对接本机模拟网关，验证配对、确认前零发送、单次提交、定时运行推送、拒绝自动调用发送工具和原渠道回归。浏览器以模拟账号核验中英文 375、760 像素下配对、开启和关闭通知。未调用真实飞书发送接口，未验证用户账号或发布版本。

## 腾讯会议 · 2026-12-18

- 2026-12-18。隔离官方 CLI 1.1.5 核查版本、未登录状态与八类事件 schema。中英文 375 / 760 宽的授权和就绪状态通过浏览器模拟。主机与界面类型检查、语言校验通过。
- 六文件 171 项定向测试通过，含脚本化 Pi、模拟设备授权、已授权查询、自动执行模式下先确认再取消一次、例行查询与写入不可用、撤权、分页和异常。独立参会及转写另有三项模拟测试。最终文件以 checked handoff 回执为准。
- [边界及复验步骤](tencent-meeting.md)。不代表真实账号或会议成功，不代表八片回归、安装或发布。

## 华为云桌面接入验证

2026-12-18 · 本机只读核查 HWWeLink 指向签名有效的 WeLink.exe 7.59.1.612，发布者 Huawei Technologies Co., Ltd。未启动协议，未访问账号。内网机可在受信环境执行 [compare-desktop.ps1](prototype/huawei-desktop/compare-desktop.ps1)，仅需返回 handlers 内 HWWeLink 的登记、版本、签名、发布者及摘要，交给 [compareWeLink](prototype/huawei-desktop/welink.mjs) 比对。尚无内网样本，无法确认两端互通。

在原型目录运行 `node --test verify.mjs`，8 项通过。含异签名和文件差异、宿主打开聊天、原群回发、重复事件、撤权、丢失回执、会议初始化及回调顺序等。使用注入接口和模拟数据，未接厂商群通道或会议 SDK，未发送消息或参会。

2026-12-18 · [v0.2.4-rc.8](../rel002-release-and-issue-workflow/release-v0.2.4-rc.8-20261218.md#rc-发行结果) 微信和飞书扫码配对、QQ 群内配对和飞书多维表格接入仍依赖平台授权。华为云 WeLink 会议仅为原型，未开放。

## 华为云桌面原型

2026-12-18 在 prototype/huawei-desktop 下运行 .\compare-desktop.ps1，HWWeLink 对应 WeLink.exe 7.59.1.612，SHA-256 为 AC64405AC8FD6CB0C4CFC569B0AE34539CC876F83B9C57E985538C3442DE38BC。welinksoftclient、CloudLink 分别指向 HuaweiMeetingAPP.exe、HuaweiMeeting.exe。PATH 未找到 welink-cli.exe。未调用深链或读取个人数据。

[华为云通知配置](https://support.huaweicloud.com/intl/zh-cn/usermanual-ces/ces_01_0219.html)支持向群推送。[第三方实施记录](https://docs.guance.com/agent-teams/changelog-2026/)说明 WeLink 应用机器人可处理群内提及和回复，未确认当前租户可用的事件协议。未发现可据此将普通桌面账号当作群机器人、直接读取消息或建立机器人长连接的依据。

参照 [Electron SDK 入会](https://support.huaweicloud.com/sdkreference-meeting/toctopics/zh-cn_topic_0000001811489817.html)、[状态](https://support.huaweicloud.com/intl/zh-cn/sdkreference-meeting/toctopics/zh-cn_topic_0000001764490552.html)及[会议信息](https://support.huaweicloud.com/intl/zh-cn/sdkreference-meeting/toctopics/zh-cn_topic_0000001811608917.html)。运行 node --test verify.mjs，4 项隔离测试通过，覆盖单 Bot 多成员、事件去重、拒绝回声、会议回调乱序、入会拒绝与错误会议。未接真实 SDK、入会、录音或发送消息。

## 飞书多维表格

2026-12-17。隔离环境 8 文件 98 项通过，类型与语言检查通过。中英文真实组件在独立 Chrome 的 375 和 760 像素宽度模拟验证添加、选择账号、只读默认值、开启写入、撤销授权与横向溢出。没有访问真实飞书应用或表格。

| 原行为 | 本次预期和保留边界 | 验证 |
| --- | --- | --- |
| 飞书仅接收和回复消息 | 配对与表授权独立，指定账号可确认修改，其他人不能代批 | server/feishu-base.e2e.test.ts 使用本机网关、真实服务与脚本 Pi，桌面查询和私聊修改、回读通过 |
| 无表格工具 | 仅对获授权的 Pi 会话可见，拒绝其他 Bot、错误来源、过期及撤销的授权 | server/im-channels/feishu.test.ts、server/routes/im-channels.test.ts |
| 无记录写入 | 单条新增、批量更新、拒绝、冲突和不明结果处理，不支持删除 | server/im-channels/feishu-base.test.ts |
| 消息配对直接授予聊天权限 | 新表默认只读且仅桌面，手动选私聊账号，保留扫码和手动登录 | src/components/PluginsPanel.native.test.ts |

待验证真实飞书 API、企业管理员授权和过滤条件，完整 Windows、实际安装和发布另验。

## 飞书扫码与本人配对

2026-12-17 · 本机隔离运行 server/im-channels、渠道路由、渠道状态端到端以及 PluginsPanel.native 六个测试文件，78 项通过。飞书使用真实 SDK 与模拟 HTTP 响应，验证注册、授权等待、取消后迟到的结果、拒绝、过期、不同应用、陌生账号先发消息、缺少身份、撤销和指定 Bot。微信模拟网关覆盖扫码人、其他账号、PIN、缺少用户编号和重新授权清除配对。真实租户、平台权限、账号收发、完整 Windows 和安装升级待验。

界面验证使用打包到内存的实际 ImChannelCard 组件、本地样式和模拟接口。在 375 和 760 像素宽度下检查中英文微信与飞书，共八组。覆盖显示、取消、更换二维码、飞书切换手动配置、已配对但尚未对话、平台接受回复及横向溢出检查。开发服务器验证遇到页面导航超时，独立浏览器夹具通过。类型检查通过。服务包在隔离回环环境下通过飞书长连接及配对码回复，扫码注册协议单独用 SDK 模拟验证，未向真实服务申请应用。

## 飞书长连接启动

2026-12-17 · 新增的[打包验证](../../../../scripts/smoke-packaged-server.mjs)在旧构建复现启动失败。在修复后的服务包上运行 `pnpm test:packaged-server`，以临时用户和虚构凭据建立本地 WebSocket 连接、接收私聊事件并通过模拟 REST 接口回传六位配对码。

通道和应用专项六个文件 69 项通过。首次运行发现 QQ 群聊夹具在待发回复写完前清理，补上等待和最终回执断言后复跑通过。类型与语言检查通过。真实 Chrome 隔离预览在首次加载超时后改用等待组件内容，中英文各 375 和 760 像素，七种服务端提示切换至已连接，旧提示消失且无横向溢出。未改本机凭据或已安装程序，未实测真实飞书账号及安装升级。

## 消息渠道状态查询

2026-12-17 · [隔离桌面会话测试](../../../../server/im-channel-status.e2e.test.ts)使用临时数据、模拟 QQ 网关和脚本化 Pi 回合。默认由主 Bot 接待，给单个账号改派专属 Bot。先查 MCP 列表，再查连接能力，核对 QQ 在线、当前 Bot 接待一个私聊、尚无对话记录。查询未触发额外消息。

九个测试文件共 388 项通过。覆盖微信重启后回执、飞书启动失败及重试、配对改派、QQ 群和私聊分开统计、流式末帧、工具目录及打包代理。服务端类型检查通过。没有用真实账号发消息，未验收真实平台、安装升级或发行。

## 应用详情精简

2026-12-17 · 隔离验证通过。应用卡片、目录、邮箱和 MCP 等 15 个测试文件共 226 项通过，含在隔离环境为 Bot 设定空服务器列表，重新打开应用后核对限制仍在。Chrome 使用模拟连接核对 CodeAI、WeLink 和 CodeHub。只有 CodeHub 保留原授权区，授权开关仍关闭，三者断开连接按钮均可见。仅查询各自状态，未写入权限。未连接真实账号，尚未发布。

2026-12-17 · [v0.2.4-rc.7](../rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) 微信、QQ、飞书管理迁至应用中的即时通讯入口，保留已有配对。

## WeLink 组件更新

2026-12-16 在隔离目录验证版本比较、外部文件保留、原账号匹配、权限保留和失败恢复。见[共用组件验收](../rel023-codehub-app-connection/qa.md#组件安装与升级)。反馈目录与办公连接独立。

## 即时通讯入口

2026-12-16，RC6 发行后开发。单独核验微信、QQ、飞书的连接管理。正式页面的图标取自本机 Weixin.exe、QQ.exe、Feishu.exe 的程序图标资源。无服务协议、凭据存储、配对表或私聊权限变更。

- 10 个文件首次 174 项定向测试通过，合并工作区复跑 176 项通过。覆盖应用分类与搜索、已连接数量、权限隐藏、设置搜索和 Bot 导航、三个平台的本地模拟服务以及远程私聊隔离。沙箱内回环登录失败后在隔离服务上重跑，修正了新测试的分区选择器。前端 TypeScript、语言校验、生产构建通过。构建仍有既有 CSS highlight、第三方注释和包体积警告。
- 浏览器插件不可用，使用 Playwright、独立 Chrome 和临时 AI Bot，模型及三家服务均为本机替身。验证页面标题和服务进程归属。中文 1280×900 / 390×844 检查连接、微信扫码与校验码、返回取消、六位码、切换默认及逐账号接待 Bot、重连保留、已连接筛选、旧名称搜索跳转、解除配对和断开。英文复查分类、Lark 搜索和窄屏详情。8 组流程通过，无横向溢出或页面异常。打开设置时个人资料 /api/me 在无登录会话的本地替身返回预期 404，见 server/routes/me.ts，单列于 profile404。无渠道请求错误。
- [检查记录](evidence/messaging-20261216/ui/report.json) · [应用列表](evidence/messaging-20261216/ui/apps.png) · [微信](evidence/messaging-20261216/ui/qr.png) · [QQ](evidence/messaging-20261216/ui/qq-mobile.png) · [飞书](evidence/messaging-20261216/ui/feishu.png) · [英文](evidence/messaging-20261216/ui/messaging-en-mobile.png)
- [首轮交接](evidence/messaging-20261216/core/receipt.json)运行中出现共享预检及语言文件变动，并清理了一处旧设置页类型引用。[第二轮](evidence/messaging-20261216/core-v2/receipt.json)暴露并行 WeLink 开发给 Pi 工具多传参数的断言差异。对应路径修正后，[第三轮](evidence/messaging-20261216/core-v3/receipt.json)主回归 36 个文件 1,193 项全过，因共用预检与语言文件继续更新而不作为就绪回执。
- [隔离基线复验](evidence/messaging-20261216/core-v4/receipt.json)从 RC6 收尾提交 a3c4903c8 加载本次文件、共享预检和对应发行说明工具。36 个文件 1,188 项通过，后续通信测试因临时服务启动超时中断，该组按原输入[单独复跑](evidence/messaging-20261216/core-v4/check-5-recheck.log)四项通过，原失败回执保留。[开发目录源码交接](evidence/messaging-20261216/core-v5/receipt.json)通过 7 组检查，其中 36 个文件的 1,193 项主回归与 4 项例行通信测试均通过。
- 文档首次通过后共用需求索引有更新。[开发目录文档复验](evidence/messaging-20261216/docs-v3/receipt.json)在无关的 server/drivers/openai-chat.ts 变为 1,001 行后被文件大小规则阻断。另用收尾基线及当前交接工具[独立核验文档和截图](evidence/messaging-20261216/docs-v4/receipt.json)，不放宽检查。未修改的关联消费者留给完整 Windows 矩阵。本次没有登录真实账号或向外发送消息，未做发行安装、升级或发布。

2026-12-16 RC5 发行补记：WeLink CLI 发现、自选路径、固定来源安装和反馈扫码入口已发布；真实公司网络和账号继续专项核验。 [v0.2.4-rc.5 发行与认证](../rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果)。以下带日期开发状态及原始失败保持历史原样。

2026-12-10 WeLink 过期格式修复：已复现新 Hint 被误判、首次连接误启扫码及 MCP 恢复入口被挡；最终 123 项专项／兼容及实际 Electron bundle 验证通过，保留初始红例、非零退出诊断红例与验证脚本失败原件。新旧解析、并发恢复、换账号／撤销拒绝、人工重新登录后再次过期、写操作一次性和退出清理见[专项记录](welink-auth-format-20261210.md)。checked handoff 以新范围回执为准；未访问真实办公账号，本增量未发布，真实 CLI／完整候选 Windows／安装仍待验。

2026-12-09 WeLink 消息读取：63 项专项、436 项兼容及实际 Pi SDK → MCP → 隔离 CLI HTTP 链路通过；六次重复取材、45 条无漏页、超长正文、剩余上下文与累计限额均有原件。打包与范围交接结果、早期真实失败及边界见 [专项记录](welink-messages-20261209.md)。真实账号、完整 Windows 和安装另验，本增量未发布。

2026-12-09 WeLink 状态与独立刷新增量：104 项定向检查、8 组中英文／主题／宽窄隔离界面通过，绑定及权限保持，详情增加折叠诊断。开发交接、完整 Windows 待验边界和消息读取的分析见 [专项记录](welink-status-20261209.md)。本增量未发布，未访问真实办公账号。

2026-12-07 应用列表按标签小标题分区本地完成；213 项定向回归、中英文／主题／宽窄窗 8 组界面及静态构建通过，连接和详情流程保持，尚未发布。见 [专项验收](qa-app-category-headings-20261207.md)。

2026-12-07 员工助手模型查询与任务下发本地完成，182 项最终回归、真实 CLI 5 组检查、真实 Pi／MCP、8 组详情界面与 3 组打包检查通过，类型、Lint、语言和构建通过，尚未发布。只确认受理、不确认完成，沿用账号与逐次确认，真实内网服务另验；见 [专项记录](weclaw-agent-20261207.md)。

2026-12-07 发行复核：本轮改动已随 [v0.2.3-rc.3](../rel002-release-and-issue-workflow/release-v0.2.3-rc.3-20261206.md#最终发行结果) 在 main 发布。准确候选完整 Windows 门禁、草稿与公开原件下载、真实 NSIS，以及 RC2／v0.2.2 内置 updater 自动重启与原便利贴 ID 保留通过。 WeLink 登录维护已发行；真实账号扫码／内网未覆盖，WeClaw CLI 调研不等于产品任务入口或聊天管理已接入。

2026-12-06 员工助手任务补充核验：根帮助／补全与真实 CLI 对自有端口的请求观察完成；任务下发返回 Agent／trace 受理信息，未宣称任务已完成。模型列表解析、非法模型不下发、错误不重发通过；compose 只确认路由，回答流未验收。未创建真实任务，未改产品代码；详见 [补充调研](weclaw-cli-tasks-20261206.md)。

## WeLink 登录维护与员工助手任务核验（2026-12-06）

本地完成，尚未发布。登录维护、并发续期、主 Bot 单次读取恢复、写入不重放与原位重新授权通过 90 项最终定向回归、真实 Pi／MCP、8 组界面、后台实际周期及 3 组打包检查。扩展回归仍有一项独立电脑审批断言失败，修改前快照复现，未报全绿。员工助手继续保留资料读取；任务生命周期与聊天管理因缺少公开契约和可用服务保留 pending。所有业务验证使用自有 loopback 夹具，不访问用户办公账号；真实账号、内网和安装版另行验收。详见 [验收与证据](qa-welink-recovery-20261206.md)。

2026-12-06：应用目录／详情 UI 已随 v0.2.3-rc.2 发布，完整 Windows、真实安装与两条自动升级通过，见 [RC2 最终验收](../rel002-release-and-issue-workflow/release-v0.2.3-rc.2-20261205.md#最终发行结果)。下文真实账号、内网与外部部署仍按各阶段边界保留。

2026-12-05 应用目录与详情页的界面调整已完成本地实现、194 项定向回归和 8 组隔离界面检查，见 [单独验收记录](qa-app-details-20261205.md)。本次不重新验收真实账号，也未更新正式安装版；下文保留各接入分期的原始证据。

日期：2026-12-01；微信与 QQ 补充验收于 2026-12-02。范围见 [tasks.md](tasks.md)。本地实现及隔离验收完成，不代表真实账号或正式安装版已验收。

## 官方接入依据

- 高德地图：[MCP 概述](https://lbs.amap.com/api/mcp-server/summary)、[获取 Web 服务 Key](https://lbs.amap.com/api/mcp-server/create-project-and-key)。连接地址 `https://mcp.amap.com/mcp`，密钥为网址参数 `key`。
- 高德打车：[官方接入文档](https://lbs.amap.com/api/skill/ready-to-use/amap-ride-hailing-skill)。独立地址 `https://mcp.amap.com/rest/amap_car/dev/mcp`，使用 Web 服务 Key；包含估价、确认下单、取消和查单。
- 滴滴：[官方开发者文档](https://mcp.didichuxing.com/api)。生产地址 `https://mcp.didichuxing.com/mcp-servers`，个人 MCP Key 放在网址参数；工具由账号权限决定，生成 App 链接与直接下单是不同能力。

## 实现边界

三张卡片复用麦当劳、瑞幸的界面和加密凭据流程，不新增分类或另一套连接管理。配置保存干净地址和凭据引用，密钥只在私有传输时转换为网址参数。测试仅握手和取工具清单，启用前不会替用户叫车。

主 Bot 对 `confirm_order`、`cancel_order`、`taxi_create_order`、`taxi_cancel_order` 强制逐次确认，Full 和会话总是允许均不能跳过。原生 CLI 应用的远程代理拒绝这些调用，查询、估价不受此限制。未接入 IM；没有无人值守交易支持。

## 验证记录

| 检查 | 实际结果 | 证据 |
| --- | --- | --- |
| 卡片、认证、传输、加密凭据、交易确认的 13 个相关测试文件 | 396 通过、0 失败、21 跳过。含 3 个已单独对照的 Windows 关闭用例，其余为现有平台条件跳过；未运行近 4 万项全量测试 | [定向测试原始报告](evidence/scoped-tests.json) |
| Claude CLI 与兼容聊天运行时的相关路径 | 19 通过、0 失败；335 项未匹配本次筛选 | [CLI 与聊天回归报告](evidence/cli-and-chat-tests.json) |
| 主 Bot 真实 Pi SDK + loopback 模型 + loopback MCP | Full 下估价可执行；下单前等待允许一次；客户端提交 `always=true` 后，下一次取消仍出独立确认卡；拒绝后上游没有收到取消请求 | [隔离记录](evidence/isolated-desktop-and-pi.json) |
| 桌面连接流程 | 三张新卡可搜索；拒绝 Key 后保留为禁用，重试通过才启用；真实夹具 API 保存无密钥地址及 `credential:` 引用；公开接口不返回密钥；断开删除对应连接 | 同上；仅工具探测响应由浏览器夹具模拟，不冒充真实平台握手 |
| UI | 中文浅色、英文深色和 430px 窄窗通过，无水平溢出或 renderer exception。外部平台链接由临时 Electron 启动垫片记录，没有打开用户浏览器 | [中文连接状态](evidence/apps-connected-zh.png)、[高德打车说明](evidence/amap-ride-connected-zh.png)、[英文深色窄窗](evidence/apps-en-dark-narrow.png) |
| 静态检查与构建 | `tsc -b`、改动范围 Oxlint、语言目录检查、UI 构建均通过。构建保留 CSS `::highlight`、依赖注释和大 chunk 等既有提示 | [检查记录](evidence/static-checks.md)、[UI 构建日志](evidence/build.log) |

验证工具与临时报告分别在 `.aibot-scratch/verify-tools/rel007-apps-20261201/`、`.aibot-scratch/verify-evidence/rel007-apps-20261201/`。每次启动均使用临时 HOME、数据目录、桌面 profile、假 CLI 或 loopback 模型／MCP；未操作用户正在使用的应用数据。

## 原有 Windows 关闭异常

`server/mcp-remote-proxy.test.ts` 中的三种传输关闭用例（HTTP、event-stream、SSE）在当前 Windows Node 环境触发 `src/win/async.c:94` 的 `UV_HANDLE_CLOSING` 断言，退出码 `3221226505`。首次回归实际记录了这三项失败，未当作通过。

另取本次改动前保存的 HTTP 客户端和远程代理源码，与当前源码分别接到同一个本地模拟服务。两者执行查询成功后都以同一个断言和退出码结束，见 [修改前／后对照](evidence/windows-shutdown-baseline.json)。最终相关回归仅排除这三个已单独留证的关闭用例；没有改写断言放行或顺带修改进程退出行为。

## 官方应用图标补充验收（2026-12-01）

用户指定使用官方图片。高德地图和高德打车共用官方高德 App 图标，滴滴使用其官方 App 图标，来源为相应发布者的 App Store 列表。保存 512 × 512 原图、本地打包，不裁剪或重绘；来源、原始 URL 与文件摘要见 [图标来源](../../../../public/app-logos/README.md)。

- 原有应用目录与卡片组件两组测试共 70 项通过，0 失败；[原始报告](evidence/official-icons-tests.json)。本轮未重跑全量或出行后端测试。
- TypeScript、改动文件 Oxlint、UI 构建通过。
- 隔离 Electron 验证中文浅色桌面、英文深色 430px 窄窗：三张卡片均从本地加载 512 × 512 原图，沿用 40px 显示尺寸，未出现图片加载失败、水平溢出或 renderer exception；[界面记录](evidence/official-icons-ui.json)。
- 截图：[中文浅色](evidence/official-icons-zh-light.png)、[英文深色窄窗](evidence/official-icons-en-dark-narrow.png)。本轮没有 Bot 回合、账号连接、外部链接打开或订单调用。

## 后续验收边界

真实三家 Key、真实账号只读调用、真实订单、外部部署和正式发布均未执行。

下一步在应用卡片内填写各平台 Key，逐家验证握手、工具清单及不产生订单的调用。高德用 Web 服务 Key，滴滴用个人 MCP Key；不要在聊天中提交密钥。出行专用的起终点／车型／预估价确认摘要仍属于后续真实接口联调范围，当前只验证通用工具参数确认卡。

## 飞书消息渠道首版（2026-12-01）

用户确认先做飞书私聊基础链路，不等待高德／滴滴真实 Key 联调。本地实现及隔离验收完成；尚无真实飞书应用凭据，未做真实账号、外部部署、安装包或正式发布验收。

### 官方依据与边界

- 官方 [Node SDK](https://github.com/larksuite/node-sdk/blob/main/README.md)、[长连接事件订阅](https://open.feishu.cn/document/ukTMukTMukTM/uYDNxYjL2QTM24iN0EjN/event-subscription-configure-)、[回复消息接口](https://open.feishu.cn/document/server-docs/im-v1/message/reply)。当前使用正确的包名 `@larksuiteoapi/node-sdk`，固定 1.77.0。
- 设置 → 消息渠道 → 飞书：填写自建应用 App ID／App Secret 并连接，再把飞书收到的六位配对码填入设置。默认主 Bot 接待，可按账号调整或用 `/bot 完整名称` 切换。
- 本轮只做个人工作区的私聊文字及追问答复。独立会话不继承桌面历史和授权，电脑、Shell、MCP、应用工具不可用。群聊、附件、主动通知、团队、微信和 QQ 均未实现；飞书云文档 MCP 与这条消息渠道不同。
- 去重窗口为最近 5,000 条消息；单账号最多十条在途／待处理消息，出站最多重试五次。中断不自动重跑 Bot；不把这些边界写成跨平台 exactly-once 保证。

### 实际验证

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 定向测试 | 10 个文件、112 项全部通过，未跑全量；覆盖消息校验、配对期限与重用、跨账号／Bot 隔离、去重、撤销、一次性答复码、持久出站 UUID、恢复后不重跑、管理员权限、凭据封存、官方 SDK 协议收发／重连及既有 Bot API／设置回归 | [原始报告](evidence/feishu-tests.json) |
| 设置目录补充说明 | 生成索引与当前目录一致，1 项复核通过（已包含在上述测试范围内，不重复计数） | [复核报告](evidence/feishu-settings-places-tests.json) |
| 真实 Pi SDK 与官方飞书 SDK 隔离链路 | 5 项检查通过：陌生消息不运行 Pi；在设置连接与配对；原生追问经飞书答复并返回最终文本；桌面 Full 下仍建 Ask 专属线程且不含桌面历史、CLI／应用工具不可用；重复事件、重连、解除配对和断开均符合边界 | [结果](evidence/feishu-ui.json)、[Pi 提示记录](evidence/feishu-pi-prompts.jsonl)、[工具对应事件](evidence/feishu-pi-tools.jsonl)、[Pi 执行证据](evidence/feishu-pi-evidence.jsonl)、[服务日志](evidence/feishu-server.log) |
| 设置界面 | 中文浅色桌面与英文深色 430px 窄窗通过；Secret 保存后清空且不回填，按钮不折字，无水平溢出或 renderer exception | [中文](evidence/feishu-zh-light.png)、[英文窄窗](evidence/feishu-en-dark-narrow.png) |
| 静态与构建 | `tsc -b`、生产服务编译／打包、改动范围 Oxlint、语言目录检查、UI 构建通过；服务端整体 `tsc -p tsconfig.server.json` 未通过，见下项 | [UI 构建](evidence/feishu-build.log)、[静态检查](evidence/feishu-static-checks.md) |

打包后的独立服务另做连接与配对冒烟通过，确认官方 SDK 在 ESM 打包环境中可初始化、收事件并回复；[结果](evidence/feishu-bundle-smoke.json)、[服务日志](evidence/feishu-bundle-smoke-server.log)。生产服务类型检查和编译通过，未制作安装包。

服务端整体类型检查当前仍报告两个本次未改动测试的类型错误：`server/mcp-remote-proxy.test.ts:153` 的可选 `args` 与必填参数不匹配，以及 `server/trigger-tools.test.ts:92` 对联合类型读取 `sameConversation`。本轮第一次服务端类型检查已出现这两项；未通过修改测试或无关代码掩盖。飞书新增文件没有剩余类型错误，实际服务启动及完整收发已按上表独立验证。见 [原始输出](evidence/feishu-server-typecheck.log)。

启动均使用临时 HOME、数据目录与 Electron profile；飞书 REST／WebSocket 及模型均为本机协议夹具。没有连接真实飞书、发送真实消息、调用真实订单或修改用户正在使用的应用。末次夹具已关闭，临时服务数据目录已移除。脚本与临时输出分别在 `.aibot-scratch/verify-tools/rel007-feishu-20261201/`、`.aibot-scratch/verify-evidence/rel007-feishu-20261201/`。

### 后续真实验收

由用户在设置中填写自建应用凭据，确认启用机器人、长连接、`im.message.receive_v1`、私聊接收／发送权限并发布版本，再验证真实配对、追问答复及断线恢复。此轮不需要提供高德／滴滴 Key，也不在聊天里收集 App Secret。

## 微信与 QQ 私聊首版（2026-12-02）

用户确认飞书之后继续微信，再做 QQ，不等待飞书真实账号联调。本轮完成三家共用私聊宿主、微信原生扫码／手机校验及 QQ 官方 SDK 接入，保留飞书状态与凭据兼容。Bot 连接建议卡继续按用户要求暂缓。

### 官方依据与实施范围

- 微信依据腾讯 [公开协议](https://github.com/Tencent/openclaw-weixin/blob/ffc7ae1686e84da944579af37f4fbef522183688/docs/protocol.md)、[登录实现](https://github.com/Tencent/openclaw-weixin/blob/ffc7ae1686e84da944579af37f4fbef522183688/src/auth/login-qr.ts) 与同提交包版本 `3.0.0-beta-1`。本机直接调用协议，未安装或运行 OpenClaw；版本头沿用上游前缀。支持本人扫码自绑定、手机数字校验和私聊文字；不实现替他人绑定的实名流程。
- QQ 使用腾讯 [Node SDK](https://github.com/tencent-connect/qqbot-nodejs)，固定 MIT 的 `@tencent-connect/qqbot-nodejs@1.0.6`；[事件框架](https://bot.q.qq.com/wiki/develop/api-v2/dev-prepare/interface-framework/event-emit.html) 与[官方参考插件](https://github.com/tencent-connect/openclaw-qqbot/tree/89988812442583bf47c34b89f9abf5fd4b85df0b)用于核实 C2C 事件与连接方式。当前设置接收 App ID／App Secret；官方扫码连接器 `@tencent-connect/qqbot-connector@1.2.0` 的 npm 元数据标记 `UNLICENSED`，没有安装或移植。扫码不作为 QQ 首版功能。
- 本机二维码库为 MIT 的 `qrcode-generator@2.0.4`。协议参考提交和包来源记录在 [来源摘要](evidence/im-20261202-sources.json)，原始下载材料留在本轮 `.aibot-scratch/verify-tools/rel007-im-20261202/vendor/`。
- 三家均只支持个人工作区私聊文字与 Bot 追问答复。渠道账号先配对，再进入该渠道／账号／Bot 的 Ask 专属会话；桌面 Full、桌面历史、电脑、Shell、MCP 和连接应用工具不沿用。群聊、媒体、主动通知、原生审批按钮、转交及团队支持未实现。
- 微信令牌、回复上下文及轮询游标加密保存。微信返回基址限制为受信微信 HTTPS 源，阻止 HTTP 自动重定向；uint64 消息标识原文保留。QQ 回复序号落盘，重试保留同一序号。QQ 最终文本最多 3,000 Unicode 字符，超出时提示在 AI Bot 查看完整回复；这不是对平台配额的承诺。

### 实际检查

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 定向回归 | 11 个文件、121 项全部通过，未跑全量。覆盖微信协议、扫码／校验／取消／过期、失效令牌、游标与上下文封存、uint64、域名限制；QQ 官方 SDK 收发／重连／回复序号／长度；三家宿主、管理边界、凭据、既有 Bot API 和设置回归 | [原始报告](evidence/im-20261202-tests.json) |
| 隔离 Electron 与实际 SDK | 6 组检查通过：中英文设置连接／配对；微信和 QQ 原生追问经正确渠道答复；跨渠道答复码拒绝；桌面 Full 下三家仍各有 Ask 线程且不含其它历史；桌面可用的私有 MCP 在 IM 不可用；群聊／重复事件不调用模型；密钥与上下文不泄漏；重连、撤销和断开符合边界 | [结果](evidence/im-20261202-ui.json)、[Pi 提示](evidence/im-20261202-pi-prompts.jsonl)、[工具对应事件](evidence/im-20261202-pi-tools.jsonl)、[执行证据](evidence/im-20261202-pi-evidence.jsonl)、[服务日志](evidence/im-20261202-server.log) |
| 打包服务 | 编译打包后的独立服务中，微信二维码／手机校验与 QQ、飞书 SDK 均可连接、接收、回复配对码、配对和断开；三家全部通过，临时服务数据清理完成 | [结果](evidence/im-20261202-bundle-smoke.json)、[服务日志](evidence/im-20261202-bundle-smoke-server.log) |
| 界面 | 中文浅色桌面、英文深色 430px 窄窗通过；二维码本机可显示、校验框可用，秘密字段保存后清空，无水平溢出或 renderer exception | [扫码／校验](evidence/im-20261202-weixin-qr-pin-zh.png)、[微信已配对](evidence/im-20261202-weixin-paired-zh.png)、[QQ 已配对](evidence/im-20261202-qq-paired-zh.png)、[QQ 窄窗](evidence/im-20261202-qq-en-dark-narrow.png)、[微信窄窗](evidence/im-20261202-weixin-en-dark-narrow.png) |
| 静态与构建 | `tsc -b`、生产服务 TypeScript 编译、服务打包、UI 构建、改动范围 Oxlint、语言目录检查通过；设置导航和生成索引一致性已计入 121 项 | [检查摘要](evidence/im-20261202-static-checks.json)、[UI 构建](evidence/im-20261202-ui-build.log)、[服务打包](evidence/im-20261202-server-bundle.log) |

整体服务端 `tsc -p tsconfig.server.json --noEmit` 仍报告上节已有的两项测试类型错误：`server/mcp-remote-proxy.test.ts:153` 的可选 `args` 不匹配，以及 `server/trigger-tools.test.ts:92` 的联合类型属性访问。本轮新增渠道代码没有类型错误，生产服务编译及实际隔离收发通过；未改动这两项测试掩盖检查结果。见 [原始输出](evidence/im-20261202-server-typecheck.log)。UI 构建保留现有大 chunk 提示，没有为本需求扩散拆包。

验证使用临时 HOME、数据目录、Electron profile，以及本机模拟的微信 HTTP、QQ／飞书 REST 与 WebSocket 和模型服务；运行了真实 Pi SDK、官方平台 SDK 及实际生产服务入口，没有连接真实平台账号、发送真实消息、请求真实模型或修改用户正在使用的应用。末次夹具已关闭，服务临时数据目录已移除。运行脚本在 `.aibot-scratch/verify-tools/rel007-im-20261202/`；生成输出在 `.aibot-scratch/verify-evidence/rel007-im-20261202/`，上表保留的证据为原文件副本。

### 后续真实验收

入口：设置 → 消息渠道。微信点显示二维码，用本人微信扫码并在手机确认；如果手机要求数字校验，在设置中输入。QQ 在开放平台创建机器人、准备 C2C 权限后，把 App ID／App Secret 填入设置。平台首次收到私聊只返回六位配对码，再在电脑设置配对，选择接待 Bot 或账号 Bot 后才开始对话。

真实账号可用性、授权／权限、审核、配额、真实私聊与恢复仍未验收，不以本机模拟结果替代。微信灰度与账号能力以实际扫码结果为准；QQ 不预先承诺主体范围或固定消息配额。无需在聊天中发送 App Secret、微信令牌或手机校验码。本轮没有更新安装包、部署服务或正式发布。

## CMO 办公连接迁移（2026-12-02）

用户确认本轮先迁 WeLink、员工助手。New API 暂缓，CodeAI 留到与 Codex 等开发工具统一接入；W3／PIC、会议室预约本轮不迁移。CMO 里的 W3 门户服务和权限技能用于查看待办／申请、查群组权限、填写并确认提交 PIC 申请。会议室预约由 CMO 的适配层连接独立的秘书终结者组件；本仓库不能确认该程序本体为自研，真实园区预约仍待验收。

### 实现与来源

- 两项是「应用」窗口中的办公工具连接。WeLink 合并消息、联系人、企业邮件、日历、会议和 OneBox；员工助手独立读取会议纪要、逐字稿、WeNote。不新增 Bot、W3 网页卡或手机消息渠道，也不放开现有 IM 线程的工具边界。
- 来源为 CMO 当前工作区的 `electron/welink-cli.ts`、`modules/welink/ai-tools.ts`、`electron/weclaw-content.ts`、`shared/weclaw-content.ts` 及相应测试。会议材料解析与场次核验迁入 `server/native-office/meeting-content.ts` 和 `shared/office-meeting.ts`；工具、CLI、应用权限和确认流程适配 AI Bot。
- CLI 由用户已安装组件或 CMO vendor 提供，也可填写对应程序的绝对路径。本轮没有下载、复制或打包这两个平台二进制；正式版会打包 AI Bot 自己的办公代理。平台登录仍由原组件管理，AI Bot 不读取或复制 CMO 数据库及平台凭据文件。
- WeLink 逐次确认写入，Full 不跳过，原生 CLI 引擎直连拒绝写入。绑定账号改变时旧连接拒绝操作；未知回执不自动重放。员工助手沿用账号和具体场次核验，候选、生成中、无权限与无法核验均独立返回。

### 实际检查

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 定向回归 | 11 个文件、333 项：315 通过、17 跳过、1 项既有失败。覆盖新增连接、CMO 会议资料解析、确认、应用权限和 MCP 运行时；Antigravity 退役断言已在修改前源码复现 | [报告](evidence/cmo-20261202-tests.json)、[基线对照](evidence/cmo-20261202-baseline-env-tests.json) |
| 实际 Pi 与隔离 Electron | 6 组检查通过：WeLink 二维码授权／关闭取消／重新连接，员工助手连接，stdio MCP 探测，真实 Pi 读取模拟邮件与已核验会议材料，Full 下逐次确认且拒绝不执行，账号切换阻止旧绑定，每 Bot 撤权移除工具，搜索、计数、窄窗和断开 | [结果](evidence/cmo-20261202-ui.json)、[Pi 提示](evidence/cmo-20261202-pi-prompts.jsonl)、[工具事件](evidence/cmo-20261202-pi-tools.jsonl)、[执行证据](evidence/cmo-20261202-pi-evidence.jsonl)、[服务日志](evidence/cmo-20261202-server.log) |
| 打包服务与代理 | 3 组检查通过：编译服务注册与探测两项代理；WeLink 读邮件，直连写入被拒且未调用平台；员工助手核验场次后返回逐字稿；断开清理 MCP 项 | [结果](evidence/cmo-20261202-bundle-smoke.json)、[服务日志](evidence/cmo-20261202-bundle-server.log) |
| 界面 | 中文浅色与英文深色 430px 窄窗通过；两张独立卡，Bot 权限沿用原组件，OneBox 搜索命中 WeLink，无水平溢出或 renderer exception | [扫码](evidence/cmo-20261202-welink-qr-zh.png)、[已连接](evidence/cmo-20261202-office-connected-zh.png)、[英文窄窗](evidence/cmo-20261202-office-en-dark-narrow.png) |
| 静态与构建 | UI 类型检查、生产服务类型检查和打包、UI 构建、定向 Oxlint、语言目录检查通过；整体服务端测试类型检查边界见下文 | [检查摘要](evidence/cmo-20261202-static-checks.json)、[UI 构建](evidence/cmo-20261202-ui-build.log)、[服务打包](evidence/cmo-20261202-server-bundle.log) |

整体服务端类型检查仍有前两轮已记录的 `mcp-remote-proxy.test.ts:153` 和 `trigger-tools.test.ts:92` 两项测试类型错误，本轮没有新增类型错误。见 [原始输出](evidence/cmo-20261202-server-all-typecheck.log)。`env-path.test.ts` 中仍断言探测已退役的 Antigravity，修改前保留源码下也复现同一失败；未为本轮改动该无关测试。未运行四万项全量回归，也未将带既有失败的扩展检查宣称为全绿。

运行使用临时 HOME、数据目录和 Electron profile。平台层只通过 loopback 返回合成 CLI 响应，模型层使用实际 Pi SDK 与本机脚本响应；没有启动真实 WeLink／员工助手 CLI、访问真实账号或发送真实消息。服务及代理均关闭，服务临时数据已移除。可复查脚本与过程文件保留在 `.aibot-scratch/verify-tools/rel007-cmo-20261202/`，生成证据在 `.aibot-scratch/verify-evidence/rel007-cmo-20261202/`，上表证据为原输出副本。

### 后续真实验收

个人 Windows 主机打开「应用」，连接 WeLink 或员工助手；组件未发现时填写对应 exe 的绝对路径。WeLink 需打开 PC 客户端，并按需扫码；员工助手需先登录并展开悬浮球。验证真实账号、CLI 版本、内网可达性和读取；发送、修改及文件操作通过主 Bot 对话的人为确认后验收。断开只撤销 AI Bot 连接，原组件登录保留。正式安装包、部署与发布尚未执行。

## 应用分类（2026-12-02）

用户确认公司标签包含 WeLink、员工助手，其余当前应用按出行、餐饮、邮件、本机 AI 和 MCP 分类。使用现有胶囊样式，没有扩充应用接入。范围与行为见 [spec.md 第 13 节](spec.md#13-应用分类2026-12-02)。

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 定向回归 | 7 文件共 137 项通过，无跳过；覆盖四个分类的具体内容、分类内搜索与清空、全部恢复、已连接计数／切换、本机 AI 及 MCP 管理，并回归托管卡片的连接和权限组件 | [原始报告](evidence/categories-20261202-tests.json) |
| 隔离 Electron | 4 组通过；公司仅两张办公卡，出行三张、餐饮两张、邮件一张；搜索不跨分类，切换保留文字；全部、已连接、本机 AI 及 MCP 管理正确切换，无重复计数或 renderer exception | [结果](evidence/categories-20261202-ui.json)、[服务日志](evidence/categories-20261202-server.log) |
| 布局 | 中文浅色桌面和英文深色 430px 窄窗通过；七个胶囊换行后均可见、可点击，没有水平溢出 | [公司](evidence/categories-20261202-company-zh.png)、[出行](evidence/categories-20261202-travel-zh.png)、[英文公司](evidence/categories-20261202-company-en-dark-narrow.png)、[英文餐饮](evidence/categories-20261202-food-en-dark-narrow.png) |
| 静态与构建 | UI 类型检查、定向 Oxlint、中英文目录检查、差异空白检查及 UI 生产构建通过 | [检查摘要](evidence/categories-20261202-static-checks.json)、[类型检查](evidence/categories-20261202-typecheck.log)、[语言检查](evidence/categories-20261202-locales.log) |

桌面使用隔离 HOME、数据与 Electron profile；两项办公连接仅访问 loopback 模拟 CLI。夹具自带一个自定义 MCP，加上两项办公连接，已连接总计为 3；本机 AI 11 张，全部应用卡共 19 张。未调用真实办公组件、账号或模型，也未发送消息。服务和桌面已关闭，临时服务数据已移除。可复查工具位于 `.aibot-scratch/verify-tools/rel007-categories-20261202/verify.mjs`，过程输出位于对应 `verify-evidence/` 目录，上表证据保留原输出副本。

首次桌面脚本把夹具自带的 MCP 连接漏算，断言失败后仅修正脚本的全局计数预期；未更改产品连接行为。类型检查过程中另一路设置页的 beta 所属映射曾未补齐，待该文件更新后重新检查通过。未运行四万项全量回归；本轮没有更新安装包、部署或正式发布。

## Gmail 官方 MCP（2026-12-02）

用户在核对 [Google 官方配置指南](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server) 后确认新增 Gmail。实现为「应用 → 邮件」中的直接 MCP 卡片，沿用 OAuth、加密保险库、每 Bot 权限、搜索、计数和确认卡；普通 IMAP／SMTP 邮件保留。不是安装 Codex 的 Gmail 插件或恢复 Composio。协议与边界见 [spec.md 第 14 节](spec.md#14-gmail-官方-mcp2026-12-02)。

### 来源与实际发现

- Gmail 地址为 `https://gmailmcp.googleapis.com/mcp/v1`。OAuth 客户端与 scope 来自上述指南；Google 确认与恢复格式来自 [Workspace MCP elicitation](https://developers.google.com/workspace/guides/mcp-elicitation)，请求头按 [MCP 2026-07-28 Streamable HTTP](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/docs/specification/2026-07-28/basic/transports/streamable-http.mdx) 适配。
- 对真实 Google 公开服务使用项目中的 `RemoteMcpClient` 完成 `server/discover`、`tools/list` 与 OAuth 发现，取得 30 个工具 schema 和 Google 发行方；没有授权账号或调用邮箱工具。实际服务要求 discovery 请求也带协议／客户端 `_meta`，所有 POST 都带 `Mcp-Method`，工具调用另带 `Mcp-Name`；已按实际接口修正。当前公开工具 schema 没有 `x-mcp-header` 参数。
- Gmail 图标来自本机 OpenAI 官方 Gmail 插件 0.1.10 的原始资产，未重绘，来源及摘要见 `public/app-logos/README.md`。

### 实际检查

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 定向回归 | 12 个文件共 289 项通过，0 失败／跳过；覆盖卡片、OAuth、刷新竞态、传统 MCP、Google 传输与审批、Full 自动批准拦截及用户确认期间暂停调用倒计时 | [原始报告](evidence/gmail-20261202-tests.json) |
| 隔离 Pi／Electron | 5 组通过：中文邮件分类两张卡、客户端配置与密钥加密；取消与真实回调校验；实际 Pi 读合成邮件、Full 下展示原预览并只发送获批一次、拒绝不执行；短效 Token 刷新；英文深色 430px 与断开撤销 | [结果](evidence/gmail-20261202-ui.json)、[Pi 输入](evidence/gmail-20261202-pi-prompts.jsonl)、[工具事件](evidence/gmail-20261202-pi-tools.jsonl)、[执行证据](evidence/gmail-20261202-pi-evidence.jsonl)、[服务日志](evidence/gmail-20261202-server.log) |
| 打包代理 | 2 组通过：编译产物转换旧版 stdio 握手并探测工具；读合成邮件、allow-once 执行一次、拒绝未发送，表单无长期选项 | [结果](evidence/gmail-20261202-bundle-smoke.json)、[代理日志](evidence/gmail-20261202-bundle-proxy.log)、[打包输出](evidence/gmail-20261202-server-bundle.log) |
| Google 公开接口 | 真实端点发现、30 个工具 schema、Google OAuth 元数据通过；仅元数据，不访问邮箱 | [探测报告](evidence/gmail-20261202-public-probe.json) |
| 界面 | 中文桌面及英文深色 430px 窄窗通过，无水平溢出和 renderer exception；卡片保留普通邮件入口 | [配置](evidence/gmail-20261202-setup-zh.png)、[已连接](evidence/gmail-20261202-connected-zh.png)、[英文窄窗](evidence/gmail-20261202-en-dark-narrow.png) |
| 静态与构建 | UI 类型、生产服务类型、定向 Oxlint、语言目录、UI 构建与服务打包通过；全服务测试类型边界见下文 | [检查摘要](evidence/gmail-20261202-static-checks.json)、[UI 构建](evidence/gmail-20261202-ui-build.log)、[UI 类型](evidence/gmail-20261202-ui-types.log)、[生产服务类型](evidence/gmail-20261202-server-types.log)、[语言目录](evidence/gmail-20261202-locales.log) |

整体服务端 `tsc -p tsconfig.server.json --noEmit` 仍有上几轮已留证的两项测试类型错误：`mcp-remote-proxy.test.ts:153` 可选 args 不匹配、`trigger-tools.test.ts:92` 联合类型属性访问。本轮没有新增类型错误；生产服务类型检查通过，未修改无关测试。见 [原始输出](evidence/gmail-20261202-server-all-types.log)。未运行四万项全量测试。

首次实际 Pi 检查发现现有 Full 会在普通显式批准标志前自动放行。已对 Google 确认工具单独拦截，不改变其它 Full 语义，并补五种模式与保存授权的回归；最终夹具验证 Full 下仍产生两张人工确认、只执行允许的一次。早期刷新脚本主动使未过期 Token 失效，触发现有探测的重新登录提示；末次改为短效 Token 到期后验证正常刷新，没有据此声称任意失效 Token 均可无条件自动恢复。另修正了脚本等待异步授权取消和撤销的时序，未放宽最终验收条件。

桌面／Pi 使用隔离 HOME、数据目录和 Electron profile，Google OAuth／MCP 由严格 loopback 夹具接管；真实 OAuth 管理器校验 PKCE、state、发行方和回调。模型使用实际 Pi SDK 与本机脚本响应，最终记录为 Token 兑换 1、刷新 1、撤销 1、拒绝 1，合成邮件只发送 1 次，没有真实 Google 账号、真实邮件或模型调用。夹具进程均已关闭，临时数据已移除。公开 Google 探测独立于此夹具且仅获取元数据。可复查工具位于 `.aibot-scratch/verify-tools/rel007-gmail-20261202/`，上表证据均保留原输出副本。

### 后续真实验收

入口：应用 → 邮件 → Gmail → 连接。按照卡片内官方说明在 Google Cloud 启用 Gmail API 与 Gmail MCP API，创建桌面 OAuth 客户端并勾选 AI 智能体用途；在卡片填写 Client ID／客户端密钥，登录 Google 并授权。客户端密钥不在聊天中提供；这不是 Gmail 密码。真实账号可用性、Google 项目与同意屏幕配置、实际读取和人工确认写入仍需验收。原生 CLI 的真实 Gmail 调用、安装包、部署和正式发布本轮未验收或执行。

## GitHub 官方 MCP（2026-12-02）

用户在核对 GitHub 官方 MCP 的 Issue 操作范围后确认接入。本轮在「应用 → 开发者工具」新增 GitHub 卡片，通过 PAT 连接官方远程端点，复用现有加密保险库、探测、Bot 权限和审批。技术规则见 [spec.md 第 15 节](spec.md#15-github-官方-mcp2026-12-02)。

### 来源与实现

- 官方地址、Token 认证及远程工具集见 [GitHub MCP](https://github.com/github/github-mcp-server)、[远程服务](https://github.com/github/github-mcp-server/blob/main/docs/remote-server.md) 与 [配置指南](https://github.com/github/github-mcp-server/blob/main/docs/server-configuration.md)。默认工具集包含 Issues、PR、仓库等；具体操作受账号、PAT 和组织权限约束。
- 卡片指引创建细粒度 PAT、选择仓库和 Issues 读写权限；按任务补充代码及 PR 权限。首次连接打开官方 Token 页面，提交／重试不重复打开；取消和 Escape 清草稿并恢复焦点，失败保持禁用，探测成功才启用。Token 在现有保险库加密，同地址的既有 MCP 归到同一卡片，不重复计数。重填 Token 通过原值引用保留其它头信息，包括只读和工具集限制。
- 图标来自 GitHub 官方资产，原图随应用打包，来源与 SHA-256 在 `public/app-logos/README.md`。新增开发者工具分类，不迁移本机 AI 应用分类或推进其它 pending 接入。
- 对真实 GitHub 仅使用已有 OAuth 发现代码读取公开元数据，确认发行方 `https://github.com/login/oauth` 且没有动态注册端点。OAuth 需要预先配置 App，见 [宿主接入说明](https://github.com/github/github-mcp-server/blob/main/docs/host-integration.md)。当前内置卡片使用 PAT，不将现成的 Codex 登录或其它产品凭据复制进来。

### 实际检查

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 定向回归 | 4 文件共 141 项通过，0 失败／跳过；覆盖官方地址与斜线、分类和搜索、Token 失败／重试／取消、保留只读和工具范围、计数、Bot 权限、既有 Gmail 与出行／餐饮卡片 | [原始报告](evidence/github-20261202-tests.json) |
| 实际 Pi／Electron | 4 组通过：官方图标与 PAT 设置、Escape 清草稿、无效 Token 不启用、加密与公开响应不回传 Token；Ask 下读取合成 Issue、批准后只创建一次、拒绝不提交；每 Bot 撤权后下一轮无 GitHub 工具；英文深色 430px、分类搜索、已连接唯一项与断开清理 | [结果](evidence/github-20261202-ui.json)、[实际 Pi 输入](evidence/github-20261202-pi-prompts.jsonl)、[工具事件](evidence/github-20261202-pi-tools.jsonl)、[执行证据](evidence/github-20261202-pi-evidence.jsonl)、[服务日志](evidence/github-20261202-server.log) |
| 打包代理 | 2 组通过：编译产物通过 PAT 请求官方源、握手与工具发现；读取和创建合成 Issue 各一次 | [结果](evidence/github-20261202-bundle-smoke.json)、[代理日志](evidence/github-20261202-bundle-proxy.log)、[打包输出](evidence/github-20261202-server-bundle.log) |
| 界面 | 中文桌面与英文深色 430px 无水平溢出或 renderer exception；八个分类胶囊换行，GitHub 单独展示 | [配置](evidence/github-20261202-setup-zh.png)、[已连接](evidence/github-20261202-connected-zh.png)、[英文窄窗](evidence/github-20261202-en-dark-narrow.png) |
| 公开授权元数据 | 真实 GitHub OAuth 发现成功；没有使用账号 Token 或读写仓库 | [结果](evidence/github-20261202-public-auth.json) |
| 静态与构建 | UI、生产服务类型、定向 Oxlint、语言目录、UI 构建、服务打包及差异空白检查通过 | [摘要](evidence/github-20261202-static-checks.json)、[UI 类型](evidence/github-20261202-ui-types.log)、[生产服务类型](evidence/github-20261202-server-types.log)、[语言](evidence/github-20261202-locales.log)、[UI 构建](evidence/github-20261202-ui-build.log) |

桌面测试使用临时 HOME、数据目录和 Electron profile，GitHub 官方源被显式 loopback 夹具接管。运行实际 Pi SDK 与本机模型脚本；外链只在该 Electron 测试进程记录，未打开用户浏览器。最终只创建一项合成 Issue，拒绝项未到达服务，撤权后的实际 Pi 提示不再含 GitHub 工具；没有真实 PAT、真实仓库变更、账号访问或模型 API 调用。夹具进程关闭，临时服务数据已移除。脚本和原始过程文件在 `.aibot-scratch/verify-tools/rel007-github-20261202/` 与对应 `verify-evidence/`，上表证据保留原输出副本。

初版脚本未处理尚无 MCP 配置的空状态，并且创建 Bot 时继承了夹具的 Full 默认值；后一次未能验证人工拒绝，执行了两项合成写入。已修正脚本的空状态、显式创建设置和 Ask 断言，最终验证拒绝生效，没有为通过检查改变产品的 Full 策略。重填 Token 时发现其它既有头信息会被替换，已保留原值引用并补定向回归。全服务测试类型的两项既有错误见上节 Gmail 记录；本轮只执行 UI 与生产服务类型检查及 141 项相关测试，没有运行四万项全量回归。

### 后续真实验收

应用 → 开发者工具 → GitHub → 连接。在卡片内填写自己的 PAT；管理 Issue 时选择对应仓库并授予 Issues 读写权限，读取代码或管理 PR 时再按指引补充权限。账号及组织策略、真实 Issue／PR 操作、Token 过期与续用仍需用户真实账号验收。断开只删除本地保存的连接和 Token，GitHub 端撤销在 Token 管理页完成。本轮未更新安装包、部署或正式发布。

## QQ 消息扩展

2026-12-17。真实 SDK 连接本机回环模拟网关，使用临时凭据和独立状态目录，未连接真实账号。首次沙箱回环不可用，改用本机隔离服务。动态语言键改为显式键后复验。开发时另一个界面文件短暂存在失效引用，后续重新检查已恢复。

- 六个文件 73 项通过。涵盖三渠道、QQ 群码及权限拒绝、两名成员隔离、私聊审批码防冒用与重放、进度和流式结束、断开取消发送、拒绝回退、图片回传、TXT 请求、撤回、推送去重、控制路由、应用入口和服务端文案。入站媒体网络使用模拟响应。未实测平台下载地址或真实模型识图。
- 独立 Vite 加载实际 QQ 组件，Chrome 在中英文 375／760 像素共四组检查开关及横向溢出。[中文窄窗](evidence/qq-20261217/zh-375.png) · [英文宽窗](evidence/qq-20261217/en-760.png)。界面请求均使用模拟数据。两端类型和语言检查通过。
- 另验真实平台的事件字段、语音转写、群权限、流式、附件、撤回、主动额度和被动回复期限。当前不支持 QQ 原生审批按钮、个人 QQ 号托管或经 QQ 控制本机开发工具。完整 Windows 矩阵、安装与发布需另行执行。

2026-12-17 补验。使用隔离 AI Bot 实例、临时数据目录、实际 Pi SDK 和本机 HTTP／WebSocket 模拟服务。源码入口及独立构建目录中的服务端包均跑通私聊提问与回答、查询等待状态、群内冒用回复码拦截、群消息单独回复及推送开关保存。打包服务首轮模拟模型报 HTTP 500，测试脚本依赖的源码 Pi 跟踪钩子不能匹配包内 SDK。保留原测试，另按模拟模型实际收到的请求选答，核验群请求未携带私聊标记。上述验证未运行真实安装程序或真实 QQ 账号。
