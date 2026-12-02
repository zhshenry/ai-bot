# Composio 云应用接入已退役

当前产品不通过 Composio 连接 Gmail、Slack 等云应用，也不保留对应的授权窗口和连接编辑流程。旧连接路由返回 410，历史卡片不能重新授权或发起工具调用。

独立邮箱、自定义 MCP、模型连接和原生 CLI 应用继续按各自权限管理。自定义 MCP 的用法见 [MCP 配置](../custom-mcp-servers.md)；邮箱发送检查在 `server/email/sending.test.ts`。

退役边界见 `server/retired-connected-apps.test.ts` 与 `shared/retired-connected-apps.ts`。MCP 应用权限和取消仍由 `server/mcp-app-mounts.test.ts`、`server/mcp-app-cancellation.test.ts` 验证。不要重新运行旧 Composio OAuth 教程或恢复已删除的服务模块。
