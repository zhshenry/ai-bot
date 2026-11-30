# REL005 清理验收

[2026-11-30 收尾复核](closure-20261130.md)：以本轮记录区分源码、隔离验收、真实账号、平台、交接和发布。

日期：2026-11-29。状态：源码实施完成，平台验收待补。改动在本地；未提交、推送或发版，未操作线上服务和用户工作区。

## 左侧列表展开与自动折叠

2026-11-30，左栏头部增加展开／收起按钮，自动折叠后按钮与 Ctrl+\\ 仍有效。聊天优先使用 520→480px 弹性空间，自动恢复展开额外预留 64px。手动展开优先保留左栏，资料与电脑不足并排时切换显示；全部右侧内容关闭后恢复自动布局，主动选择图标栏的偏好仍保存。

- 修改前相关回归 46 通过、6 失败；新增 3 项布局和 2 项按钮检查先复现失败，实施后相关回归 51 通过、6 失败，6 条失败名称与修改前完全一致，涉及旧侧栏层级、Linux 入口及退役模式。与本次要求冲突的“不提供展开按钮”旧断言和按钮数量／尺寸断言同步新行为；电脑拖动测试更新为先保留 480px 聊天再隐藏资料。
- 前后端类型、变更文件 Oxlint、语言目录校验、独立 UI 构建通过；范围静态审计修改前后均保留同一条既有 `scrollbar.webkit-only` 错误，无新增发现。
- 两种语言分别使用全新临时 Electron 配置，中文浅色与英文深色共 58 项页面采样通过。1500px 下左栏 280px、聊天 500px，资料与电脑均可见；1480px 聊天可缩至 480px，1479px 自动折叠。折叠后 1520／1543px 保持图标栏，1544px 才恢复，反复跨越临界附近不抖动。
- 1400px 手动展开后左栏保持 280px，资料与电脑切换显示，原资料 DOM／页签／非零滚动和电脑浏览器页签保留。按钮切换保持焦点，Ctrl+\\ 在自动折叠后可展开；拖动电脑宽度、关闭后重新打开及保存的手动图标偏好均通过。隐藏面板、缩放、900px 与 600px 回退后草稿保留。
- 使用假 Pi 真实发送隔离消息，逐次检查消息文字范围、输入栏及顶栏按钮的 `elementFromPoint` 命中，没有遮挡或水平溢出。手机没有新增重复侧栏按钮。中英文实际截图已查看。
- 初轮脚本因高窗口没有滚动空间、跨语言复用上轮打开的面板及手动展开状态而中止；最终使用短窗口并为每种语言独立创建临时配置。当前源码服务器直接启动，未使用图像模块替身。所有临时应用和服务均已关闭；未操作真实桌面、浏览器安装、登录、模型或用户数据。

[汇总](evidence/sidebar-collapse-20261130.json)、[修改前回归](evidence/sidebar-collapse-20261130-tests-before.json)、[最终回归](evidence/sidebar-collapse-20261130-tests-after.json)、[隔离运行](evidence/sidebar-collapse-20261130-rendered.json)、[中文弹性布局](evidence/sidebar-collapse-20261130-elastic-zh.png)、[手动展开](evidence/sidebar-collapse-20261130-manual-expand-zh.png)与[英文深色](evidence/sidebar-collapse-20261130-manual-expand-en.png)。未提交、推送、打包或发布，其他 REL005 待验收项不变。

## 桌面维护整理

2026-11-30，维护入口、实例列表与技术详情按用户确认分层；原连接配置、权限与生命周期接口保留。新增组件检查覆盖默认收起及数量、单个桌面管理、确认取消、使用中保护、技术折叠、空状态设置入口和读取失败重试。

- 3 个相关测试文件共 58 项，56 通过，2 项失败；修改前的同范围检查为 50 通过、同样 2 项失败，用例名称一致，均为仍断言 MausBot 的旧品牌文案。6 项新增维护检查从修改前失败转为通过。
- 前端类型、变更文件 Lint、两种语言目录、Vite 构建与范围静态审计通过；静态审计修改前后均为零发现。复用当前 Select 原生底层及 SettingsRows／SettingRow／SettingsDialog，不引入独立视觉或操作体系。
- 隔离 Electron 中英文、深浅主题共 40 项检查通过：默认收起与数量、统一空列表、原设置入口重复打开、三个环境的单项管理、取消删除／移除不发请求、使用中禁用、技术折叠、加载、失败恢复、共享桌面管理、600px 窄窗及 Esc。按钮可见命中与横向溢出检查通过，截图已查看。
- 所有桌面库存仅在隔离页面模拟，生命周期与资源变更请求被拦截；临时应用和服务已退出。未连接真实 Docker、云桌面或 VPS，未调用真实模型，未操作用户工作区。

当前源码服务普通启动发现无关图像模块缺少 `imageSlots` 导出；界面验收使用临时子进程验证钩子，对该导出提供遇调用即抛错的替身，禁止测试进入图像设置操作，不修改产品服务端文件。已保存普通启动失败记录，未将该限制计为通过。

见[汇总](evidence/desktop-maintenance-20261130.json)、[相关回归](evidence/desktop-maintenance-20261130-tests-after.json)、[修改前回归](evidence/desktop-maintenance-20261130-tests-before.json)、[实际界面检查](evidence/desktop-maintenance-20261130-rendered.json)、[中文列表](evidence/desktop-maintenance-20261130-list-zh.png)、[空状态](evidence/desktop-maintenance-20261130-empty-zh.png)、[技术详情](evidence/desktop-maintenance-20261130-technical-zh.png)、[单项管理](evidence/desktop-maintenance-20261130-manage-cloud-zh.png)与[英文深色窄窗](evidence/desktop-maintenance-20261130-narrow-en.png)。本地源码及上述隔离验证完成，未提交、推送或发布。

## Bot 资料与电脑并排

2026-11-30，当前布局为「对话 → Bot 资料 → 电脑」。资料固定 320px，电脑默认 400px；空间不足先收起左侧列表，再保留一个右侧面板。用户入口切换当前面板，两个开关独立，隐藏期间保留原组件与状态。此布局替代本文件较早的覆盖抽屉验收。

- 新布局、状态开关、拖动宽度与焦点检查共 40 项通过。扩展检查共 126 项，107 通过，19 项失败；修改前快照的 ChatView.controls 同样有这 19 项失败，失败用例名称完全一致，涉及已退役的 Advanced／Full／旧线程入口。没有将这些失败计为通过，也未恢复已下线功能。
- 前端类型、变更文件 Lint 与 Vite 构建通过。范围静态 UI 审计修改前后均只有一条 `scrollbar.webkit-only` 错误，无新增发现。
- 最终隔离 Electron 完成 45 次页面采样，中英文与深浅主题均通过。1700px 下左侧列表 280px、对话 700px、资料 320px、电脑 400px；1400px 先将列表收至 92px 并保留三列，1200px 自动隐藏资料；900px 保留 448px 对话及 360px 电脑。电脑加宽后资料隐藏，关闭并重开仍恢复所选宽度。单独打开资料时也按聊天优先规则收起列表。
- 隐藏及恢复后仍为同一个资料组件、相同页签和非零滚动位置，电脑浏览器页签保留；关闭一个面板不关闭另一个。实际发送前后对消息文字边界与按钮 `elementFromPoint` 命中检查通过。600px 面板标题栏切换、Esc、手机返回键依次退出选中面板和剩余面板，聊天草稿保留；自动恢复电脑列不抢走输入框焦点。
- 最后一次 App 收件箱互斥回归另跑 12 项，全部通过。未操作真实屏幕、浏览器安装、授权或远程连接，因此这些能力的运行结果不在本次布局验收范围。

