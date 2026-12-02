# 工作区身份与审批边界

相关旧云端团队、迁移和借用入口已退役。本文保留历史行为说明，失效源码引用使用删除线；验证命令已指向当前退役边界。当前范围见 [退役验收](../requirements/shared/rel005-upstream-retirement-and-identity/workspace-retirement-20261202.md)。

当前产品保留身份、Bot 可见性、审批答复和决策日志的安全检查；旧企业许可、组织门户和远程客户端配对已退役，不能按历史教程开启。自托管部署入口见 [当前自托管说明](../self-hosting.md)。

`server/request-auth.ts` 区分拥有者、成员、访客与 service 信任的环回请求。环回地址本身不是跨权限的授权凭据；桌面能力、服务白名单、成员作用范围和卡片答复者必须分别校验。

## 当前检查

- `server/request-auth.test.ts`：不同信任等级、可访问路由、成员请求过滤与拥有者判定。
- `server/card-answerers.e2e.test.ts`：请求人、其他成员、管理员及 service 请求对审批卡的访问边界。该工作流应使用当前隔离 Pi 夹具，不能因旧引擎假设失败而降低权限检查。
- `server/decision-log.test.ts` 与 `server/decision-log-wiring.test.ts`：答复人、保留期、管理导出、脱敏与 CSV 公式处理。
- ~~`server/hosted-access.test.ts`~~ 与 `server/hosted-models-api.test.ts`：旧部署环境和历史会话不能重新加载企业服务或开放托管模型接口，错误响应不能泄露模型凭据；本机健康检查仍可用。

这些检查保留团队和数据边界；不能用“旧服务已移除”代替授权测试。实际通过情况以对应 SHA 的报告为准。本页不证明线上 Slack、企业门户、远程配对或真实供应商服务可用。
