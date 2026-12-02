# Bot 设置与全局默认

右侧详情用于查看、模型选择和记忆、技能、工作文件夹等上下文入口；齿轮打开同一个 Bot 设置页，修改当前 Bot 的指示、批准、回复、通知和应用权限。低频独有内容放在该页的“更多设置”，不再提供第二套完整配置树。

全局规则在设置的“Bot 默认与规则”中编辑，不能把当前 Bot 设置保存成全局默认。设备默认通话模式位于 AI 的语音与通话区域，对该设备上的所有 Bot 生效。

隔离验证入口为 `scripts/verify-bot-settings.ts`；先确认其挂载的当前组件及临时数据目录，再使用打印的预览 URL。旧布局脚本存在不等于当前安装版已验收。不要连接用户正在运行的应用。

## 当前交互检查

1. 修改当前 Bot 的指示、通知或权限后，重新打开并读取该 Bot，确认保存范围没有扩展到其他 Bot。
2. 从详情打开记忆、技能和工作文件夹；资料库保持产物范围。执行记录保留一个入口，并明确显示“这个 Bot”。
3. 打开“更多设置”检查出站、工具、团队文件、语音及历史独有内容；历史恢复取消不写入，确认后必须校验当前修订，不能覆盖并发更新。
4. 切换 Bot 时，前一个 Bot 的慢响应、未完成读取或错误不能显示到新 Bot 下。嵌套确认层的 Escape 只关闭当前层，退出后焦点返回有效入口。
5. 当前模型选择只改目标 Bot 或对话的模型；普通 Bot 使用 Pi，本机 CLI 作为应用委派，不能从旧详细设置恢复主 CLI 选项。

相关检查保留 `src/components/BotSettingsDialog.escape.test.ts`、`src/components/BotSettingsDialog.library.test.ts`、`src/components/bot-panel/PanelShell.dom.test.ts`、`src/components/bot-settings/ModelSection.test.ts`、`server/new-bot-defaults.test.ts` 和 `server/package-import.test.ts`。它们覆盖退出、产物入口、面板导航、模型作用范围、创建默认与导入；应按各次实际运行记录判断结果，不能把这里的命令清单当成通过证明。

旧远程客户端代理、组织登录和已删除的导入对话框不再是验收入口。团队权限、文件导出及本机新建 Bot 的验证继续保留。
