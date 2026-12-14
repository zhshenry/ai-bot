# Qoder CN、TRAE CN 对齐 WorkBuddy 的接入路径

2026-12-14。用户授权先完成 WorkBuddy 原会话控制，再分析另外两家的同类接入。本页只记录调研和实施建议；两家仍保持待接入，没有启用真实账号、发送消息、领取奖励或修改会话。

## 结论

建议下一家先做 **Qoder CN**，随后做 TRAE CN。可复用应用入口、Bot 权限、会话绑定、固定动作确认、输出预算、签到结果账本和 CSV；每家必须独立实现厂商适配。不能把新 CLI 会话当成原 Desktop 聊天。

| 项目 | Qoder CN | TRAE CN |
| --- | --- | --- |
| 当前本机版本 | 正在运行 `.qoder-versions/0.6.9/Qoder CN.exe`；包版本 0.6.9 | 完整安装产品版本 3.4.25；本次未发现运行进程 |
| 产品归属 | `productId=qoder-cn`，协议 `qoder-cn`，数据目录名 `com.qodercn.app.stable` | `Trae CN` 产品目录；基础 VS Code 版本不作为产品版本 |
| 桌面通道证据 | 原页面 preload 暴露 `qoderDesktop`，有成套 `chatSessions.*` 契约 | 程序含工作台 ChatService 与存储、操作命令；尚未证明这些就是 TRAE Agent 的可用外部通道 |
| 可直接复用 WorkBuddy 的部分 | 私有桥接的生命周期设计、来源校验、统一 Bot 工具和确认流程 | 应用入口、统一工具和确认流程；桌面通道仍须专门核验 |
| 当前不能承诺 | 未运行真实原生调用；新建入口、消息流、账号与窗口同步均须验收 | 未证明原会话列表、正文、发送和停止的稳定连接入口；普通命令名称不能代作成功证据 |
| AI Bot 产品状态 | 安装检测已存在，本轮未新增连接实现 | 同左 |

本机程序只读证据见 [程序协议摘要](evidence/workbuddy-control-20261214/peers/program-protocol.json)。其中字符串命中只证明包内定义存在；没有将夹具或关键词命中当成厂商运行成功。

## Qoder CN：先核验原生会话服务

0.6.9 主 preload 中确认存在以下定义。它们是候选适配入口，并非已开放的公共 HTTP API：

| 用户功能 | 包内契约线索 | 实施时必须补齐的证明 |
| --- | --- | --- |
| 查看会话 | `chatSessions.list.v1`、`catalog.list.v1`、`listActivity.v1` | 当前账号、当前设备、项目、原生 ID 和分页；默认排除远程与团队只读目标 |
| 读取历史 | `readSummary.v1`、`readHistory.v1`、`readTurnIndex.v1`、`readHistoryAround.v1` | 消息角色、时间、版本及游标；短预览、按需全文和累计预算 |
| 新建会话 | `getCreationOptions.v1`、`explicitCreationModel.v1`、`submitRich.v1` | 明确项目的新建流程、创建回执和原窗口可见性；不得用 `createFromHandoff` 副本代替普通新建 |
| 继续会话 | `submitRich.v1`、`watchMessages.v1` | 原生会话标识包含 `authorityEndpointId + sessionId`；按请求回执精确跟踪本轮，不只取会话最后一条消息 |
| 停止任务 | `interrupt.v1`、`readControl.v1`、`watchControl.v1` | 绑定稳定的原生回合／输入 ID；活动时间变化不视为换任务。请求受理与实际停止分开，审批期间换回合拒绝 |
| 改名、删除 | `rename.v2`、`delete.v1` | 原生调用并回读；删除范围、关联任务和工作目录副作用必须核实，不能直接改数据库 |
| 回答原生审批 | `respondInteraction.v1` | 只回答本次会话中仍有效的请求；保留原权限，不自动升级长期授权 |

接法优先级：先确认主页面桥接和运行时 capability 协商；若厂商有覆盖这些目标的正式 Desktop API，再优先改用该 API。否则可采用 WorkBuddy 已验证的私有进程桥接结构，但固定目标改为 Qoder 主页面和它自己的方法白名单。连接页仍只有同一个 Qoder 入口，Bot 用相同的「查看／新建／续聊／停止／改名／删除」功能词。

