# WeLink 登录维护与员工助手任务核验

2026-12-07 发行复核：本轮改动已随 [v0.2.3-rc.3](../rel002-release-and-issue-workflow/release-v0.2.3-rc.3-20261206.md#最终发行结果) 在 main 发布。准确候选完整 Windows 门禁、草稿与公开原件下载、真实 NSIS，以及 RC2／v0.2.2 内置 updater 自动重启与原便利贴 ID 保留通过。 WeLink 登录维护已发行；真实账号扫码／内网未覆盖，WeClaw CLI 调研不等于产品任务入口或聊天管理已接入。

2026-12-06。本地实现及隔离验证完成，未发版；不代表真实内网账号或安装版验收通过。

## 实现范围

WeLink 在主服务启动及每分钟检查原绑定 UID 与 CLI 凭据状态。临近失效或可续期时用一次轻量只读查询触发组件刷新，并复核原账号；并发共用一次恢复，失败退避。明确失效、客户端未启动、账号不一致和暂不可用分别显示。后台不打开二维码，不使用员工助手代办登录，也不迁移 CMO／AI Hub 的办公采集后台。

失效保留 MCP 配置、工具选项和 Bot 权限；原位扫码仅恢复原账号。手动断开停止维护。主 Bot 的 MCP 调用在恢复后只重试当前失败读取一次；普通业务失败、写入及未知回执不重放。原生 CLI 独立挂载代理继续核对账号并拒绝直接写入，本次未扩展该路径的读取重试。

详情只增加短状态与必要按钮，沿用精简目录、返回、断开和权限控件。`configured` 与 `connected` 分别代表保存绑定与 CLI 登录可用；CLI 的本地状态并不保证所有远端办公服务实时可达。

## 实际验证

| 检查 | 结果与证据 |
| --- | --- |
| 最终定向回归 | 7 个文件、90 项通过。状态解析、单飞续期、退避、再次过期、取消、账号变更、权限路由、真实 MCP 子进程、应用目录与文件行数契约；[报告](evidence/welink-recovery-20261206/final-tests.json) |
| 真实 Pi SDK | 失败邮件读取实际执行两次，中间仅一次续期；Full 仍弹逐次写入确认，未知回执只写一次，后续恢复不重发；[运行事件](evidence/welink-recovery-20261206/room-plan.json.evidence.jsonl)、[工具结果](evidence/welink-recovery-20261206/pi-prompts.jsonl.tools.jsonl) |
| 隔离界面与后台 | 9 组流程检查及 8 个中英文／深浅主题／1280px、430px 组合通过；实际扫码取消、错误账号及原账号恢复、客户端关闭、权限保留均通过。关闭 Apps 后等待 25.61 秒到达服务既有的下一分钟周期，出现只读续期；未启动后台扫码。无页面异常或意外 HTTP 失败；[报告](evidence/welink-recovery-20261206/ui-results.json)、[失效提示](evidence/welink-recovery-20261206/expired-zh.png)、[窄窗深色](evidence/welink-recovery-20261206/expired-en-dark-narrow.png) |
| 生产打包 | 服务及 `native-office-mcp.js` 构建通过；3 组打包检查通过：只读／直连写入拒绝、实际续期与绑定保留、失效后重新扫码。临时数据与进程清理；[报告](evidence/welink-recovery-20261206/bundle-smoke.json) |
| 静态门禁 | UI、服务端 TypeScript，定向 Lint、语言检查与 UI 构建通过；[执行摘要](evidence/welink-recovery-20261206/summary.json) |
| CI 选择与打包合约 | 服务变更进入 host-tests、打包和 UI 等原门禁；新增 E2E 由 `server/**/*.test.ts` 与 portable E2E 规则自动选入。既有办公代理打包入口保留；[选择记录](evidence/welink-recovery-20261206/ci-scope.json) |

真实巡检发现并修复两处边界：UI 的一分钟缓存不能推迟后台周期；新凭据成功后必须清掉旧过期退避，避免再次过期无法立即恢复。两者纳入本次回归。

## 扩展回归中的独立问题

扩展集首次 9 文件 226 项：224 通过、2 失败，保留[原报告](evidence/welink-recovery-20261206/targeted-tests.json)。配置命令服务器的八秒启动用例单独重跑通过，未扩大超时；[复核](evidence/welink-recovery-20261206/mcp-failure-recheck.json)。

另一项为 `Chat MCP approvals by server` 中 `computer_write` 审批对象字段断言。用本轮开始前的 `chat-mcp-tools.ts` 快照替换同一模块、保持同一测试与环境，仍出现相同失败；[基线结果](evidence/welink-recovery-20261206/mcp-before-baseline.json)、[原模块快照](evidence/welink-recovery-20261206/before-chat-mcp-tools.ts)、[配置](evidence/welink-recovery-20261206/baseline.vitest.config.ts)。该快照含开工前未提交工作，不冒充干净提交；HEAD 与文件摘要见执行摘要。本次不改相邻电脑审批行为或放宽断言，未将该扩展集报为全绿。

## 员工助手结论与后续条件

后续补充调研已用真实 CLI 和自有 HTTP 服务核验任务下发及 Agent／trace 受理回执，并区分 todo／watch 办公任务；见 [补充记录](weclaw-cli-tasks-20261206.md)。以下保留上一轮只调用帮助时的范围，不能据此说 CLI 本身无法派任务。

本机 CMO vendor 的 `weclaw-cli.exe` 摘要、3008 端口及进程盘点见[只读记录](evidence/welink-recovery-20261206/weclaw-inventory.json)。当前没有员工助手服务监听或进程。只调用帮助，不读取真实办公内容，也未创建任务／聊天。

| 能力 | 已确认与未确认 |
| --- | --- |
| 模型查询 | 帮助提供 `agent models`；[帮助](evidence/welink-recovery-20261206/weclaw-agent-models.txt) |
| 任务入口 | `agent task <text> --model …`，帮助说明交给默认 Agent 经 OpenCode 执行；[帮助](evidence/welink-recovery-20261206/weclaw-agent-task.txt) |
| 回答流 | `compose <query>`；[帮助](evidence/welink-recovery-20261206/weclaw-compose.txt) |
| 任务 ID、结果查询、取消 | 当前帮助没有公开对应命令／参数；缺少运行服务及稳定协议证据，pending。不能由这点断定厂商不存在接口 |
| 界面中的聊天管理 | 新建、列表、历史、绑定续聊及停止均未验证，pending；二进制中的路径、session 字样不作为证明 |

因此本版员工助手继续保留会议纪要、逐字稿和 WeNote 的现有只读工具，没有开放不可追踪的任务入口。后续拿到可用服务与任务 ID／结果／取消协议后，再补委派并验证界面聊天是否可见；不会默认加定时任务。

CMO 当前代码的职责是办公材料读取和缓存同步；AI Hub 已核对的恢复机制是 CLI 刷新、可选员工助手代办及后台取数。本次只借鉴恢复顺序，使用同一个 WeLink CLI，不复制二者的采集系统。AI Hub 对照源码固定于 `468169e80527920847fd3a794d753ce934515a28`，见 [auth-keeper.js](https://github.com/TianLin0509/ai-hub-huawei/blob/468169e80527920847fd3a794d753ce934515a28/core/company-assistant/auth-keeper.js)。

## 重跑与边界

定向命令：

```powershell
pnpm exec vitest run server/native-office/welink-auth.test.ts server/native-office/connections.test.ts server/native-office/welink-recovery.e2e.test.ts src/components/PluginsPanel.test.ts src/components/PluginsPanel.i18n.test.ts src/components/PluginsPanel.native.test.ts scripts/testing/file-size-ratchet.test.ts
```

隔离 UI 和打包脚本保留在同名 evidence 目录，重跑时复制到 `.aibot-scratch/verify-tools/welink-recovery-20261206/`，使用脚本指定的独立 UI 构建；基线配置所用快照复制到其 `before/server__drivers__chat-mcp-tools.ts`。脚本显式建立自有 loopback 服务、隔离 HOME／数据，并核对服务 PID，不对正在使用的应用变更。

真实账号断网／休眠、真实扫码、内网服务、员工助手任务生命周期、完整 Windows 候选门禁及安装升级仍待单独验收。本次不执行近四万全量用例，不推送、不打标签、不发布安装包。
