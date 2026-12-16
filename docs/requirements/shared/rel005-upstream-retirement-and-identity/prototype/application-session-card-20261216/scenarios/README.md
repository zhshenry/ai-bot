# 应用会话交互样稿

归属 [REL005](../../../proposal.md)，参见[详情标题栏方案](../../../design/application-session-card-20261216/open-original-session.md)。样稿使用模拟数据，不访问外部服务。点击原应用入口仅显示本地提示。

在项目根目录运行 `node docs/requirements/shared/rel005-upstream-retirement-and-identity/prototype/application-session-card-20261216/scenarios/export.mjs`，用浏览器打开生成的 `.aibot-scratch/verify-evidence/session-scenarios-20261216/session-gallery.html`。在左侧搜索编号，顶部切换应用、窄窗和主题。

| 编号 | 核对内容 |
| --- | --- |
| A08 | 打开第二轮的「查看会话」，确认两轮消息对应同一个外部会话 |
| I06 | 分别切换 Codex、WorkBuddy 和 TRAE 的条件示例，查看详情右上角的应用名 |
| I07 | 原会话无法精确定位时，标题栏仅保留关闭操作 |

直接查看桌面长标题样例可在地址末尾加 `?single&long#I06-C`，再缩小窗口检查图标模式。
