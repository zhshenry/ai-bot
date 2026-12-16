# 应用任务卡与会话列表原型

归属 [REL005 设计](../../design/application-session-card-20261216/README.md)。这是用于评审的高保真原型，所有请求、会话内容与状态都是固定示例，不连接真实应用。

## 启动

在仓库根目录，使用现有 Node 24 与项目依赖：

```powershell
$env:AI_BOT_DEV_LAUNCH='0'
node docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/application-session-card-20261216/serve.mjs
```

等待终端输出本次 `url`，打开该隔离地址。`?skin=midnight` 查看现有深色主题。服务没有实际后端，阻止 `/api` 与环境接口，Ctrl+C 关闭预览。

## 可操作范围

- 聊天任务卡及右栏四个应用入口打开相应详情。
- 关闭按钮、Escape 和背景点击关闭详情并回到原入口；浏览器原生对话框限制焦点在弹窗内。
- 执行中、待确认和已受理的“继续对话”禁用；已完成时只打开本地输入草稿，不发送。
- 停止任务、执行记录仅显示设计预览说明，不调用外部应用。
- 背景 Bot、设置、输入框与例行任务只作为视觉上下文，未实现其产品流程。

截图和浏览器核对见[设计核对](../../design/application-session-card-20261216/design-qa.md)。该原型不代替产品实现、真实连接器准入或安装验收。