所有实际发送仅在临时数据目录与假 Pi 中进行，电脑预先设为关闭；不采集用户桌面，不安装浏览器，不登录站点、不调用真实模型，也不修改用户现有应用数据。临时应用和服务均已退出。见[汇总](evidence/bot-computer-columns-20261130.json)、[实际运行](evidence/bot-computer-columns-20261130-rendered.json)、[中文并排](evidence/bot-computer-columns-20261130-columns-zh.png)、[英文深色](evidence/bot-computer-columns-20261130-columns-en.png)和[中文窄窗](evidence/bot-computer-columns-20261130-narrow-zh.png)。未提交、推送或发布。

[需求正文](proposal.md) · [验证摘要](evidence/verification-summary.json) · [残留复核](evidence/residual-review.json)

## Bot 默认分组直接展示

2026-11-30，将「运行限制」与「抢先体验功能」直接作为普通分组展示，不再套用「高级设置」折叠卡片。中文「限额」改为「运行限制」，英文为 Runtime limits，设置搜索沿用同一个语言键。原控件、权限条件、抢先标记、帮助说明及配置接口不变；`limits`、`group-turns`、`tool-time`、`parallel`、`early` 锚点保留。

- 现有 5 个相关测试文件共 47 项通过，覆盖工具超时、并发限制、USB 开关、技能共享及设置索引。前端 TypeScript、变更文件 Oxlint、语言检查和 Vite 构建通过；构建保留已有 CSS、第三方注释和大文件提示。单文件严格 UI 静态审计 0 发现，不代表全仓 UI 检查通过。
- 临时脚本 Pi 服务、独立 Electron profile、HOME 和数据目录完成 7 条实际界面结果。中文默认展示两个分组，原两层折叠均不存在；6 个当前可用输入／开关可见，3 个抢先标记保留。进入页面前后配置一致，不因直接展示而开启功能。
- 在隔离页面修改群组轮次时长、工具时间和并行对话数，原接口正常保存；技能编写开关能保存并恢复原值。刷新后限制值保留，搜索「运行限制」能跳转到直接展示的控件。中文宽窗、中文 600px、英文 Midnight 宽窗与 600px 均无横向溢出，两张截图已查看。
- 未操作真实用户数据或已安装版本，未发起真实 Bot 任务、技能学习或 USB 接管。USB 可用性与团队权限判断沿用原实现，本轮未用真实硬件或团队账号另行验收。

[界面结果](evidence/bot-default-groups-20261130.json) · [中文](evidence/bot-default-groups-20261130-zh.png) · [英文深色](evidence/bot-default-groups-20261130-en-dark.png) · [回归结果](evidence/bot-default-groups-20261130-tests.log) · [静态审计](evidence/bot-default-groups-20261130-static-audit.json)

本地源码及隔离验证完成，未提交、推送、打包或发布。其他 REL005 验收状态不变。

## 单一图像服务

2026-11-30，图像设置只保留「图像服务」和「每次回复的图片数」。生成、原生编辑和头像只使用当前连接，备用配置不再参与可用性判断、显式供应商选择或失败处理。旧补丁中的备用字段被忽略，正常保存清除存量字段；所选主连接、其他供应商密钥与自定义模型记忆保留。模型能力参数仍由后端处理，同一 Custom 接口的 `size=auto` 兼容重试保留，不切换厂商。

- 修改前 7 个测试文件共 193 项通过、1 项失败；修改后 10 个文件共 431 项通过、同一项失败、2 项跳过。唯一失败为 `native image credential persistence > removes both new credentials from engine child environments`：普通对象中的小写 `aibot_bailian_image_key` 未被过滤。`server/credential-env.ts` 未在本轮修改；失败前后记录保留，未据此声称全部通过。
- 另跑配置、国内服务及 Bot 设置工具共 310 项，305 通过、3 失败、2 跳过。3 项失败均在 `server/app-settings/host.test.ts`，分别涉及设置路径负向断言、备份路径说明和旧产品名断言；未修改这些断言或计为通过。单独复核密钥／token 拒绝写入用例通过，其他 55 项仅因名称筛选跳过，不重复计为新增通过数。
- 前后端 TypeScript、13 个变更生产文件 Oxlint、中英文语言检查和 Vite 构建通过。构建仍有 CSS、第三方注释及大文件提示。严格静态 UI 审计仅枚举本轮修改的两个界面文件，沿用公共 Select 的原生列表所有权，结果为 0 发现，不代表全仓 UI 审计通过。
- 隔离服务使用脚本 Pi、临时数据与配置、独立 Electron profile 和本机假图像 API。保留旧备用元数据作为夹具，实际图像服务拒绝一次 HTTP 401；Pi 收到当前服务错误且只发出一次请求。之后成功调用生成工具并产生图片附件，头像 HTTP 接口也使用同一个已保存模型。源码服务直接加载，无需兼容 `imageSlots` 的临时替身。
- 实际页面核对单连接、数量修改、编辑取消、空密钥输入、仅修改模型后凭据保留及旧备用字段清除。中文宽窗、中文 600px、英文 Midnight 600px 均只有一个图像连接，无横向溢出；两张保留截图已查看。共 6 条界面与服务结果见 JSON。
- 未使用用户真实工作区、真实供应商凭据、安装版或线上服务，未作真实厂商出图验收。`server/image-generation.e2e.test.ts` 已调整连接夹具及成功文案，但该旧 CLI 脚本套件本轮未执行；不将实际 Pi 隔离验证写成该套件通过。图像编辑由范围单元检查覆盖，本轮未在实际页面编辑图片。

[结果汇总](evidence/single-image-service-20261130-summary.json) · [界面与接口结果](evidence/single-image-service-20261130.json) · [中文](evidence/single-image-service-20261130-zh.png) · [英文深色](evidence/single-image-service-20261130-en-dark.png) · [静态审计](evidence/single-image-service-20261130-static-audit.json) · [修改前测试](evidence/single-image-service-20261130-baseline-tests.log) · [范围测试](evidence/single-image-service-20261130-tests.log) · [扩展测试](evidence/single-image-service-20261130-extended-tests.log)

本地源码及隔离验证完成，未提交、推送、打包或发布。其他 REL005 平台验收项保持原状态。

## 群组动态退役

2026-11-30，移除群组动态模式、外观开关、设置搜索、Bot 设置地图、配置能力与状态分支。删除专用列表、发起话题表单、摘要查询接口及其实现／测试；普通群聊话题、消息、数据库和普通分支面板保留。收件箱与通知在主聊天区打开原话题，输入继续当前话题。旧配置文件及补丁中的 roomFeed=true 不再生效。可见范围代码中的 roomFeeds／roomFeedsBot 是独立的成员权限判断，继续保留。

| 检查 | 结果 |
| --- | --- |
| 前端与服务端类型、变更文件 Lint、语言目录 | 通过；中英文 12091 个键完整覆盖 |
| Vite 构建 | 通过；保留原 CSS highlight、第三方注释及分包提示 |
| 设置、配置、收件箱、已读、话题等 11 个测试文件 | 341 通过、1 失败、2 跳过 |
| 群聊正文、标题和普通分支面板 3 个测试文件 | 13 通过、2 失败 |
| 服务端配置 API 的既有定向用例 | 1 失败：savedStepsHere 的 Windows 平台预期为 true，实际能力为 false；旧标志忽略已由独立 HTTP 检查覆盖 |
| 隔离 Electron 与 HTTP 验证 | 5 项通过，模拟回复，无真实厂商调用 |
| 静态 UI 审计 | 9 个变更前端文件的严格审计有 3 项发现；完整 src 扫描未完成，停止后改为明确枚举变更文件 |

扩展失败逐项保留：BotThreads 的单线程 All threads 入口断言；GroupView 和 RoomHeader 各一项已退役 Advanced 模式布局／控件断言；配置用例的 savedStepsHere 能力断言。本次没有恢复这些界面或修改这些预期，也没有运行全库测试。全仓 Git 空白检查另报 server/index.ts 第 2540 行原有行尾空白，已核对与本次修改前归档逐字相同；相对本次归档的该文件空白检查通过。

