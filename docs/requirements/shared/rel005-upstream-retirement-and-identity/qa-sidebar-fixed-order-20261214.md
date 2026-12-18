# Bot 侧栏固定顺序 · 2026-12-14

## 鼠标拖动复核

2026-12-18 在独立 Electron 窗口用模拟鼠标操作四个团队的临时 Bot。修复前四次原生拖动均收到开始和结束事件，没有收到放下事件。相同应用在 Chrome 可原生拖动。本项没有判定用户设备上系统拖放结束的具体原因。

有移动权限的普通 Bot 行在鼠标左键移动 5 像素后进入拖动。全部 Bot 已分组时，将临时“移出团队”放在各组下方，避免起拖时列表整体下移。鼠标未再移动就沿用已展示的落点。保留原有分组与排序接口、键盘排序和非鼠标原生拖放。

简单和高级模式、分组及落点计算共 3 个文件 57 项通过，前端类型检查通过。开发验证使用隔离数据，未更新安装版或发布。

隔离 Electron 和禁用原生拖放的 Chrome 均从名称、头像、行内空白处实际拖动，核对同组、跨组、空团队、普通点击、更多菜单、Esc 取消和刷新后的服务端分组及界面顺序。Chrome 窄高窗口另验边缘滚动和取消。可在本地 `.aibot-scratch/verify-evidence/sidebar-drag-1218/` 查阅 `electron-native-stable-v3`、`chrome-blocked-stable` 的轨迹及同名日志。首次交接 36 文件关联回归通过，后续通信测试遇到本机端口占用，保留 `handoff/check-7.log`，重新交接另存。

## 原验收记录