公开的 [Qoder 应用插件协议](https://docs.qoder.cn/developers/app-plugins/protocol-and-host)不能单独完成上述目标：`ui/message` 面向当前或新会话，要求明确用户操作，标准成功回执不含原生 session ID，超时不应重发；打开聊天的深链接也不能代替历史读取和任务控制。该限制针对公开插件通道，不等同于包内 `qoderDesktop` 没有其他能力。

## TRAE CN：先证明服务归属，再决定桥接方式

3.4.25 的 `workbench.desktop.main.js` 中存在 `IChatService`、`workbench.action.chat.renameSession` 和 `ChatSessionStore`；这些包含 VS Code 工作台基础能力。`main.js` 的 `cancelChat` 命中也可能属于输入框或浮窗生命周期。因此不能把这些名字直接当成 TRAE Agent 的新建、读取、续聊和停止接口。

实施顺序：

1. 明确窗口是 TRAE CN 的 IDE、SOLO 模式还是 Agent 窗口；从该版本程序和正式扩展契约确认实际 Agent 服务、存储格式、账号及项目映射。
2. 先接只读列表和分页正文。若为本地数据库／文件，使用只读打开、路径和账号隔离；离线记录明确标注实时状态未知，不写原库。
3. 核验官方可用的扩展命令或宿主服务，逐个验证原生新建、发送、审批、完成回执、取消、改名和删除。仅打开输入框或粘贴文本不算发送成功。
4. 若可通过受支持扩展调用服务，使用固定方法的本地桥接；否则评估受控桌面主页面通道。必须证明能拿到实际服务实例和精确原会话 ID，不能用 DOM 按钮位置或从磁盘取 ID 就宣称完成控制。
5. 无法证明的功能继续显示未支持；已有读取或签到仍独立可用。不得自动换成 TRAE CLI、新对话或别的产品。

[TRAE 官方对话说明](https://docs.trae.cn/ide_chat)确认客户端具有多种对话、停止和历史相关交互，但这份说明不是供 AI Bot 调用的外部会话管理协议。

## 两家的签到怎样对齐 Bot + 连接器

接入形态沿用用户已经选定的方式：连接应用并授予 Bot 访问权，在聊天里交办「每天帮我签到并记 CSV」，到点由 Bot 调用该连接器的查询、领取、回查。后台只负责校验已保存的授权和记录实际回执，不把用户强制切换成固定工作台。

旧 OnOSan 的 `electron/checkin-auth.ts`、`checkin-providers.ts`、`checkin-runtime.ts` 已有两家的适配线索，可移植业务解析、刷新和结果分类。复用前仍需按当前产品逐项核验：

- **Qoder CN**：旧登录使用 QoderWork CN 参数；当前产品是 `qoder-cn`。回调协议、client ID、活动适用产品和账号映射都不能直接照抄。旧 campaigns 状态和 claim 路径保留为候选，不在真实账号上盲试。
- **TRAE CN**：旧 3.4.17 适配使用 `{req_source: 1}` 和官方已注册设备 ID，不能混用 machineid、OAuth 绑定标识和签到设备身份。当前 3.4.25 包仍含状态端点及 `req_source` 线索，但本轮没有核验真实设备身份、授权或活动，不据旧成功记录宣称新版本可用。
- 两家都保留账号和活动周期校验、并发去重、未知领取结果只回查、权限撤回立即生效；不把超时自动变成第二次领取。
- CSV 由已有记录工具按主文件逐日更新并回读，不使用只能新建副本的数据导出工具冒充追加。会话控制与签到的凭据、授权分别校验，在同一应用详情展示。

## 可执行的交付顺序

1. Qoder P0：固定 0.6.9 协议证据和受控来源，确认读写 capability 的请求、回复、错误及订阅释放。
2. Qoder P1：只读列表／历史 → 绑定原会话 → 新建／续聊和原生审批 → 精确停止 → 改名／删除。每步用隔离夹具完成后再进入厂商验收。
3. Qoder P2：核验该产品自己的登录与签到，把连接器接入已有 Bot 例行授权和 CSV，不复用 QoderWork 身份。
4. TRAE P0：确认真实 Agent 服务，先证明账号／项目／原生会话的映射；不能用通用 ChatService 的测试替代。
5. TRAE P1/P2：只读先行，再按同一功能和签到验收顺序接入。仅已验证能力对 Bot 开放。
6. 两家均需验证新 ID 在原窗口可见、续聊写回原 ID、配置保留、拒绝审批无写入、停止确认为原任务、断开不关闭用户应用、重启后旧请求失效、读写预算及 CSV 保留。完整 Windows、真实安装和发行另验。

本次没有为两家编造连接成功，也没有新增它们的产品工具。后续实施沿用 REL020，不另立重复需求。
