# REL007 技术规则

[业务正文](proposal.md) · [分期与依赖](plan.md)。本文记录读码结论、对标结论、外部平台事实和拟采用的技术规则。读码在 2026-11-28 至 11-30 完成，只读未运行；并行改动会让行号漂移，所以只写文件名。「现状」是代码里已有的，「拟定」是本需求要做的。

首批应用卡片与飞书基础私聊已完成本地实现及隔离验收；2026-12-02 按用户确认继续完成微信与 QQ 私聊首版。第 1 节保留调研时的基线，当前实现和实际验证见第 9 至 11 节及 [qa.md](qa.md)；其它拟定内容并未同时实现。

2026-12-02 用户后续决定：语雀、腾讯文档、钉钉、企业微信取消接入；百度网盘、飞书文档／表格／日历等办公工具、QQ 扫码为 **pending（暂缓）**，不推进调研或实施。本文的历史外部资料继续保留，不能据此恢复已取消或暂缓的任务；飞书聊天渠道和 QQ 凭据连接不受影响。

## 1 现状

### 1.1 应用机制

- 唯一的应用表是 `src/lib/hosted-mcp-apps.ts` 的 `HOSTED_MCP_APPS`，现有麦当劳、瑞幸两行。字段有 id、label、url、key.url、icon、description、notice、keywords，没有分类、连接方式和文档字段。
- 地址白名单在 `shared/hosted-mcp.ts` 的 `HOSTED_MCP_ENDPOINTS`。按完全相同的 https 地址识别应用，地址不能带查询参数、片段或用户信息，传输固定为 streamable HTTP。
- 连接流程都在 `src/components/McpServersPanel.tsx`：点「连接」打开官方密钥平台，粘贴 Token 后以 `Authorization: Bearer` 请求头调用 `POST /api/mcp/servers`（先不启用），再 `POST /api/mcp/servers/:name/test`，通过后启用；断开即 `DELETE`。没有托管应用专用的服务端路由。
- Token 由服务端换成 `credential:<id>` 引用再写 `config.json`，值存在加密的 `logins.json.enc`，只在测试、启动和调用时解析（`server/credential-store.ts`、`server/vault/mcp-keys.ts`）。
- 通用 MCP 服务器支持 stdio、http、sse，请求头、环境变量和 OAuth 客户端密钥同样封存（`server/mcp-registry.ts`、`server/mcp-oauth.ts`）；JSON 导入口关闭。
- 应用窗口是 `src/components/PluginsPanel.tsx`，胶囊为「全部」「本机 AI 应用」「已连接」「MCP 服务器」，搜索是对名称、关键词和描述的子串匹配。上游的分类与虚拟网格代码（`src/lib/app-catalog.ts`、`src/components/app-tile-window.tsx`）已无引用。
- 新增一个托管应用要改 9 处：`shared/hosted-mcp.ts`、`src/lib/hosted-mcp-apps.ts`、`src/locales/en.json`、`src/locales/zh.json`、`src/locales/source-hashes.json`、`src/lib/hosted-mcp-apps.test.ts`、`src/components/McpServersPanel.hosted.test.ts`、`server/routes/mcp-servers.test.ts`，以及 `UX-CONTRACT.md` 和 `DESIGN.md` 的说明。卡片、搜索、已连接筛选和 Bot 访问权限都由表派生，界面组件和路由不用改。
- Whop、Agentcard、AgentMail、Vapi、Telnyx、AgentPhone、BubblaV、Higgsfield、X、Postiz 已下线，接口返回 410（`shared/retired-connected-apps.ts`、`server/routes/retired-apps.ts`）。Composio 目录不再请求，后端模块已删除。

### 1.2 应用与 Bot 的关系、工具上限

- 连接属于工作区，存在 `config.json` 的 `mcpServers`。`bot.mcpServers` 为空表示该 Bot 可用全部已启用的服务器（`src/lib/mcp-servers.ts`），否则只可用列表里的；`toolScope` 可以细到 `mcp:<server>:<tool|*>`。
- 服务器可以带 `bot` 字段，表示只属于那个 Bot（例如密钥是它自己的），其它 Bot 看不到。
- 数量上限：每个 Bot 20 个服务器、全局 100 个（`server/mcp-registry.ts`，另在 `server/routes/bot-patch.ts`、`server/routes/bots-create.ts`、`server/team-setup-requests.ts` 限制每个 Bot 的列表）；每轮最多挂 32 个（`server/drivers/chat-mcp-tools.ts`，数量含内置工具，超过即抛错，这一轮失败）；每次请求 128 个工具（`shared/tool-budget.ts`）。
- 每一轮都会启动全部选中的服务器，Pi 运行时等全部就绪才开始，回合结束全部关闭。远程服务器启动超时 30 秒（`server/mcp-http.ts`）。
- 目录模式：远程 URL 服务器的工具超过 40 个或 100k 字符时，代理把 `tools/list` 换成 `search_tools`、`describe_tool`、`call_tool` 三个工具（`server/mcp-directory.ts`、`server/mcp-remote-proxy.ts`）。stdio 服务器没有目录模式。超过 128 个工具后溢出的服务器并入一个跨服务器目录 `mcp_search_tools`、`mcp_describe_tool`、`mcp_call_tool`。没有覆盖全部已连接服务器的机制。
- 审批：自定义 MCP 工具不预先放行，每次调用都询问，除非有已保存的授权；完全访问模式跳过询问。访客等受限回合强制询问且不保存授权，部分回合不挂自定义 MCP。
- 模板：16 套模板的 `requirements.apps` 均为空（`server/team-templates.json`）。包格式支持按 Bot 的 `connections`，导入后成为该 Bot 的 `mcpServers`，服务器默认停用（`server/package-import.ts`）。

### 1.3 消息渠道与路由

- 没有第三方 IM 渠道，也没有渠道框架。代码里的 channel 指多 Bot 群聊（`server/routes/channels.ts`）。
- Slack 只用于上游 Cloud 角色，经外部的 Admin 服务转接，只传文本。对外的 Bot API 已下线，返回 410（`server/routes/retired-bot-api.ts`）。
- 本地程序可用的入口：`POST /api/bots/:id/messages`（需要 `client` 范围的会话）返回 202 回执，回复用 `GET /api/threads/:id/job` 长轮询或 `GET /api/events` 的 SSE 帧获取。
- 进程内的接缝：`acceptDirectSend`（在 `server/routes/bot-messages.ts` 声明）、`startTurn` 和事件总线上的 `turn.completed`。三者是 `server/index.ts` 的模块私有成员，要像 `createBotMessageRoutes` 那样经依赖对象传出去。
- 每个 Bot 只有一条主聊天。发送时不带 threadId 就落到这条，所以外部来源和桌面窗口共用一段历史。
- 路由：服务端没有「不带 Bot 名字的消息该给谁」的机制。Bot 要么在路径里被点名，要么由接待它的 Bot 用 `coordinate_bots` 转交（1 到 4 个接收者，结果回到发起者），要么由多 Bot 群聊的「自动」应答者挑选（决策模型，`server/decider/room-routing.ts`）。在自己的聊天里 @另一个 Bot 不会唤醒它，只会给 Bot 加一行「需要时用 coordinate_bots」的提示。
- 名单：Pi 运行时的每轮提示带 `[TEAM ROSTER]`（`server/peer-roster.ts`），另有 `list_bots` 工具。
- 内置的「AI Bot」在悬浮岛里称「主 Bot」，服务端没有给它应答角色（`shared/default-bot.ts`）。「总BOT」是被提示为统一联系人的角色（`server/chief-of-staff.ts`）。
- 并发：回合进行中再来一条消息，引擎支持则转入当前回合，否则排队到回合结束。
- 例行任务结果、收件箱、审批和提问都只落在应用内，没有外送目标。

