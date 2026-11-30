# 内置 Whop 接入已退役

当前应用不提供旧 Whop 卡片和对应 MCP 授权流程。历史 Whop 服务地址不会进入可用的 MCP 工具列表，普通自定义 MCP 不会因为名称相似而被一并拒绝。

边界由 `server/retired-connected-apps.test.ts` 与 `shared/retired-connected-apps.ts` 验证。当前自定义服务配置见 [MCP 配置](../custom-mcp-servers.md)。
