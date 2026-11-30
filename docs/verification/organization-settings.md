# 旧组织设置入口已退役

当前设置不提供旧企业账号、云套餐、公司计划备份和工作区云迁移页面。个人资料位于通用，模型连接位于 AI，日常导出与恢复位于数据与备份。配置某个 Bot 的行为仍从该 Bot 的设置进入。

当前入口与交互以 [REL005 验收](../requirements/shared/rel005-upstream-retirement-and-identity/qa.md) 为准。实现位于 `src/components/settings/pages/AppPages.tsx`；本机工作区的操作检查在 `src/components/PlacesRail.test.ts`。不再使用已删除的 OrganizationSettings 或公司备份桥接执行验证。
