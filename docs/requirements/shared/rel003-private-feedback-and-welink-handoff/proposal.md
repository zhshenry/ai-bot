# REL003 · 私有反馈与 WeLink 人工转交

[2026-11-30 收尾复核](../rel005-upstream-retirement-and-identity/closure-20261130.md)：以本轮记录区分源码、隔离验收、真实账号、平台、交接和发布。

范围：AI Bot 客户端反馈、共享接收端、私有 GitHub Issue 与内网人工转交。原始迁移范围见[2026-11-28 需求记录](../../../archive/migrations/2026-11-28-onosan-capabilities.md#rel003)。

## 业务目标与范围

用户先保存并预览脱敏反馈，再明确发送；通过同一 UUID 跟踪服务器接收、反馈建单与修复版本。产品标识为 ai_bot，反馈不得混入其他产品的队列或调度范围。

- 公网经共享 HTTPS 接收端持久化并转交私有 GitHub Issue。
- 内网路径由实际公司业务接口识别，并保留人工切换；WeLink 仅发送脱敏摘要，完整 JSON 由人工转交。
- 保留原 UUID 与幂等重试；部分发送、超时或未知结果不自动重发。
- 保存反馈、摘要送达、服务器接收、Issue 创建、处理结束和修复版本分别展示。
- 真实发送、生产服务运维与 GrokBot 接管按实际授权范围执行。

## 验收条件

1. 客户端可预览和保存脱敏 JSON，显式发送后保留准确回执，失败时可重试或导出。
2. ai_bot 请求可被服务器接收并持久化，生成带产品标签的唯一私有 Issue；同编号重投不创建第二单。
3. 客户端查询与服务器、GitHub 的 UUID 和状态一致；202/pending 与已建单明确区分。
4. WeLink 登录、成功 JSON、未知结果与人工完整包转交分别验证，复制摘要或导出包不标记服务器已收到。
5. 只有实际发布并验收的修复版本才能登记 fixed-in；单纯关闭 Issue 不显示为已修复。

## 交付进展

🟡 待验收。2026-11-29 的真实核查记录确认 ai_bot 映射已部署，公网服务器接收、持久化、私有 Issue #11、客户端回执与同编号去重通过，合成测试单已关闭。

WeLink 送达、内网人工转交及 GrokBot 接管仍未完成真实验收。该结论引用已有记录；本次文档整理未发送反馈或变更生产服务。

## 实施资料

| 资料 | 入口 |
| --- | --- |
| 本地迁移验证 | [灵动岛、反馈与发版迁移验收](../../../verification/island-feedback-release-20261128.md#私有反馈与网络) |
| 公网真实结果与证据 | [反馈链路验收](../../../verification/feedback-live-20261129.md) |
| 接收端工具 | [scripts/feedback-receiver](../../../../scripts/feedback-receiver/README.md) |
| 人工转交与调度 | [GrokBot 交接](../../../operations/grokbot-handoff.md) |
