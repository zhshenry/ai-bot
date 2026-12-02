# 旧云工作区迁移教程已撤下

相关旧云端团队、迁移和借用入口已退役。本文保留历史行为说明，失效源码引用使用删除线；验证命令已指向当前退役边界。当前范围见 [退役验收](../requirements/shared/rel005-upstream-retirement-and-identity/workspace-retirement-20261202.md)。

当前发行不提供旧云账号注册及购买，也不通过旧设备配对流程发起工作区云迁移。日常数据迁移使用设置中的数据与备份，见 [工作区备份](workspace-backups.md)。

底层迁移与序列化的安全检查继续保留，不能把界面入口退役当成删掉团队、文件、凭据和导出权限测试的理由。本批仍报告 ~~`server/cloud-send-kinds.e2e.test.ts`~~ 的旧契约失败，不能宣称旧迁移全流程已通过。
