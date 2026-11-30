# REL002 · Windows 发版与 Issue 自动开发交接

[2026-11-30 收尾复核](../rel005-upstream-retirement-and-identity/closure-20261130.md)：以本轮记录区分源码、隔离验收、真实账号、平台、交接和发布。

范围：AI Bot 的 Issue 协作、GrokBot 交接、Windows 构建与 GitHub Releases。原始迁移范围见[2026-11-28 需求记录](../../../archive/migrations/2026-11-28-onosan-capabilities.md#rel002)。

## 业务目标与范围

让需求从讨论、批准、实施和验收到合入、发布均有准确的范围、来源与证据。迁入的协议和工具使用本产品仓库、身份及发布产物，并保留独立的发布授权。

- 方案、执行与评论模板，两关批准，独立发版准入和可恢复的状态记录。
- 一次构建、草稿校验、完整下载、真实安装、发布及公开资产验证。
- 安装版以本产品 GitHub Releases 为更新源，由用户确认重启安装。
- 后续 Windows 发行只生成安装版四项资产；已发布的 v0.1.0 历史资产保持原样。
- GrokBot 调度范围、唯一协调者和反馈接管需要实际任务调整及回读。

## 验收条件

1. 需求、批准 SHA、候选 SHA、测试来源、run/attempt 与安装结果可对应，版本漂移和未授权发布会被阻止。
2. 安装包、blockmap、latest.yml 和 SHA256SUMS.txt 的名称、版本及哈希一致。
3. 正式发布前后分别记录下载与安装结果；历史版本资产不被重建或覆盖。
4. 更新检查、下载进度、失败重试与用户确认安装均有明确状态；真实跨版本升级单独验收。
5. GrokBot 任务的产品、仓库、范围与实际状态有回读，源码模板存在不视为调度已切换。

## 交付进展

🟠 开发中。协议、工具及 GitHub 更新源已有实现和定向验证；v0.1.0 的正式发布、公开资产下载与 Windows 安装已有记录。后续仅安装版规则已进入当前源码，不能据此推断已发布版本发生变化。

GrokBot 调度交接、Linux 安装、真实跨版本升级及发布记录中的未完成回归仍按各自记录处理。

## 实施资料

| 资料 | 入口 |
| --- | --- |
| Issue 协议与模板 | [工作流程](../../../operations/issue-workflow/README.md) |
| 当前发布规则 | [发布规范](../../../operations/release.md) |
| 调度交接 | [GrokBot 交接](../../../operations/grokbot-handoff.md) |
| 更新链路验证 | [GitHub 更新验收](../../../verification/github-updates-20261129.md) |
| 历史正式发布 | [v0.1.0 发布验收](../../../verification/release-v0.1.0-20261129.md) |
