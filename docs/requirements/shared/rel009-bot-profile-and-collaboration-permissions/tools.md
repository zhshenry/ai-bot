# REL009 · Bot 工具与参数

[需求与任务](proposal.md) · [实际验收](qa.md)

## 数量与角色

默认基础 agents 目录：普通 Bot 44 → 46 项，总 BOT 50 → 47 项。不包含独立 MCP 服务、本机应用、图片、语音等按环境挂载的工具。没有新增工具名称；继续使用原有工具。真实 MCP 序列化目录由 `server/drivers/agents-catalog-goldens/profiles.json` 固定，源码与打包代理都参与回归。

此次涉及的基础能力不再以总 BOT 身份授权。保留的目录差异是既有 `retry_thread`；云电脑重置的跨 Bot 参数也保持原规则，它们均不属于此次资料／聊天／自动化／群聊对齐范围。

| 工具 | 当前参数与行为 |
| --- | --- |
| `list_bots` | 新增可选 `bot_id`。不传时返回同账号可联系 Bot 的名称、职务、SOUL 摘要、分组和状态；返回已有分组。传入时返回完整 SOUL 及头像配置。读取自己还返回对外展示简介、声音、通知和朗读；没有私有记忆字段。 |
| `propose_profile` | 所有 Bot 均可传 `for_bot_id`；跨 Bot 仅接受 `name`、`soul`。自己可改 `name`、`title`、`description`、`soul`、`cwd`、`notifications`、`speakReplies`。移除 `browserProfile`。新写入的展示简介最多 140 字；保持原存储键 `description`。 |
| `app_settings` | 使用既有 `find/get/set`。自己的 `bots.name/color/avatar/picture` 及 `bots.settings` 中的职务、展示简介、SOUL、通知、朗读、具体声音和语音留言偏好可写。必须是单个自己的 `botId`；不接受批量、其他 Bot、恢复载荷、执行权限或电脑权限。设置卡片可撤销。图片继续验证可信文件来源。`bots.sidebarHidden` 与 `sidebar.showHelper` 已退役，不能通过本工具隐藏 Bot。 |
| `session_search` | 新增显式 `scope: "account"`，可加 `bot_id`。检索同账号会话正文；再次带该范围及 `thread_id/message_id` 读取命中正文与附近正文。默认范围不变，不自动同步或扩展记忆注入。私有记忆、自动化执行记录、工具调用／输出、内部推理不返回。 |
| `trigger_info` | 保留 `action: "list"`、可选 `trigger_id`、`for_bot_id`、`include_address`。自己可读提示词与最近执行；别人仅返回白名单摘要：ID、种类、名称、启停、日程及下次运行时间。跨 Bot 地址读取被拒绝。 |
| `trigger/delete_trigger` | 移除写入用的 `for_bot_id`。旧式原始请求仍在服务端拒绝跨 Bot 写入，不因同组或总 BOT 放宽。 |
| `propose_model` | 移除跨 Bot 的 `for_bot_id`；只能修改自己的模型。 |
| `create_bot` | 所有 Bot 均可用可选 `section` 选择已有分组；省略时使用自己的分组。可复制同账号可读 Bot 的角色、SOUL 和模型。新建保持默认权限、工作区数量及每轮最多 4 个限制，不继承管理身份，不自动建组。 |
| `list_team_library` | 所有活跃 Bot 可读取原模板库，未增加创建或管理权限。 |
| `manage_room` | 所有活跃 Bot 可创建群聊或管理自己参与的同账号群聊。`member_bot_ids` 最多 6；服务端对创建、添加与替换后的最终人数再检查，包含创建者。保留忙碌／目标保护；成员变更必须保留自己。既有超限群允许减员，不自动删除成员。 |
| 已退役操作 | `list_team_setup`、`propose_team_setup`、`propose_bot_deletion` 对所有 Bot 隐藏且直接调用返回未知工具。原内部设置／删除请求返回 403；用户原界面操作保持可用。 |

## 数据边界

账号归属使用既有 `botOwner`，仍叠加可见范围和可联系规则，不按侧栏分组当作账号。完整人设及跨 Bot 聊天的主动读取不能从受限、外部驱动或群聊上下文发起；Team Cloud 仍检查会话实际归属和共享范围。当前本地夹具的实测不能替代多人真实账号的部署验收。

列表摘要取自 SOUL，不取对外展示简介。后者只作为展示资料保存，不注入 Bot 身份提示词或同事角色上下文；同账号 Bot 读取完整角色设定也不代表获得私有记忆、自动化正文或其他设置的修改权限。

内外参数区分：工具的目标 `bot_id` 映射到内部 `forBotId`，内部身份参数 `self/fromBotId/botId` 始终受原有令牌归属校验保护。不得通过放宽身份校验来实现跨 Bot 查询。