### 1.4 浏览器、技能与本机操作

- 内置浏览器由 agent-browser 经 CDP 驱动 Chrome，运行在宿主机上（`server/browser-engine.ts`、`server/browser/tools.ts`）。上传下载可用。
- 登录状态存在宿主机磁盘：每个会话一个 Chrome 配置目录，加一份加密的 Cookie 和 localStorage 文件。空闲 10 分钟关闭后保留，删除 Bot 或配置才清除。
- 会话标识：Bot 自己的浏览器是 `bot-<id>`；命名配置（最多 20 个）可以被多个 Bot 共用，共用配置即共用登录（`server/bot-browser-profile.ts`、`shared/browser-mates.ts`）。默认每个 Bot 独立。提示词无论用哪种配置都写「你有自己的浏览器」。
- 登录交接：在浏览器面板里点击或按键即接管，交还后 Bot 继续；`request_sign_in` 卡片；`fill_login` 代填密码和验证码，Bot 看不到内容。
- 「我的 Chrome」可以附着到用户正在运行的 Chrome。仅桌面可用，要求 Chrome 144 以上并开启远程调试，不保存状态。
- 技能由 `manifest.json` 和 `SKILL.md` 组成，只作为指令加载，可以带文本脚本，不能携带 MCP 配置；按 Bot 启用，有触发词和所需能力字段（`server/skill-library.ts`、`server/skills.ts`）。
- 本机屏幕控制（cua-driver）可用，但本分支没有验证过真实操作。项目不做反检测和验证码识别，Windows 上的无人值守回放已停用。

## 2 对标 Grok Bot

依据 Grok Bot 官方文档和更新日志（2026-11-28 读取）。

- 一个应用是一个或多个 MCP 服务器，加上附带的技能和设置项。
- 连接方式有浏览器 OAuth、API Key 和本机运行三种；一个服务可以有多个账号。
- 连接是账号级的，个人的 Bot 共用；团队 Bot 可以为每个连接器选择个人账号、共享账号或 Bot 自己的账号。
- 每个工具可以设为总是允许、自动审查、需要审批或禁用；只读工具算作读取。
- 有连接器时优先用连接器。Bot 落到某个服务的登录页而该服务有连接器时，会改为提供连接器。
- 用户提到未连接的服务时，Bot 给出连接卡；连接完成后接着做原来的事。
- 没有连接器的网站在共用的电脑上用浏览器操作。需要登录时暂停，用户接管；内置常用出行、点餐、购物、快递网站的指南；登录和银行卡在账号级保管；撤不回的动作要有用户同意；网页里藏着针对智能体的指令时告诉用户并且不执行。
- 渠道有 Slack、Microsoft Teams、X Chat、邮件和手机应用。说 Bot 的名字可以唤醒它，Bot 之间可以转交。
- 个人 MCP 服务器的上限是 100 个。内部如何压缩工具列表没有公开。

## 3 外部平台事实

核实日期 2026-11-28 至 11-29。「已核实」表示读过官方文档或官方仓库的正文；「据摘要」表示只看到官方页面的搜索摘要。两类结果动手前都要重查。

