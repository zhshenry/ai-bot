# WorkBuddy Desktop 本地对话增量

目标仍是连接本机 WorkBuddy 后，由获授权的 Bot 查看、读取并管理原会话。本轮已实现本地读取；原会话续聊、回复和停止尚未实现，不能将此增量称为完整会话控制。源码未发布，RC6 不包含这些改动。

## 当前能力

| 用户功能 | 本轮状态 | 边界 |
| --- | --- | --- |
| 查看会话 | 源码及隔离 Pi SDK 通过 | 只列当前 Desktop 账号、未删除的本地项目会话，保留原生 ID、项目、模型和状态；排除云端、自动化及 playground 记录 |
| 读取历史 | 源码及隔离 Pi SDK 通过 | 从保存的 JSONL 分页提取用户／助手文字，不写数据库或修复原生历史；不包含附件、工具和思考过程 |
| Bot 权限 | 源码及界面通过 | 在同一 WorkBuddy 卡片中独立连接本地读取，与签到连接分开；沿用已有 MCP 权限规则，已有全部应用权限仍涵盖此项，仅 `workbuddy` 的签到权限不涵盖 `workbuddy-desktop` |
| 单次签到 | 保留原接入 | 本次读取不要求先登录签到，不调用领取；每日例行未开放 |
| 继续对话／接收回复／停止任务 | 未完成，等待桥接方式选择 | 不把独立 CLI、新建副本或本地助理会话冒充原 Desktop 项目聊天 |

使用入口：应用 → 本机 AI 应用 → WorkBuddy →「查看会话 · 读取历史」旁连接 → 在「哪些机器人可以使用 WorkBuddy 本地对话」中管理 Bot 权限。随后可要求该 Bot 列出本地对话，指定返回的会话 ID 再读取、查找或总结；连接本身不会读取聊天正文。

## 已核验的来源与限制

依据本机 WorkBuddy 5.12.2 的程序实现，索引为 `.workbuddy/workbuddy.db`，正文位于项目目录的 JSONL，并可能通过 `.acp-session.json` 绑定原生 ACP ID。读取支持当前 `type: "message"`、顶层 `role/content` 结构及旧 `type: "user"/"assistant"`、嵌套 `message` 结构。适配读取共享项目目录与当前账号的个人 owner bucket，项目键沿用原生 Windows 路径规范及 UTF-8 长路径压缩；未对旧版本的所有历史目录变体作兼容承诺。

当前账号仅使用原生认证资料的公开 `account.uid`，结合账号类型、企业标识、主机、安装与资料路径绑定。不会提取或解密登录凭据；退出标记、账号切换、安装来源变化、连接撤销或 Bot 撤权均使相应调用失效。工具不接受自由文件路径，拒绝越界别名、符号链接文件和 Windows 数据流形式的 ID；读取前后复核账号、授权和文件版本。游标绑定会话与文件快照，追加后需重新读取，不混用旧分页。

这版返回的是 **保存的用户／助手文字**，不是原窗口的完整显示投影。原生界面有显示快照、分支和编辑重放；直接运行其历史投影器还可能修补文件。因此本版不调用该带写入副作用的读取流程，明确标记 `mayContainAlternateBranches`，不承诺与原窗口逐条一致。长消息最多返回 32,000 字符，每页最多 50 条；工具返回截断标识及更早记录的游标。

本轮真实安装仅作程序与公开账号元数据核验，没有读取用户真实聊天正文或向原 App 发消息。SQLite／JSONL、Bot SDK、界面及打包检查使用自建数据，不能代替真实账号／原窗口联调。

## 原会话控制的下一步