静态 UI 严格审计未通过：RoomHeader.tsx:41 的原生 select 归属未在该审计配置中明确；GroupView.tsx:418 的表单校验归属及 :637 的 textarea resize 证据缺失。三处位于本次未修改的控件内，未扩大修改；报告保留原规则和行号。审计工具枚举本次 9 个前端文件，其他源码、样式和控件不在这份报告范围，不能据此宣称全项目静态合规。完整 src 扫描耗时未结束，已停止，未生成完整结论。

隔离工作区以旧 roomFeed=true 启动，状态响应不再含该能力，旧客户端提交同名补丁不能恢复模式，原摘要接口返回 404。创建的三个话题保留全部初始消息；从侧栏切到第二个话题后发送并收到回复，话题总数仍为三个，当前群聊切到该话题。外观没有旧开关，搜索「群组动态」无结果；600px 外观布局无残留分组，截图已查看。所有操作限于临时工作区及独立 Electron，未改动用户运行数据。未验证真实团队账号、外部通知送达或完整桌面安装包，未提交或发布。

[界面结果](evidence/room-feed-retirement-20261130.json) · [普通群聊](evidence/room-feed-retirement-20261130-chat.png) · [600px 外观](evidence/room-feed-retirement-20261130-appearance-600px.png) · [验证汇总](evidence/room-feed-retirement-20261130-summary.json) · [范围静态审计](evidence/room-feed-retirement-20261130-static-audit.json)

## 默认通话模式归入语音与通话

2026-11-30，AI 页增加「语音与通话」分组，集中默认通话模式、语音回复和实时通话。普通所有者的通用页不再重复显示通话模式；没有 AI 页的成员及远程客户端保留通用入口，不开放 AI 服务配置权限。搜索只返回当前身份可访问的一个通话偏好入口；Bot 设置地图同步分组路径及条件说明。

76 项相关回归通过（设置索引、设置地图、通用页、通话偏好与服务表单）；补齐服务分组路径后，34 项索引及地图复核通过，未重复累计。前端类型、变更文件 Lint、中英文目录完整性与 Vite 构建通过。构建保留原 CSS highlight、第三方注释与分包大小提示；Python 静态审计的解释器不可启动，未运行。

临时 Pi 工作区及独立 Electron 的 6 项检查通过：通用无重复入口；原 live 偏好继承；搜索跳转 AI 分组；切换 turns 写入原存储键且刷新保留；中文 600px；英文 Midnight 600px。新作用范围说明始终可见，语音回复和实时通话位于同组，未见水平溢出，截图已查看。成员与客户端覆盖为索引权限回归，未登录真实团队或发起麦克风录音及实时通话。未提交、推送或发布。

[界面结果](evidence/default-call-mode-20261130.json) · [中文分组与搜索](evidence/default-call-mode-20261130-zh.png) · [英文深色窄窗](evidence/default-call-mode-20261130-en-dark.png)

## 决策模型配置命名

2026-11-30，AI 页 routing 折叠标题和设置搜索统一使用「决策模型配置」／「Decision model configuration」。区内「决策模型（Jev）」与连接配置保持原样。

28 项现有设置索引检查通过；前端类型、变更文件 Lint、2 个语言目录（12105 个英文键、中文完整覆盖）及前端构建通过。扩展运行的 2 项旧语言覆盖测试引用已删除的 src/components/AnalyticsRow.tsx，因 ENOENT 失败，本次未修改该测试或组件。构建保留 CSS highlight、第三方注释及大分包提示。Python 静态 UI 审计因解释器不可启动而未运行。

隔离临时工作区与 Electron 核对 5 项：中文收起标题、按新名称搜索并展开、中文 600px、英文 Midnight、英文 600px；标题均正确且无水平溢出。只检查本次命名与既有导航，未调用真实 Jev 服务。截图已查看，未提交、推送或发布。

[界面结果](evidence/decision-heading-20261130.json) · [中文标题与搜索](evidence/decision-heading-20261130-zh.png) · [英文深色窄窗](evidence/decision-heading-20261130-en-dark.png)

## AI 设置卡片层级

2026-11-29，按截图整理图像生成、语音回复、实时通话和高级设置。根因为折叠区已有卡片，内层 `SettingsRows` 仍重复画边框与圆角，服务组还重复显示功能标题；连接测试另占一个空白页脚。

现在共享设置行继承所属卡片，连接和选项使用分隔行；前三块只保留折叠标题与正文说明。测试、编辑连接同排，测试结果和错误放在当前连接说明下，长模型 ID 可以换行。供应商、API 地址、密钥范围、模型及音色的配置接口保持原逻辑。Jev 高级设置保留其有区别的内层说明标题。

| 范围 | 修改前卡片数 | 修改后卡片数 | 内层重复卡片 |
| --- | --- | --- | --- |
| 图像生成 | 4 | 1 | 0 |
| 语音回复 | 3 | 1 | 0 |
| 实时通话 | 2 | 1 | 0 |
| 高级设置 | 3 | 1 | 0 |

- 前端类型、变更模块 Oxlint、语言目录和独立 UI 构建通过。原有当前构建和开发依赖未覆盖或清理。
- 服务配置、试听、密钥定位及共享组件相关的 55 项功能回归通过；加上规范检查，修改前后均为 116 通过、16 失败，失败名称完全一致。旧失败集中在 `closed-scale.test.ts` 对已移除文件及过期样式债务计数的检查，没有把该部分记为通过。
- 实际渲染器交互有 7 项检查通过：校验及首个错误焦点、配置保存、测试中禁用、成功、失败、重试、编辑取消和焦点返回，以及长模型名在 430px 的几何核对。图片测试仅请求本机假 API 的模型列表，未生成图片或调用付费厂商。
- 另有 5 项布局检查通过：四块各一层卡片，430px 概览及语音编辑表单无横向溢出，中英文和 Midnight，外观布局折叠区及 Bot 运行限制的同类卡片。Bot 限制中的三个实际控件保持对齐；浏览器夹具未验收桌面专有外观控件。
- 1440×1080 中文主界面、430×900 中文概览和英文深色截图已查看。动态测试反馈与窄窗语音表单的截图调用曾超时，因此这两类状态使用实际 DOM、反馈文本、字段类型及宽度证明，没有把 DOM 检查写成截图验收。原生供应商弹层的状态记录见 JSON，未重新制作其样式或声称全平台弹层几何通过。
- Browser 插件及 Playwright 均不可用，复用仓库隐藏 Electron/CDP 工具。服务、假 API、HOME、profile 和数据均为本次创建的临时隔离实例，未操作当前真实应用或数据。
- Python 审计启动器返回 112（`No installed Python found!`），未产生静态 Premium 审计结果。此限制不替代上述实际类型、构建、回归与页面验收。

复现：构建到 `.aibot-scratch/verify-evidence/ai-settings-layout-20261129/ui-build`，运行 `node .aibot-scratch/verify-tools/ai-settings-layout-20261129/check-ui.mjs` 进行交互验证，带 `--visual` 采集独立的布局截图。修改前构建使用 `before-ui` 和 `--before`；生成临时构建可在复查后删除。Windows 需要允许测试数据租约硬链接，不能关闭生产租约保护。

[完整结果](evidence/ai-settings-layout-20261129.json) · [修改前](evidence/ai-settings-layout-20261129-before-images-zh.png) · [图像生成](evidence/ai-settings-layout-20261129-after-images-zh.png) · [语音回复](evidence/ai-settings-layout-20261129-after-speech-service-zh.png) · [实时通话](evidence/ai-settings-layout-20261129-after-realtime-service-zh.png) · [高级设置](evidence/ai-settings-layout-20261129-after-routing-zh.png) · [430px](evidence/ai-settings-layout-20261129-after-images-narrow-zh.png) · [英文深色](evidence/ai-settings-layout-20261129-after-images-en-dark.png)

本次为本地源码与隔离验收，未提交、推送、打包或发布；实际供应商账号、全量设置页面及已安装版本未在本次验收范围内。

## 收件箱最近已读

2026-11-29，按用户确认过滤纯系统欢迎对话，将已读空闲对话分组从「已完成」改为「最近已读」。