2026-12-15 发行补记：Bot 任务概览、统一编辑弹窗、固定名录搜索、侧栏保存顺序和应用详情分区已发布；完整候选 Windows、安装和双来源升级通过。原隔离界面及失败证据保留。 [v0.2.4-rc.4 发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。下文带日期的开发状态和原始边界保留。

用户要求 Bot 在回复、执行任务、等本人确认等状态下保持原位置，只显示现有状态提示。本项按已保存的分组与顺序呈现 Bot；主动拖动或 Alt+方向键排序后，后续状态变化沿用新保存顺序。

`sidebarBotRows` 移除活动优先排序；`SidebarBotDrag` 直接使用保存列表计算拖放、键盘目标及位置播报，删除只用于活动前移的 `savedPlacement` 转换。原行内状态组件、主 Bot／置顶位置、分组和权限规则继续使用，服务端保存顺序及用户数据结构无需迁移。本项八个源码／测试文件均列入源码交接检查单。

## 回归

| 场景 | 旧预期 | 本次预期与验证 |
| --- | --- | --- |
| 回复、执行、等待本人 | 运行／等待成员临时排到各自列表前方 | 始终沿用保存顺序；Simple／Advanced DOM、分组及真实组件状态切换 |
| 排队、等待协作、未读、恢复空闲 | 保留状态提示；空闲后恢复活动前移前的位置 | 仅更新现有状态，顺序和 Bot 行节点保持 |
| 手动拖动、Alt+方向键 | 将活动优先的显示位置转换回保存位置 | 直接按统一保存顺序计算，保存和位置播报继续准确 |
| 主 Bot、置顶、分组、权限 | 现有专用入口、分组归属和操作权限 | 保留，置顶及各分组成员也不因状态重排 |

新增 DOM 回归在旧代码下的 Simple／Advanced 两种模式均失败：第二个 Bot 忙碌时被提前到第一位。实现调整后，回归覆盖回复、任务执行、等待确认、任务排队、等待协作、未读及恢复空闲，检查顺序、原 DOM 行节点复用及没有自动保存排序动作。手动拖动、跨运行 Bot 的键盘移动、置顶与分组原有预期一并更新，退役的活动优先位置换算用例移除。

首轮侧栏广泛回归发现两项仍断言活动前移的旧预期；更新分组测试及按实际可见顺序设置拖放坐标后，四文件 78 项定向回归通过。首次源码交接暴露新增排队用例误用了 `Task.queued`；已改用真实 `pendingQueued` 队列结构，原失败回执保留。最终命令 `pnpm exec vitest run src/lib/sidebar-layout.test.ts src/lib/sidebar-bot-drop.test.ts src/components/Sidebar --maxWorkers=1` 的 56 文件、637 项全部通过，见[完整专项结果](evidence/sidebar-fixed-order-20261214/sidebar-tests.json)。

测试继续使用既有文件和 CI 入口，交接按声明源码自动发现消费者；没有新增运行依赖、服务端字段或安装资源，打包清单无需变更。

## 隔离界面

Browser plugin not available，使用自有 Playwright Chrome、`launchVerificationServer` 与 `mountPreview` 的测试数据页面。只挂载真实 Sidebar、状态组件及前端 reducer，Bot 全为夹具数据；排序请求由夹具响应并核对内容，不访问个人运行实例、会话或存储。

最终界面验证通过。覆盖 1440×960 Daylight／Midnight 与 430×960 Daylight；每组检查 11 个 Bot 的主入口、置顶、普通和两个分组列表，依次切换回复、执行、等待本人、子任务执行／等待、排队、等待协作、未读与空闲，共 27 次状态切换、297 个 Bot 行检查。顺序和原行节点保持，状态信号正常更新，没有自动排序动作或请求。两组桌面另验证忙碌时 Alt+方向键、等待时拖动和恢复空闲后保留手动顺序，四次保存请求的 Bot ID 顺序均核对通过；窄窗沿用原菜单排序方式。

页面身份、非空侧栏、无 Vite 错误覆盖、无 console warning／error 和 pageerror 均通过。现有任务子行及折叠展示保持，固定的是 Bot 保存顺序，不改变已有子行展开行为。材料：[报告](evidence/sidebar-fixed-order-20261214/ui-results.json)、[脚本](evidence/sidebar-fixed-order-20261214/check-ui.mjs.txt)、[夹具](evidence/sidebar-fixed-order-20261214/preview.tsx.txt)；截图：[浅色执行](evidence/sidebar-fixed-order-20261214/daylight-1440-working.png)、[浅色等待](evidence/sidebar-fixed-order-20261214/daylight-1440-waiting.png)、[深色](evidence/sidebar-fixed-order-20261214/midnight-1440-working.png)、[窄窗](evidence/sidebar-fixed-order-20261214/daylight-430-waiting.png)。

首轮脚本的夹具控制区未固定到视口，导致无法点击状态按钮；[原报告](evidence/sidebar-fixed-order-20261214/ui-controls-failure.json)保留。第二轮误以为只设置 `bot.unread` 就会产生未读提示，实际有任务列表时读取的是 `task.unread`；[原失败](evidence/sidebar-fixed-order-20261214/ui-unread-fixture-failure.json)保留。两项均修正夹具后完整复验，不以失败尝试充当产品验证通过。

## 交接

[首次源码回执](evidence/sidebar-fixed-order-20261214/handoff-code/receipt.json)保留原排队用例类型失败；[修正后的标准源码回执](evidence/sidebar-fixed-order-20261214/handoff-code-final/receipt.json)记录八文件哈希及实际检查。本项 Lint、整仓类型、前端构建和 CI 契约通过，但标准交接在全局源码守卫失败：`Select.guard.test.ts` 发现并行修改的 `NativeCliAppCard.tsx:88` 使用原生 `<select>`。该批次 100 项通过、3 项 todo、1 项失败。本项未修改该页面或守卫，未放宽检查；该回执未通过，不能称为交接就绪。

标准交接未触达的后续必跑检查独立接续，见[原始结果](evidence/sidebar-fixed-order-20261214/remaining-checks/results.json)、[复核说明](evidence/sidebar-fixed-order-20261214/remaining-checks/rechecks.json)及[执行脚本](evidence/sidebar-fixed-order-20261214/remaining-checks.mjs.txt)，不拼接成通过回执。关联回归 79 文件、1,569 项通过；协作预算按过滤条件选出的 4 项通过，其余 69 项未计入通过；反馈契约 41 项通过。

补充脚本最初直接由 Node 启动，文件保护准备要求 pnpm 入口，随后独立执行 `pnpm build:file-guard` [通过](evidence/sidebar-fixed-order-20261214/file-guard-recheck.log)。发行工具首轮 69 项通过、1 项因缺少 `npm_execpath` 失败，`pnpm exec` 仍未提供脚本环境；改用项目既有 `pnpm run test:release-flow` [复核 34 项全部通过](evidence/sidebar-fixed-order-20261214/remaining-checks/release-flow-pnpm-script.log)，覆盖原失败用例。各批次独立保留，不相加为去重总数，不将环境启动失败归为产品缺陷。

[首次文档范围回执](evidence/sidebar-fixed-order-20261214/handoff-docs/receipt.json)同样被该原生下拉框守卫阻断；期间共享需求总表另有并行更新，[原始哈希复核](evidence/sidebar-fixed-order-20261214/pre-final-hashes.json)记录仅总表漂移，八个源码文件保持一致。[最终文档范围回执](evidence/sidebar-fixed-order-20261214/handoff-docs-final/receipt.json)重新记录交互约定、需求入口、任务、专项说明和固定证据。以实际状态和匹配哈希判断，失败回执不作为就绪交付；完整 Windows、安装及发行未执行。

本次仅本地开发；准确候选完整 Windows、真实安装及发行另验，未发版。
