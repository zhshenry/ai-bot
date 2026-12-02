# 旧自动日程看护向导已退役

旧教程通过 Composio 自动读取 Gmail、日历并创建默认看护任务。该云应用服务已经移除；首次进入不再启动旧巡视或发送摘要。

用户创建的例行任务、等待与稍后回访继续分别验证，见 [例行任务](routines.md)、[等待](waits.md)、[稍后回访](check-backs.md)。独立邮箱的权限与发送检查在 `server/email/sending.test.ts` 和 `server/email/send-turn-lifetime.test.ts`。这些能力不能被表述为已恢复旧 Google 云应用向导。
