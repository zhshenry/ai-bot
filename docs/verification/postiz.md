# 内置 Postiz 接入已退役

当前应用不提供 Postiz 登录卡片、API Key 编辑器或发布工具。旧内置路由及旧 Postiz MCP 连接不能重新启用，已保存凭据不会因为展示旧条目而获得调用权限。

隔离检查在 `server/retired-connected-apps.test.ts`，覆盖云服务地址、自托管 Postiz 名称、旧路由、任意普通自定义 MCP 与邮箱的边界。

Postiz is AGPL-3.0 and none of its code is copied.