欢迎判断由服务端按会话批量查询消息标记，覆盖总 BOT 介绍、已保存的自动介绍和空白 Bot 的设置欢迎。任何用户消息（含只有附件的消息）、普通回复、工具活动或工作摘要均会让该对话恢复正常筛选。判断不依赖 `New thread` 标题、当前选择的 Bot 或客户端持有的消息页；标记不写入用户记录，已有历史不删除。真实收件箱事项的完成状态、排序、队列、置顶及归档规则不变。

- 修改前范围测试为 67 通过、1 跳过。新增行为与标签断言在实现前有 10 项失败，实现后同一组为 77 通过、1 跳过。
- 扩展去重结果为 107 通过、1 失败、1 跳过。失败的 `server/bot-thread-frames.e2e.test.ts` 在进入消息帧断言之前就要求创建三段对话；当前未修改的路由调用 `ensureContinuousChat`，返回同一条持续聊天。未将该旧断言算作通过，也未扩大修复范围。
- 前后端类型检查、变更模块 Oxlint、语言目录与独立 UI 构建通过。Python 静态审计无法启动：本机 `python.exe` 指向不可访问的 WindowsApps 别名，因此没有将此项记为通过。
- Browser 插件与 Playwright 不可用，复用仓库的隐藏 Electron/CDP 工具。沙箱禁止测试租约硬链接，真实 UI 与服务端回归使用获准的隔离进程，数据、HOME、浏览器 profile 均为本次新建的临时目录；所有请求指向本次启动器返回的回环地址，模型为仓库假 Pi。
- 1440×1000 中文空状态中没有欢迎会话的 `New thread` 行，聊天区仍有两段介绍；刷新及切换到其他 Bot 后仍隐藏。
- 通过真实输入框发送消息并收到假 Pi 回复后，同一段对话进入「最近已读」；点击列表返回原对话，刷新后保留。快照及单任务响应的派生标记一致，持久化记录无该字段。
- 600×840 底部面板无横向溢出，焦点位于面板控件时 Escape 可关闭；英文深色显示 `Recently read`。页面身份、非空内容、错误遮罩及捕获的控制台错误检查通过，4 张截图已人工查看。

复现：先运行 `node node_modules/vite/bin/vite.js build --outDir .aibot-scratch/verify-evidence/inbox-recent-read-20261129/ui-build`，再运行 `node .aibot-scratch/verify-tools/inbox-recent-read-20261129/check-ui.mjs`。Windows 沙箱如禁止隔离租约硬链接，需要在允许该测试文件操作的进程中运行，不能关闭生产租约保护。

本地源码与隔离验收完成，未重启真实应用，未提交、推送、打包或发布。当前构建和开发依赖保留，运行中的开发应用需重启加载后端定义。原始日志与测试结果保留在 `.aibot-scratch/verify-evidence/inbox-recent-read-20261129/`。

[完整结果](evidence/inbox-recent-read-20261129.json) · [欢迎空状态](evidence/inbox-recent-read-20261129-welcome-zh.png) · [中文最近已读](evidence/inbox-recent-read-20261129-recent-read-zh.png) · [600px 窄窗](evidence/inbox-recent-read-20261129-recent-read-zh-narrow.png) · [英文深色](evidence/inbox-recent-read-20261129-recent-read-en-dark.png)

## 逐项处理

| 用户决定 | 处理结果 | 当前行为 |
| --- | --- | --- |
| 根目录 Compose 修改还是删除 | 保留 Docker 自托管，修改构建来源；删除旧扩展镜像入口 | Compose 构建本仓 Dockerfile 的 server 目标；默认镜像为本地 `ai-bot:local`。`ai-bot.ps1` 使用同一配置。没有默认拉取上游应用镜像 |
| CLI 服务安装修改还是删除 | 保留 Linux/Windows 后台服务，删除 npx 场景自动安装旧 npm 包的分支 | 服务安装需要稳定的本地安装路径；临时 npx 安装明确拒绝。服务升级说明要求先部署审核过的本产品构建 |
| 旧发布 Skill、文档站、反馈和设置地图 | 退役旧发布 Skill、独立文档站及其构建工作流；移除聊天 `@devs` 发送、轮询、工具和提及菜单；重建当前设置位置 | 发布使用本产品发布规范；反馈使用现有本产品入口；设置工具不再提供旧 Cloud 账户或“其他电脑”卡片 |
| 旧安装和登录命令 | 修改界面、终端提示、贡献指南及当前操作文档 | 使用 `ai-bot` 命令；不提供未经发布的公共 npm 包安装指令 |
| 内部身份按必要性取舍 | 新环境变量、偏好、格式、开发工具和可安全替换的内部名称统一；无用入口删除 | 新工作区备份为 `.aibackup`，新凭据备份为 `.aicreds`，新秘密目录为 `.aibot-secrets`；图表类型、截图状态、PowerShell 局部变量及浏览器返回状态使用本产品命名 |
| 来源和第三方以外继续优化 | 上游历史计划、旧安装指南和原发布资料退出当前产品入口，原件转入本机归档；当前指南更新；必要读取和防护集中 | 来源、作者和许可原文保留。带日期验收记录保存事实，并在验证总入口明确当前规范优先，不再作为恢复已退役能力的依据 |

部署配置改名不自动重命名现有数据卷。已有部署应显式指定原数据卷，再按当前说明升级；本次没有启动 Compose 或重建用户容器。旧 Linux 服务应先按部署说明停止，再安装本产品服务，避免两个服务争用工作区。

独立旧宿主管理 connector、旧手机中继配置及相应失效工作流也已退出维护入口。组织、导出、权限和本机 CLI 作为应用的执行能力继续保留。

## 必要保留及原因

| 类别 | 保留范围 | 原因和写入规则 |
| --- | --- | --- |
| 存量数据读取 | 旧备份魔数与扩展名、包和团队文件格式、偏好键、会话 Cookie、已签发凭据 | 保证已有备份、草稿、登录和秘密引用可恢复。新写入采用当前名称；新值优先，迁移失败不删除原值。加密凭据先按原作用域解密，再改环境变量名 |
| 私密文件和认证防护 | 旧秘密目录、旧应用配置目录、旧控制头及伪造提示标记 | 旧目录仍应从同步、附件和越权文件访问中排除；退役控制头继续被拒绝。修改名称不能使旧秘密可读或使旧协议重新取得权限 |
| 互斥锁和机器身份 | `shared/storage-identity.mjs` 中的租约文件名、委派目录和机器/安装身份哈希上下文 | 同一目录被旧版和新版进程打开时，必须使用同一个锁和机器身份，防止双写和错误回收。此处属于稳定资源身份 |
| 已有私有桌面资源 | 本地镜像、容器、VPS 的标签、名称、来宾路径及驱动位置 | 这些标识参与归属检查、镜像复用和资源回收。直接改名会遗失现有桌面或削弱所有权判断；本轮保留稳定身份，未声称桌面资源已全面改名 |
| 回归夹具 | 修改前源码生成的加密备份，以及旧格式读取、错误凭据、权限拒绝测试 | 测试覆盖实际旧数据的恢复和拒绝行为，不将夹具恢复为产品入口 |
| 默认助手内部字段 | 部分现有 `mausbot` 字段、类型和组件名 | 属于当前默认助手的持久化及内部契约；界面显示 AI Bot。本轮没有将全部内部字段改造成另一套数据协议 |

因此，当前仓库仍能检索到上游标识。完整记录区分来源、历史记录、读取兼容、资源身份和测试；本次没有以替换所有字符串作为完成标准。

旧资料和基线原件位于 `.aibot-scratch/archive/upstream-cleanup-20261129/`。未删除或改写 Git 历史、用户数据以及旧发行包。当前文件位置以文档总入口和需求总表为准；REL001–REL003 的本产品需求迁移来源继续保留。

## 验证结果

结构化结果见 [验证摘要](evidence/verification-summary.json)，本机原始输出位于 `.aibot-scratch/verify-evidence/upstream-cleanup-20261129/`。

