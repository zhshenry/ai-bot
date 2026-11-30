# Pi 主运行时与本机 CLI 应用

普通 Bot 的主聊天运行时统一为 Pi。聊天模型连接决定可用模型，右侧模型选择决定当前 Bot 或对话使用的模型。本机 Claude、Codex、Cursor 等 CLI 作为应用供 Bot 调用，不再是普通 Bot 的主聊天引擎。

隔离启动使用 `node scripts/control-ai-bot.ts launch`，之后所有变更命令显式传入打印的隔离 URL。夹具使用真实 Pi SDK 和环回模拟模型，CLI 使用仓库自有替身；不要把它连接到用户当前数据。

当前基础检查包括 `server/drivers/pi-agent.test.ts`、`server/pi-verification-fixture.test.ts`、`scripts/control-ai-bot.test.ts`、`server/model-providers-docs.test.ts` 和 `server/cli-probe-env.test.ts`。它们分别验证主运行时恢复、真实 SDK 记录、隔离启动、原生配置保留与凭据隔离。

本机程序检测、配置存在、账号认证成功、应用连接可用应分别表达。检测统计只包括原生 CLI，不把 Pi 作为另一款本机 CLI。真实供应商登录、真实 CLI 工作和安装包仍需要各自验收。
