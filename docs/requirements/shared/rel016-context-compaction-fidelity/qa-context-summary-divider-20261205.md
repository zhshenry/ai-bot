# 上下文摘要分割线验收 · 2026-12-05

归属 [REL016](proposal.md)，依据[已确认设计](design/context-summary-divider-20261205.md)。与 [REL009 回执卡](../rel009-bot-profile-and-collaboration-permissions/qa-operation-receipts-20261205.md)共同完成本地验收。基线 `f96de2fd2`，共享 `dev` 工作区；未提交、推送、安装或发布。

## 实现与保留

`CompactionChip` 的摘要／摘录／引擎压缩改成全聊天列细线及同一个可展开按钮，标签沿用原文。默认收起，展开显示原解释及保存的 Markdown 正文；阅读区最大 600px，高度上限为 320px 与半视口中的较小值，长内容可滚动和选择。Enter／Space 操作按钮，阅读区 Escape 收起并返回入口。自动出现不主动聚焦。

没有新摘要调用、重写、重新分类或更改上下文内容。书面摘要、摘录回退、引擎事件各保留原含义；引擎未提供摘要正文时只展开原有说明。重新开始仍使用原分隔线和原消息退出发送的语义，未读处理不变。

| 原场景 | 新显示 | 保留检查 |
| --- | --- | --- |
| 书面摘要折叠条 | 居中标签、两端细线 | 原解释、原摘要与位置不变 |
| 摘录回退 | 独立的摘录标签与展开 | 原标记和 80 条长摘录可读，不冒充新摘要 |
| 引擎压缩事件 | 可展开的引擎标签 | 只有现有解释，没有补造正文 |
| 用户重新开始 | 原分割线 | 文案、上下文发送语义不变 |
| 自动插入／键盘／草稿 | 入口与阅读区分别可操作 | 不抢已聚焦草稿；Escape 返回触发按钮，不清空输入 |

## 结果与证据

两项共同最终回归 **18 文件、148 项通过**，包括组件、原审批、聊天／群聊行与焦点、来源边界。原始输出及命令范围见 [REL009 验收](../rel009-bot-profile-and-collaboration-permissions/qa-operation-receipts-20261205.md#专项检查)。前端类型、范围内 Lint、语言检查和生产 UI 构建通过；辅助全局大小门禁的并行 Codex 驱动超限单独保留，未计为通过。

真实 App 与独立服务使用已保存摘要夹具，1440 × 1080／520 × 950、浅色中文与深色英文。内置浏览器受 MXC 环境阻断，使用现有 Playwright 及全新 Chrome 上下文。实际点击、Enter／Space、Escape、长正文滚动、草稿与无遮挡命中通过；展开前后 API 返回的原消息数组完全一致。

首次宽转窄截图捕获了产品原侧栏正在滑出的中间状态；随后以侧栏实际边界完全退出为条件重拍，并检查真实命中目标与按钮，最终只以 `*-narrow-settled.png` 为窄窗通过证据。没有因此改动手机导航或动画代码。

对照通过，五项视觉核对与接受差异见 [design-qa.md](evidence/context-summary-divider-20261205/design-qa.md)。

证据：[收起](evidence/context-summary-divider-20261205/summary-collapsed.png)、[展开](evidence/context-summary-divider-20261205/summary-expanded.png)、[深色英文](evidence/context-summary-divider-20261205/summary-dark-en.png)、[窄窗](evidence/context-summary-divider-20261205/summary-narrow-settled.png)、[原文不变及实际命中](evidence/context-summary-divider-20261205/narrow-results.json)、[完整界面流程](../rel009-bot-profile-and-collaboration-permissions/evidence/operation-receipts-20261205/browser-results.json)。

## 验收范围

只验证本地 UI 与既有记录数据流。没有修改压缩触发、来源协议、模型、预算、费用计量或失败回退；之前真实模型语义质量待验收项保持原状。未执行完整 Windows 发行门禁、真实安装或发布。
