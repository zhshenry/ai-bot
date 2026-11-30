# 企业托管入口已退役

当前 AI Bot 不提供旧企业托管登录、许可证层或 Admin 身份服务。历史部署配置及已有管理员会话不能重新开放这些入口；旧托管请求返回 503 和 enterprise_hosting_retired。移除旧部署配置后再按本地产品的方式运行。

核查代码为 `server/deployment-policy.ts`、`server/hosted-access.test.ts` 与 `server/hosted-models-api.test.ts`。后者还检查完整旧模型目录和模型凭据不能绕过退役限制；不重新加载旧许可证模块。

本地权限和团队边界另见 [共享工作区信任](shared-workspace-trust.md) 与 [团队 Bot 访问](team-bot-access.md)，不以恢复企业托管作为前提。
