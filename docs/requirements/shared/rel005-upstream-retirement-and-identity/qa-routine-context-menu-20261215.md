# 概览例行任务右键菜单

用户要求将截图中的任务右键操作改为第二张参考图：三行圆角浮层，暂停、编辑，以及分隔线下的红色删除。本项保持任务卡片、名称、省略规则、计划时间、Bot 配色、开关和左键编辑不变；只在概览任务行增加右键及键盘菜单。

## 行为与兼容

| 场景 | 原行为 | 本次行为与验证 |
| --- | --- | --- |
| 右键任务行 | 无任务菜单 | 宽 200px 的原菜单浮层；暂停／继续、编辑、分隔后的红色删除 |
| 暂停／继续 | 原开关启停 | 复用 `updateRoutine`，只修改当前任务 enabled，原开关保留 |
| 编辑 | 左键文字打开原编辑器 | 保留左键；菜单进入同一编辑器，退出返回原任务行 |
| 删除 | 原编辑器内确认删除 | 菜单沿用同一确认文案及 `deleteRoutine`；取消不写入，确认后焦点到新增入口 |
| 已完成一次性任务、配置不可写 | 完成任务无开关；不可写时开关禁用 | 完成任务禁用暂停／继续；不可写时禁用暂停／继续及删除，仍可查看编辑器 |
| 键盘与窗口边缘 | 原编辑焦点 | ContextMenu／Shift+F10 打开，方向键／Home／End 移动，Escape／Tab 关闭返回；外部点击关闭，窗口滚动或缩放关闭；位置使用实际布局尺寸保持 8px 边距 |

本项仅修改 `OverviewRoutines.tsx` 与原 DOM 测试，复用 `MENU_SHEET`、`MENU_ITEM`、`MENU_ITEM_SEPARATOR`、`useHeldMenuMotion`、`Layer`、`usePopoverDismiss` 及既有键盘索引函数。不改后台、协议、权限、任务计划、语言键、依赖或全局菜单外观。继承当前 dev 的其他作者改动，不代为认证其功能。

## 实际检查

首轮原实现九项中四项通过、五项失败；其中一项是 happy-dom 未提供 `confirm`，其余是缺少目标菜单。增加菜单后扩展集合三文件 31 项通过、一项仍因该夹具缺少 `confirm` 失败。将确认函数作为可取消／可确认的隔离全局夹具后，32 项通过；随后补充确认删除后的焦点返回，最终三文件 32 项全部通过。批次不累加，原件分别为 [before](evidence/routine-context-menu-20261215/before.json)、[after](evidence/routine-context-menu-20261215/after.json)、[确认夹具修复后](evidence/routine-context-menu-20261215/after-confirm.json)及[当前定向结果](evidence/routine-context-menu-20261215/after-focus.json)。

原五项 DOM 场景保留，新增四项菜单行为，覆盖右键不修改、暂停／继续仅当前任务、同一编辑器、删除确认取消与执行、焦点、键盘和完成状态；原不可写场景同步核对菜单禁用。另运行既有例行任务列表及日历弹窗消费者，不更改其断言。源码类型、范围 Lint、CI 契约、源码守卫及自动关联集合的实际状态见[标准源码回执](evidence/routine-context-menu-20261215/handoff-source/receipt.json)，未通过或未运行的门禁不计为就绪。当前源码、文档及日志摘要由[最终状态](evidence/routine-context-menu-20261215/final-status.json)记录。

## 实际界面与参考对照

流程：概览任务行右键 → 暂停／继续并观察原开关 → 菜单编辑进入原弹窗并取消 → 键盘打开、移动及退出 → 外部点击关闭 → 真实右键在右下角检查边界 → 删除取消／确认并核对原 Action 和焦点。

Browser 插件未提供，沿用用户已允许的独立 Chrome 和现有 Playwright，使用全新上下文及 Asia/Shanghai 时区。`launchVerificationServer` 与 `mountPreview` 建立一次性服务，实际组件读取隔离配置；任务和写入动作仅在本页面夹具中变化，不代表真实任务调度或账号操作。可运行入口及范围见[预览说明](prototype/routine-context-menu-20261215/README.md)。

