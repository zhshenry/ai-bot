# 资料回执执行者去重 · 2026-12-15

用户确认：执行者与被修改 Bot 相同时去掉底部重复身份行和分隔线；其他 Bot 代为修改时保留，详情和撤销不变。按 Bot ID 判断，不按名称比较。沿用 REL009，不改变创建回执、记录来源、合并、权限、存储或撤销接口。

## 实现与验证

- `OperationReceiptCard.tsx` 仅修改公共资料回执页脚的显示条件；全部记录均是自身修改时不渲染页脚，跨 Bot 页脚与创建回执沿用原路径，不保留空的底部容器。
- 新增三条组件回归，覆盖自身修改的详情与撤销、同名不同 ID 的执行者，以及合并的自身修改。三文件 25 项通过，见[定向回执](evidence/receipt-executor-20261215/tests.json)。
- 四组独立 Chrome 验证通过：中文明亮宽窗自身修改、英文暗色390px自身修改、中文同名不同 ID 跨 Bot、英文合并自身修改。验证页脚及分隔线、详情／Escape焦点和原 requestId 的模拟撤销；页面与控制台错误为零。见[界面记录](evidence/receipt-executor-20261215/ui.json)。已查看实际宽窄及跨 Bot 截图。
- 当前完整类型、预览类型、范围 Lint 与标准必需检查的准确结果见[标准交接](evidence/receipt-executor-20261215/handoff/receipt.json)；该回执失败或有必需项未执行时不计完整开发就绪。

## 范围边界

真实组件使用固定示例记录；浏览器撤销请求由测试拦截返回成功，仅验证原操作的请求参数、按钮状态和结果，不代表服务端撤销事务验收。服务端与撤销协议未修改。完整 Windows、实际安装与发行未请求，安装版未更新。

此前已知的 AttachmentPreview.tsx 文件大小上限及 LibraryTab.tsx 剪贴板两项公共守卫失败保持原样；本项不修改这些文件、不放宽规则。实际交接的失败、未执行检查和文件指纹以原始标准回执及[最终状态](evidence/receipt-executor-20261215/final-status.json)为准。

[运行入口](prototype/receipt-executor-20261215/README.md)；历史已发布回执规则见[2026-12-05验收](qa-operation-receipts-20261205.md)，本次仅为后续局部去重。
