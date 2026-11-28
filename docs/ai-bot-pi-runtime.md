# AI Bot Pi 主运行时与持续聊天改造

用户于 2026-11-26 确认：Bot 主体使用与 Rakazo 相同的服务端 Pi Agent 运行方式；Claude、Codex、Grok、Cursor、pi、DSH、Hermes 作为可调用的 CLI 应用。每个 Bot 一条持续主聊天。允许复用 Rakazo 开源代码，保留来源及许可声明。

## 验收条件

- API 与既有后台任务执行链路在进程内创建 Pi Agent，不通过 `pi --mode rpc` 运行 Bot 本身。
- 模型连接与 CLI 应用分别管理。模型菜单列出 Pi 使用的 API 连接和模型，CLI 不再决定 Bot 身份或主运行引擎。
- Bot 调用 CLI 时有独立子调用、取消、错误和审批回执；CLI 输出作为工具结果回到 Pi，后续回答继续由 Pi 完成。CLI 不覆盖 Bot 的记忆、会话或模型设置。
- 每个 Bot 有稳定的持续主聊天。新建／分叉／切换 Bot 会话入口与后端创建路径收敛到同一主聊天；群聊、例行任务执行记录继续独立。
- 现有 Bot ID、消息、记忆和文件保留。旧非主聊天保留为历史，不自动混入主聊天，不允许静默清除数据。迁移重复执行结果相同。
- 流式文本、图像输入、工具回合、审批／提问、停止、继续、后台任务和重启后的历史回放经过隔离夹具验证。缺少模型配置时明确显示待配置，不把 CLI 登录当作 Pi 模型连接。

## 实施顺序

1. 核对 ONOSAN Pi 实现与 Rakazo 的主运行时、会话约束，选取适配当前契约的核心模式。
2. 接入固定版本 `pi-agent-core`／`pi-ai`，实现进程内 ProviderAdapter，复用现有工具网关和审批。
3. 将现有 CLI Driver 封装为受控工具子调用；模型连接改由 Pi 使用。
4. 统一持续主聊天的持久化、服务端约束和界面入口，保留历史数据。
5. 运行针对性回归、构建与隔离实窗验收，记录实际结果。

## 当前状态

- [x] 已确认两个产品要求；Rakazo 官方 Bots and chats 文档明确每个 Bot 一条持续聊天。
- [x] 已核对 ONOSAN 现有 SDK 接入与 AI Bot 的 CLI Driver、工具会话和审批契约。
- [x] Pi 主运行时、模型连接与 CLI 工具接入。
- [x] 持续主聊天迁移与入口调整。
- [x] 隔离验收完成，含服务重启、Start fresh 和后台例行任务；详见[验收记录](verification/ai-bot-pi-runtime.md)。

主运行时使用固定版本 `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai` 1.6.0，适配 AI Bot 既有工具、审批、事件、上下文压缩和持久化契约。Pi 的 API 连接单独配置，CLI 凭据继续由各 CLI 维护。

现有数据迁移在启动时执行。按需保留 `bots-before-pi-runtime-v1.json`、`config-before-pi-runtime-v1.json`、`routines-before-pi-runtime-v1.json`，重复启动保留首次备份。旧普通非主聊天归档，私有历史保留原有权限；主聊天采用有效的显式选择、有效的既有主聊天缓存或最早的普通聊天。CLI 专用权限等级降为 Ask，例行任务旧引擎覆盖改为继承 Bot 的 Pi 模型。

Bot 的每轮系统提示明确使用一条持续主聊天，并说明旧回复中关于独立会话和五个会话上限的能力已失效。工具目录（含搜索／桥接入口）不再提供 `start_thread`、`close_thread`、`burst`；对应内部写入接口返回 410，`coordinate_bots` 的 `thread: new` 也返回 410。既有队友派发、历史读取、群聊及自动化执行记录保留。后端修正须重启 DEV 加载，不改写已保存的旧回复。

## 来源

- Rakazo，Apache-2.0：<https://github.com/elie222/rakazo>。
- 主运行时：`packages/adapters/src/runtime/pi/pi-runtime.ts`、`apps/worker/src/index.ts`。
- CLI 模式：`packages/adapters/src/cli-models/personal-cli-runtime.ts`。
- 会话规则：<https://rakazo.com/docs/bots-and-chats/>。
- ONOSAN 本地参考：`../electron/ai-core.ts`。只参考运行模式，不导入 ONOSAN 的业务数据、凭据或工作台工具。
