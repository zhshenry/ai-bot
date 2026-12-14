# Qoder CN / TRAE CN：签到与 Desktop 会话接入

2026-12-15 发行补记：WorkBuddy、Qoder CN、TRAE CN 已实现的桌面连接和会话控制已发布；完整候选、安装和升级通过。真实账号、原窗口及不受支持版本继续单独核验，厂商分析中的未实现能力不算交付。 [v0.2.4-rc.4 发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。下文带日期的开发状态和原始边界保留。

2026-12-14 用户确认同时接入两家的签到和桌面会话管理。本增量写入根目录 `dev`，不发布、不操作真实账号，不改旧工作台。

## 用户如何使用

在「应用 → 本机 AI 应用 → 桌面应用」打开 Qoder CN 或 TRAE CN。先正常退出外部打开的客户端，再点连接；AI Bot 通过独立管道打开原客户端，核对版本与已登录账号。断开不关闭客户端，不删除原聊天。首次打开详情只查询连接状态。

- 查看：让 Bot 列出原会话，再按用户选中的原生 ID 读取、绑定。长消息通过 MCP 的 `messageId` / `textOffset` 分段，沿用同一原始分页位置。
- 新建：明确项目路径，在已登记的本地项目中新建原生会话并发送首条任务。
- 续聊：`run_cli` 使用绑定的原会话；原项目、原模型选择与原生规则保留，不创建备用聊天。
- 停止、改名、删除：`coding_threads` 先查当前状态，使用来源签名并逐次确认。停止只针对查明的原生回合；受理不表示已经停止。
- 签到：同一连接器提供查询、领取与回查。活动资格、奖励取自当期接口，不写死 100 或 200。
- 定时：在 Bot 主聊天中说「每天 10 点帮我 Qoder 和 TRAE 签到，保留 CSV」。模型按应用分别建立例行；明确的同一句请求可以授权两家，各自绑定 Bot、应用、账号、主机、时间，不把一个应用的授权用于另一个。

CSV 继续由连接器回执生成：WorkBuddy 保留 `checkin-log-main.csv`；新应用分别使用 `qoder-checkin-log-main.csv` 与 `trae-cn-checkin-log-main.csv`。按日期回写，不产生 `-2/-3` 副本，待确认结果不覆盖已确认领取记录。CSV 写入失败的原独立重试链路沿用，重写 CSV 不重新领取。

## 两家的真实通道

| 项目 | Qoder CN 0.6.9 | TRAE CN 3.4.25 |
| --- | --- | --- |
| 原客户端 | 私有 Electron 调试管道，固定主页面 `qoder-cn-app://renderer/index.html` | 同一私有管道，核对安装目录内 IDE 页面；只有 Agent 窗口时经原生已注册命令打开 IDE |
| 账号 | 原生 `getAuthState`，调用前后复核 | 已初始化 `userStore.currentUser`，调用前后复核；认证信息不回传 Bot |
| 会话 | `applicationInvoke` 固定方法白名单 | 客户端已加载模块的 `chatSessionService`、`chatApi` 与原生 store |
| 新建 | 本地 workspace 引用、原生 agent 目录与 `submitRich(newSession)` | 已登记本地项目与 `createSession`、`sendMessage` |
| 完成 | 精确 `inputId → turnId → inputStatus` | 原生用户 `message_id → assistant.reply_to_message_id` 与完成状态/结束时间 |
| 签到 | 原生注册的活动页面，隔离世界固定 XHR；原客户端注入其账号与设备信息 | 原生 `fetchCheckinCreditsStatus` / `claimCheckinCredits` IPC；沿用原生认证、已注册设备与续期 |

Qoder 的 11 个实际请求已额外送入本机厂商程序的真实输入 schema；受理、删除、取消三种回执也经真实输出 schema 投影。删除以原生 `state: deleted` 为准，不臆造 `deleted: true` 原始字段。此检查不使用真实账号或服务，不等同真实 Desktop 验收。见[契约检查](evidence/qoder-trae-connectors-20261214/native-input-contracts-followup.json)与[版本和程序来源](evidence/qoder-trae-connectors-20261214/program-protocol.json)。

## 明确边界

- 仅 Windows 个人本机；不进入模型选择器，不将已有 CLI 新进程冒充 Desktop 聊天。
- 连接的原客户端必须运行并保持登录。客户端升级到未核对版本时拒绝操作，不能凭检测到安装就算连接完成。
- 新建仅支持已登记本地项目。Qoder 无法确定默认原生 agent 时，先在原应用建一个聊天再绑定；不猜 agent ID。
- TRAE 发送与新建还核对连接的 IDE 窗口项目。其他项目、远程与多根工作区不借用当前窗口的模型/工具上下文。
- 原生审批/提问目前在原应用处理；本增量不宣称已像 WorkBuddy 一样把所有原生审批映射到 Bot 卡片。检测到等待审批时返回 `waiting-user`，任务继续留在原应用，消息不重发。
- 已运行外部客户端不通过杀进程接管；先正常退出，再受控启动。AI Bot 重启后需要重新建立管道，保留连接账号及权限，不自动重发原任务。
- 长消息返回明确的下一段位置；未读全文不宣称已读完。停止受理、历史中的完成、正在运行的会话分别表达，不把最后一条回复当本轮结果。
- 没有当期活动或账号不具资格就不领取。领取前持久化 pending，按应用/账号/周期串行；断线、未知结果与重复唤醒只回查。

官方活动说明：[Qoder 每日积分](https://docs.qoder.cn/zh/events/100credits)、[TRAE 套餐与计费](https://docs.trae.cn/ide_plans-and-billing)。截至本轮核对，TRAE 公示免费 50、付费 150，活动会变化；产品始终以当前接口回执为准。

## 验证与交接

| 验证层 | 证据及实际边界 |
| --- | --- |
| 原生输入/输出契约 | 使用已安装程序的纯校验器；无账号、无真实 HTTP 调用 |
| 原生脚本/身份/任务/防重/权限/CSV/定时 | [197 项定向](evidence/qoder-trae-connectors-20261214/targeted-followup.json)；合成账号和项目 |
| 真实 Electron 传输 | 两种序列化桥接、动态原生模块、Qoder 无脚本活动 iframe 查询/领取/回查、断开保活；[2 项管道检查](evidence/qoder-trae-connectors-20261214/electron-followup.json) |
| 中英文界面 | 8 个语言/主题/宽窄窗口组合；[UI 报告](evidence/qoder-trae-connectors-20261214/ui-followup.json)，包含独立 Chrome 截图路径，非用户安装实例 |
| 构建和服务包 | [补修检查](evidence/qoder-trae-connectors-20261214/checks-followup.json)；两家专属令牌共存、路由、服务信任边界与既有代理 |
| 准确范围开发交接 | [源码回执](evidence/qoder-trae-connectors-20261214/handoff-source/receipt.json)与[文档回执](evidence/qoder-trae-connectors-20261214/handoff-docs/receipt.json)共同作为最终通过/失败依据；手工测试通过不替代它 |
| 真实厂商账号、原窗口同步、活动资格、完整 Windows、安装升级与发行 | 未执行，分别待验；不使用夹具成功抵扣 |

`files-source.json`、`files-documentation.json` 固定本批源码与文档范围，合起来覆盖全部变更；初始 `files.json`、`files-final.json` 原件保留。此前 WorkBuddy 及其他聊天的开发改动保留，整份共享文件的哈希不代表所有行均由本增量编写。并行修改导致的候选漂移须由标准交接如实记录，不修改别人的代码或放宽门禁。

首轮 [checks.json](evidence/qoder-trae-connectors-20261214/checks.json) 保留分段读取同名变量造成的类型/读取失败，已修正并补测。补修检查中的唯一失败是并行 Pi 文案的翻译哈希未登记；中英文逐项一致后，仅补登该键，Pi 文案和功能均未修改。[语言闭环](evidence/qoder-trae-connectors-20261214/i18n-closure.json)单独记录复验。标准交接安排完整 Windows 八片在下一次准确发行候选执行；本机开发交接不替代 Windows、厂商或发行验收。

[第一次标准交接](evidence/qoder-trae-connectors-20261214/handoff/receipt.json)原件保留：行数守卫、授权卡品牌语言库和浏览器 UUID 兼容守卫查出三处问题。已将新加的单次变量内联以保持原行数限制，品牌名从语言库读取，连接按钮复用既有 `randomUuid`。未放宽守卫；第二次交接在全新目录实际重跑，记录补修后的准确文件哈希。

[第二次交接](evidence/qoder-trae-connectors-20261214/handoff-attempt-2/receipt.json)的构建、服务包、CI 和源码守卫通过，但运行中其他作者更新了三个语言文件，快照已失效，因此停止该自建验证进程以保留已有日志，不继续等待过期结果。第三次使用协调冻结后的文件，原检查和指纹不覆盖、不冒充当前通过。

[第三次交接](evidence/qoder-trae-connectors-20261214/handoff-attempt-3/receipt.json)在第一项全库类型检查停止，诊断来自并行 `CommandPalette.dom.test.ts`、`Sidebar.tsx`，未修改这些文件。第四次保留相同必测清单，将全库类型检查排在最后，先运行独立关键检查；类型失败或任何范围文件变化仍会阻断，不把顺序调整当成豁免。

[第四次交接](evidence/qoder-trae-connectors-20261214/handoff-attempt-4/receipt.json)在关键回归期间再次出现三个语言文件指纹变化，保留日志后停止。只读核对确认 UI 作者在北京时间 18:38 才完成文案保存并重新冻结共享文件 20 分钟，且已修复第三次记录的全库类型诊断。第五次取完整保存后的文件，保留原必测项和最后的全库类型检查，仍按实际结果判定。

[第五次交接](evidence/qoder-trae-connectors-20261214/handoff-attempt-5/receipt.json)的关键组实际跑完：35 个文件，1,117 项通过，1 项失败。失败是 `agents-proxy.test.ts` 的旧 WorkBuddy 专用说明/应用枚举期望；已随本行为变更更新三家说明、应用枚举及授权不串用断言，并通过定向复验。第六次将该文件加入最终范围，保留全部必测与最后的全库类型检查；共享语言文件、需求索引及此断言协调保持只读至北京时间 19:25。

[第六次交接](evidence/qoder-trae-connectors-20261214/handoff-attempt-6/receipt.json)期间，共享 UX 约定于 18:58、需求总表于 19:00 再次更新，快照作废，保留已完成日志后中止。第七次使用这些作者已经保存的最新完整文档；本批不回滚他们的条目，也不忽略文档指纹变化。UX 约定一并列入本聊天截至 19:25 的只读范围。

[第七次交接](evidence/qoder-trae-connectors-20261214/handoff-attempt-7/receipt.json)的 13 项检查全部通过，包括 1,118 项关键行为、全库类型、构建、服务包、CI、源码守卫及 Node 检查；唯一最终失败是需求总表在检查期间被其他聊天更新。后续使用同一标准工具分别交接源码与 Markdown 文档。源码回执保留原 13 项实际检查、完整文件哈希和 Windows 八片计划；文档回执单独运行其必测项。两份范围联合覆盖本批全部变更，不复用失败回执、不减少源码必测，也不将文档回执冒充源码通过。
