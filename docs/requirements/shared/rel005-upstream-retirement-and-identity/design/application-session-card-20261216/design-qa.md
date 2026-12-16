# 应用会话卡片 · 高保真核对

2026-12-16。当前修订二。范围：设计原型，不是产品或外部连接器验收。

原型复用仓库 BotAvatar、应用标识、主题和字体资源，数据完全由原型内固定样例提供。独立 Chrome 使用全新上下文，只允许本地隔离预览请求；服务没有真实后端，产品 API 被阻止。未创建外部会话、发送消息、停止真实任务或修改用户数据。

## 实际结果

[当前浏览器回执](../../evidence/application-session-card-design-20261216/revision-2/verification.json)记录七组通过、零页面错误、零外部或产品 API 请求：

1. 聊天显示两种任务卡，右栏一组 Coding Agent、WorkBuddy、TRAE、员工助手四个入口。
2. 聊天卡进入对应只读详情；执行中继续禁用，Escape 关闭并返回原入口焦点。
3. 待确认明确沿用原应用处理，不伪造 WorkBuddy 停止按钮。
4. 员工助手仅受理时只展示提交请求，没有虚构应用回复或原会话正文。
5. 已完成会话允许打开本地续聊草稿，未实际发送。
6. 390px 页面无横向溢出，详情 366×808px 完全位于 390×844px 视口内。
7. 相同页面切换现有 Midnight 主题并实际保存截图。

桌面视口为 1440×1024px，详情 1050×740px、位置居中。截图以 1.5 倍像素比保存，CSS 尺寸与图片像素不混用。首轮图保留在[原始报告目录](../../evidence/application-session-card-design-20261216/verification.json)，修订二澄清 AI Bot 发送者、恢复背景标题居中、提高深色状态可读性，并修正窄窗初始滚动导致状态区不可见的问题。

范围静态检查使用项目已安装 Oxlint：

```powershell
node node_modules/oxlint/bin/oxlint --deny-warnings docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/application-session-card-20261216/preview.tsx docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/application-session-card-20261216/serve.mjs
```

退出码 0。预览以 Node 24 直接运行；未安装 tsx，因此没有采用该启动器。pnpm 代理启动 Lint 时尝试访问 registry 失败，后用同一已安装版本的本地入口完成检查，未新增依赖。

## 边界

状态、原会话正文与操作能力仍是设计样例；未验证原生会话生命周期、停止生效、续聊发送或产物回执。原型的停止及执行记录按钮只显示本地说明。窄窗原型隐藏背景右栏，保留聊天卡入口；正式产品的侧栏切换和原历史范围需实施时另验。没有运行完整产品回归、标准开发交接、安装或发布，不能将本次结果作为生产能力证明。
