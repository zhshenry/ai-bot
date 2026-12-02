# 浏览器步骤的验证边界

当前模块基础检查为 `server/browser-steps.test.ts`。旧浏览器录制端到端脚本已经移除，不能继续引用其历史截图或不存在的命令作为完整界面验收。

本机 Windows/Linux 的自动电脑步骤回放尚未具备已验证的驱动树能力；运行状态应以真实就绪检查为准。保存步骤的规则、权限、日志和回放模块测试仍保留，见 [本批运行契约记录](../requirements/shared/rel005-upstream-retirement-and-identity/runtime-contracts-20261130.md)。
