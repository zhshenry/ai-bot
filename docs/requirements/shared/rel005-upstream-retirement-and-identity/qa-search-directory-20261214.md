# Bot 名录式搜索弹窗 · 2026-12-14

## 紧凑搜索名录

2026-12-20 · 选用与侧栏对齐的紧凑稿。使用本目录原有的隔离预览挂载 Sidebar 和 CommandPalette，浏览器实测搜索输入 16px，Bot 名称 14px、字重 500，说明 13px，头像画布 42px，结果行 56px。小于 480px 的窗口仅将占位提示调至 14px，实际输入字号不变。

- 1440×1024 中英文浅色和深色对应场景的弹窗为 552×608px，430×900 为 398×608px，1100×650 中文浅色为 552×570px。加载、错误、无结果和长列表不改变弹窗尺寸。
- Chrome 隔离验证覆盖侧栏入口、Ctrl+K、分类、消息定位、中文输入法候选确认、Tab 循环和关闭返回焦点。保留原聊天草稿，未连接个人账号。CommandPalette 的 DOM、主题和输入法测试共 15 项通过。完整 Windows 候选、安装与发布另验。

## 原版验收

2026-12-15 发行补记：Bot 任务概览、统一编辑弹窗、固定名录搜索、侧栏保存顺序和应用详情分区已发布；完整候选 Windows、安装和双来源升级通过。原隔离界面及失败证据保留。 [v0.2.4-rc.4 发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。下文带日期的开发状态和原始边界保留。

2026-12-15 真实 renderer 补验：整合时同步真实浏览器烟测的搜索 combobox 名称与角色，仍验证命中高亮和原消息定位。 两文件四项、全库类型及范围 Lint 通过；新准确候选的完整 Windows 和安装发行另验。原失败与实测见 [发行证据](../rel002-release-and-issue-workflow/evidence/release-v0.2.4-rc.4-renderer-repair-20261215/manifest.json)。

用户选定第二张高保真稿，原件保留为[选稿](design/search-directory-20261214/selected.png)。本项将桌面侧栏放大镜、图标栏搜索和 Ctrl+K 合并到实际 `CommandPalette`，沿用 Bot、群聊和消息搜索及消息定位；不改变聊天、权限或后端协议。手机列表中的底部筛选不计作本次桌面入口验收，430px 检查使用同一 Ctrl+K 弹窗。

## 行为与兼容

| 场景 | 原行为 | 本次预期与实测 |
| --- | --- | --- |
| 桌面放大镜 | 侧栏内插入输入框并筛选背景列表 | 打开名录弹窗，背景宽度、分组和顺序保持 |
| 图标栏搜索 | 展开侧栏后搜索，部分布局使用弹窗 | 直接打开同一弹窗，图标栏不展开 |
| 无关键词 | 小型弹窗混排 Bot 与群聊 | 默认 Bot 名录，沿用主 Bot、置顶、分组及保存顺序 |
| 输入关键词 | 原消息接口与 Bot／群聊名字匹配 | 默认搜索全部；显式分类保持到关闭，消息仍使用原定位流程 |
| 运行或未读 | 由既有侧栏顺序规则决定 | 名录顺序不按状态改变，真实头像与名称继续使用原数据 |
| 关闭与键盘 | 原方向键、Enter 和 IME 保护 | 保留原行为并补齐 Tab 循环、入口焦点和草稿保留 |
| 加载／空结果／失败 | 固定上限小窗，失败视作无命中 | 660×790px 外框与固定底栏，列表内部滚动，失败独立反馈 |

窄／短窗分别以窗口宽度减 32px、高度减 80px 为上限。关键词变化、加载、结果、空结果和失败不改变外框；分类栏在英文窄窗缩小内边距和字号以免横向溢出。继续使用现有按名匹配、`/api/search`、权限与 `landOnSearchHit`；消息上限采用原侧栏的 40 条。没有增加文件、网页、设置搜索、创建或管理命令，没有新增生产依赖、服务端字段或打包资源。

## 定向与静态检查

新增六个行为用例覆盖保存顺序／状态不变序、默认与显式分类、焦点循环及返回、背景点击的浏览器默认聚焦、错误反馈、旧请求不能覆盖新命中与原消息定位。原实现的基线为 8 项旧契约通过、5 项新预期失败，原件见 [before.json](evidence/search-directory-20261214/before.json)。

当前 10 文件、143 项定向回归通过，覆盖 CommandPalette、Sidebar 入口／标题／排序／团队、按名排序和实际消息定位。原 IME 与主题退役断言保留。类型不完整的群聊夹具已补齐真实响应者对象；异步定位关闭使用 React `act` 等待实际提交。两个原标题用例只将侧栏展开语义改为弹窗语义，按钮位置／尺寸断言继续保留。[当前定向结果](evidence/search-directory-20261214/targeted-focus-fixed.json)；新增背景聚焦用例前的 [142 项结果](evidence/search-directory-20261214/targeted-ready.json)原样保留。

翻译未完整保存期间的首轮组件挂载失败及开发中的夹具／标题预期失败分别保留在 evidence 下的 first、focused、targeted 原报告中，不计作当前通过数；保存本项文案和真实源指纹后再复验。各轮计数不相减，也不将重合批次累加。

完整 `pnpm typecheck`（前端与服务端）、范围 Lint、语言校验已通过；中英文维护十二条本项文案及对应翻译源指纹，其他并行作者的 Pi／DSH 文案与指纹保留。[八份代码回执](evidence/search-directory-20261214/handoff-search-code/receipt.json)为 schema 2，11 组实际检查通过，包含自动发现的全部 198 个消费者。三份语言目录使用[独立语言回执](evidence/search-directory-20261214/handoff-locales-closure/receipt.json)，需求总表归入最终文档快照。语言回执为 schema 3，保留完整发现集合、执行本地必测，并将未修改消费者交给明确声明的完整 Windows 八片；它不表示完整八片已经运行，也不能单独用于发版。原十一份文件逐项映射见[范围清单](evidence/search-directory-20261214/scope-split.json)。源码、共享语言及文档回执的当前字节核对由[最终状态](evidence/search-directory-20261214/final-status.json)记录；其中 ready 只表示本地开发交接就绪，releaseReady 保持 false。

## 实际界面

内置浏览器两次启动失败，第二次明确为 `CreateProcessSecurityEnvironment 0x800705AA`；用户随后明确允许独立 Chrome。使用自有 Chrome 156.0.8078.80、全新上下文及 Asia/Shanghai 时区，页面由原 `launchVerificationServer` 和 `mountPreview` 提供。全部账号、Bot、群聊和命中均为隔离夹具，没有访问用户正在运行的应用或个人数据。[可运行入口与启动说明](prototype/search-directory-20261214/README.md)。

| 语言／主题 | CSS 视口 | 实测弹窗 x/y/w/h |
| --- | --- | --- |
| 中文 Daylight | 1440×1024 | 390 / 133 / 660 / 790 |
| 英文 Midnight | 1440×1024 | 390 / 133 / 660 / 790 |
| 中文 Daylight | 430×900 | 16 / 71 / 398 / 790 |
| 英文 Midnight | 430×900 | 16 / 71 / 398 / 790 |
| 中文 Daylight | 1100×650 | 220 / 56 / 660 / 570 |

每组实际执行：打开名录与保存顺序、Tab 循环／Escape 焦点及草稿、背景点击与关闭按钮焦点返回、输入关键词切到全部、Enter 定位消息与选中 Bot、群聊分类打开群聊、显式 Bot 分类与中文输入候选 Enter、空／失败／加载及 Ctrl+K 关闭、长列表内部滚动。每组均检查普通与长列表尺寸、状态变化后的 x/y/宽高以及弹窗和分类栏横向溢出。五组全部通过，每组八项交互组，未发生 API 写请求；五次有意触发的 503 归入 expectedErrors，未解释 console 与 pageerror 均为 0。收口前使用根目录当前实际组件重新运行同一五组，结果仍通过，见[当前五组原报告](evidence/search-directory-20261214/closure-ui-results.json)；此前焦点修复批次原件保留。

| 必查项 | 结果 |
| --- | --- |
| 页面地址、标题、有意义内容 | 通过，独立搜索名录页面 |
| 框架错误覆盖 | 无 |
| 浏览器警告／错误 | 无未解释项；预设 503 有明确反馈 |
| 宽窄／短窗与横向溢出 | 通过 |
| 交互与结果状态回证 | 通过 |
| 同尺度视觉与截图 | 第二轮通过，见[设计 QA](design/search-directory-20261214/design-qa.md) |

首轮四组交互完成后因隔离 HTML 未声明 favicon 产生一条 404，严格 console 检查未通过。只为该夹具补上真实 `public/app-icon.svg` 路由，未放宽控制台断言；原报告保留在 [first-ui-results.json](evidence/search-directory-20261214/first-ui-results.json)。首轮比对发现头像及文字偏小，已修正头像、字号、行间距、固定底栏和相对位置，再执行五组界面与第二轮视觉对照，没有把初次截图计作最终保真通过。

最终可运行入口冒烟发现背景点击会先恢复按钮焦点，随后被浏览器默认 mousedown 行为移到 BODY。已保留[真实 Chrome 修复前观测](evidence/search-directory-20261214/backdrop-focus-before.json)和[失败回归](evidence/search-directory-20261214/backdrop-test-before.json)；仅在背景关闭分支阻止该默认行为，再完成 [Chrome 焦点观测](evidence/search-directory-20261214/backdrop-focus-after.json)、[入口冒烟](evidence/search-directory-20261214/canonical-smoke.json)、143 项定向回归及上述五组全量交互。修复未改变视觉尺寸，背景、关闭按钮和 Esc 三条路径均经真实鼠标／键盘操作复验。

## 交接与边界

初轮 64 文件交接前七项通过，自动发现 1,102 个依赖消费者后进入关联批次；共享需求总表、proposal、tasks 随后变化，取消前侧栏也有并行菜单修改，原快照失效。[原标准失败回执](evidence/search-directory-20261214/handoff/receipt.json)与[仅停止自有测试子树的依据](evidence/search-directory-20261214/interrupted-for-doc-drift.json)保留，没有把部分关联日志算作通过。`--report` 接受的是文件名，初次原报告位于无扩展名路径；完成后将报告和相对日志逐字节复制到文档位置，[原报告](evidence/search-directory-20261214/handoff-original.json)保留，内容与日志摘要不变。

后续使用标准入口分别交接八份代码／测试、三份共享语言文件及文档／固定证据。八份代码采用默认 schema 2 并实际执行全部 198 个关联消费者；共享语言按项目允许的 schema 3 明确声明完整 Windows 八片计划，保留发现集合并执行本地必测，将未修改消费者留给准确候选的矩阵及发布认证。没有手工缩减发现清单或放宽预算，原十一份文件全部保留在范围清单中。原始 SHA256、必测清单、环境、命令和日志由各实际回执记录，联合真实状态及最终指纹核对决定本地开发是否就绪。共享文件按协调保存与短暂只读，最终协调只读已解除。并行侧栏变化是团队菜单「为所有人设置」的独立移除，未覆盖本项搜索入口。工作区原有侧栏、应用和语言等并行改动保留，本项不代替其他功能的验收或旧失效回执。

首次[文档独立回执](evidence/search-directory-20261214/handoff-docs/receipt.json)失败于两处源枚举测试读取已由并行任务删除的 `TeamSettingsDialog.tsx`，同时三份共享需求文档又有更新。相关枚举守卫已由该任务维护为枚举实际存在的文件，本项没有修改这两处测试。当前文档快照重新运行全部必需守卫，原失败及指纹变化继续保留。

[修复前的源码批次](evidence/search-directory-20261214/handoff-source/receipt.json)在发现真实背景焦点缺陷后主动中断，原日志与[自有进程停止依据](evidence/search-directory-20261214/interrupted-for-focus-fix.json)保留；修复后的源码使用新目录从头交接。此前[文档批次](evidence/search-directory-20261214/handoff-docs-current/receipt.json)四项检查通过，但本次补充焦点记录后其文件摘要已过期，原通过记录保留，新文档快照另验。

22:01 完整[源码批次](evidence/search-directory-20261214/handoff-source-final/receipt.json)结束：前七项检查通过，关联命令报告 1,112 文件／14,648 项通过、5 文件／93 项跳过及 3 todo，但另有一个 `ComputerPanel.tabs.test.ts` 的 forks worker 启动超时，整轮非零退出，回执失败。该超时发生在 Vitest worker 启动回应阶段；使用同一默认 worker 配置单独执行该文件，10 项全部通过，见[独立原报告](evidence/search-directory-20261214/computer-tabs-retry.json)。单文件结果不替代完整标准回执；保留[失败与重跑状态](evidence/search-directory-20261214/worker-startup-status.json)，不改断言、超时、并发或消费者集合，在新目录重新执行全部必需检查。此前[文档交接](evidence/search-directory-20261214/handoff-docs-final/receipt.json)四项通过；补充本次实际失败后，文档使用新快照重新交接。

22:57 的[混合源码重跑](evidence/search-directory-20261214/handoff-source-recheck/receipt.json)报告 1,112 文件／14,655 项通过及五项连接能力失败。相关 CLI 测试和实现在该轮期间先后保存，独立进程随后执行当前文件八项全部通过，见[最小复验](evidence/search-directory-20261214/connector-current.json)。此后使用独立分离工作树固定非忽略输入，避免长测试读到不同源码版本；源码与其他作者的原始改动均保留。

第一份固定输入为 13,893 个路径，原件归档、完整列表与逐字节核对见[原件证明](evidence/search-directory-20261214/frozen-attempt-proof.json)。它也复现了关联 CLI 工作的三个 schema 场景超出 21,000 字节，见[实际失败](evidence/search-directory-20261214/snapshot-schema-budget.json)，因此主动停止已知必败的长批次，保留[停止依据](evidence/search-directory-20261214/interrupted-for-snapshot-budget.json)及标准失败回执。CLI 作者缩短工具说明并修正模型原文／UI 预览取值后，重新固定输入，原预算不变；[十六项复验](evidence/search-directory-20261214/snapshot-v2-known-regressions.json)通过。

其后仅在私有副本同步 CLI 作者已有通过回执的 Hermes 测试字节，维持读取与写入权限区分，并从完整模型回执取值；产品代码未变，旧归档未覆盖。[派生清单](evidence/search-directory-20261214/frozen-source-manifest-v3.json)绑定 v2 归档与新测试原文。该稳定副本上四文件／40 项复验通过，见[实际结果](evidence/search-directory-20261214/snapshot-v3-known-regressions.json)。其中审批页组件与测试保留的是同一较早配套版本；根目录后续新导航属于其他聊天，本项没有改写或回退其组件／测试，不据此宣称那项新 UI 已由本项验收。

共享语言文件随后只更新了三个与搜索无关的概览标题，搜索十二条中英文案完全相同，但混合十一文件的指纹已不能匹配根目录。保留[中断依据](evidence/search-directory-20261214/interrupted-for-shared-locale-split.json)，将八份稳定代码和三份共享语言文件分别声明。两者均启用标准自动发现，三份语言文件没有改名或作为文档跳过检查。协调方的四文件共用元数据回执通过后，需求总表又在 01:05 保存新内容；三份语言目录未变，但整份旧回执不能匹配当前根目录，见[原摘要及漂移记录](evidence/search-directory-20261214/shared-register-drift.json)。因此使用标准入口重新交接三份语言目录，当前需求索引另归最终文档快照，不修改旧回执，也不把它当作当前通过。所有原始失败、部分通过与中断均不计作最终通过，实际就绪仍以最终状态及逐项摘要为准。

当前截图：[中文名录](evidence/search-directory-20261214/closure-ui-zh-daylight-1440x1024-directory.png)、[消息命中](evidence/search-directory-20261214/closure-ui-zh-daylight-1440x1024-messages.png)、[中文窄窗](evidence/search-directory-20261214/closure-ui-zh-daylight-430x900-directory.png)、[英文窄窗](evidence/search-directory-20261214/closure-ui-en-midnight-430x900-directory.png)、[短窗](evidence/search-directory-20261214/closure-ui-zh-daylight-1100x650-directory.png)。私有验证工作树的原输入归档和删除前逐项核对见[清理证明](evidence/search-directory-20261214/cleanup-proof.json)，保留根目录预览服务。真实安装、准确候选完整 Windows 和发行未进行，本项未发布。