| 检查 | 结果 |
| --- | --- |
| 71 个文件的定向 Vitest 回归，按最终完整文件结果去重 | 1,955 项：1,929 通过、7 失败、19 跳过 |
| Electron 定向 Node 回归 | 118 项：104 通过、14 跳过、0 失败 |
| 修改前快照对照 | 7 项同名失败均可复现；未删除、跳过或放宽这 7 项测试 |
| 前后端 TypeScript、Lint、语言目录、Electron 语法 | 最终检查通过；语法覆盖 406 个 Electron 模块，语言目录为 2 种语言、12,144 个英文键 |
| 工具目录与桥接目录 | 分别 55 和 43 项通过；保留目录预算、权限和注册检查，快照串行更新并复核 |
| UI 静态审查 | 本轮涉及的 6 个组件通过；Select 沿用 UX 约定中的公共原生包装组件 |
| 前后端构建及打包服务冒烟 | 通过。无 node_modules 的打包环境可启动，CLI/MCP 可调用，备份 worker 可导出加密包，公开来源的越权修改被拒绝 |
| 设置引导复核 | 当前源码旧设置路径检查为 0；设置地图与页面索引同步 |
| 来源和第三方声明 | 核对的 23 份 LICENSE/NOTICE 原文字节未变 |
| 文档迁移引用 | 检查本轮新增失效引用并修正；原有失效引用不计作本轮修复 |

7 项失败包括 3 项备份文件符号链接测试和 4 项 Codex 文件共享测试。当前 Windows 账户不能创建所需文件符号链接，出现 EPERM，或触发设计中的共享失败回退后无法满足链接断言。清理前源码在同机以隔离数据执行时同样失败；这是本机未完成的验证范围，不能据此宣称跨平台全量通过。

团队备份仍通过真实隔离服务执行导出、保留原件、追加导入、权限与分组隔离、恢复后续聊和回滚拒绝检查，夹具使用当前 Pi 主运行时。Codex 假 app-server 的 339 项检查保留，332 通过、4 项上述链接问题、3 项原有平台跳过。

## 隔离界面观察

使用独立临时工作区和假 Pi 服务，在应用内浏览器观察：七个设置栏目；运行环境无新增设备入口；右侧仅一个“这个 Bot”的执行记录入口；提及菜单无 `@devs`；备份选择器可读新旧格式；假 Pi 发送和回复完成。欢迎导览与本产品反馈入口继续存在，应用操作导览入口保持下线。

观察了深色设置页和窄窗几何；窄窗实际 CSS 视口为 582px，没有横向溢出，不将其记为 390px 截图验收。没有据此验收全部主题、真实厂商账号、USB 硬件或云桌面。临时浏览器页、UI 服务和端口已经关闭。

## 全盘复核范围

维护文件按 Git 已跟踪文件及未忽略文件重新扫描，保留每个命中位置与对应文件哈希；二进制、缓存、发行包和 Git 对象另按实际磁盘清单记录。全盘清单覆盖 90,097 个普通文件，读取约 2.52 GB，读取错误为 0。2,696 个链接没有递归跟随；依赖的实际存储目录另在目录遍历范围内。压缩文件和 Git 对象共 2,722 项只做清单登记，未把压缩包字节检索当成内部内容已逐项验收。

原始全量审计证据与本次清理基线均保留。当前源码的每个剩余主标识命中已归类，具体数量与位置见 [残留复核](evidence/residual-review.json)。编译产物含必要兼容字符串，旧二进制、旧发行包和归档不作为已重新制作的安装包。

## 未完成的验收

- 在可创建文件符号链接的环境重跑上述 7 项，补齐 Linux 与 Windows 平台结果。
- 真实构建并启动 Docker/Podman 镜像；当前机器没有可用容器运行时，本轮验证的是构建与部署契约。
- Linux systemd 服务的真实安装、升级、重启和原服务迁移验收。
- 现有容器/VPS 资源身份如需全面改名，应另做保留已有桌面和数据的迁移，并实测资源归属与回收。本轮没有实施该迁移。

以上不需要恢复旧配对、旧反馈、旧文档站或上游应用下载。线上反馈、自动更新、真实供应商和已安装版本不属于本轮部署或发版结果。

## 首次欢迎按钮精简

2026-11-29 从 `introChips` 的推荐结果移除邮箱一项。实际产品界面只删除欢迎消息下方的「连接邮箱」按钮，不更改欢迎文案、应用连接设置或邮箱服务。

- TypeScript 和独立前端构建通过，当前应用构建未覆盖。
- 现有 `default-bot.test.ts`、`HelperIntro.test.ts` 修改前后均为 27 通过、4 失败，无新增失败名称。保留失败涉及已退役手机设置路由及 Advanced 欢迎断言；未扩大修复这些旧测试。
- 全新临时数据、假模型与隐藏 Electron 窗口中，中文欢迎的四段气泡及后续说明保留；首次进入、刷新和 600px 窄窗均无邮箱按钮，没有横向溢出。两张截图已人工查看。
- 临时进程、数据和本次 UI 构建已清理；当前工作区其他改动、构建及开发依赖保留。未提交、推送或更新安装包。

[结果与测试基线](evidence/welcome-email-20261129.json) · [中文截图](evidence/welcome-email-20261129-zh.png) · [窄窗截图](evidence/welcome-email-20261129-narrow-zh.png)

## 固定当前窗口样式

2026-11-29，按用户确认移除「窗口外框」开关与切换功能，Windows 固定保留当前顶部栏、自绘窗口按钮和圆角内容区。旧关闭记录不再影响启动；其他平台仍使用原生窗口框架。

- [x] 删除设置组件、重启切换提示、空布局分组及对应中英文文案；固定网页入口继续保留。
- [x] 删除原生偏好读写、IPC、桥接接口及 Bot 设置项；旧修改请求不再生效，搜索和设置地图同步到实际入口。
- [x] 85 项本次直接相关检查通过：66 项设置、偏好及窗口测试，18 项侧栏／桥接协议检查和 1 项原生偏好退役检查。前后端类型、Lint、构建、语言目录和范围内 UI 审计通过。
- [x] 隔离配置预置旧关闭记录，核对启动、重载、中文浅色、英文深色、600px 窄窗、搜索移除，以及灵动岛页保留；截图已查看。

扩展回归仍未全部通过：130 项中 120 通过、10 失败，涉及 Linux 能力和旧侧栏／更新断言；原生扩展 41 项中 38 通过、3 失败，涉及旧端口及已退役通话偏好断言。本轮没有修复这些其他功能或将扩展检查记为通过。完整列表、验证范围及截图见[验收记录](evidence/fixed-window-frame-20261129.json)与[外观页](evidence/fixed-window-frame-20261129-appearance-zh.png)。本地源码与本次隔离验证完成，未提交或发版；完整重启开发版后加载原生修改，既有需求的其他待验收边界不变。


## 常用网页退役

2026-11-29，移除手动添加网址的顶部快捷入口、账号菜单入口、外观设置、搜索、设置地图和 Bot 设置通道。旧网址记录保留，不再加载；聊天生成页面的预览与固定继续可用，机器人浏览器不属于本次退役范围。

- 修改前直接范围 71 项通过；新增退役检查先复现 5 项失败，再实施移除。最终 11 个相关文件共 152 项通过，服务端旧设置读写／定位拒绝检查另 1 项通过。
- 前后端类型、变更文件 Oxlint 和独立 Vite 构建通过；当前构建目录未覆盖。构建保留原 CSS 高亮伪元素与大块体积提示。
- 扩展服务端设置检查 53 通过（包含本次新增拒绝检查）、3 失败，涉及运行环境菜单、已退役 cloud.account 及设置卡片旧断言。通过加载本次修改前文件快照，复现 52 通过、同样 3 项失败；没有将其计为本次通过或修改其他功能。
- 隔离真实 Electron 的 8 项检查通过：中文浅色、英文深色和 600px；预置 6 条使用真实编号格式的旧网址，重载不恢复入口或加载网页；外观及搜索无配置项；假 Pi 实际创建 HTML 页面，打开预览后仍可固定、从顶部打开和取消固定；过程中旧网址记录完整保留，且不占固定名额。所有截图已查看。

