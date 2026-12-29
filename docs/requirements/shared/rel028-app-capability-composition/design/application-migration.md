# REL028 · 各应用接入方案与独立升级范围

## 选择与验收

本轮覆盖目录中已有的 24 个公网应用（30 个连接器）和 3 个内网应用。对比固定在 [Orca v1.4.326](https://github.com/stablyai/orca/releases/tag/v1.4.326)，以下比较依据公开文档与源码，未用真实账号横向跑分。每一行是一项迁移方案，按行评审与验证，两个连接方式分别验收。

1. 沿用 Codex 的固定头部、连接器管理和方式页签。一次只展示一种方式的设置和操作。连接、账号、Bot 授权和厂商实际执行是不同状态，检测不创建会话、不发送、不下单。
2. 只在点击后打开本来源会话。Codex 只读，其他应用保留原有管理操作和确认。新弹窗每次向来源请求一页 5 条，按原生游标翻页。切页替换结果，搜索范围限当前页。忽略条数又无游标的来源保留实际返回，不截掉无法再取的会话。会话内容不作为健康检查。已有检查能力不足时只标连接或待机，不声称能接管独立窗口。
3. 主程序保管凭据、进程、受信任端点、原生操作、工具授权、交易确认和落盘。包在既定协议内处理厂商差异。新协议、新敏感字段、新动作和原生依赖仍需主程序支持。判断能否只升级包时需给出实际通过的变更类型。
4. 保留现用 ID、安装路径和撤销语义。旧包无声明时走现有解析。拒绝映射到正文、身份、权限和路径，改名校验只读原值。固定主程序，以临时密钥签名，验证更新前后、失败保留、重载、停用、其他来源及原授权。

## 本机 AI

我方以 [18 种来源](../../rel025-native-agent-connection-parity/evidence/agent-host-rc3.md)及 [Codex 增量](../../rel025-native-agent-connection-parity/evidence/codex-rc5.md)为基础。对照 Orca 的[支持清单](https://github.com/stablyai/orca/blob/v1.4.326/docs/site/content/docs/agents/supported.mdx)、[原生聊天注册表](https://github.com/stablyai/orca/blob/v1.4.326/src/shared/agent-launch/permissions/agent-chat-permission-support.ts)、[历史](https://github.com/stablyai/orca/blob/v1.4.326/docs/site/content/docs/agents/session-history.mdx)和[用量](https://github.com/stablyai/orca/blob/v1.4.326/docs/site/content/docs/agents/usage-tracking.mdx)。“未列”表示这些来源没有确认同名同方式支持。

|应用和方式|AI Bot 现有能力|Orca 对照|落地选择与评审限制|
|---|---|---|---|
|Codex 桌面、CLI|派发、续聊、历史、跟踪|原生聊天、终端与历史|复用现有双来源，保持当前 Bot 范围和只读历史，不从归档推断运行中|
|CodeAI 桌面|服务、会话、模型、窗口同步|未列|待机与在线区分，窗口只显示实际支持的打开和同步，保留离线缓存提示|
|WorkBuddy 桌面|签到、历史、控制|未列同名桌面|三个授权分别显示与撤销，仅签到时不发起历史请求|
|WorkBuddy Code CLI|ACP 新建、续聊、分支，按版本插话|[CodeBuddy ACP](https://github.com/stablyai/orca/blob/v1.4.326/src/main/codebuddy/codebuddy-acp-launch-spec.ts) 有模型与权限限制|与桌面分开，避免复用登录或创建测试会话|
|TRAE CN 桌面、CLI|桌面控制及另授签到，CLI 会话及分支|终端启动，未列原生聊天|分别显示，CLI 不带出桌面签到，保留启动与确认|
|Qoder CN 桌面、CLI|桌面操作及签到，CLI ACP 和历史|[独立 CN 启动配置](https://github.com/stablyai/orca/blob/v1.4.326/src/main/qoder-cn/qoder-cn-acp-launch-spec.ts)|不混国际版历史，保留旧配置恢复，原生改名校验独立|
|Claude Code 桌面、CLI|桌面历史，CLI 支持后台任务|原生聊天、动态模型、历史|桌面不显示 CLI 的目录、后台专用说明，保留版本与模型限制|
|Grok Build 命令行、Cursor 桌面|共享服务、旧 Cursor CLI、桌面存档|[Cursor CLI](https://github.com/stablyai/orca/blob/v1.4.326/docs/site/content/docs/agents/cursor-cli.mdx) 与 Grok 分列|保留原绑定和引擎选择，按实际实例查历史，合并断开须确认|
|DeepSeek Harness 桌面、CLI|历史、余额、控制桥|原生聊天|按来源展示，不把余额缺失解释为掉线，控制需原有桥|
|Pi CLI|RPC 会话、分支、外部控制扩展|原生聊天|保留扩展启用与重载说明，不更改审批|
|Hermes CLI|ACP、配置及网关|原生聊天和委派任务|保留 Profile、网关与原配置恢复，不自动重启|
|果办 OfficeAce 桌面|本地与云会话、按需唤起|未列|保留云会话限制，不能用展示别名决定云端目标|

两名子智能体分别核对原生解析、界面及授权，另一名核对 Orca 版本和各端差异。评审决定将非 Codex 16 个包的变更集中在可安全下放的会话标题字段，复用现有版本解析和签名校验。Claude 和 Pi 的改名回读、Qoder 和 WorkBuddy Code 的空摘要、桌面与 CLI 串源列入复验。Orca 支持 Gemini CLI 的原生聊天和历史。AI Bot 的 Gemini 旧驱动未注册，不新增产品或虚构已接入能力。

## 其他应用

依据 [15 个来源实录](../../rel022-connector-capabilities-and-automation-reliability/evidence/application-host-rc4.md)和 [Orca Bot 连接器文档](https://github.com/stablyai/orca/blob/v1.4.326/docs/site/content/docs/bots/connectors.mdx)。未列仅限此次查阅的同名原生连接，通用 MCP 接入另计。

|应用|AI Bot 现有能力|Orca 对照|选择与验收重点|
|---|---|---|---|
|微信|扫码收发|未列|保留扫码、取消与解绑，拆分消息不改变回复对象|
|QQ|消息及群聊|未列|显示账号与群范围，引用及分段不改变接收人|
|飞书|API 收发、调度、表格|私聊、群提及、话题回复|保留触发和权限提示，不扩大群入口|
|邮箱|IMAP、SMTP 多账号|未列同类本地方式|保留增删账号、收发校验与送达区别，分页不扩大范围|
|Gmail|MCP 邮件读写|Google 直连与触发|分清读取、草稿和发出，不增日历权限|
|GitHub|MCP 仓库查询与读写|仓库授权、事件触发|保留身份和仓库选择，不新增自动合并或 webhook|
|腾讯会议|CLI 查询和会议管理|未列|保留依赖、登录和写入确认，分页参数不改变命令|
|高德地图|MCP 地图只读|未列|保留只读，不与出行交易合并|
|高德打车|MCP 服务与订单|未列|保留逐次交易确认，不把查询扩大为叫车|
|滴滴|MCP 估价与订单|未列|保持订单与司机位置查询范围，每次交易确认|
|麦当劳|MCP 点餐|未列|保留商户提示和确认，不自行推定只读工具|
|瑞幸|MCP 点餐|未列|保持独立账号和确认，不合并商户授权|
|内网 CodeHub|站点与仓库受限的只读 CLI|未列|保留站点、仓库及只读，独立核对响应边界|
|内网 WeLink|企业通信与邮件|未列|保留选择、批次、限频和发送确认|
|内网 WeClaw|员工助手与历史|未列|保留网关、模型和会话所有权，按授权取历史|

架构评审决定保留正式 MCP 服务自行发现工具和签名包约束权限的机制。未发现需要下架的工具，不发空升级，不增加旧版无法识别的配置。脚本包复用已有受限操作。企业源码保留在独立仓库，签名密钥和签发状态保存在仓外。所有真实厂商验收、安装与发布与隔离结果分别记录。
