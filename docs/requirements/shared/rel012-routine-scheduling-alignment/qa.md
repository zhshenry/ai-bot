# REL012 · 实际验收

[需求与任务](proposal.md) · [调度与工具协议](spec.md) · [验证清单与源码哈希](evidence/20261201/verification.json)

## 结论与边界

2026-12-01，本地实现与专项隔离验收完成；没有提交、推送、安装或发布。14 个测试文件按每文件最新一次结果合并：560 项中 558 通过，2 项改动前就失败的界面断言保留。不是全仓回归全绿声明。

服务验证分别使用本任务创建的临时服务 `127.0.0.1:21704` 和 `127.0.0.1:21738`。普通执行使用真实 Pi SDK 与本地脚本模型，不使用假 CLI 代替 Pi。未操作用户真实应用、聊天、邮箱或外部账号。两个临时数据目录均已清理；最终 UI 启动器 stdin 已关闭，核实专用父子进程与 Temp 目录后结束并清理，记录见 [teardown](evidence/20261201/final-fixture-teardown.json)。

## 源码与自动化检查

| 检查 | 实际结果与证据 |
| --- | --- |
| 类型 | `node node_modules/typescript/bin/tsc -b --pretty false` 退出 0，[日志](evidence/20261201/types-final.txt) |
| 严格 lint | 本次涉及的产品与测试文件使用 `oxlint --deny-warnings`，退出 0，[日志](evidence/20261201/lint-complete.txt) |
| 翻译 | `node scripts/generate-locale.mjs --check` 退出 0，[日志](evidence/20261201/locales-final.txt)；五分钟限制英文／中文均测试 |
| 构建 | Vite 构建到 `.aibot-scratch/build/ui/routine-alignment-20261201`，退出 0；既有第三方纯注释及包体积警告保留，[日志](evidence/20261201/build-final.txt) |
| 定向测试 | [合并清单](evidence/20261201/test-summary.json)：窗口、用户时区、五分钟间隔、持久化、恢复、静默、撤销、工具参数与全局入口 |

空白检查发现 `server/index.ts:2541` 原有行尾空格，与本任务开始前快照完全相同，未改动该无关长行；其他文件的检查通过，server/index 的本次新增差异没有空白错误。[基线核对](evidence/20261201/existing-whitespace.json)。

原始报告分别为 [首次定向组](evidence/20261201/tests-final.json)、[工具／撤销／翻译最终组](evidence/20261201/last-tests.json)、[协议组](evidence/20261201/protocol-tests-final.json)、[调度器最终组](evidence/20261201/scheduler-final.json) 和 [全局自动化最终组](evidence/20261201/automations-final.json)。有重复文件时以最后一次结果覆盖，不把重复执行相加。

保留的两个失败均在 `RoutineCalendarPage.simple.test.ts`：

- `shows a routine with no thread of its own reporting into the bot's main thread`：旧断言在“更多选项”未展开时直接读取隐藏的结果选择框。
- `leaves the Advanced editor as it was`：旧断言期待已失效的 Advanced 布局和旧控件。

[改动前界面基线](evidence/20261201/ui-baseline.json) 为 32 项、29 通过、3 失败，包含上述两项；第三项旧启动配置断言已按本次退役契约更新。全局自动化原有 [31 项基线](evidence/20261201/automations-baseline.json) 全通过；追加后 32 项全通过，覆盖定时任务不显示立即运行、失败处理改为编辑，Webhook 测试按钮保留。

## 隔离服务与真实工具链

[HTTP／调度结果](evidence/20261201/server-verification.json)：

- 新重复任务默认提前／延后各 15 分钟；一次性默认准时；保存 Asia/Shanghai。
- 旧任务只改名称后，360 分钟超时、排队、连续与启动配置仍在。
- 小于五分钟的 Cron、负数窗口、无效时区均返回 HTTP 400。
- 实际到点执行的 silent 任务完成，输出留在运行记录，主聊天没有 SILENT_DONE；普通任务的 REPORT_DONE 正常进入主聊天。
- 静默成功／失败均不发对应通知由自动化报告单元测试验证；本次服务夹具未单独捕获操作系统推送或 SSE 通知传输。

[Pi 工具证据](evidence/20261201/pi-tool-verification.json) 保留真实 SDK 的 thread、instance、tool-call 绑定及事件：创建含 0／7 分钟窗口的静默任务成功；查询、切换到准时／聊天、恢复弹性／静默、暂停、最终查询五步全部成功。首次脚本查询漏了工具要求的 `action=list`，补齐验证脚本后通过，未为该脚本错误修改产品。

## 桌面与窄窗

[浏览器记录](evidence/20261201/browser-verification.json) 与 [最终全局记录](evidence/20261201/global-automation.json)：

- 桌面实际视口 1910 × 1075；保存提前 0、延后 7、silent 后刷新，三项仍保持。
- 负数窗口显示错误并禁用保存；每分钟 Cron 显示中文“两次计划运行至少间隔 5 分钟。”并禁用保存，[最终校验](evidence/20261201/cron-validation-final.json)。
- 每月／每年独立选项不再出现，仍可通过自定义 Cron 表达；没有执行 Bot 选择器、预挂附件及额外执行控制。
- 从“你 → 自动化 → 每日汇总”打开全局详情，仅有恢复、编辑、删除，没有立即运行。重复失败的操作入口打开编辑而不调用运行 API；Webhook 的测试流程保持原样。
- 实际窄窗 430 × 800，无横向溢出；取消／保存底部约 761px，均在视口内。编辑器 Escape 关闭草稿并保留 Bot 资料；全局编辑取消后回到原详情。最终控制台无 error。

浏览器 viewport 请求尺寸与当前显示缩放不同，记录以 DOM 的 `innerWidth`／`innerHeight` 为准，未把请求值当成实际尺寸。

![最终窄窗编辑](evidence/20261201/global-edit-narrow.jpg)

[窄窗测量](evidence/20261201/global-edit-narrow.json) · [全局详情截图](evidence/20261201/global-automation.jpg) · [Bot 任务编辑截图](evidence/20261201/desktop.jpg)

## Grok 对照补充

2026-12-01 核对官方 [Skills and routines](https://docs.grok.com/grok-bot/skills-routines-and-automations) 与 [Troubleshooting](https://docs.grok.com/grok-bot/troubleshooting)：公开说明包含运行频率限制、无人值守审批约 30 分钟后过期，也列出了界面 Test 操作。因此“Bot 工具没有立即运行能力”不能推导成“Grok 界面没有测试按钮”。本次按用户已明确确认的精简方案移除定时任务入口，不宣称界面完全一致；也没有证据确认 Grok 的去重账本和整轮超时守卫与我们相同。

原生应用事件和自动邮箱巡查保持退役。通用 Webhook 多事件名与密钥校验维持原机制，未新增跨应用组合监听或供应商签名校验；Slack／Teams 投递、真实账号、安装包与全天运行均未验收。