| 服务 | 事实 | 核实 |
| --- | --- | --- |
| 飞书 MCP | 有远程调用（推荐，个人授权，目前只覆盖云文档，多维表格和日历在计划中）和本地调用（`@larksuite/cli`，覆盖全部开放接口，支持 streamable 模式和 `--tools` 精简）两种模式。远程端点和授权细节未读到 | 已核实 |
| 飞书机器人 | 官方 `@larksuiteoapi/node-sdk` 的 `WSClient` 用长连接接收事件，只需出网，不需要公网 IP；事件 `im.message.receive_v1`；卡片按钮回调走同一连接；权限 `im:message`、`im:message:send_as_bot`；要发布版本 | SDK 用法及隔离私聊收发已核实，真实账号待验收 |
| 微信 | 官方插件 ClawBot 灰度中。腾讯的桥接包 `@tencent-weixin/openclaw-weixin` 是 MIT 开源的 OpenClaw 渠道包，仓库里有给开发者的协议文档，见 5.8 | 已核实 |
| QQ | 官方 `@tencent-connect/qqbot-nodejs@1.0.6` 支持 WebSocket；本轮已验证 C2C 事件与被动回复的 SDK／隔离链路，具体账号权限、审核与平台配额需真实账号核实 | SDK 与隔离私聊收发已核实，真实账号待验收 |
| 高德地图 | 官方 MCP，Streamable HTTP 地址 `https://mcp.amap.com/mcp?key=…`，密钥在网址参数里；也可用 `npx -y @amap/amap-maps-mcp-server`，密钥走环境变量 `AMAP_MAPS_API_KEY`。12 个工具：地理编码、逆地理编码、IP 定位、天气、骑行、步行、驾车路径规划、POI 搜索等 | 已核实 |
| 高德打车 | 另一个地址 `https://mcp.amap.com/rest/amap_car/dev/mcp?key=…`，用高德 Web 服务 Key。工具 `get_taxi_service`、`confirm_order`、`cancel_order`、`query_orders`。下单前要确认车型；下单走用户在高德 App 签约的免密支付，前提是开启录音录像授权和免密支付 | 已核实 |
| 滴滴 | 官方 Streamable HTTP MCP，生产地址 `https://mcp.didichuxing.com/mcp-servers?key=…`，个人账号激活 MCP Key。工具含 `taxi_estimate`、`taxi_generate_ride_app_link`、`taxi_create_order`、`taxi_query_order`、`taxi_cancel_order`、`taxi_get_driver_location` 及地图查询。App 跳转与直接下单是不同能力，实际权限依账号 | 12-01 已读[官方文档](https://mcp.didichuxing.com/api)，真实账号未调用 |
| 百度网盘 | 有官方 MCP，约 18 个工具，要注册应用并授权 | 据摘要 |
| 语雀、腾讯文档 | 有官方 MCP（语雀是 npm 包 `yuque-mcp`） | 据摘要 |
| 钉钉、企业微信 | 钉钉有 MCP 广场和官方 `open-dingtalk/dingtalk-mcp`；机器人支持 Stream 长连接。企业微信智能机器人支持 WebSocket 长连接，另有可用 CLI 和 MCP 调用的 AI 开放能力 | 据摘要 |
| 支付宝、京东 | 支付宝的支付 MCP 和京东的海纳 MCP 面向商家或合作方 | 据摘要 |
| 阿里云盘、夸克网盘、微博 | 没有发现官方 MCP，只有第三方实现 | 据摘要 |

## 4 应用目录（拟定）

### 4.1 目录定义

- 目录移到 `shared/`，前端和后台共用。现在后台只按地址认识应用，提示词、权限和连接卡都没法写出应用名。
- 每个应用一行，字段在现有基础上增加：
  - `names`：中文名、英文名和常用叫法，用于搜索。现在名称不翻译，搜索只做子串匹配。
  - `category`：分类。2026-12-02 当前界面采用公司、出行、餐饮、邮件、本机 AI、MCP，具体实现见第 13 节；不为尚未接入的应用增加空分类。
  - `connect`：连接方式，见 4.2。
  - `toolPreset`：默认只开放的工具子集。每个应用只开一部分工具，可以省出工具名额。
  - `risk`：`read`、`write`、`transaction` 三档。`transaction` 见 4.4。
  - `runsOn`：远程，或本机。
- 应用标识继续兼作 MCP 服务器名，要符合服务器名的命名规则并避开保留名。
- 固定应用列表和文案的测试改为读取目录，不再逐个写死应用名。

### 4.2 连接方式

| 方式 | 用途 | 现状 | 要做 |
| --- | --- | --- | --- |
| 远程 MCP，粘贴密钥 | 官方提供托管 MCP 的服务：麦当劳、瑞幸、高德、滴滴、百度网盘 | 有，密钥固定放 `Authorization: Bearer` | 支持请求头名和网址参数名可配，见 4.3 |
| 远程 MCP，浏览器授权 | 提供 OAuth 的托管 MCP | 流程已有，没有应用在用 | 不变 |
| 官方本地 MCP 包，预设 | 飞书办公工具（pending）；钉钉、语雀已取消接入 | 可以手动填命令添加 | 飞书方案暂缓，待用户重新确认后再设计预设 |
| 自建连接器 | 有官方接口但没有可用 MCP 的平台 | 邮件连接器和 OAuth 流程可以照着写 | 本需求不做，留给后续 |

飞书办公工具与本地包方案为 pending，见业务正文的范围调整；暂不安装或接入相关包。

### 4.3 密钥放网址参数

- 高德的密钥在网址里，而现在的规则要求地址完全固定、不能带参数。
- 拟定：密钥和现在一样存成密钥库引用；地址在启动和调用时由后台拼接；服务器列表、测试结果和日志里只出现去掉参数的地址。
- 12-01 实施选择：保存地址保持无参数，仍只按固定 HTTPS 地址识别，拒绝带查询、片段或用户信息的地址冒充官方卡片。`server/ride-mcp.ts` 在私有传输时将解析后的 Bearer 密钥转换为 `key` 参数；不在配置、公开列表或进程参数里拼接密钥网址。携带密钥的请求不跟随重定向。
- 高德的地图和打车是两个地址、两张卡片，可填同一个 Web 服务 Key；两张卡片分别连接和删除自己的凭据，不联动修改另一张卡片。

### 4.4 交易类工具

- `risk` 为 `transaction` 的工具（下单、支付、取消）每次调用都出确认卡，不能设为总是允许，访客和 IM 来源的回合也一样。
- 确认卡写明关键信息：打车写起终点、车型和预估价。
- 下单前 Bot 必须先把方案给用户看。高德打车的流程是先 `get_taxi_service` 规划和估价，用户确认车型后才 `confirm_order`。
- 前提条件不满足时（例如未签约免密支付）说明缺哪一步，不重试下单。

### 4.5 按需查找工具

现状的问题在 1.2：每轮启动全部服务器，超过 32 个这一轮失败。拟定的做法：

- 每个已连接服务器缓存工具清单，在连接、测试和定期刷新时更新。
- 每轮直接挂载的只有内置工具和常用工具（最近调用过的，或目录里标为常驻的）。其余工具通过一个覆盖全部已连接服务器的目录提供给模型，沿用现有的 `mcp_search_tools`、`mcp_describe_tool`、`mcp_call_tool`。
- 调用 `mcp_call_tool` 时才启动对应的服务器，回合结束关闭。
- stdio 服务器一并纳入目录。
- 审批和权限不变：审批卡显示「应用名 · 工具名」；按 Bot 关闭的应用和只属于某个 Bot 的连接照旧过滤；访客回合不挂自定义 MCP 的规则照旧。
- 全局 100 个服务器的上限保留，每个 Bot 20 个的上限和每轮 32 个的上限取消。
- 涉及的文件：`server/mcp-registry.ts`（数量校验）、`server/drivers/chat-mcp-tools.ts`（挂载布局、启动和 32 上限）、`server/mcp-directory.ts`（目录范围）、`server/drivers/pi-agent.ts`（传入工具预算和后台启动）、`docs/custom-mcp-servers.md`。

### 4.6 应用与 Bot

- 新连接的应用默认所有 Bot 可用，新 Bot 默认可用全部已连接应用，与 Grok 一致。
- 「按 Bot 挑选」改成「按 Bot 关闭」：默认全部，关闭的是例外。
- 只属于某个 Bot 的连接保留。

### 4.7 Bot 主动提供连接

- 用户提到目录里有、但还没连接的服务时，Bot 给出该应用的连接卡；连接完成后接着做原来的事。
- Bot 落在有已连接应用的服务上时优先用应用，没有才开浏览器。
- 这两条写进提示，依赖 4.1 的前后端共用目录。

## 5 消息渠道（拟定）

### 5.1 渠道宿主与适配器

- 后台新增消息渠道宿主，建议命名 `im-channels`，避开现有的 `channels`（多 Bot 群聊）。
- 宿主在 `server/index.ts` 组装时拿到 `acceptDirectSend`、`startTurn` 和事件总线。
- 适配器接口：`start`、`stop`、`status`，入站消息，出站的文字、媒体和卡片，以及能力声明（是否支持按钮、主动通知、群聊）。
- 入站消息统一成一种格式：渠道、平台用户标识、会话标识、是否群聊、文本、媒体、回复目标、时间。

### 5.2 路由

连接渠道时只填平台凭据，不选 Bot。谁来应答按下面的规则，随时可改：

| 场景 | 应答者 |
| --- | --- |
| 私聊的第一句话 | 接待 Bot |
| 之后继续聊 | 这个账号在这个渠道上一次对话的 Bot |
| @另一个 Bot 的名字，或点「切换 Bot」 | 被点名的 Bot，之后成为当前 Bot |
| 群里 @机器人 | 带了 Bot 名字给那个 Bot，否则给接待 Bot |
| 接待 Bot 判断该找别人 | 它用 `coordinate_bots` 转交，结果带回来 |

- 「当前 Bot」按平台账号和渠道记。当前的 Bot 被删除时回到接待 Bot。
- 转交和切换的区别：转交是在接待 Bot 的对话里问专家，记录留在接待 Bot；切换是直接和那个 Bot 对话，延续它自己的记忆。
- 当前三家首版消息投递到该渠道、账号与所选 Bot 的专属受限会话，不投递到桌面主聊天，带新的 sendId 和「用户在场」标记。回复在该回合的 `turn.completed` 之后读出。
- 接待 Bot 用哪个见业务正文的待确认决定第 1 项。
- Grok 的做法是说 Bot 名字可以唤醒它，Bot 之间可以转交；团队 Bot 可以各自单独加到 Slack。国内平台一个应用就够，靠名字路由。

### 5.3 配对与权限

- 第一次出现的平台账号进入待配对：只收到配对提示，Bot 回一个 6 位配对码，5 分钟内有效，只能用一次。
- 用户在电脑上的「消息渠道」页确认后，这个账号成为所有者或成员。
- 从 IM 来的回合按受限方式执行：敏感操作必须确认，不沿用桌面上保存的授权。
- 群聊里不输出用户的私密信息。

### 5.4 出站消息与卡片

- 长任务先回执，做完再回结果。QQ 首版合并最终文本并限制长度，不持续发送进度；账号实际可用的被动回复次数与有效期仍需平台验证，不将早期摘要中的配额当作实现契约。
- 需要确认的事项（审批、提问）送到发起对话的渠道。支持按钮的平台用按钮，其它平台降级为回复序号或「是 / 否」。回答带一次性令牌，只有发起对话的账号能答，超时与桌面端一致。
- 媒体：收到的图片和文件先上传为对话附件；发文件先上传到平台再发送。

### 5.5 主动通知

- 例行任务结果和「需要你确认」只发给已配对的账号。
- 平台不接受主动发送时，排到用户下次发消息再送。

### 5.6 设置页

- 「消息渠道」页每家一张卡片：状态、凭据、已配对的账号、每个账号的默认 Bot。
- 启动时自动恢复各渠道，断线自动重连，状态在卡片上可见。

### 5.7 飞书

- 前提：用户建一个团队并创建企业自建应用，开启机器人能力，「事件与回调」的订阅方式选长连接，添加 `im.message.receive_v1`，开通 `im:message` 和 `im:message:send_as_bot`，发布版本。
- 凭据：App ID 和 App Secret，存密钥库。
- 实现：官方 Node SDK 的 `WSClient` 接收事件，发送用即时消息接口；卡片按钮的回调走同一连接，审批和提问可以做成本地按钮。
- 能力：私聊、群聊 @机器人、图片和文件。
- 待核实：主动发消息的频率限制，个人建团队和应用的步骤。

### 5.8 微信

采用原生接入。腾讯的桥接包是 OpenClaw 的渠道插件，但仓库里的协议文档写明其它宿主可以直接接入，要求版本号以桥接包的版本开头，并举了别的智能体框架做例子。

- 传输：JSON over HTTPS，默认基址 `https://ilinkai.weixin.qq.com`。收消息是长轮询 `getupdates`，建议 35 秒一次；出错或超时按「继续等待」处理。游标 `get_updates_buf` 按账号保存。
- 登录：`get_bot_qrcode` 取二维码，在设置页展示；长轮询 `get_qrcode_status`，用户用微信扫码并确认；状态为已确认后保存 `bot_token`、`ilink_bot_id`、`baseurl`、`ilink_user_id`，全部存密钥库。可选手机数字校验。
- 请求头：`AuthorizationType: ilink_bot_token`、认证请求的 `Authorization: Bearer <bot_token>`、`X-WECHAT-UIN`，以及应用和版本头。`base_info.channel_version` 以桥接包版本开头，当前为 `3.0.0-beta-1/ai-bot-<应用版本>`；`bot_agent` 只用于日志归因。
- 发送：`sendmessage` 带入站消息的 `context_token`。
- 媒体：上传先取 `getuploadurl`，用 AES-128-ECB（PKCS#7）加密后上传；下载按 `encrypt_query_param` 解密。
- 输入状态：`getconfig` 取 `typing_ticket`，`sendtyping` 发送。
- 能力：私聊的文字、图片、语音、文件、视频。
- 风险控制：固定协议参考提交与版本；用真实账号做连通测试；各渠道独立连接／断开，失效时只停止该渠道。
- 未知项：主动发送是否被接受、令牌有效期和刷新、频率限制、群聊、按钮。协议文档没有稳定性承诺，服务端有最低版本门槛。
- 第一版只做已配对私聊文字与追问答复，不实现主动通知、媒体或输入状态。
- 账号可用性：首版由宿主取得自绑定二维码，能否扫码授权由真实账号验证，不以是否有 ClawBot 菜单代替连通验收。为其他微信号代绑定的实名流程不在本轮范围。
- 不做：任何非官方的微信自动化；让 Bot 读写用户的微信聊天或替用户给别人发消息，个人微信没有这类官方接口。企业微信接入已由用户取消。

### 5.9 QQ

- 前提：在 QQ 开放平台实名注册开发者，创建机器人，消息接收方式选 WebSocket。
- 凭据：AppID 和 AppSecret，存密钥库。
- 实现：官方 Node SDK 管理鉴权、WebSocket、心跳与重连；首版只接收 `C2C_MESSAGE_CREATE`，通过开放平台的 C2C 接口被动回复文字。群聊不在首版范围。
- 限制：主体可用范围、发布审核、主动消息和被动回复配额以真实账号的开放平台权限为准；未验证的早期摘要不作为固定配额。
- 待核实：真实账号权限与私聊收发、按钮、主动消息限额。官方扫码连接为 pending，暂不推进；当前只提供 App ID／App Secret。

### 5.10 钉钉与企业微信（已取消接入）

用户于 2026-12-02 取消两家接入，不再保留适配器实施任务或另立接入需求。第 3 节的相关调研仅为历史资料。

## 6 出行服务

| 应用 | Bot 能做什么 | 接入 | 注意 |
| --- | --- | --- | --- |
| 高德地图 | 找地点、路线规划、天气、周边搜索，12 个工具 | 远程 MCP，粘贴高德 Key | 密钥在网址参数里，见 4.3 |
| 高德打车 | 规划行程并估价，确认车型后下单；查订单、取消 | 另一个地址，同一个 Key | 交易类，见 4.4；前提是高德 App 里开启录音录像授权和免密支付 |
| 滴滴出行 | 估价、生成 App 打车链接、查订单和司机位置；直接下单取决于权限 | 远程 MCP，粘贴滴滴 MCP Key | 交易类，见 4.4；真实账号权限与支付流程仍待联调 |

- 这是第一批会产生费用的应用，4.4 的规则以它们为第一批适用对象。
- 出行和渠道配合：用户在外面时，叫车结果和行程进度要能推到微信或飞书。
- 12306、携程、航旅纵横、美团、饿了么、肯德基、星巴克没有查过。逐个确认有没有官方 MCP，没有的走第 7 节。

## 7 浏览器兜底

与 Grok 一致，不为网站建立卡片。做四件事：

| 要做的 | 现状 |
| --- | --- |
| 常用网站的内置指南：一份文字告诉 Bot 这个站怎么搜、怎么筛、哪一步停下问用户 | 技能机制已有，指南要逐个站点写和验证 |
| 登录交接：接管、扫码、交还 | 已有 |
| 新 Bot 默认共用浏览器登录 | 共用配置已有，默认仍是每个 Bot 独立 |
| 有已连接的官方应用时优先用应用 | 待写进提示，见 4.7 |

把共用配置设为默认要做的事：

- 新 Bot 的默认浏览器配置指向一个工作区级配置（`server/new-bot-defaults.ts`）。
- 提示词和「自己的浏览器」字样按是否共用来写（`server/browser-engine.ts`、`server/browser/prompt.ts`、`server/bot-browser-profile.ts`）。
- 团队云上每个成员仍各有一份（`server/browser/audience.ts`）。
- 保留「独立浏览器」选项，给需要隔离的账号用。

不做无人值守下单，付款前停下等用户确认。

## 8 待核实清单

仅在用户确认进入实施后核实；pending 项暂停调研，已取消项目不再作为待核实任务。

| 项 | 为什么要核实 |
| --- | --- |
| 滴滴真实账号权限、直接下单与支付流程 | 鉴权和工具文档已核实，仍需个人 Key 做真实只读调用；不以模拟订单当作支付验收 |
| 高德 Key 的申请条件、个人能否申请、配额 | 决定卡片里的指引文案 |
| 飞书办公工具的端点、授权方式 | pending；恢复实施前再核实 |
| 飞书主动发消息的频率限制、个人建团队和应用的步骤 | 决定 5.7 的实现 |
| 微信：真实账号扫码与校验、私聊收发、令牌有效期、频率限制；主动发送与按钮 | 协议与隔离链路已验证，仍不能替代真实账号可用性验收 |
| QQ：真实凭据与私聊权限、主体可用范围、审核、被动回复配额、按钮和主动消息 | SDK 与 C2C 接口已隔离验证，具体账号能力待验收 |
| 12306、携程、航旅纵横、美团、饿了么、肯德基、星巴克、百度地图、腾讯地图 | 是否有官方 MCP |
| 天气、快递、翻译、搜索、Gitee、云厂商、行情、智能家居各类服务 | 是否有官方 MCP |
| 百度网盘的接入细节 | pending；恢复实施前再核实，历史材料只有摘要 |

## 9 首批卡片的当前实现（2026-12-01）

- 三张出行卡片按用户补充要求使用官方 App Store 原图，高德两项共用高德图标；原图与来源随项目保存，界面本地加载。
- 新增高德地图、高德打车、滴滴三张卡片。仍由现有 `HOSTED_MCP_APPS` 表派生搜索、已连接筛选和 Bot 访问权限，没有搬迁目录、恢复分类或放大工具上限。
- 复用现有加密凭据引用及 `Authorization` 密钥输入契约。在 `server/ride-mcp.ts`、HTTP 客户端与 Cloud 凭据代理的私有边界转换为官方 `key` 参数；公开地址保持固定，查询参数不参与官方卡片识别。
- `confirm_order`、`cancel_order`、`taxi_create_order`、`taxi_cancel_order` 的确认同时由聊天工具视图、会话审批和宿主 `autoVerdict` 强制执行。Full 不能自动答复，已有会话／工具授权不能复用；确认卡不提供总是允许。
- 原生 CLI 的远程代理拒绝直接交易；三张新卡片在 Claude CLI 和 Cloud 凭据代理路径下也走该传输。其它自定义 MCP 的原生连接方式保持原样。
- 主 Bot 的确认卡沿用现有工具参数展示。第 4.4 节的出行专用摘要（起终点、车型、预估价）和真实平台账号前提仍需在真实接口联调时完善，不把通用确认卡视为完整的出行产品验收。
- 真实账号只读调用、真实订单与支付、部署、发布均未执行。隔离验证与外部事实分别见 [qa.md](qa.md)，剩余范围见 [tasks.md](tasks.md)。

## 10 飞书首版的当前实现（2026-12-01）

- 官方 SDK 固定 `@larksuiteoapi/node-sdk@1.77.0`，`WSClient` 接收 `im.message.receive_v1`，`im.v1.message.reply` 回复。按需加载 SDK；生产域名固定飞书。测试入口只能由环境变量指向 `http://127.0.0.1:PORT`，用户配置不能改变域名。
- 凭据通过新增 `im-channel` 类型存入现有加密保险库，App ID 与 Secret 作为一个可替换凭据保存；`im-feishu.json` 只保存引用、账号／Bot／线程映射、去重标识和出站／在途任务状态，文件权限 0600。Secret 不回传、不回填设置表单。
- 管理接口在 `/api/im-channels/feishu`，仅所有者／管理员可读写。团队工作区拒绝并隐藏入口；服务身份和普通成员不可配置或配对。
- 只接收用户发来的私聊文字；每条最多 12,000 字符。首见账号只收到六位配对码，五分钟有效、一次使用；每账号三十秒内不重复挑战。最多 20 个配对账号、100 个待配对账号。
- 接待 Bot 默认为已有主 Bot；连接凭据不绑定 Bot。账号可指定 Bot，或用 `/bot 完整名称` 切换；目标失效时回到接待／主 Bot。每账号每 Bot 独立线程并持久化，不混用桌面主聊天。单个账号按顺序执行，最多十条在途／待处理消息。
- 线程持久保存 `imChannel: "feishu"`，复用现有外部请求的隔离执行边界：强制 Ask，电脑、Shell、MCP、应用工具、其它会话和管理接口均不开放，也不继承桌面 Full 或保存的授权。首版不是远程执行入口。
- 长任务先回执，回合结束后取最终文字；原生追问转成文字，通过 `answer 八位答复码 答案` 回答。答复码绑定账号、线程、请求，十五分钟有效、一次使用。宿主亦校验 allow／deny 的请求类型，但首版没有开放应用工具审批执行。没有永久／会话授权。
- 最近 5,000 个入站消息标识落盘去重。出站回复落盘，按 3,000 Unicode 字符切段（最多 36,000 字符），每条沿用同一 UUID；失败最多五次，每十五秒重试，设置可手动重试。中断／重启不会重新执行不确定的 Bot 任务，只补发检查会话的提示；这不是跨平台 exactly-once 承诺。
- 启动恢复连接，网络断线交由 SDK 重连；断开移除凭据及账号映射，解除配对后该账号重新进入配对流程。已有会话记录保留供所有者查看。
- 第 5 节的群聊、媒体、原生按钮、主动通知、转交、连接应用工具、团队、微信和 QQ 均未作为首版完成。真实自建应用权限、发布版本与真实收发仍需用户在设置填写凭据后验收。

## 11 微信与 QQ 首版的当前实现（2026-12-02）

### 共用私聊宿主

- `PrivateMessageChannel` 承接原飞书宿主，按 `feishu | weixin | qq` 区分状态、凭据、配对码、一次性答复码、队列和线程。原 `im-feishu.json` 及加密凭据继续兼容；每家新增自己的状态文件，不迁移桌面主聊天。
- 三家均复用第 10 节的私聊文字、配对、接待／账号 Bot、切换、Ask 专属线程和受限执行。账号最多 20 个，待配对最多 100 个，每账号最多十条在途／排队；入站消息最近 5,000 个标识去重。群聊、机器人和媒体事件不调用 Bot。
- 文字回执、追问和最终回复走持久出站队列；失败最多五次、间隔十五秒，支持手动重试。重试保留原 UUID 和 QQ 序号；中断任务仅补发检查记录的提示，不重跑不确定的任务，也不承诺跨平台 exactly-once。
- QQ 最终文本上限 3,000 Unicode 字符，超出时保留「完整回复请在 AI Bot 中查看」提示；飞书／微信上限 36,000，按 3,000 切段。该值是首版应用限制，不代表平台最大配额。
- 管理接口分别为 `/api/im-channels/{channel}`；微信增加 `/login` 与 `/login/pin`。仅所有者／管理员可读写，团队拒绝，服务身份不能配置、扫码或配对。公开状态不回传 Secret、微信令牌、上下文或游标。
- 设置每家独立展示连接、接待 Bot、配对、账号 Bot、解除配对、重连和失败回复重试。离开设置取消未完成的扫码；表单保存后清空秘密字段。中英文及深浅外观沿用现有设置组件。

### 微信原生协议

- 参考腾讯 `openclaw-weixin` 提交 `ffc7ae1686e84da944579af37f4fbef522183688` 的协议，协议版本 `3.0.0-beta-1`；不启动 OpenClaw。二维码使用 MIT 的 `qrcode-generator@2.0.4` 在本机生成 GIF，不从第三方加载图片。
- `get_bot_qrcode?bot_type=3` 使用 `{local_token_list:[]}` 申请自绑定二维码。仅公开本机登录 ID、状态和图片；轮询二维码标识留在服务内存。支持扫码、手机数字校验、取消、五分钟超时、失效和重定向状态；不实现为他人代绑定。
- 扫码完成后校验并加密保存 `bot_token`、Bot／用户标识与基址。生产请求只允许受信微信 HTTPS 源，不带用户信息、端口或路径；禁止 HTTP 自动重定向，协议重定向主机另行校验。测试端点只能由严格 loopback 环境变量提供。
- `getupdates` 长轮询，按账号加密保存游标；先接收入站事件，再保存批次游标。暂时错误退避，过期错误 `-14` 停止接收，需重新扫码。`message_id` 的 uint64 数值通过 Node 24 的 JSON reviver 原文保留，避免精度碰撞。
- 只接受有上下文的用户私聊完整文字。每个账号的 `context_token` 存加密保险库，回复时取回；解除配对和断开时删除对应上下文。`sendmessage` 使用稳定 `client_id` 和入站回复上下文。

### QQ 官方 SDK

- 固定 MIT 的 `@tencent-connect/qqbot-nodejs@1.0.6`。SDK 处理访问令牌、网关、心跳和会话恢复；宿主只订阅 C2C，过滤群聊、媒体、机器人与空消息。
- 设置中填写 App ID／App Secret，沿用加密凭据引用；公开状态只返回 App ID 和是否已保存。SDK 的日志回调不输出原始消息或凭据。
- `messageApi.sendRaw("c2c", ...)` 发送 `content`、`msg_type:0`、原消息 `msg_id` 与持久递增 `msg_seq`。同一出站重试保留序号，新回复或中断提示分配新序号。
- 官方参考插件中还有扫码方案，但其配套连接器 `@tencent-connect/qqbot-connector@1.2.0` 元数据为 `UNLICENSED`；本轮没有安装、移植或打包它。QQ 扫码不显示为可用功能。

以上本地实现已通过实际 Pi SDK、原生平台 SDK、Electron 和编译打包服务的隔离检查。真实微信／QQ／飞书账号、审核、平台配额、外部部署与正式发布尚未验收；完整范围中的其它能力仍按 [tasks.md](tasks.md) 跟踪。来源、版本和证据见 [qa.md](qa.md)。

## 12 CMO 办公连接迁移（2026-12-02）

本轮按用户选择迁移 WeLink、员工助手。W3／PIC、会议室预约不在本轮；New API 暂缓，CodeAI 留到开发工具统一接入。

- 来源为 `C:/Myself/vibe_coding/cmo_workbench` 的 CLI 适配、WeLink 工具白名单和 `WeclawContentClient`。复用并适配会议材料解析及场次核验，不读取该产品的数据库、对话、登录分区或缓存。
- `NativeOfficeConnections` 在 `/api/native-office/{welink|weclaw}` 提供状态、连接和断开；只有 owner/admin 可访问。仅个人 Windows 主机支持连接，服务身份、团队 Cloud 和其它平台不可配置。
- 连接先探测同机组件，也可指定存在的绝对程序路径，程序名必须为对应的 `welink-cli.exe` 或 `weclaw-cli.exe`。不下载安装二进制，不执行 shell 拼接命令。组件可能来自 CMO 的 vendor 或已安装的 WeClaw／员工助手；缺少时由用户提供组件路径。
- WeLink 先检查 CLI 登录；需要时在应用卡展示 CLI 输出的二维码字符块，启动 `auth login --env pro`。二维码只在内存，最多两分钟；关闭应用窗口、取消或断开会取消未完成授权。员工助手要求先在原组件中登录并展开悬浮面板，再读取 `whoami` 确认账号。
- 成功后注册固定名 `welink`／`weclaw` 的 stdio MCP。已占用同名配置时不覆盖。配置只包含代理路径、组件路径和绑定账号；运行时标志不存入凭据字段，Electron 代理启动时单独补 Node 模式标志。测试夹具端点只接受严格 loopback，真实连接不写入该参数。
- 使用现有 MCP 配置、策略、每 Bot 服务器权限和工具选择；断开删除该 MCP 项并阻止后续回合挂载，组件自身的登录保持由原组件管理。原生组件进程只接收 OS 路径、地区及代理环境，不接收 Bot 控制面或模型密钥。
- WeLink MCP 包含 `WELINK_HELP`、`WELINK_READ`、`WELINK_WRITE`。帮助按需返回命令、选项和示例；读取命令及选项有白名单，不能经参数改账号、环境、服务器或配置。日历时区和邮件格式选项按 CLI 的全局参数顺序放置。
- 每次 WeLink 调用先核对绑定账号；查询完成后再次核对，不一致则丢弃内容。写入后的账号变化或不明确回执标为 unknown，只能核对结果，不自动重试。单次执行超时与输出大小受限；读取截断明确标 partial。
- `WELINK_WRITE` 在主 Bot 聊天逐次确认，Full 与既有工具授权均不能跳过，确认卡不提供长期授权。原生 CLI 引擎直接启动的办公代理拒绝写入。未知返回不作为发送送达、审批生效或预约成功的证明。
- 员工助手 MCP 包含 `WECLAW_MEETING_CONTENT` 和 `WECLAW_TRANSCRIPT`，均只读。沿用 CMO 的账号前后核对、生成中／无权限状态、多场次候选、会议主键与开始时间核验、笔记录音附件核验和有限缓存。AI Bot 通过主题与日期、候选或已定位的会议 ID 读取，不把 CMO 待办 ID 当作可访问数据。
- WeLink 卡聚合消息、联系人、邮件、日历、会议和 OneBox，员工助手为独立卡；已连接计数不再重复计算背后的自定义 MCP 项。两张卡沿用既有 Bot 访问权限区，不新建 Bot 或消息渠道。WeLink 手机端与 Bot 对话入口不在本轮范围。

本轮只做本地实现与隔离检查，真实内网、真实 CLI 版本与账号仍需验证；正式安装包、部署、发布另行验收。

## 13 应用分类（2026-12-02）

用户要求参照 Grok Bot 整理当前应用，并明确 WeLink、员工助手放入「公司」。分类只影响应用窗口的浏览，不修改服务接入、账号或 Bot 权限。

| 分类 | 当前内容 |
| --- | --- |
| 公司 | WeLink、员工助手；OneBox 与企业邮箱等仍属于 WeLink |
| 出行 | 高德地图、高德打车、滴滴出行 |
| 餐饮 | 麦当劳、瑞幸咖啡 |
| 邮件 | Gmail 官方 MCP、普通 IMAP／SMTP 邮件；Gmail 追加规则见第 14 节 |
| 开发者工具 | GitHub 官方 MCP；追加规则见第 15 节 |
| 本机 AI 应用 | 已有七个 CLI 与四个桌面来源，继续分组 |
| MCP 服务器 | 已有自定义服务器管理与连接配置 |

- 全部与上述七类使用现有胶囊样式，窄窗自动换行；选中态使用 `aria-pressed`，不增加更多菜单或空分类。
- 远程卡片的 `category` 与现有 `HOSTED_MCP_APPS` 同行维护；办公、邮件和本机 AI 复用各自卡片，不搬迁到共用目录。
- 搜索限定所选分类；切换分类保留搜索文字，清空恢复该分类。「全部」恢复所有现有应用卡。
- 已连接按钮继续打开独立的全局已连接视图；点击分类退出该视图。保留原有已连接视图的搜索行为、全局计数和自定义 MCP 卡片，办公代理不重复计数。
- 完整 MCP 管理仅在其自身分类显示。本机 AI 和 MCP 仍保留既有设置跳转；分类不新建或删除连接，也不启用暂缓应用或消息渠道工具。
- 静态、定向 UI 和隔离 Electron 检查见 [验收记录](qa.md#应用分类2026-12-02)，部署和正式安装版另行验收。

## 14 Gmail 官方 MCP（2026-12-02）

- 用户指定 [Google 配置指南](https://developers.google.com/workspace/gmail/api/guides/configure-mcp-server)。固定端点 `https://gmailmcp.googleapis.com/mcp/v1`，不经过 Composio、IMAP 代理或 Codex 的 Gmail 连接。严格按 Google 源与路径识别特例，不将其它服务器自动按 Gmail 处理。
- 邮件分类展示 Gmail 与普通邮件两张卡。Gmail 复用托管 MCP、同地址识别、已连接计数、每 Bot 权限及工具选择，不重复出现在自定义服务器卡片。配置期间保持禁用，OAuth 与工具探测成功才启用。中英文、深浅主题、取消／Escape 清草稿与焦点恢复沿用现有卡片。
- 用户在 Google Cloud 启用 Gmail API 与 Gmail MCP API，创建桌面 OAuth 客户端，并启用 AI 智能体选项。在卡片内输入 Client ID 和客户端密钥，密钥由现有保险库加密保存，不回读到表单。客户端配置与账号授权分开；更改配置先禁用再重新授权。应用不代建项目或索取 Gmail 密码。
- 复用受保护资源发现、Google 发行方校验、PKCE S256、state、loopback 回调、Token 加密与刷新；请求 `access_type=offline`、`prompt=consent`，固定四项 scope：`gmail.readonly`、`gmail.compose`、`gmail.modify`、`gmail.settings.basic`。断开禁用服务器并撤销 Token，保留 OAuth 客户端配置；取消授权不启用工具。
- Google 使用 MCP `2026-07-28` 无状态传输：`server/discover` 代替 `initialize`；每次请求携带协议、客户端标识及 `elicitation.form` 能力 `_meta`，HTTP 携带 `Mcp-Method`，工具调用另携带 `Mcp-Name`。特殊工具名按规范用 `=?base64?...?=` 编码。兼容 JSON 与 SSE 返回；标准 MCP 服务器保持原握手及会话行为。对本机旧版 stdio 客户端转换握手和完成结果，不向 Google 发送旧初始化通知。
- Google 的 `input_required` 转为主 Bot 确认卡，展示提供方预览，仅允许 `ALLOW_ONCE` 或拒绝。Full 与保存的工具授权也不能自动批准该确认，不提供总是允许。宿主持有 opaque requestState，将原工具名和参数固定后续传 `inputResponses`；不接受模型伪造的恢复状态或永久授权，不把状态交给模型。只处理预期的 approval_choice 表单，未知表单拒绝。
- 等待确认期间暂停聊天 MCP 的调用倒计时，保留宿主确认超时和取消；无表单处理器的客户端拒绝操作。拒绝后返回停止指令，不自动换工具重试。Pi 路径已经实际隔离验证；未声称其它原生 CLI 的真实 Gmail 账号调用已验收。
- 测试传输替换仅在显式隔离 HOME 与 trace 下接受 loopback Google 夹具，覆盖真实 OAuth 管理器、stdio 代理、Pi 和 Electron；不访问正在使用的应用或邮箱。Google 真实公开接口仅探测发现、OAuth 元数据和工具 schema，共 30 个工具，不调用邮箱工具。实际检查及未验收项见 [qa.md](qa.md#gmail-官方-mcp2026-12-02)。

## 15 GitHub 官方 MCP（2026-12-02）

- 使用 GitHub 托管端点 `https://api.githubcopilot.com/mcp/` 与 PAT 的 `Authorization: Bearer …` 认证。用户在卡片仅粘贴 Token；网址和查询参数不含凭据，Token 由现有保险库加密保存。组织策略、仓库选择、权限和令牌有效期由 GitHub 管理。
- GitHub 是开发者工具分类的独立卡片，使用本地官方品牌原图。分类及搜索沿用已有胶囊；本机 AI 继续单独分组。连接、重试、取消／Escape 清草稿与焦点恢复、探测后启用、已连接计数和 Bot 权限均复用原流程。PAT 的说明作为该卡的配置文案，不改变其它卡片的说明。
- 只识别官方 HTTPS 源和 `/mcp` 路径，可带一个末尾斜线；查询、片段、用户信息、相似域名和多重斜线不标为官方卡。同地址已有 MCP 由原配置管理，重填 Token 保留非 Authorization 头的原值引用，包括 `X-MCP-Readonly` 和 `X-MCP-Toolsets`；不回读这些秘密值到界面。
- 工具由 GitHub 实际返回并按权限使用。默认工具集含 Issues、PR、仓库等；Issue 读写、评论、状态、负责人和标签按提供方工具支持。写入遵循当前 Bot 的普通 MCP 审批级别与保存授权，Full 仍按原规则执行。每 Bot 撤权在后续回合移除 GitHub 工具。
- 断开删除应用保存的 MCP 连接及 Token 引用，停止后续挂载；不宣称已撤销 GitHub 本身的 PAT。保留通用 MCP 高级配置入口，当前内置卡片采用 PAT，不承诺仅填 URL 就能 OAuth 登录。
- 官方远程 OAuth 需要预先注册 GitHub App／OAuth App，不支持动态注册；公开授权元数据已只读核实。当前卡片不代建 App、安装本地 GitHub MCP 二进制或复用其它产品的账号凭据。
- 隔离验证拦截官方源到显式 loopback，需独立 HOME 与 trace；实际 Pi SDK 调用合成 Issue，Electron 原生外链调用在该测试进程中记录，避免打开用户浏览器。真实 PAT、真实仓库写入及正式安装版另行验收，结果见 [qa.md](qa.md#github-官方-mcp2026-12-02)。

## 16 应用列表与详情页（2026-12-05）

- `PluginsPanel` 在现有弹窗内维护目录／详情状态，不新建路由或另一层弹窗。目录行复用 `AppCatalogRow`，每行一个原生按钮；点击不提交连接、断开或授权操作。
- 本机 CLI／桌面、托管 MCP、普通邮件、公司应用与已连接自定义 MCP 共用精简目录展示。详情复用各连接卡片的页面模式和原有状态／接口，不新增服务端连接逻辑；托管详情只挂载所选应用，避免隐藏表单或按钮进入详情。
- 目录在详情期间保留挂载、隐藏并设置 inert，返回恢复搜索、分类、滚动与焦点。详情单独挂载，返回卸载并沿用原表单草稿、授权取消和请求清理。无法聚焦原目录行时回到搜索框；关闭弹窗时原侧栏入口若已被响应式导航替换，聚焦当前可见应用入口。
- 详情保留原连接／断开、失败重试、模型读取、路径编辑、OAuth／扫码及 Bot 权限。配置、授权中的嵌套 Escape 优先于返回目录；Tab 可到达权限 disclosure 的 summary。自定义 MCP 的管理动作回到既有 MCP 管理分类，完整管理界面不改为目录行。
- 继续使用已有图标、主题 token、中英文和分类；目录不显示技术状态，详情保留真实说明。不存在的分享、技能、开发者信息不从参考图补造。隔离验收及未发布边界见 [验收记录](qa-app-details-20261205.md)。

## WeLink 登录维护与员工助手任务边界（2026-12-06）

- `configured` 表示仍有启用的绑定；WeLink 的 `connected` 仅在 CLI 报告原账号登录可用时成立。`auth` 只返回状态及检查时间，不返回平台凭据、诊断原文或变更后的账号。状态为 checking、ready、renewing、needs-login、client-closed、account-changed、unavailable。
- 主服务启动及每分钟主动检查。详情读取使用一分钟缓存，不推迟后台周期；主 Bot MCP 业务调用前强制检查。并发巡检和 Bot 调用共用同一绑定的检查与续期；取消单个等待者不取消其它请求，断开、禁用、换绑定及服务退出会停止维护并阻止旧客户端继续操作。
- User Token 过期且 Refresh Token 可用，或有效期不足五分钟时，通过 `im query-recent-conversation --count 1` 触发原 CLI 续期，前后复核 UID。状态检查最多十秒，续期最多三十秒。失败按三十秒起指数退避，最多十分钟；新凭据成功后清除旧过期退避。明确凭据失效改为需授权，后台不调用 `auth login`、员工助手代办登录或创建二维码。
- 读取工具返回错误且同一绑定成功恢复后，主 Bot 的 `ChatMcpClient` 只重试该次 `WELINK_READ` 一次；普通业务失败不重试。`WELINK_WRITE` 无论错误或未知回执都不重放，确认规则不变。独立原生 CLI 直接挂载的 stdio 代理保留账号核验和写入拒绝；不宣称该独立路径有主 Bot 的读取重试。
- 重新授权沿用原执行程序与 UID，只重新验证登录；不重新注册 MCP、不替换工具选项或 Bot 授权。账号不同继续拒绝，需先断开才可绑定新账号。详情用简短状态和原位按钮呈现，保存绑定不等于平台实时服务可达。
- 员工助手的 `agent task <text> --model …` 与 `compose <query>` 是任务／回答入口。当前 CLI 帮助不公开稳定任务 ID、结果查询、取消及会话读写参数，当前本机也没有可验证的员工助手服务。保留两项只读会议工具；任务委派、完整聊天管理及员工助手代办 WeLink 登录 pending，待取得真实服务与可验证契约后推进。二进制字符串中的 URL 或 session 字样不作为能力证明。

## 员工助手模型查询与任务下发（2026-12-07）

用户在补充 CLI 调研后确认接入。此增量取代上一节任务下发 pending 的范围，沿用「公司 → 员工助手」连接、账号及 Bot 工具权限；不新增应用卡或聊天渠道。本地实现及隔离验证完成，真实账号联调及发布另验，见 [专项验收](weclaw-agent-20261207.md)。

- 同一 MCP 保留 `WECLAW_MEETING_CONTENT`、`WECLAW_TRANSCRIPT`，增加只读 `WECLAW_AGENT_MODELS` 与非幂等 `WECLAW_AGENT_TASK`。连接和工具探测不提交任务。模型查询仅返回提供方、名称及模型 ID；前后均核对原绑定 UID。
- 任务参数仅含最多 8,000 字符的非空任务文字与可选 `providerID:modelID`，拒绝额外参数和 NUL；使用独立 argv 及 `--` 分隔，不接受任意命令、端点、项目或已有聊天参数。默认模型及执行上下文由员工助手决定，不能将此委派描述为原生 Coding Agent 的工作副本执行。
- `isNativeOfficeWrite` 将任务纳入现有办公写入硬确认：所有访问级别及已有授权均逐次确认，不保存会话或永久允许。主聊天工具链确认后才允许下发，原生 CLI 直接挂载路径拒绝任务。共享硬确认提示改为通用操作文案，原 WeLink／叫车规则保持。
- 提交前核对 UID，提交后再次核对；兼容真实 CLI 带框的 `User ID`、原 JSON 和普通文本输出。当前 CLI 回执完整且账号一致时，只返回 `accepted`、`completion: unverified`、Agent ID 与 trace ID，不将受理视为完成或最终结果。
- 启动 CLI 后遇错误、超时、取消、无法核验的回执或提交后账号异常，返回 `unknown` 且不自动重发；账号无法复核时不暴露回执 ID。停止等待不等于取消员工助手任务，未知提交需在原应用核对。
- 旧会议资料仍核验账号及场次，WeLink 维护规则保持。任务列表、进度、最终结果、取消、指定原聊天续聊、完整聊天管理和员工助手代办 WeLink 登录仍 pending；此增量不新增后台轮询或自动任务。

## 应用列表按标签分区（2026-12-07）

目录按公司、出行、餐饮、邮件、开发者工具、本机 AI 应用的标签顺序显示同名小标题，CLI／桌面保留为本机子组；已连接自定义 MCP 在末尾单独分区。只显示有匹配卡片的标题，无匹配沿用原空状态，已连接视图内的搜索继续查全部应用。复用单个 MCP 目录实例，分区及筛选不另建连接状态请求；MCP 列表失败保留公司／邮件原生卡与重试。目录行、权限、连接计数、详情返回时的分类、搜索、滚动和焦点保持原约定。本轮仅界面分组，未改变连接协议或发布状态。
