# Grok Build CLI 统一入口与原会话控制

2026-12-15 发行补记：Coding Agent 已知会话查询、实时状态和权限说明，以及已实现的 Grok／Pi／DSH／Hermes 原会话接入已发布；完整候选、安装和升级通过。真实账号／原窗口、支持版本及 Hermes 实机网关仍单独待验；Pi 隔离环境补修、原失败、只读定位和新增占用保护回归另有原件。 [v0.2.4-rc.4 发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。下文带日期的开发状态和原始边界保留。

用户于 2026-12-14 同意合并两个同名 CLI 入口，并接入会话改名、删除，以及共享后台原会话的查询、追加和停止。本轮属于 REL006，不含版本发布。

## 交付与验收

1. 列表只显示一个 Grok Build CLI。保留 `grok`、`cursor` 的连接、程序、配置与权限身份。自动优先使用已连接来源，其次已检测到的来源；详情可以查看各来源设置，断开产品关闭现有 CLI 连接。Desktop 独立。
2. 复用 `coding_threads`，在连接及 Bot 工具权限范围内查询厂商原会话。改名、删除、追加与停止保留现有逐次确认；未知结果不自动重放，不直接写厂商历史文件。
3. 运行控制仅访问已存在的同来源共享后台，不创建替代任务，不将 `leader kill` 用作单会话停止。核对来源、原会话、项目与当前运行状态；断开或目标变化时拒绝写入。
4. 隔离真实 CLI 协议、模拟 ACP／共享后台、Pi 工具权限与审批、真实渲染和打包服务分别留证。厂商真实账号及 Desktop 窗口控制不计入本轮已验收范围。

## 任务

- [x] 保存修改前文件及已有差异到 `.aibot-scratch/archive/grok-cli-20261214-before/`。
- [x] 核对本机 Grok 1.0.30。在独立 HOME 和模拟 API 上验证 `_x.ai/session/rename`、`_x.ai/session/delete`，并回读原会话列表确认。
- [x] 完成统一产品入口和旧来源兼容验证，来源切换保留原连接与配置，连接数量按产品统计。
- [x] 两个客户端共享原生运行会话；生产模块完成改名、追加、停止、删除及回读。
- [x] 验证 Bot 权限、Full 下逐次确认、拒绝、目标变化、断线及未知写入不重放。
- [x] 类型、语言、统一 Select 守卫、隔离真实界面与打包服务专项通过。
- [x] 登记标准开发交接的范围、检查与发行待验边界。最终就绪状态以 [checked handoff 回执](evidence/grok-cli-control-20261214/handoff-v2/receipt.json) 的 `status` 为准，只有 `passed` 才计为交接通过。

## 协议记录

`_x.ai/session/list` 返回保存的列表，`_x.ai/sessions/list` 返回当前 resident 会话及 activity，`_x.ai/session/state` 要求 `sessionId` 和 `cwd`。直接调用不带下划线的 `x.ai/session/rename`／`delete` 在本机版本返回 method not found。不得把二进制内的字符串出现直接当成协议支持；须有隔离请求和回读结果。

## 接入与边界

通过原 `coding_threads` 工具增加 `active_list`、`status`、`rename`、`delete`、`steer`、`interrupt`，没有新增首轮工具。CLI 程序、版本与原账号配置沿用本机连接，两个内部来源 ID 仍可用；统一版继续按 `createNativeCliInstance` 的实际版本切换驱动。

控制使用 `grok agent --leader stdio --leader-socket <当前 GROK_HOME>/leader.sock`。同源共享后台以外的终端任务不算已接管；未找到原会话时不会创建替代会话。`active_list` 只给最多 20 个 resident 会话摘要，明确标记剩余项；可用原历史列表选取具体 ID，再调用 `status`。

`status` 校验会话、项目、创建标识和 `grok_home`，给出来源 `sessionKey` 和本次运行快照 `runtimeKey`。写入先校验选定目标，再走现有显式确认，并在提交前重新核对快照。需要 `coding_threads`、`run_cli`、`coding_session_control` 权限；Desktop 和被拒绝的别名不因此获得能力。改名回读标题，删除回读缺席；确认后只更新当前 Bot 的既有绑定，不迁移其他来源和账号。

追加要求原生 `ui.follow_up_behavior = "steer"`，原共享后台需加载该设置；指令在安全处理点合入后，按本次随机回执 ID 验证原生 interjection 通知或 `removedFromQueue` 回执。超时或写入后的内部错误仍为 `unverified`，不重发。没有改写用户配置以强制启用该模式。

Grok 1.0.30 的 `summary.request_id` 会被追加消息更新，不能直接称为正在执行的主任务 ID。状态使用 `lastRequestId`；停止以**选定会话**为粒度，在提交后收到同一会话的新取消完成事件，并回读空闲，才返回 `interrupted` 及厂商实际取消的 `cancelledPromptIds`。底层 `session/cancel` 没有本轮验证到的原子轮次前置条件；提交前快照校验不被描述成厂商 CAS 保证。

读取历史使用独立 `--no-leader` 客户端，历史查询的加载／关闭不会借用共享后台结束原任务。新控制连接只结束自己创建的代理客户端，不执行 `leader kill` 或进程树终止。

本轮真实协议验证对象是本机 `grok 1.0.30`，模型和凭据均为隔离夹具。旧日期版 Cursor 缺少协议时明确拒绝增强控制；新版 2.x、真实订阅账号与原窗口的现场操作仍分别验收。没有接入厂商云端 Remote Control 配对，不将共享后台控制称为任意终端或 Desktop 窗口接管。

## 行为、回归与证据

| 行为 | 原预期 | 当前预期与验证 |
| --- | --- | --- |
| 应用入口 | 两个同名 CLI 卡片、分别计数 | 一张卡，自动选择已连接／已检测来源；两份配置和 Desktop 来源保留，切换不改配置 |
| 运行中的原会话 | 只有历史／委派，无法直接管理 | 共享后台列出／状态、按原生协议追加和停止；没有状态依据不猜测 |
| 会话维护 | 没有改名／删除 | 精确目标、逐次确认、厂商写入及回读；未知结果不重放 |
| 追加后停止 | 未覆盖最近请求与主任务不一致 | fixture 按真实厂商行为更新最近请求，仍核实原主任务的取消事件 |
| 历史读取 | 通用查询可能沿用原生 leader 配置 | Grok 查询强制独立客户端，保留原模型、项目与普通会话规则 |

- [真实 Grok 原始回执](evidence/grok-cli-control-20261214/native-grok.json)：生产控制模块驱动真实 CLI，确认原会话改名、原轮次追加、单会话停止和删除回读；没有使用真实账号或模型。
- [控制与 Pi 端到端结果](evidence/grok-cli-control-20261214/control-final.json)：权限、确认、拒绝、来源／运行变化、错误／断线、历史隔离，以及原 Codex／Claude 控制兼容。
- [真实界面记录](evidence/grok-cli-control-20261214/ui.json)：一张 CLI 卡片、独立 Desktop、两个来源与配置保留、键盘切换与返回，中英文各 1280／430 像素布局通过。
- [中文详情](evidence/grok-cli-control-20261214/detail-zh-1280.png)、[英文窄窗](evidence/grok-cli-control-20261214/detail-en-430.png)。
- [证据与构建摘要](evidence/grok-cli-control-20261214/manifest.json)：原始文件哈希、服务包及 UI 构建、静态检查和回归来源。早期隔离尝试及失败原件仍在 `.aibot-scratch/verify-evidence/grok-cli-20261214/`，不覆盖。

首轮标准交接期间，另一项已授权界面工作更新了共用详情组件及对应断言；同一轮混用了变更前后的结构，三条界面断言失败。[首轮回执及日志](evidence/grok-cli-control-20261214/handoff/receipt.json) 原样保留。保留新的详情分区后，目录和来源选择的 29 项检查通过，重新构建的真实界面也通过；[合并复核原件与哈希](evidence/grok-cli-control-20261214/integration-manifest.json)、[当前中文详情](evidence/grok-cli-control-20261214/detail-integrated-zh-1280.png)、[当前英文窄窗](evidence/grok-cli-control-20261214/detail-integrated-en-430.png) 独立留证。验证脚本另一次在夹具初始化期间过早点击应用入口，原件留在 `.aibot-scratch/verify-evidence/grok-cli-20261214/ui-1797223796216/`；改为依据列表可见和入口选中状态导航后通过，没有修改产品导航或使用真实数据。

新交接冻结产品源码、用例及本专项；共用需求登记、proposal 和 QA 继续协作更新，不纳入产品源码快照。共用详情分区组件按合并后的实际字节纳入快照，不将另一作者的界面工作算成本轮独立设计。

准确候选完整 Windows 八片、真实安装／升级及公开发行不属于开发专项通过。交接单明确将未修改消费者交由发行候选完整矩阵执行；新增／修改用例与关键契约仍由本机标准交接执行。
