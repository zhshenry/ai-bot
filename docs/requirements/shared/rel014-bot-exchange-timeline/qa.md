# REL014 本地验收

2026-12-20 · [v0.2.4-rc.10](../rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) 发起方聊天更新跨 Bot 审批状态，合并重复的超时提醒。

## 跨 Bot 审批动态行

| 旧表现 | 新预期 | 必须保留 | 实测 |
| --- | --- | --- | --- |
| 超时后仍显示等待，另有一条重试提示 | 同一行显示超时 | 原线程重试问题、独立审批、普通提问 | `ask-cards.test.ts`、`activity-runs.test.ts`、`independent-threads-api.test.ts` 对应场景通过 |
| 红灰胶囊显示工具原文 | 头像、动作、状态放在同一行 | 点击进入执行方聊天，原授权规则不变 | `ThreadChip.test.ts` 与下方界面检查通过 |

沿用现有 Vitest 测试入口、隔离模型与打包流程。仅增加可选的聊天记录字段和前端展示，不增加外部依赖、安装资源或发布步骤。

2026-12-20 在隔离服务复现同一工具先后两次超时，后一次重试获批。核对原请求卡片和未执行的操作后，重试提醒正确关联前一次超时。工作线程保留重试问题，发起方保留每次审批记录。定向测试覆盖私有任务隐藏工具与卡片引用、普通提问、拒绝、关闭和分页缺少原记录的情况。

隔离 Chrome 挂载实际 ChatView 和模拟数据。[20 个状态检查](evidence/peer-approval-20261220/result.json)覆盖中文宽屏、窄屏、深色及英文。检查同一行更新、点击进入执行 Bot 和提醒去重。另测中文旧记录截断，只有相邻、同一 Bot 和工作线程且符合原超时模板时才合并，不改写存储。未连接真实 WorkBuddy，未安装或发布。

[待批准](evidence/peer-approval-20261220/pending736.png) · [旧记录超时](evidence/peer-approval-20261220/legacy736.png) · [窄屏](evidence/peer-approval-20261220/timeout320.png) · [深色](evidence/peer-approval-20261220/timeout736dark.png)

