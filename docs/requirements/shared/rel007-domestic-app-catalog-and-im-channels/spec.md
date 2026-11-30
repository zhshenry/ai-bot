# REL007 技术规则

[业务正文](proposal.md) · [分期与依赖](plan.md)。本文记录读码结论、对标结论、外部平台事实和拟采用的技术规则。读码在 2026-11-28 至 11-30 完成，只读未运行；并行改动会让行号漂移，所以只写文件名。「现状」是代码里已有的，「拟定」是本需求要做的。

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
| 飞书机器人 | 官方 `@larksuite/node-sdk` 的 `WSClient` 用长连接接收事件，只需出网，不需要公网 IP；事件 `im.message.receive_v1`；卡片按钮回调走同一连接；权限 `im:message`、`im:message:send_as_bot`；要发布版本 | 据摘要 |
| 微信 | 官方插件 ClawBot 灰度中。腾讯的桥接包 `@tencent-weixin/openclaw-weixin` 是 MIT 开源的 OpenClaw 渠道包，仓库里有给开发者的协议文档，见 5.8 | 已核实 |
| QQ | 开放平台机器人支持 WebSocket。个人主体暂不支持公开使用，只能自用。被动回复每条消息最多 4 次，60 分钟内有效。用户可以在 QQ 里关闭机器人的主动消息。上线要提交审核 | 据摘要 |
| 高德地图 | 官方 MCP，Streamable HTTP 地址 `https://mcp.amap.com/mcp?key=…`，密钥在网址参数里；也可用 `npx -y @amap/amap-maps-mcp-server`，密钥走环境变量 `AMAP_MAPS_API_KEY`。12 个工具：地理编码、逆地理编码、IP 定位、天气、骑行、步行、驾车路径规划、POI 搜索等 | 已核实 |
| 高德打车 | 另一个地址 `https://mcp.amap.com/rest/amap_car/dev/mcp?key=…`，用高德 Web 服务 Key。工具 `get_taxi_service`、`confirm_order`、`cancel_order`、`query_orders`。下单前要确认车型；下单走用户在高德 App 签约的免密支付，前提是开启录音录像授权和免密支付 | 已核实 |
| 滴滴 | 官方 MCP，地址 `https://mcp.didichuxing.com`，在滴滴开发者控制台创建 MCP Key。能力有规划出行、一键叫车、查订单和司机位置、自动支付 | 地址据摘要，文档未读 |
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
  - `category`：分类。建议先分办公协同、出行地图、网盘文件、生活服务、内容资讯、工具信息。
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
| 官方本地 MCP 包，预设 | 飞书全功能、钉钉、语雀 | 可以手动填命令添加 | 卡片里填 App ID 和密钥，应用代填命令和环境变量，密钥入库 |
| 自建连接器 | 有官方接口但没有可用 MCP 的平台 | 邮件连接器和 OAuth 流程可以照着写 | 本需求不做，留给后续 |

「官方本地 MCP 包」要在本机运行第三方 npm 包，见业务正文的待确认决定第 4 项。如果采纳，固定版本并校验，国内网络使用镜像，只对官方包做。

### 4.3 密钥放网址参数

- 高德的密钥在网址里，而现在的规则要求地址完全固定、不能带参数。
- 拟定：密钥和现在一样存成密钥库引用；地址在启动和调用时由后台拼接；服务器列表、测试结果和日志里只出现去掉参数的地址。
- 「这是哪个应用」的识别改为按去掉查询参数后的地址匹配。
- 高德的地图和打车是两个地址、两张卡片，共用同一个密钥。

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
- 消息投递到所选 Bot 的主聊天，带新的 sendId 和「用户在场」标记。回复在该回合的 `turn.completed` 之后读出。
- 接待 Bot 用哪个见业务正文的待确认决定第 1 项。
- Grok 的做法是说 Bot 名字可以唤醒它，Bot 之间可以转交；团队 Bot 可以各自单独加到 Slack。国内平台一个应用就够，靠名字路由。

### 5.3 配对与权限

- 第一次出现的平台账号进入待配对：只收到配对提示，Bot 回一个 6 位配对码，5 分钟内有效，只能用一次。
- 用户在电脑上的「消息渠道」页确认后，这个账号成为所有者或成员。
- 从 IM 来的回合按受限方式执行：敏感操作必须确认，不沿用桌面上保存的授权。
- 群聊里不输出用户的私密信息。