5.12.2 的正式 Desktop 项目聊天使用内部父子进程及页面桥接；现有 WBIPC 管道没有发现项目聊天的列表、加载、发送或取消通道。本机 worker 的存在也不能替代 Desktop 原生账号、配置和会话归属的证明。官方 [CLI HTTP API](https://www.workbuddy.ai/docs/cli/http-api) 说明的是 CLI 服务；[开放平台接口](https://open.workbuddy.cn/docs/openapi) 的本地助理范围及开发者应用授权也不等于普通项目聊天。

已向用户提出的可选实现是：首次先由用户关闭 WorkBuddy，再由 AI Bot 启动 Desktop，启用仅本机的调试连接，通过固定原生页面方法管理原会话，不修改厂商安装文件。用户尚未选择前，不启动该桥接，不终止现有 WorkBuddy 进程，不读取调试凭据或开放任意脚本给 Bot。

若选择该方式，仍须完成：实例／账号／项目／原模型核验、固定原生方法白名单、原会话持续事件、原生审批与提问、前台并发保护，以及仅停止本次任务的完成回执；任何一项未证明都不宣传该项可用。若不选择桥接，则保留本地只读入口，控制部分继续待接入。

## 行为变更与兼容

| 原行为 | 本轮行为 | 保留场景及验证 |
| --- | --- | --- |
| WorkBuddy 只有签到账号与两项签到工具 | 同一卡增加独立本地读取连接及两项只读工具 | 原浏览器登录、保险库、续期、防重和两 Bot 单次签到仍通过 `server/workbuddy.e2e.test.ts` |
| Desktop 历史显示待接入 | 可列出并读取当前账号保存的文字 | `workbuddy-local.test.ts` 覆盖账号、撤权、来源、游标、别名、非写入和原文件摘要 |
| 仅签到连接进入应用已连接计数 | 签到或本地读取任一连接时计一次 | `WorkBuddyCard.dom.test.ts` 与隔离 UI 覆盖独立开关、返回列表、筛选、计数与断开 |
| 无本地读取代理入口 | 复用现有 WorkBuddy 私有代理，使用独立连接版本和当前活动回合能力 | `workbuddy-local.e2e.test.ts` 使用实际 Pi SDK；无能力访问拒绝，模型未见厂商凭据 |
| 编译后服务器无本地读取状态路由 | 新路由随服务打包，未连接时不读取原生资料 | `scripts/smoke-packaged-server.mjs` 同时验证 owner 状态与 service trust 的 403 |

## 实际检查

本轮保留原始失败与修正后的记录，最终交接结果以独立回执为准；未执行发布、版本修改或用户安装升级。

- [原生结构定向回归](evidence/workbuddy-sessions-20261209/native-format-final.json)：122 项、11 个文件通过，覆盖本地读取、原签到、权限、MCP 与 CodeAI；新增无凭据发现元数据不能执行历史工具的契约。
- [实际 Pi 工具回执](evidence/workbuddy-sessions-20261209/native-sdk.json)：两项只读工具成功，签到保持未连接；原生资料为自建夹具。
- 独立对照原生解析器后发现先前夹具仅覆盖旧嵌套结构。[原生消息复现失败](evidence/workbuddy-sessions-20261209/native-format-red.json)先证明缺口，再修正为双结构读取，当前夹具使用顶层 `message`，别名记录保留旧结构。首次交接因此手动停止，原件保留，不算通过。
- [原生目录算法对照](evidence/workbuddy-sessions-20261209/native-layout.json)：独立执行厂商四个纯函数，对照七组自建 Windows／中文／emoji／超长路径，与本次实现一致；未打开用户历史。
- [界面检查](evidence/workbuddy-sessions-20261209/ui.json)：中英文、1280／430px 四组连接、授权、撤权、返回计数与断开通过；Browser 插件未提供，使用隔离 Chrome／Playwright。首轮脚本误匹配两个 Bot 开关，修正为指定 Bot 的可访问名称后通过，未放宽权限断言。
- `pnpm build`、定向 Oxlint、`pnpm i18n:check`、`pnpm test:packaged-server` 已通过；构建保留现有 CSS highlight／第三方纯注释与 chunk 大小提示，无构建错误。
- 桌面桥接／原会话控制、真实原窗口联调、完整交接门禁及新安装包验收仍未完成。源码通过不代表已发布，也不代表原会话控制通过。

项目规定的逐文件摘要、实际检查日志、自动关联必测项与阻塞以 [checked handoff 原件](evidence/workbuddy-sessions-20261209/handoff-native/receipt.json) 为准，不以本页的专项通过项代替完整就绪结论。此前暂停的交接保留在 `evidence/workbuddy-sessions-20261209/handoff/`，不作为完成依据。
