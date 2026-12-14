# REL018 · 记忆页隐藏归档 · 2026-12-14

用户要求不再显示 `archive`。普通记忆页读取主题时过滤 `memory/archive.md`，不请求或展示归档正文；常用记忆与其余主题继续原有的编辑、自动保存和冲突处理。服务端归档文件、目录接口、历史检索与模型提示词没有改动。本增量在根目录 `dev` 开发，未提交、推送或发布。

Bot 拥有自己的记忆目录，一个 Bot 可以整理多个主题。主题名来源于文件名，同名主题在不同 Bot 下各自独立。`MEMORY.md` 的有效内容在容量限制内加入提示词，包括正文中的日期和来源；主题默认只加载目录，正文按需读取，读取时保留原文标记。

## 验证

- 修改前通过 DOM 用例复现：归档正文会出现在记忆页。
- 独立临时服务、数据与 Electron profile 验证通过：归档字段和正文均不显示，常用记忆与 WorkBuddy 主题可见，主题真实输入后自动保存，归档接口原文及目录记录保留。
- 前端构建通过；构建器保留已有 CSS highlight、依赖注释及大分块告警。
- 原始界面报告及截图见 [本轮证据](evidence/20261214-archive/report.json)。首次脚本沿用旧版详情入口超时，修正为当前动态页导航后通过；原失败保留在 `.aibot-scratch/verify-evidence/memory-archive-20261214/report.json`。
- 当前源码范围、类型、静态检查、关联回归及退出结果，由 `pnpm release:handoff` 记录于 [开发交接原件](evidence/20261214-archive/handoff/receipt.json)。以原件状态判断检查是否完成。

完整发行候选 Windows 门禁、安装与发布另验。

![归档隐藏后的 Bot 记忆页](evidence/20261214-archive/memory-1440-daylight.png)