### 5.4 出站消息与卡片

- 长任务先回执，做完再回结果。QQ 被动回复每条消息最多 4 次，进度要合并发送。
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
- 请求头：`AuthorizationType: ilink_bot_token`、`Authorization: Bearer <bot_token>`、`X-WECHAT-UIN`，以及应用和版本头。`base_info.channel_version` 以桥接包版本开头，例如 `3.0.1/ai-bot-x.y`；`bot_agent` 只用于日志归因。
- 发送：`sendmessage` 带入站消息的 `context_token`。
- 媒体：上传先取 `getuploadurl`，用 AES-128-ECB（PKCS#7）加密后上传；下载按 `encrypt_query_param` 解密。
- 输入状态：`getconfig` 取 `typing_ticket`，`sendtyping` 发送。
- 能力：私聊的文字、图片、语音、文件、视频。
- 风险控制：固定跟随桥接包的版本；用真实账号做连通测试；整个适配器挂在一个特性开关下，出问题时只停用它。
- 未知项：主动发送是否被接受、令牌有效期和刷新、频率限制、群聊、按钮。协议文档没有稳定性承诺，服务端有最低版本门槛。
- 第一版只做有问必答，主动通知作为实验特性。
- 灰度：用户的微信里没有 ClawBot 插件入口就绑不上。
- 不做：任何非官方的微信自动化；让 Bot 读写用户的微信聊天或替用户给别人发消息，个人微信没有这类官方接口。工作场景走企业微信，不在本需求范围。

### 5.9 QQ

- 前提：在 QQ 开放平台实名注册开发者，创建机器人，消息接收方式选 WebSocket。
- 凭据：AppID 和 AppSecret，存密钥库。
- 实现：WebSocket 网关收事件，单聊和群聊 @机器人；发消息用开放平台的接口。腾讯开源了 `openclaw-qqbot`，可以参考实现。
- 限制：个人主体只能自用；被动回复每条消息最多 4 次、60 分钟内有效；用户可以在 QQ 里关闭主动消息；上线要审核。
- 待核实：按钮需要的权限，主动消息的具体限额，事件和接口的确切名称。

### 5.10 钉钉与企业微信

本需求只保留适配器位置。两家都有不需要公网 IP 的长连接：钉钉机器人用 Stream 模式，企业微信智能机器人用 WebSocket，并有官方 Node SDK。企业微信的长连接机器人需要管理员允许成员创建。

## 6 出行服务

| 应用 | Bot 能做什么 | 接入 | 注意 |
| --- | --- | --- | --- |
| 高德地图 | 找地点、路线规划、天气、周边搜索，12 个工具 | 远程 MCP，粘贴高德 Key | 密钥在网址参数里，见 4.3 |
| 高德打车 | 规划行程并估价，确认车型后下单；查订单、取消 | 另一个地址，同一个 Key | 交易类，见 4.4；前提是高德 App 里开启录音录像授权和免密支付 |
| 滴滴出行 | 规划出行、一键叫车、查订单和司机位置 | 远程 MCP，粘贴滴滴 MCP Key | 交易类，见 4.4；接入细节待核实 |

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

第 0 期逐项处理。

| 项 | 为什么要核实 |
| --- | --- |
| 滴滴 MCP 的鉴权方式、工具列表、支付流程 | 决定 4.3 和 4.4 的实现 |
| 高德 Key 的申请条件、个人能否申请、配额 | 决定卡片里的指引文案 |
| 飞书远程 MCP 的端点、授权方式 | 决定飞书文档能否走一行接入 |
| 飞书主动发消息的频率限制、个人建团队和应用的步骤 | 决定 5.7 的实现 |
| 微信：用户的微信有没有 ClawBot 插件入口；主动发送、令牌有效期、频率限制、按钮 | 决定 5.8 的范围 |
| QQ：按钮权限、主动消息限额、事件和接口名称 | 决定 5.9 的实现 |
| 12306、携程、航旅纵横、美团、饿了么、肯德基、星巴克、百度地图、腾讯地图 | 是否有官方 MCP |
| 天气、快递、翻译、搜索、Gitee、云厂商、行情、智能家居各类服务 | 是否有官方 MCP |
| 百度网盘、语雀、腾讯文档、钉钉、企业微信的接入细节 | 目前只有摘要 |
