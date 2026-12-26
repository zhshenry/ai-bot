# REL028 P4 浏览器隔离验收

2026-12-27 在 Windows 本机验证。未开启生产功能。原固定表单继续使用原声明。开放式 Web 需要管理员为服务设置 `AI_BOT_OPEN_WEB=1`，同时要求已验签的站点配置和当前 Bot 的逐项授权。普通用户只看到「网页版」。

## 接入与边界

- 使用 Web 原有的账号、查询、字段、提交和回执选择器。通过签名配置 `config.network.pages` 按页面名声明多页导航，`reads` 与 `graphql` 逐个指定可访问的完整 URL。`origins.business`、`sso`、`asset` 分开校验。旧登录分区无法安全复用时，开放式 Web 要求新建独立实例，旧固定表单不强制迁移。
- 查询只开放声明的读取地址、登录导航与静态资源。GraphQL 使用词法分析和递归语法解析，只接受单条可识别的 query。遇到片段、指令、持久化、批量或无法确定的请求会拒绝自动执行。站点应保证声明为查询的地址确实只读。
- `write` 声明提交按钮的业务名称、方法与地址。每次只放行一次与确认内容精确匹配的 JSON 或表单提交。同源写操作互斥。可选 `attachment` 声明字段和选择器，仅接收宿主允许的文件，单件不超过 4 MiB，按已核验的 Base64 字段提交。未经适配的 multipart、页面漂移及无法核对的操作交还用户。结果未知不自动二次提交。
- 该层约束 CDP 可拦截的网页 HTTP 请求，尚未验收 WebSocket、自定义协议或任意网页自动化。此类站点不应开启。

## 实测证据

[网络回归](../../../../../server/browser/cdp/fetch-coordinator.test.ts)验证身份挑战、GraphQL、跨站子页面、请求类别、写入值、并发与关闭清理。[Electron 实窗](../../../../../server/browser/pane/managed-web.e2e.test.ts)使用真实 WebContentsView 与独立用户目录，实际触发主页面与跨站子页面的写请求，服务端记录为零。曾复现 Electron 提前唤醒子页面造成一次写入，在子会话装好拦截前保留等待状态后复测通过。正常浏览器仍沿用原行为。

[端到端表单](../../../../../server/connector-packages/web-access.e2e.test.ts)覆盖缺开关拒绝、跨页查询、下拉框、宿主文件选择、审批与仅一次提交和回执。固定表单和原 P0 分区用例一起复测。使用本地环回站点、临时账号，不依赖真实业务系统。

```powershell
$env:AI_BOT_CDP_E2E="1"
$env:AI_BOT_PANE_E2E="1"
node node_modules/vitest/vitest.mjs run --maxWorkers=3 server/browser/cdp/fetch-coordinator.test.ts server/browser/pane/managed-web.e2e.test.ts server/connector-packages/web-access.e2e.test.ts server/connector-packages/web.e2e.test.ts server/browser/cdp/p0a-open-web-isolation.test.ts
```

本地联合批次见 [P5 验证](p5-apps.md)。外部验收仍包括企业真实登录页、VPN 切换、客户站点请求语义与安装版运行环境。