证据：[自动检查](evidence/retired-common-webpages-20261129-tests.json)、[旧设置拒绝](evidence/retired-common-webpages-20261129-retired-setting.json)、[服务端扩展结果](evidence/retired-common-webpages-20261129-host-tests.json)、[修改前服务端对照](evidence/retired-common-webpages-20261129-host-baseline.json)、[界面运行数据](evidence/retired-common-webpages-20261129-rendered.json)、[顶部](evidence/retired-common-webpages-20261129-main-zh.png)、[外观](evidence/retired-common-webpages-20261129-appearance-zh.png)、[保留聊天页面](evidence/retired-common-webpages-20261129-chat-page-zh.png)、[英文深色窄窗](evidence/retired-common-webpages-20261129-appearance-en-narrow.png)。
- Premium 静态 UI 审计尝试启动后返回 No installed Python found，未运行；没有将其标为通过。

仅使用临时用户目录、临时配置和假 Pi；未使用真实模型、账号、网站登录、浏览器控制或用户数据。未提交、推送、打包或发布。


## 模型配置提示跳转

2026-11-30，错误行只将已知的中文／英文模型连接路径渲染为可聚焦的文字按钮，打开既有 connections 目标（AI 页 providers 区块）。保留重试和错误正文，成员无权限时保持纯文字。

- 新增路径和权限检查：修改前 2 项链接检查失败；实现后对应检查通过。
- 4 个相关文件共 51 项通过、1 项失败。失败为 FailedTurnRow.place.test.ts 对旧 Simple／Advanced 地点操作文案的断言；使用本次修改前 ChatView 快照复现同一失败，未扩大修改该功能。
- 前端 tsc -b、变更文件 Oxlint 和独立 Vite 构建通过。Python 审计返回 No installed Python found，未运行。
- 隔离真实 Electron 使用临时配置、用户目录及未配置模型的 Pi，实际发送一条消息触发与截图相同的错误。点击链接后 AI 页及模型连接区块可见；英文深色 600px 下，聚焦后 Enter 可打开同一位置，页面无横向溢出。3 项检查通过，未调用真实模型或使用账号密钥。

证据：[汇总](evidence/model-connection-link-20261130.json)、[回归](evidence/model-connection-link-20261130-tests.json)、[修改前对照](evidence/model-connection-link-20261130-place-baseline.json)、[界面运行](evidence/model-connection-link-20261130-rendered.json)、[内联链接](evidence/model-connection-link-20261130-inline-zh.png)、[点击目标](evidence/model-connection-link-20261130-destination-zh.png)、[键盘与窄窗](evidence/model-connection-link-20261130-destination-en-narrow.png)。未提交、推送、打包或发布。

## AI 说明与标题同行

2026-11-30，按用户截图将图像生成说明移至标题右侧，并同步语音回复、实时通话与高级决策设置。说明使用原次要文字样式，收起时可见，窄窗自然换行；展开内容不重复显示。

- [x] 复用共享折叠行与 AdvancedSection，不修改连接、测试、模型及保存逻辑；其他调用方的原说明布局保留。
- [x] 标题与说明分别作为按钮的可访问名称与描述，保留折叠状态、鼠标和键盘触发。
- [x] 修改前后 43 项现有设置及服务回归均通过；前端类型、变更文件 Lint、语言目录、构建通过。变更函数静态审计无发现，完整组件扫描的 Switch 属性转发误报与修改前相同，详见证据。
- [x] 隔离 Electron 对四块收起／展开、中英文、深浅主题及 430px 窄窗取得 20 次标题测量；说明在宽窗位于标题右侧且只出现一次，窄窗无水平溢出；编辑／取消焦点和 Enter 折叠通过，截图已查看。

见[验收与边界](evidence/ai-section-descriptions-20261130.json)、[图像生成](evidence/ai-section-descriptions-20261130-images.png)、[语音回复](evidence/ai-section-descriptions-20261130-speech.png)、[实时通话](evidence/ai-section-descriptions-20261130-realtime.png)和[窄窗](evidence/ai-section-descriptions-20261130-narrow.png)。本地源码及本次隔离验证完成，未提交或发版；整体需求其他待验收项不变。


## 保险库重复入口移除

2026-11-30，仅删除 VaultSettings 的 vault-more 分组、AI 密钥跳转及其专用导入；保留登录信息、密钥、添加菜单和独立凭据备份组件，不删除或重置数据。

3 项既有权限、密钥保存及 env 导入检查通过；其余旧 Vault 测试未运行。前端类型、变更文件 Oxlint 和独立 Vite 构建通过。隔离真实 Electron 的 3 项检查通过，覆盖桌面、添加菜单和 600px 窄窗，截图已查看；没有使用真实凭据或执行备份／恢复。Python 静态 UI 审计缺少解释器，未运行。

[汇总](evidence/vault-shortcut-20261130.json)、[回归](evidence/vault-shortcut-20261130-tests.json)、[界面运行](evidence/vault-shortcut-20261130-rendered.json)、[桌面](evidence/vault-shortcut-20261130-desktop-zh.png)、[窄窗](evidence/vault-shortcut-20261130-narrow-zh.png)。未提交、推送、打包或发布。


## 关于页面整合

2026-11-30，AboutAppInfo 在关于设置页直接展示应用标识、版本／平台／服务器、说明及 GitHub／文档／发行版／许可证。设置与侧栏菜单进入同一页，页面只有设置窗口这一层模态；更新、反馈、日志和诊断沿用原有控件。

- 4 个相关文件 85 项通过，覆盖版本信息、菜单、既有设置与页面。原关于用例在修改前为 1 通过、4 失败，均因 win32／Windows 输入仍断言 macOS；组件迁移时改为正确 Windows 预期，未改变平台映射。
- 变更文件 Oxlint、独立 Vite 构建及最终前端类型检查通过。首次全量类型检查曾报告 App.tsx 的 ComputerPanel hidden 属性不匹配，后续重跑不再出现；本次未修改 App.tsx 或 ComputerPanel.tsx。Python 静态 UI 审计未能启动。
- 隔离 Electron 5 项检查通过：从设置与侧栏菜单打开时都只有 1 个模态窗口、项目链接四项保留；Esc 退出；中文浅色、英文深色 600px 无横向溢出；900×580 下可以滚动至反馈与诊断。截图已查看。
- 只使用临时工作区、用户目录和配置。未打开外部项目网页、提交反馈、检查／安装更新或连接真实远程服务器。远程版本行由组件回归覆盖。

[汇总](evidence/about-page-20261130.json)、[回归](evidence/about-page-20261130-tests.json)、[修改前版本测试](evidence/about-page-20261130-before-tests.json)、[界面运行](evidence/about-page-20261130-rendered.json)、[中文桌面](evidence/about-page-20261130-desktop-zh.png)、[英文深色窄窗](evidence/about-page-20261130-narrow-en.png)、[短窗口](evidence/about-page-20261130-short-en.png)。未提交、推送、打包或发布。


## 从Agent迁移文案精简

2026-11-30，仅移除 DataPages 中迁移分组的 label 与 footnote，外层标题改为「从Agent迁移」／“Migrate from agents”；清理失去引用的概述翻译，并通过语言工具更新源哈希。迁移、检测、导入及折叠逻辑未改动。

38 项既有 ImportSettings、setup-import 与 settings-index 回归、前端类型、DataPages Oxlint、最终语言目录校验及独立 Vite 构建通过。首次设置搜索回归及中途语言检查遇到同期修改中的语言键不一致，最新目录下重跑均通过；本次未修改这些无关标签或搜索实现。Python 静态 UI 审计因缺少解释器未运行。