| 实际环境 | 视口 | 结果 |
| --- | --- | --- |
| 中文 Daylight | 1440×900，2 倍像素 | 通过完整流程 |
| 英文 Midnight | 1440×900，2 倍像素 | 通过完整流程 |
| 中文 Daylight | 390×844 | 通过完整流程 |
| 英文 Midnight | 390×844 | 通过完整流程 |
| 中文 Daylight，不可写 | 390×844 | 写操作禁用，编辑仍可用；退出无写入 |
| 中文 Daylight，已完成 | 390×844 | 暂停项禁用；退出无写入 |

六组实际检查通过，页面身份、非空内容、无框架错误遮罩、无横向溢出、菜单稳定后 200px 宽、图标／红色删除／分隔线、操作及焦点均核对；控制台警告／错误与 pageerror 为零。首轮合成 `dispatchEvent` 未生成带鼠标坐标的事件，菜单位置断言失败；改为将夹具任务移至窗口右下角并执行真实鼠标右键，维持原边界断言，未改产品定位或放宽检查。保留[首轮原件](evidence/routine-context-menu-20261215/first-ui.json)、[第二轮六组通过](evidence/routine-context-menu-20261215/second-ui.json)及[当前六组结果](evidence/routine-context-menu-20261215/third-ui.json)。

预览夹具另做独立类型检查，避免 docs 下的 TSX 未被应用默认检查覆盖。补齐 `Routine` 必需字段后，首次类型检查发现直接展开输入 patch 会带入可空字段；夹具回调改为只处理本页面菜单实际发送的 enabled，类型复验及上述第三轮六组均通过。[首轮类型日志](evidence/routine-context-menu-20261215/prototype-typecheck.log)和[类型复验日志](evidence/routine-context-menu-20261215/prototype-typecheck-v2.log)保留。产品源码未因此修改。

已查看[中文参考对照](evidence/routine-context-menu-20261215/third-zh-daylight-1440.png)与[英文深色窄窗](evidence/routine-context-menu-20261215/third-en-midnight-390.png)。参考第二图在 2 倍像素下约 400px 宽，本次实际为 200 CSS px、同样约 400px；沿用共享字号、12px 圆角、不透明菜单表面及阴影，左侧对应图标，删除项为红色并有分隔线。弹出位置跟随实际右键点，并受窗口边缘约束；任务本体布局保留，无待修的遮挡或越界。

## 标准交接结果

默认 schema 2 源码交接的前五项通过：全库类型、范围 Lint、CI 契约、源码守卫及文件保护准备。184 个自动消费者合并为 209 文件／2,769 项：208 文件、2,768 项通过，唯一失败为 `DesktopAppCard.dom.test.ts` 的连接状态文案断言，后续三项必需检查未执行。[源码原回执](evidence/routine-context-menu-20261215/handoff-source/receipt.json)保留 failed。该用例在本任务开始前已失败，当前测试、`DesktopPeerCard.tsx` 及中英文目录与先前失败快照逐字一致，见[独立阻塞核对](evidence/routine-context-menu-20261215/independent-blocker.json)；不扩展本次修改去调整桌面逻辑或断言。

首轮文档 32 文件／四项检查全部通过，但末尾核对发现共用需求总表被并行更新；原 passed 回执不能认证当前总表，见[漂移原件](evidence/routine-context-menu-20261215/docs-v1-drift.json)。补充此次源码实际结果后，仅为最新文档及证据生成新回执；不重跑上述长批次。实际使用的文档回执及全部文件／日志摘要由[最终状态](evidence/routine-context-menu-20261215/final-status.json)记录。

菜单实现及定向／界面验证完成，标准源码交接受独立桌面用例阻塞，未宣称开发就绪。准确候选完整 Windows、真实安装及发行未请求、未执行。本项未发布。
