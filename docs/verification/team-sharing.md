# Bot 与团队模板的导出边界

相关旧云端团队、迁移和借用入口已退役。本文保留历史行为说明，失效源码引用使用删除线；验证命令已指向当前退役边界。当前范围见 [退役验收](../requirements/shared/rel005-upstream-retirement-and-identity/workspace-retirement-20261202.md)。

模板导出保存指示、技能和例行任务等可共享内容；不能带出聊天、记忆、秘密或连接凭据。导出接口按请求身份筛选可见 Bot 与团队。底层模板、包格式和导入校验继续保留，不能因旧社区发布入口退役而删掉权限和数据边界检查。

当前 HTTP 路由在 `server/routes/share.ts`：`POST /api/share/export` 创建模板，模板 ID 下的保存、下载及可用团队库操作各自经过权限检查。GitHub 状态接口报告连接已移除，不能继续指引用户登录旧社区或通过 Composio 发布。

旧的通用 HTTP 导入入口已撤下；不能照旧教程发送导入请求，也不能因 `server/package-import.ts` 仍存在就宣称原导入对话框已打通。包导入内部功能的检验与当前可见入口应分别核对。

## 自动检查

`shared/share-folder.test.ts`、`shared/skill-files.test.ts`、`server/share.test.ts`、`server/share-skill-files.test.ts`、`server/share-team-templates.test.ts`、`server/package-export.test.ts`、`server/package-import.test.ts`、`src/lib/template-share.test.ts` 保留格式、技能文件、可见范围、去重、秘密排除与恢复边界验证。

`server/share.e2e.test.ts` 和 ~~`server/cloud-team-templates.e2e.test.ts`~~ 的工作流需要使用当前 Pi 隔离夹具；旧主 CLI、旧社区或旧连接器假设应迁移，不能恢复产品服务来满足测试。每次结果以准确 SHA 的报告为准，此页不宣称这些工作流已全部通过。

手动验收只使用新建的临时工作区和明确的合成数据：建立有权与无权访问的 Bot，导出后逐文件检查，确认没有聊天、记忆、密钥、连接地址和未授权 Bot。保存、下载、覆盖及导入分别验证，取消操作不得写入。真实 GitHub 发布和用户数据迁移不属于该隔离检查。
