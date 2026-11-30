# 企业许可证层已退役

当前发行使用本地版本，不加载旧企业许可证模块，也不提供许可证激活流程。配置目录、密钥或旧 entitlement 不能开启已退役的托管服务。

实现与隔离检查为 `server/deployment-policy.ts`、`server/hosted-access.test.ts`、`scripts/testing/compat-retirement.test.ts`。完整模型配置的拒绝边界见 [企业托管入口](hosted-workspaces.md)。来源署名和第三方许可证继续保留。
