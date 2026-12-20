# AI Bot v0.2.4-rc.12 预发布验收

## RC 发行结果

2026-12-21 · [v0.2.4-rc.12](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.12) 已公开为 Windows x64 预发布版。候选提交为 `f0d951e5f4df152bf928bc59ec1c074de99f5bde`。正式版仍为 v0.2.3。

- 交接与冻结候选预检通过。[Windows 完整回归](https://github.com/zhshenry/ai-bot/actions/runs/50671165123) 八个分片均通过，跳过与待办不计入通过。
- [草稿安装](https://github.com/zhshenry/ai-bot/actions/runs/50681820055) 和 [公开安装](https://github.com/zhshenry/ai-bot/actions/runs/50682250366) 通过。四项资产、安装和升级回执见[证据清单](evidence/release-v0.2.4-rc.12-20261221/manifest.json)。
- 0.2.4-rc.11 → 0.2.4-rc.12: https://github.com/zhshenry/ai-bot/actions/runs/50682250463
- 0.2.3 → 0.2.4-rc.12: https://github.com/zhshenry/ai-bot/actions/runs/50682250467

## 范围与验收条件

2026-12-21 收到七个会话结束后发布下一版 RC 的请求，用户另确认纳入已交接的反馈改动。以 v0.2.4-rc.11 为对照，仅发布 Windows x64 安装版。正式版仍为 v0.2.3。

- REL019、REL016、REL018 覆盖内置浏览器接管与交还、对话摘要和来源、压缩后记忆衔接、偏好更正与可撤销整理。语义检索评估仍待办。
- REL005、REL009、REL012、REL020 覆盖搜索布局、默认头像、已保存的例行任务卡片和应用会话菜单。
- REL003 覆盖反馈预览、截图遮挡、日志摘要选项及 WeLink 文件发送。真实企业文件策略、账号回执与接收端部署另验。
- REL002 覆盖升级亮点和开发交接选测、调度及去重。连接器独立安装原型与其他开发分支不在本轮范围。
- 要求独立交接、说明核对、完整候选预检、同次 Windows 八片、草稿安装、公开安装及从 v0.2.4-rc.11、v0.2.3 真实升级。开发测试不代替发行验收。

## 候选准备复核

首次批量选测时，前四份清单共选出 205 个不同测试文件，包含 153 个关联测试文件。核对各份均已启用 Windows 八片后，保留完整计划继续。提前执行 lint 时发现记忆整理的标题判断与空字符匹配触发两条检查，停止旧快照的依赖扫描。改用等价的字符串检查，复核 240 组输入，重新执行 lint 和完整交接。历史中止记录保留，不计入验收。

## 首轮候选复核

[首轮 CI](https://github.com/zhshenry/ai-bot/actions/runs/50667347878) 的语言资源选测用例在 GitHub 环境下漏计了两项报告参数。未打标签或发布。修正测试以分别核对本机与 GitHub Actions 的完整命令行，保留原文件、语言守卫和回退断言。模拟 CI 环境下 133 项通过。四份受影响的交接重新验证，按新提交重新验收。
