# Markdown 表格独立卡片高保真原型

归属 [REL005](../../proposal.md)，[设计方案](../../design/markdown-table-card-20261216/README.md)。这是隔离设计原型，未接入正式聊天。

在项目根目录运行：

```powershell
node --experimental-strip-types docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/markdown-table-card-20261216/serve.mjs
```

读取终端输出的 URL。依赖项目已有的 Node、Vite、React、Lucide 和主题样式；不安装独立依赖。服务使用回环地址，所有业务 API 返回拒绝，不启动后台服务，不读取用户数据。

复制菜单按用户确认仅保留“复制为表格”和“复制为 Markdown”，分隔后保留 CSV 下载与展开；不提供 HTML 源码复制。原型可以复制固定示例并展开现有表格弹窗。自动核对使用独立 Chrome、替身剪贴板及虚构数据；不会覆盖系统剪贴板。用户在原型页面主动点击复制会复制这里的示例。

1440px 和 390px 两组视口展示独立卡片、菜单及内部滚动。页面可通过 `?skin=midnight` 观察现有主题令牌，但本轮高保真与自动核对以日间主题为准。消息发送输入框仅展示布局，未连接真实对话。

关闭终端中的原型进程即可停止服务。源码、示例数据和样式均在本目录；生产模块尚未调整。