3 项隔离 Electron 检查通过：1150px 桌面与 600px 窄窗只有一处迁移标题、无底部概述、保留两类导入区域且无横向溢出；鼠标可收起，Enter 可再次展开。截图已查看。临时工作区的应用检测显示可重试错误态，未使用真实应用配置，也未验证实际数据迁移或导入。验收脚本首次因旧折叠按钮定位超时，修正为当前 data-settings-disclosure 后通过。

[汇总](evidence/agent-migration-copy-20261130.json)、[回归](evidence/agent-migration-copy-20261130-tests.json)、[界面运行](evidence/agent-migration-copy-20261130-rendered.json)、[桌面](evidence/agent-migration-copy-20261130-desktop-zh.png)、[窄窗](evidence/agent-migration-copy-20261130-narrow-zh.png)。未提交、推送、打包或发布。


## 私有桌面重复状态行移除

2026-11-30，PlaceStatusRows 仅保留本机 AI 应用与屏幕控制；删除私有桌面行专用查询、focus 刷新及 place-status 中失去调用的格式化函数。DesktopKinds 的状态、设置窗口和实际服务接口保持原实现。

前端类型、4 个变更 TS 文件的 Oxlint、独立 Vite 构建通过。相关回归 10 通过、1 失败；失败是中文屏幕控制说明仍断言「设置 → 这个应用 → 帮助」，实际为「设置 → 关于 → 帮助」。使用本次修改前的 place-status 源码与测试、相同当前语言目录运行，仍是同一条失败（4 通过、1 失败），未修改此无关断言。Python 静态 UI 审计缺少解释器，未运行。

3 项隔离 Electron 检查通过：1150px 桌面与 600px 窄窗的运行状态均只有 cli、screen-control；浏览器与云端／私有／自有服务器三类配置保留，无水平溢出；私有桌面的设置按钮打开原三步窗口，关闭按钮返回原设置页。截图已查看。首次脚本在立即按 Escape 后整体设置页关闭，未将该时序结果作为本次行为改动，最终验证使用显式关闭按钮；未安装容器、启动桌面或修改真实配置。

[汇总](evidence/private-desktop-status-20261130.json)、[回归](evidence/private-desktop-status-20261130-tests.json)、[修改前旧断言](evidence/private-desktop-status-20261130-before-tests.json)、[界面运行](evidence/private-desktop-status-20261130-rendered.json)、[桌面](evidence/private-desktop-status-20261130-desktop-zh.png)、[窄窗](evidence/private-desktop-status-20261130-narrow-zh.png)。未提交、推送、打包或发布。


## 桌面连接行内折叠

2026-11-30，DesktopKinds 的 cloud／servers 行使用共享折叠行，各自挂载原 KeyRow 与 VpsConnection；PlacePages 移除独立连接分组。设置搜索与凭据跳转使用对应 key-focus 请求，重复选择同一结果会重新展开，窄窗切回正文；原 landOn 实现移到 key-focus 共用，没有新增凭据存储或接口。私有桌面与 Cloud 工作区跳转保留。Bot 设置地图由脚本再生，Boat 与 VPS 提示同步当前配置位置。

**回归与静态检查：** 去重后 172 通过、4 失败、2 跳过。前三条失败在修改前的同组回归已存在（凭据目录完整性两项、VPS 旧 Devices 路由断言一项）；Docker 安装提示的 win32→brew 旧断言使用修改前 vps-hints.ts 重现。新增 10 项折叠及搜索用例全部通过。服务端扩展回归首次被沙箱的硬链接锁权限拒绝，保持锁机制并在批准的隔离环境中重跑后只剩上述旧平台断言。变更文件 Lint、独立 Vite 构建及早一轮前后端类型检查通过。最终前端全量类型检查受同期 Services.dom.test.ts 的 ConfigStatus 强制转换报错影响；语言检查当前仅 imageGen.primary.label 源哈希不一致。本次没有修改这些图像文件或语言目录。Python 静态 UI 审计缺少解释器，未运行。

**已执行的界面验收：** 早一轮真实隔离 Electron 的 9 项检查通过：默认两折叠区关闭；云密钥在原行展开；本机模拟服务拒绝后可编辑重试，成功通过原生凭据路径保存并显示掩码；Key 搜索定位云端与 VPS；VPS 草稿不提交 SSH；Enter 收起；通用搜索定位；英文深色 430px 双表单无水平溢出。模拟云 API 只收到 GET /sandboxes，没有创建或删除桌面。五张截图保留，均已查看。

**曾受阻的最终复核：** 之后补齐重复通用搜索与窄窗同页搜索导航，最新 helper 预期执行 11 项。最新尝试在渲染前启动失败：server/routes/image-settings.ts 导入 imageSlots，但同期修改的 server/image-generation.ts 已无该导出。没有绕过或修复该无关图像重构；最终运行的失败原件与更早已通过的结果分开记录。待该模块恢复后，先运行 node node_modules/vite/bin/vite.js build --outDir .aibot-scratch/verify-tools/desktop-connections-fold-20261130/ui-build，再运行 node --experimental-strip-types .aibot-scratch/verify-tools/desktop-connections-fold-20261130.mjs。

[汇总](evidence/desktop-connections-fold-20261130.json)、[初始回归](evidence/desktop-connections-fold-20261130-tests.json)、[修改前回归](evidence/desktop-connections-fold-20261130-before-tests.json)、[扩展回归](evidence/desktop-connections-fold-20261130-routing-tests.json)、[最终相关回归](evidence/desktop-connections-fold-20261130-final-tests.json)、[旧平台断言复现](evidence/desktop-connections-fold-20261130-before-vps-test.json)、[最终启动失败](evidence/desktop-connections-fold-20261130-blocked.json)、[折叠](evidence/desktop-connections-fold-20261130-collapsed-zh.png)、[云密钥保存](evidence/desktop-connections-fold-20261130-cloud-saved-zh.png)、[自有服务器](evidence/desktop-connections-fold-20261130-server-zh.png)、[窄窗](evidence/desktop-connections-fold-20261130-narrow-en.png)。未提交、推送、打包或发布。


### 桌面连接补验完成

2026-11-30，在图像模块恢复一致后，复用本轮浏览器设置的最新隔离 UI 构建运行原桌面连接 helper，11 项全部通过，包含重复通用搜索重新展开、窄窗搜索切回正文与聚焦。前后端类型及语言校验最终通过。只收到本机模拟云服务的 GET /sandboxes，未连接 SSH 或创建桌面；代表截图已查看。前述失败和回归基线保留，不作为当前 UI 阻塞。

[运行原件](evidence/desktop-connections-fold-20261130-followup-rendered.json)、[云密钥](evidence/desktop-connections-fold-20261130-followup-cloud-saved-zh.png)、[窄窗](evidence/desktop-connections-fold-20261130-followup-narrow-en.png)。既有 4 条回归失败仍按前述记录处理，没有在这次布局需求中改动。

## 浏览器设置直接展示

2026-11-30，PlacePages 取消浏览器 AdvancedSection，直接挂载原 SettingsRows。代理权限、已保存状态与校验、服务器本地网站开关及 Chrome 引擎保存逻辑保持原实现；新旧定位都有实际落点。没有增加新配置字段或自动开启浏览器。

- 46 项既有 BrowserSettingsRows、settings-index 和 settings-places 回归全部通过。前后端类型、变更文件 Oxlint、语言目录及独立 Vite 构建通过。
- 6 项真实隔离 Electron 检查通过：页面打开即显示两项控件、无高级折叠；不合法 HTTP 代理被拒绝后可继续编辑；本机 SOCKS5 配置保存；代理搜索直接聚焦；引擎搜索定位到行；430px 无水平溢出。桌面与窄窗截图已查看。
- 仅修改临时工作区的代理配置，没有打开网站、连接代理或实际切换／启动 Chrome 引擎；引擎的保存与失败行为由既有回归覆盖。Python 静态 UI 审计缺少解释器，未运行。

