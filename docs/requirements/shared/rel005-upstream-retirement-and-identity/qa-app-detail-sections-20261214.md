# 应用详情三块说明 · 2026-12-14

2026-12-15 发行补记：Bot 任务概览、统一编辑弹窗、固定名录搜索、侧栏保存顺序和应用详情分区已发布；完整候选 Windows、安装和双来源升级通过。原隔离界面及失败证据保留。 [v0.2.4-rc.4 发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。下文带日期的开发状态和原始边界保留。

用户先要求将 CodeAI 的五行说明整理为三个带小标题的区块，随后要求其他应用一并更新。本项统一「能做什么？」「当前连接状态：」「使用 tips：」，沿用各应用的原能力和动态反馈，将续聊、新建、模型、停止范围及其他使用说明放入提示区。

`AppDetailSection` 复用标题层次与间距；CodeAI、WorkBuddy、安装发现、CLI／内置桌面 AI、办公、邮箱、托管应用和自定义 MCP 均接入。列表入口继续紧凑显示；详情的连接按钮、表单、授权、权限及返回行为继续由原组件负责。已检测安装且尚未接入的应用继续标注待接入，不增加操作能力。

## 范围与预期

| 场景 | 原显示 | 本次预期与保留验证 |
| --- | --- | --- |
| CodeAI | 五段能力、状态和使用限制混排 | 三个标题，原会话继续／停止、新建项目及默认模型说明保留 |
| CLI／桌面 AI | 能做什么、怎么用、主要限制并列，检测结果在名称下 | 能力、状态和提示统一分区，来源、版本、配置、连接操作保留 |
| 办公、邮箱、WorkBuddy | 简介、连接反馈、表单及说明分别排列 | 三块说明清晰标识，授权取消、账号、独立读取权限和既有审批范围保留 |
| 出行／餐饮／GitHub／Gmail | 简介和默认收起的权限提示 | 能力、状态、提示分区，密钥／OAuth 表单及 Bot 权限保留 |
| 自定义 MCP／安装发现 | 连接元数据或发现结果及提示 | 同样提供三个标题，管理入口及检测与可操作能力的真实边界保留 |

仅新增一个共享说明组件、重排七个既有详情组件和更新一个现有测试文件；中英文新增六条共用文案并维护源哈希。使用既有测试路径和 CI 自动依赖发现，没有新增依赖、服务端字段或安装资源，打包清单无需修改。工作区中既有 CLI 和语言等并行改动保留，本项快照在 scratch 留存。

## 回归与静态检查

定向命令覆盖 CodeAI、桌面发现、WorkBuddy、办公、PluginsPanel、McpServersPanel、EmailMailbox、文件长度及 locales。初次 33 文件、294 项通过；并行 WorkBuddy 更新后，[当前源码同组复验](evidence/app-detail-sections-20261214/targeted-current.json)仍为 33 文件、294 项通过，原有 3 项 todo 保留，不计为通过。本项 Lint、整仓类型、前端构建和 `pnpm i18n:check` 已通过，更新后的 Lint、类型及语言亦复核通过；构建和原命令另见交接日志。

第一轮 245 项有一项标题断言收集到了连接配置内部的次级标题；已限定为三个说明区的直接标题，未放宽连接和权限断言。随后语言守卫发现两条 MCP 提示使用未限定的英文 server，已改为明确的 MCP server，并重新生成六条源哈希；未修改守卫。失败原件与最后通过报告分别保留。

## 隔离界面

验证路径：应用列表 → 逐个打开详情 → 三个说明区与当前反馈 → 连接／取消／表单／管理 → 返回原入口及焦点。Browser plugin not available，使用现有 Playwright 与自有 Headless Chrome，页面由 `launchVerificationServer`／`mountPreview` 提供。实际挂载 PluginsPanel、原详情组件与前端 reducer；应用状态、账号及实例均为夹具，写请求只由本地夹具响应。没有连接个人应用或账号。

| 环境 | 详情检查 | 实际交互 |
| --- | --- | --- |
| 中文 Daylight 1440×1000 | 25 个应用／服务详情 | CodeAI 离线→连接→断开、授权错误；GitHub 表单与草稿清理；邮箱表单；CLI 连接；自定义 MCP 管理跳转 |
| 英文 Midnight 1440×1000 | 同 25 个详情 | 同上 |
| 中文 Daylight 430×1000 | 同 25 个详情 | 同上 |

首次三组共 75 次详情浏览：三个直接标题、非空正文、无横向溢出、弹窗水平位置与宽度保持、返回焦点均通过。并行 WorkBuddy 更新后，对当前源码[重新执行同三组 75 次浏览](evidence/app-detail-sections-20261214/ui-current-results.json)及原交互，仍全部通过；两轮覆盖有重合，不相加为去重覆盖。打开详情没有写请求；每组后续只有明确测试的 CodeAI 连接／断开与 CLI 连接三个写请求。CodeAI 连接后原 Bot 权限区存在。GitHub 未提交密钥在返回后清除，邮件表单位于连接状态区，自定义 MCP 保留管理跳转。并行新增的 WorkBuddy 桌面桥接协议及真实账号不属于本项验证，其实现见 [REL020](../rel020-desktop-app-connections-and-checkin/workbuddy-control-20261214.md)。

| 必查项 | 结果 |
| --- | --- |
| 页面 URL、标题和有意义正文 | 通过 |
| Vite 错误覆盖 | 无 |
| console warning／error、pageerror | 无 |
| 宽窄窗、三标题和溢出检查 | 通过 |
| 截图与实际状态／操作回证 | 通过 |

首轮脚本在弹窗入场动画未结束时比较位置而失败；改为等待该动画完成后重新执行，产品布局未为该断言修改。[原失败](evidence/app-detail-sections-20261214/ui-animation-failure.json)保留。材料：[三组报告](evidence/app-detail-sections-20261214/ui-results.json)、[深色补图报告](evidence/app-detail-sections-20261214/ui-dark-results.json)、[脚本](evidence/app-detail-sections-20261214/check-ui.mjs.txt)、[夹具](evidence/app-detail-sections-20261214/preview.tsx.txt)；当前截图：[CodeAI 窄窗](evidence/app-detail-sections-20261214/ui-current-zh-daylight-430-codeai-desktop.png)、[CLI](evidence/app-detail-sections-20261214/ui-current-zh-daylight-1440-cli-grok.png)、[WorkBuddy](evidence/app-detail-sections-20261214/ui-current-zh-daylight-1440-workbuddy-desktop.png)、[英文深色](evidence/app-detail-sections-20261214/ui-dark-en-midnight-1440-codeai-desktop.png)、[GitHub 配置稳定态](evidence/app-detail-sections-20261214/ui-config-settled-zh-daylight-430-github-setup.png)。GitHub 按钮启用后另等待颜色过渡结束，[测得](evidence/app-detail-sections-20261214/ui-config-settled-results.json)按钮可用、文字为「连接」、前景 rgb(252,252,252)、背景 rgb(28,28,28)。原过渡帧保留，未修改产品样式。补图与原三组有重合，不额外相加为去重覆盖。

## 交接与边界

[源码回执](evidence/app-detail-sections-20261214/handoff-code/receipt.json)的前七项检查通过；自动发现 1,097 个依赖消费者并合并显式契约后进入关联批次。执行期间，并行 WorkBuddy 原会话控制更新了 `WorkBuddyCard.tsx` 和三份语言／源哈希文件，[四文件漂移](evidence/app-detail-sections-20261214/source-drift.json)使原快照不再对应当前源码。保留并行改动，仅[停止该自有测试子进程](evidence/app-detail-sections-20261214/handoff-code/interrupted-for-drift.json)，让标准父进程记录失败；原回执、日志和中断原因均保留。没有把未完成批次、部分日志或各次复验拼成通过回执。

当前源码的定向与界面补验已完成，[当前十二文件快照](evidence/app-detail-sections-20261214/current-source-snapshot.json)独立记录。源码完整交接仍未就绪，须在共用改动稳定后重新执行，不用文档或单项通过替代。文档和固定证据的[首次独立回执](evidence/app-detail-sections-20261214/handoff-docs/receipt.json)保留实际状态：当前前端构建及协作预算通过，反馈契约 38 项通过、3 项失败，失败均为本地夹具 Fetch 的 `bad port`。

最小定位确认两处反馈夹具直接 `listen(0)`，可能得到 Fetch 拒绝的端口；原同组复核 41 项通过，但未将一次复核当成稳定修复。为恢复必要验收能力，仅将 `scripts/feedback-receiver/server.test.mjs` 和 `images.node-test.mjs` 两处监听改用既有 `listenForFetch`，移除失去用途的 `once` 导入。该方法已有 Fetch 端口范围处理和测试；项目 Node >=24 与实际 v24.16.0 支持其 TypeScript 导入。接收服务、反馈逻辑、权限和测试断言未改动。修复后反馈契约 [41 项全部通过](evidence/app-detail-sections-20261214/feedback-safe-port.log)，[既有端口守卫](evidence/app-detail-sections-20261214/http-listen-tests.json)通过，原失败与未修复时的[复核](evidence/app-detail-sections-20261214/feedback-port-recheck.log)均保留。

文档、固定证据和两处必要夹具修复的[最终回执](evidence/app-detail-sections-20261214/handoff-docs-fixed-ports/receipt.json)按实际状态判断，不替代失效的十二文件源码交接；发行工具契约继续使用标准入口。

本次仅本地开发；真实厂商账号、准确候选完整 Windows、真实安装与发行另验，未发布。
