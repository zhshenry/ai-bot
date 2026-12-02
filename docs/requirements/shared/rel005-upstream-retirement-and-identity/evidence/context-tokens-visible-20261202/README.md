# 上下文 Tokens 常显

2026-12-02，按截图删除输入框上下文浮层中的「详细设置」一行。打开浮层就显示已测得的 Tokens、已知上限和占比；数据源有分类明细时直接显示，群聊成员的用量同样直接显示。没有新增常驻轮询或设置项，其他同名设置入口不修改。

实际产品修改仅 ComposerContextMenu.tsx：移除详细展开状态、参数和按钮，复用原有读数、明细与请求路径。压缩／从零开始、忙碌禁用、无数据提示、未知上限、压缩后读数失效、并发响应保护和关闭焦点保持原机制。DESIGN 与 UX-CONTRACT 已同步。

## 检查

- 修改前后 2 个既有文件均 18 项通过；更新现有断言与点击辅助方法，不增加只复述实现的测试。覆盖直接计数、关闭不查询、分类明细、未知窗口、群聊、并发、压缩后失效、操作路由与焦点。
- `node node_modules/vitest/vitest.mjs run src/components/ComposerContextMenu.test.ts src/lib/context-warning.test.ts`。
- `node node_modules/typescript/bin/tsc -b --pretty false` 通过。
- 指定 ComposerContextMenu.tsx 与 ComposerContextMenu.test.ts 的 `oxlint --deny-warnings` 通过，修改空白检查通过，保留 CRLF。

[修改前回归](tests-before.json) · [修改后回归](tests-after.json) · [汇总](verification.json)。

## 界面证据

真实组件使用预置的 59,000／128,000 用量与自有模拟 HTTP API。CUA in-app browser 验证入口 → 打开上下文 → 直接显示「已用 46%」「59k / 128k Tokens」，不再出现「详细设置」。桌面 1910×1075 与实际窄窗 430×800 均无横向溢出或浮层越界。无数据、未知窗口、执行中、群聊及 Esc 关闭／焦点返回分别核对；压缩仍保持浮层，从零开始关闭，模拟 API 收到原 threadId 路由。

这是一轮隔离组件显示与交互验证，不代表完整 App、真实模型统计、真实上下文压缩或原生安装包验收。未访问用户数据或发送模型请求。

[浮层截图](tokens-visible.jpg) · [窄窗](narrow.jpg) · [桌面](desktop.jpg) · [模拟 API 请求](api-calls.json) · [干净页面控制台](browser-clean-logs.json)。

最初沙箱内预览连接超时；获批在沙箱外启动同一隔离预览后可访问。调整临时预览容器时，热更新曾产生重复 createRoot 提示；新建干净页面再次打开浮层，错误和警告均为零。浏览器仅使用 CUA，未切换其他浏览器自动化或绕过错误页策略。临时预览页与服务已关闭，视口已恢复，首次失败导航页未标记保留、由浏览器自动清理。

当前是本地改动，未提交、推送或发布。
