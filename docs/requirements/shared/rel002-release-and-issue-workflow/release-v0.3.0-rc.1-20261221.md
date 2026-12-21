# AI Bot v0.3.0-rc.1 公网连接器预发布

## RC 发行结果

2026-12-21 · [v0.3.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.3.0-rc.1) 已发布 Windows x64 预发布版，正式版仍为 v0.2.4。候选提交为 3727dccd7cb6c36b7f3bf0839b8fc5503bd1f29e。

- 公网连接器开发交接、候选预检及[完整 Windows 八片](https://github.com/zhshenry/ai-bot/actions/runs/50736249582)通过。跳过项不计为通过。
- [草稿安装](https://github.com/zhshenry/ai-bot/actions/runs/50751417078)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/50752015731)及下列升级路径通过。见[发行证据](evidence/release-v0.3.0-rc.1-20261221/manifest.json)。
- 0.2.4-rc.12 → 0.3.0-rc.1: https://github.com/zhshenry/ai-bot/actions/runs/50752015318
- 0.2.4 → 0.3.0-rc.1: https://github.com/zhshenry/ai-bot/actions/runs/50752015374

## 发布范围

2026-12-21 · 用户在发版会话指定连接器安装及更新任务完成后发布 v0.3.0-rc.1。公网批次开发已交接。本次仅发布 Windows x64 主程序预发布版，沿用已上架的 27 个签名连接器。企业内网、后续 Coding 产品整合及其他并行开发不在本轮范围。

[连接器验收](../rel007-domestic-app-catalog-and-im-channels/qa.md#正式公网包与独立业务脚本)记录了匿名下载、隔离安装和脚本检查。真实第三方账号、任务连续性及外部服务可用性未逐项确认。安装升级检查使用独立环境，不改动用户数据。

## 应用内说明

### 重要调整

- 更新连接器时，新增加的能力默认关闭。 需要使用新能力时，请在确认更新时勾选。原有账号和 Bot 的授权范围保持不变。
- 在应用详情里停用或卸载连接器后，依赖它的任务可能暂停。 账号、历史记录和本机应用都会保留。恢复使用后，请检查相关任务和授权。

### 新增功能

- 在 Windows 的应用详情里，可以按需安装 27 个公网连接器。确认前可查看所需权限和下载大小。
- 连接器有新版本时，可在应用详情里单独更新，无需重装 AI Bot。

## 更多更新

### 体验优化

- 已有连接可以继续使用。关联到新连接器时可沿用原有配置。