[汇总](evidence/browser-settings-open-20261130.json)、[回归](evidence/browser-settings-open-20261130-tests.json)、[界面运行](evidence/browser-settings-open-20261130-rendered.json)、[桌面](evidence/browser-settings-open-20261130-desktop-zh.png)、[窄窗](evidence/browser-settings-open-20261130-narrow-zh.png)。未提交、推送、打包或发布。


## 诊断入口与故障排查

2026-11-30，DiagnosticsRow 的诊断导出继续常驻；只有当前原生窗口支持导出与打开日志时才显示「故障排查」折叠行。日志目录成功／失败信息在展开区反馈，与导出完成／错误分别保存。日志搜索使用独立桌面设置定位并自动展开，普通打开关于页时仍收起；没有改动 IPC、文件收集或脱敏实现。

**回归：** DiagnosticsRow、settings-index、settings-places 共 41 项通过。组件修改前是 2 通过、1 失败；原远端帮助用例仍断言 MausBot Cloud，但既有文案已是 AI Bot Cloud，本次更新为现有名称，未修改该产品文案。新增导出用例验证折叠关闭时仍能导出、等待时禁用及保存路径反馈。

**诊断内容检查：** 筛选 buildDiagnosticsReport 与 diagnosticsFileName，78 通过、1 失败，其余 14 项不在本次筛选范围。失败是既有文件名期望 aibot-diagnostics-*，实际实现为 ai-bot-diagnostics-*；本次未改动 electron/diagnostics.mjs 或其测试，保留导出名称。内容与脱敏检查通过。

**界面：** 6 项真实隔离 Electron 检查通过，覆盖中文桌面默认收起、展开日志入口、Enter 收起后导出按钮继续可用、日志搜索自动展开、英文深色 430px 收起与展开且无横向溢出。没有新模态，三张截图已查看。原生文件保存对话框与 Explorer 没有实际打开；调用、成功路径和打开失败由组件回归模拟验证，原生报告内容由上述既有检查覆盖。

前端类型、变更文件 Oxlint、语言校验和独立 Vite 构建通过。Python 静态 UI 审计缺少解释器，未运行。[汇总](evidence/diagnostics-disclosure-20261130.json)、[回归](evidence/diagnostics-disclosure-20261130-tests.json)、[修改前](evidence/diagnostics-disclosure-20261130-before-tests.json)、[报告检查](evidence/diagnostics-disclosure-20261130-export-tests.json)、[界面运行](evidence/diagnostics-disclosure-20261130-rendered.json)、[收起](evidence/diagnostics-disclosure-20261130-closed-zh.png)、[展开](evidence/diagnostics-disclosure-20261130-open-zh.png)、[窄窗](evidence/diagnostics-disclosure-20261130-narrow-en.png)。未提交、推送、打包或发布。

## 设置页标题精简

2026-11-30，SettingsPageHeader 统一移除标题下方的范围提示、身份图标和页面介绍；去掉因此失去调用的局部辅助函数、SettingsNav 中的三种身份图标组件及导入，保留原有未使用代码。桌面普通标题区 72px，窄窗由原导航显示标题，正文前留白 16px；页面操作、子页返回和缺失页面提示保留，设置项说明和实际保存范围不变。

**检查：** 标题组件 6 项、导航 12 项全部通过。扩展至 SettingsWindow 与闭合尺寸规则后，合计 87 通过、17 失败：16 项来自旧尺寸测试引用的 15 个已删除组件路径及其汇总检查；1 项仍断言关于页含旧「About AI Bot」入口。通过隔离 Vitest 配置加载修改前的标题组件，SettingsWindow 仍是同一条失败（9 通过、1 失败），未修改这些无关文件或断言。变更文件 Oxlint、前端类型与独立 Vite 构建通过；本次未改语言目录。Python 静态 UI 审计缺少解释器，未运行。

**界面：** 21 项真实隔离 Electron 检查通过：1150px 中文桌面十页、430px 中文窄窗十页、430px 英文深色数据与备份页。范围与介绍节点均不存在，普通标题区符合上述尺寸；窄窗标题和返回正常，数据及运行环境的设置项说明保留，无横向溢出。四张截图已查看。只导航临时工作区并调整临时窗口的语言和主题，没有点击任何清理、导入、导出或配置保存。早两次脚本尝试分别遇到窄窗等待隐藏侧栏超时、弹窗动画下约 0.005px 的测量误差；仅修正验证脚本，最终使用正常的半像素容差完成复核。

[汇总](evidence/settings-header-copy-20261130.json)、[标题与导航回归](evidence/settings-header-copy-20261130-targeted-tests.json)、[扩展回归](evidence/settings-header-copy-20261130-tests.json)、[修改前对照](evidence/settings-header-copy-20261130-before-tests.json)、[界面运行](evidence/settings-header-copy-20261130-rendered.json)、[数据页桌面](evidence/settings-header-copy-20261130-data-desktop-zh.png)、[运行环境桌面](evidence/settings-header-copy-20261130-desktops-desktop-zh.png)、[中文窄窗](evidence/settings-header-copy-20261130-data-narrow-zh.png)、[英文深色窄窗](evidence/settings-header-copy-20261130-data-narrow-en.png)。未提交、推送、打包或发布。

## 设置标题跨页对齐

2026-11-30，快捷键的「快捷命令与导航」改用原 SettingsGroup，搜索框仍处于原页面状态和焦点链中。共享样式原先把无操作按钮的标题行压到 20px，而 AI、保险库的按钮占 32px，实测文字纵向相差 6px；现直接沿用既有 --settings-control-height，让有无按钮的标题行均至少 32px。未修改文案、表单状态、权限、保存或搜索逻辑。

**几何与界面：** 22 项真实隔离 Electron 检查通过。1150px 中文桌面十页主标题文字均在内容列内缩 16px、相对弹窗顶部 33px（含 1px 边框）；直接从分组开始的九页首个分组文字均为 80px，组内偏移 7px。关于页的应用信息块继续在帮助分组前展示，帮助的文字左边界同样对齐。430px 中文窄窗十页分组左边界保持内缩 16px，导航标题中心均为 215px，九页直接起始分组的纵向位置一致；英文深色快捷键页在桌面及窄窗也通过。无横向溢出，六张截图已查看。

**回归与构建：** ShortcutsPage、SettingsPageHeader、SettingsNav 与 SettingsPrimitives 四个既有测试文件合计 25 项通过，包含搜索、空结果、清除及焦点、不同发送键组合、页面标题和导航。前端类型、变更 TSX 的 Oxlint、独立 Vite 构建通过。Python 静态 UI 审计因未安装解释器未运行。首次测量脚本按弹窗外框假定标题在 32px，实际含 1px 边框；后续按跨页相对坐标比较，没有为测量脚本改动产品布局。

中间测量是在快捷键已复用分组、标题行高度尚未统一时执行，记录了普通分组 74px 与 AI／保险库 80px 的差异；不作为改动前快捷键页面的截图。最终验收只浏览临时工作区并调整临时语言／主题，没有写入用户资料或凭据。

[汇总](evidence/settings-heading-alignment-20261130.json)、[快捷键与标题导航回归](evidence/settings-heading-alignment-20261130-tests.json)、[共享组件回归](evidence/settings-heading-alignment-20261130-primitives-tests.json)、[中间测量](evidence/settings-heading-alignment-20261130-probe.json)、[最终测量](evidence/settings-heading-alignment-20261130-rendered.json)、[通用](evidence/settings-heading-alignment-20261130-app-desktop-zh.png)、[快捷键](evidence/settings-heading-alignment-20261130-shortcuts-desktop-zh.png)、[AI](evidence/settings-heading-alignment-20261130-ai-desktop-zh.png)、[保险库](evidence/settings-heading-alignment-20261130-vault-desktop-zh.png)、[中文窄窗](evidence/settings-heading-alignment-20261130-shortcuts-narrow-zh.png)、[英文窄窗](evidence/settings-heading-alignment-20261130-shortcuts-narrow-en.png)。未提交、推送、打包或发布。
