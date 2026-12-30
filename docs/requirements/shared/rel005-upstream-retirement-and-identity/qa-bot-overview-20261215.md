# Bot 概览合并与统一弹窗 · 本地验收

## 电脑面板原位切换

| 原行为 | 新预期 | 保留场景 | 本地验证 · 2026-12-29 |
| --- | --- | --- | --- |
| 每次切换 Bot 重建电脑面板并滑入 | 复用外框，按 Bot 更新标题和内容 | 独立标签页、焦点、调宽与手动重开 | `src/App.inbox-panel.test.ts` 修复前节点断言失败，修复后相关 17 个文件 177 项通过 |

隔离 Chrome 在 3 个 Bot 间切换 4 次，新增滑入动画从 4 次降到 0 次。修复后 240 帧内左缘 1040 px、面板宽 400 px、聊天宽 760 px 均保持不变。手动关闭再打开播放 1 次。原始记录位于 `.aibot-scratch/verify-evidence/computer-switch-1229/{baseline,fixed}/measure.json`。未执行候选安装和发布。

## 切换 Bot 时保持右侧栏展开

2026-12-20 · 隔离 Chrome 在三个测试 Bot 间连续切换四次。修复前重复展开四次，修复后 223 帧内保持同一侧栏节点，左缘 1120 px、宽 320 px、聊天区宽 840 px，未出现离场副本。手动关闭后再打开，展开动画播放一次。

`src/App.inbox-panel.test.ts` 覆盖改名中切换 Bot。新用例修复前因外框节点更换失败，修复后外框保留、旧输入框消失并显示新 Bot 名称。侧栏相关 8 个文件共 78 项测试通过。

## 侧栏首行标题

2026-12-20 · 隔离 Chrome 加载 BotSettingsDialog，使用模拟 Bot 对照旧样式和开发源码。

| 旧表现 | 调整 | 保留行为 | 实测 |
| --- | --- | --- | --- |
| 渐变覆盖「机器人设置」行顶部 12px | 标签下原有 10px 间距分成 4px 内边距与 6px 渐变留白 | 头像和标签吸顶，页签切换与首行位置保持不变 | 浅色并排和深色覆盖布局均检查四个页签，首行未被渐变覆盖。长列表能滚至末项。 |

PanelShell.dom.test.ts、BotSettingsDialog.library.test.ts 和 SettingsPage.approval.dom.test.ts 通过。沿用原有测试入口，未改协议、服务夹具或打包依赖。候选 Windows、安装和发布另验。