2026-12-17 · [v0.2.4-rc.7](../rel002-release-and-issue-workflow/release-v0.2.4-rc.7-20261217.md#rc-发行结果) Bot 协作双方可在主聊天查看往来，提问与审批复用同一事项。

## 委派任务与持续聊天

在独立数据目录与回环验证服务器中，母鸡 BOT 把提醒工作交给额度哨兵。使用脚本化模型与真实应用页面，未访问真实账号、发送邮件或创建生产提醒。

| 改动前 | 本轮行为 | 保留的边界与验证 |
| --- | --- | --- |
| 接收方要到工作线程查看协作 | 双方主聊天显示真实收发，点开可看原话 | 不带入工具正文，不越权，见 `server/bot-exchange.test.ts` 及同名端到端测试 |
| 委派中的问题只在子任务里处理，部分审核只能跳回聊天 | 执行方主聊天与收件箱可以处理原事项 | 相同请求在提交期间去重，撤回和过期不恢复按钮，见 `InboxEverywhere.dom.test.ts`、`always-allow-save.test.ts`、`peer-work.test.ts` |
| 侧栏自动列出委派子任务 | Bot 行提示待办，委派方的等待提示进入执行方主聊天 | 保留置顶、例行任务和按原任务停止，见 `sidebar-thread-labels.test.ts`、`ThreadChip.test.ts`、`server/handoff-stop.e2e.test.ts` |

- 先打开执行方聊天再发起委派，观察卡片实时出现。切回[委派方](evidence/work-main-chat/live-delegator.png)，点等待提示后进入执行方主聊天并提交，[本轮实窗记录](evidence/work-main-chat/live3.log)确认提交一次、原执行方收到答案。停止与往来专项 3 个文件 35 项通过，和下方用例有重叠。
- 改动前专项复现三项失败，涉及接收方往来接口、委派子行及收件箱计数。改动后 25 个测试文件、315 项通过，覆盖双方往来、无权来源、消息去重、过期及停止、委派状态跳转、原任务审批、邮件草稿禁发与并发提交。DOM 测试日志含本机 3000 端口连接拒绝，实窗另用隔离服务核验。
- [执行方主聊天](evidence/work-main-chat/receiver.png)可打开双方原话并返回。委派方没有同一张操作卡。左侧显示执行方待办，无额外委派工作行。
- 分别从 [540px 主聊天](evidence/work-main-chat/narrow.png)和[桌面收件箱](evidence/work-main-chat/inbox.png)选择“上午十点”。两次独立运行中均只向原任务和原请求提交一次。卡片消失、待办清除，执行方拿到选项后继续，往来更新至两条。见[主聊天记录](evidence/work-main-chat/ui6.log)与[收件箱记录](evidence/work-main-chat/uiInbox.log)。
- 验收范围为本地开发版。完整 Windows 八片安排在冻结候选，安装、升级与发布另验。

## 初版 · 2026-12-04

2026-12-05 后续发行补验：准确候选 CI 的分片 2 中，`server/host/handoff-files.test.ts` 34 项全部通过、0 跳过，补齐下文两项本机文件符号链接限制。完整 Windows、真实安装、旧稳定版／RC 自动升级与发布见 [v0.2.3-rc.1 发行验收](../rel002-release-and-issue-workflow/release-v0.2.3-rc.1-20261205.md#最终发行结果)；下文保留原开发验收的实际结果。

[方案与任务](proposal.md) · [实窗报告](evidence/ui-verification.json) · [验证汇总](evidence/verification-summary.json)

## 范围和环境

按用户“在当前版本的基础上继续做”的最新指示，在项目根目录 `dev`、版本 `0.2.2` 上实施，基线为 `25c65eb84`。本轮功能为未提交的本地开发变更，未合入发布候选、未安装和发布。其他会话的更新器及发行文档修改保留原范围。

服务与会话验证全部使用 `launchVerificationServer({ scripted: true })` 生成的临时用户目录、数据目录与 loopback 模型。普通 Bot 执行经过真实 Pi SDK，回复与工具行为由本地模型夹具控制。没有对用户正在使用的应用、聊天或账号进行写入。

实窗使用项目现有 App 预览入口和独立 Chrome 上下文，Playwright 1.62.1，中文，Asia/Shanghai。Windows 隔离启动器报 `CreateProcessSecurityEnvironment 0x800705AA`，内嵌浏览器也无法启动，故使用已安装 Chrome 验收同一临时实例。预览缺少 favicon，验收仅对该图标请求返回 204，其他控制台错误均为零。

## 行为与回归对应

| 实施前 | 当前行为 | 保留的边界与证据 |
| --- | --- | --- |
| 发送、收信、回复存在不同胶囊或工具标签 | 单条说明方向，相邻真实投递按原请求聚合 | [分组测试](../../../../src/lib/bot-exchange.test.ts)覆盖三问三答、重复回执、恢复、隐藏摘要和间隔卡片 |
| `ask_bot` 回退标签会把内部恢复显示成提问 | 新记录携带恢复来源，旧格式需要可信元数据才识别 | [恢复来源测试](../../../../server/host/chief-notices-retry.test.ts)、[旧来信解析](../../../../src/lib/peer-message.test.ts)，手写“retry”保持普通消息 |
| 收发入口分别打开单任务视图或侧边面板 | 主聊天两端共用双方只读历史，在原消息定位，可翻阅其他任务 | [读回测试](../../../../server/bot-exchange.test.ts)、[真实 Pi 往来](../../../../server/bot-exchange.e2e.test.ts)、[阅读页 DOM](../../../../src/components/HandoffExchange.dom.test.ts) |
| 执行方原回复旁可能再追加一个回执 | 已有最终回复复用同一投递关联，双方按一个 ID 计数 | 真实 Pi 验证执行方原回复携带对应回信 ID，长于 2,000 字符的原文读回完整 |
| 同事反问和自动回答主要体现在执行状态或卡片里 | 交给 Bot 决定的问题及真实答复进入双方原话 | 真实 Pi 闭环为委派、反问、答复、结果四条；[卡片回归](../../../../server/host/ask-cards.test.ts)保留原卡片、私有问题隔离、恢复去重，系统默认值不额外算回信 |
| 阅读页返回会重新挂载聊天 | 原聊天保持挂载并隐藏，返回恢复入口 | 实窗验证未发送草稿、焦点及滚动 `237 → 237` |
| 跨任务原文与附件容易依赖单线程入口 | 双方接口按 Bot 和源线程可见范围读取，附件沿用原消息权限 | [路由测试](../../../../server/routes/threads-one-bot.test.ts)验证隐藏 Bot、隐藏原线程、失效定位和游标限制；第三方及转述的人类消息不进入双方历史 |

完整结果仍由负责的 Bot 在主聊天回复。实际完成范围、用户问题、授权、任务进度及停止操作保留原工作归属。原单任务阅读页继续服务进度入口，群聊公开消息保留在原群。

## 实窗结果

| 检查 | 结果 |
| --- | --- |
| 1536 × 1024 | 三位 Bot 显示为六条往来，可直接点击名字或在名单中选择 |
| 720 × 900 | 聊天正常重排，名单选择可用，无横向溢出 |
| 520 × 900 | 收起姓名为“3 位 Bot”，六条总数和全部名单仍可读 |
| 键盘 | 方向键打开名单，End 选择末项，Enter 打开，Escape 返回入口焦点 |
| 原话与定位 | 显示双方姓名、时间和完整正文，原消息有定位描边，无输入框 |
| 返回 | 草稿保持，阅读位置 `237 → 237`，焦点回到实际入口；阅读时缩窄窗口，返回焦点转到仍可见的参与者名单 |
| 深浅色及右侧栏 | 资料栏、电脑栏 DOM 保持连接，位置和宽度不变；资料栏 `x=816,w=320`，电脑栏 `x=1136,w=400` |

![主聊天与两侧栏，收发汇总在实际聊天列内](evidence/desktop-with-panels.png)

![双方原话只替换聊天列，资料和电脑保留](evidence/pair-with-panels.png)

[深色主聊天](evidence/desktop.png) · [深色双方原话](evidence/pair-history.png) · [720 像素](evidence/narrow.png) · [520 像素](evidence/compact.png)

## 自动检查结果

- 受影响集合共 23 个文件、333 项，331 项通过，2 项因文件符号链接权限而未执行到产品逻辑。覆盖消息解析、聚合、权限、问题路由、恢复、进度、附件、补充、停止和真实 Pi 往来。
- 后续补入反问闭环，3 个文件、50 项通过，包含两个真实 Pi 场景、43 项问题卡片及 5 项原文读回测试。与上一集合存在重复，数量不相加。
- 源码门禁、语言包和 CI 选择检查共 21 个文件，159 项通过，3 项沿用原有 todo。新端到端文件由现有 portable E2E 发现规则自动纳入，服务与共享契约变化按既有 CI 规则进入完整范围。
- `pnpm build` 通过，包含 UI 与服务类型检查、生产 UI 构建。保留既有 CSS `::highlight`、第三方注解和大 chunk 提示。
- 改动文件严格 lint 与两套语言目录校验通过。未增加依赖、原生模块或打包资产。服务器新模块由既有 bundle 入口导入。
- 最终服务器重新构建及 packaged-server 启动通过，包含无外部 node_modules、13 条代理路径、MCP、CLI、备份、loopback 权限及桌面编译缓存。文档与最终源码门禁另有 6 个文件、17 项通过。完整 Windows 发布门禁与真实安装单列为待执行事项。

复查主要命令如下，Pi 端到端会自行创建并关闭临时服务。

```powershell
pnpm exec vitest run server/bot-exchange.e2e.test.ts server/bot-exchange.test.ts server/host/ask-cards.test.ts
pnpm exec vitest run src/lib/bot-exchange.test.ts src/components/HandoffExchange.dom.test.ts server/routes/threads-one-bot.test.ts
pnpm build
pnpm test:packaged-server
```

## 环境限制与后续候选

`server/host/handoff-files.test.ts` 的以下两项在 `symlinkSync` 创建文件符号链接时报 `EPERM`，分别停于第 102 和 577 行，尚未进入相应附件拒绝断言。该实现和夹具未被本轮修改，未放宽断言或跳过用例。

- `refuses what attach_file refuses, names the path, and leaves nothing in the store`
- `refuses a file reached through a link planted inside the inbox`

同文件其余 32 项通过，真实附件端到端的 3 项通过，包含附件往返、拒绝越界／不支持类型／过多附件、跨群交付。本地接口另行验证不可见原线程及其附件不会因可见镜像而暴露。两项符号链接场景仍需在具备创建能力的 Windows 环境补验。

本轮没有运行冻结候选的完整 Windows 门禁或制作安装包，不能将本地专项、打包服务器 smoke 或实窗预览算成已发版验收。
