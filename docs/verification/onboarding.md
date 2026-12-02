# 欢迎与首次连接

当前保留首次启动的欢迎页面和模型连接流程。聚光式应用操作导览、设置中的重播欢迎按钮、自动巡视消息及导入技能快捷按钮已经移除。进入主 Bot 后继续同一个对话，不新增第二个普通对话。

当前基础检查为 `src/lib/onboarding.test.ts`、`src/lib/welcome-draft.test.ts`、`src/lib/default-bot.test.ts`、`src/components/onboarding/WelcomeGate.test.ts`、`src/components/onboarding/WelcomeFlow.test.ts` 和 `src/components/HelperIntro.test.ts`。

界面验收使用独立工作区和隔离模型，确认欢迎流程能连接或稍后设置，进入对话后没有退役的导览、巡视和技能导入入口。测试存在不等于真实供应商已验收，安装验证另按 [发行规范](../operations/release.md) 执行。