2026-12-15 发行补记：Bot 任务概览、统一编辑弹窗、固定名录搜索、侧栏保存顺序和应用详情分区已发布；完整候选 Windows、安装和双来源升级通过。原隔离界面及失败证据保留。 [v0.2.4-rc.4 发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。下文带日期的开发状态和原始边界保留。

2026-12-15 真实 renderer 补验：整合时将组织技能烟测从旧 Activity 页签移到概览资源区，仍验证实际技能安装和启用。 两文件四项、全库类型及范围 Lint 通过；新准确候选的完整 Windows 和安装发行另验。原失败与实测见 [发行证据](../rel002-release-and-issue-workflow/evidence/release-v0.2.4-rc.4-renderer-repair-20261215/manifest.json)。

本地实现及定向验收完成；未更新安装版、部署或发布。本地范围开发交接及当前文件指纹以[当前 schema 3 交接回执](evidence/bot-overview-20261215/developer-handoffs/handoff-6/receipt.json)为准，本文不替代该门禁或完整 Windows。

用户明确选择第二轮「任务在前」，附件文件名对应 `exec-ba555613-2b26-47c8-b54c-417797ec45b9.png`。源图、约束和原件摘要见[选稿记录](design/bot-overview-merge-20261214/revision-2/README.md)。

## 行为与兼容

| 旧行为 | 本次行为 | 保留与验证 |
| --- | --- | --- |
| 详情与动态分开，模型与任务摘要在动态 | 三页签概览／资料库／电脑，任务在概览首组 | 深链、执行目标、资料库、电脑和文件入口保留；registry／panel-link／面板导航回归 |
| 例行任务仅显示数量，另进详细列表 | 名称＋真实时间＋原 Bot 色开关，多行共用一框 | 开关仅启停；文字打开原编辑器；一次性结束状态、读取失败与受阻提示保留；运行记录从编辑器进入原日志及 Bot／任务过滤 |
| 权限、回复在主面板直接选择，低频设置内联展开 | 主行显示当前值与箭头，编辑进入角色弹窗的共同外壳 | 原权限模式、管理／远程限制、本机自动审批确认、命令允许列表、模型当前对话和默认值适用范围保留，打开不写入 |
| 管理页替换侧栏内容并返回 | 管理与执行页在弹窗中，背景概览保留 | Escape 先关闭子选择器；关闭回到入口，原滚动不重置；角色草稿／原保存、通知系统权限及任务保存／取消保留 |
| 大小屏的框／图标外观不一致 | 相同外置标题、细边圆角框、线性图标与行焦点 | 320px 原桌面侧栏、头像、职务编辑及配色保留，窄屏按原可用宽度，纵向滚动 |

## 实际检查

- 前端 `pnpm exec tsc -b --pretty false` 通过；范围 `pnpm exec oxlint ...` 通过。
- `node scripts/generate-locale.mjs --check` 通过，2 种语言、12553 条英文源文案，中文完整；仅新增三条分组文案及其源摘要。
- Bot 面板与角色／外壳定向回归：141 项通过，见[最新原始结果](evidence/bot-overview-20261215/unit-results-focus.json)。旧四页签／同栏子页预期和夹具已按新行为同步，保留权限和数据断言；补充任务及空态新增成功后的焦点返回。
- 独立 Chrome＋已有 Playwright、真实 StoreProvider、假引擎和一次性数据目录：14 组检查通过，控制台／页面错误为空；两主题、四窗口、真实保存及任务关闭焦点见[最新浏览器原始结果](evidence/bot-overview-20261215/ui-results-focus.json)。未向实际账号、运行 Bot 或用户数据发出写入。
- 原头像资产复用，未引入依赖或新供应商。新增通用预览位于 `dev/previews/bot-overview.tsx`，临时 HTML／工具按项目规范放在 scratch。
- [设计对照验收](evidence/bot-overview-20261215/design-qa.md)已打开源图及真实截图比较五项视觉面和主要弹窗，`final result: passed`。

既有 UI／单元失败报告和修正前截图保留在 `.aibot-scratch/verify-evidence/bot-overview-20261215/`。本轮实际修正的模型 Escape 问题已有 DOM 回归；站点图标 404 与尺寸过早取样属于隔离页面／检查脚本，原件与最终结果分别保留。

首次完整交接的类型、范围 Lint、文案、构建、CI 契约、源码守卫与文件保护七项通过。关联批次运行期间，另一会话实际修改总表、proposal 和 tasks 三份共享文档，原始与 Git 过滤摘要均发生变化；当时其余 37 个声明文件（含本轮源码、测试、设计与验收证据）保持。已停止仅属于本轮的失效关联批次，不计作通过，保留[首次回执](evidence/bot-overview-20261215/developer-handoffs/handoff/receipt.json)与[漂移及中断记录](evidence/bot-overview-20261215/developer-handoffs/handoff/interrupted-scope-drift.json)。

第二轮交接期间，补充真实键盘检查发现任务表单自动聚焦使关闭后的焦点未回到入口，已停止未完成检查并保留[第二轮回执](evidence/bot-overview-20261215/developer-handoffs/handoff-2/receipt.json)及[中断说明](evidence/bot-overview-20261215/developer-handoffs/handoff-2/interrupted-for-focus-fix.json)。入口层已修复，并补充回归与真实浏览器断言；141 项及 14 组复验通过。当前回执重新绑定修正后的源码、文档和证据，不覆盖前两轮原件。

最后消费者审阅确认，旧内联回复选择器 `ChoiceMenu` 和任务摘要入口 `LabelAction` 因本轮替换而孤立，已仅删除这两个函数及专用导入；仍由群聊使用的 `PageHeader` 和对话使用的行样式保留。类型、Lint 与[共享行／群聊消费者复验](evidence/bot-overview-20261215/orphan-cleanup.json)通过。清理前停止了第三轮未完成检查，保留[第三轮回执](evidence/bot-overview-20261215/developer-handoffs/handoff-3/receipt.json)及[中断说明](evidence/bot-overview-20261215/developer-handoffs/handoff-3/interrupted-for-orphan-cleanup.json)，不把未完成批次计作通过。

## 边界

第五轮本地交接的前八项通过，包含 32 个新增／修改或关键测试文件；最后通信套件在启动夹具时因端口 `22112` 被其他进程监听而 `EADDRINUSE`，未进入该套件的业务断言，见[原始回执](evidence/bot-overview-20261215/developer-handoffs/handoff-5/receipt.json)。最小配套修复仅将 `server/comms.test.ts` 的未探测 worker 随机端口改用既有 `freePortBlock([0, 1])`，不停止未知监听者、不修改服务实现或原断言；[30 项原套件复验](evidence/bot-overview-20261215/comms-dynamic-port.json)及范围 Lint 通过。当前交接纳入该夹具文件与原件。

按既有 [REL002 分工](../rel002-release-and-issue-workflow/handoff-windows-matrix-20261209.md)及开发规范，显式选择完整 Windows 八片，采用 schema 3：本地实际运行新增／修改测试、关键契约、源码守卫、Node 和追加检查；只把未修改的自动发现消费者后移至冻结候选的完整 Windows。默认模式曾选出 1121 个关联文件，第四轮未完成批次已停止，不计作通过，保留[回执](evidence/bot-overview-20261215/developer-handoffs/handoff-4/receipt.json)及[分工记录](evidence/bot-overview-20261215/developer-handoffs/handoff-4/interrupted-for-schema3.json)。没有修改交接工具、测试断言或既有 Windows 门禁。

开发交接的实际必测发现、文件 Git／原始摘要、命令与遗留以顶部回执为准。本轮未启动或通过完整 Windows 矩阵；发布消费端仍必须认证准确候选的完整八片，不能用该计划或本地回执替代。完整候选 Windows、打包安装及已安装程序验收仍需在获准候选上进行，不以本轮源码、单个浏览器或本地截图替代。用户本轮未要求发行。
