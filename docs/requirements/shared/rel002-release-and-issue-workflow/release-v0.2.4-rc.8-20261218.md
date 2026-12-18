# AI Bot v0.2.4-rc.8 候选与发行记录

## RC 发行结果

2026-12-18 · [v0.2.4-rc.8](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.8) 已公开为 Windows x64 预发布版。候选提交为 `2c4f164b1bcc3157b945fc2ca91a5351a84f9400`。正式版仍为 v0.2.3。

- 整合交接与冻结候选预检通过。[Windows 完整回归](https://github.com/zhshenry/ai-bot/actions/runs/50212861843) 通过八个分片，跳过与待办不计入通过。
- [草稿安装](https://github.com/zhshenry/ai-bot/actions/runs/50226034634) 和 [公开安装](https://github.com/zhshenry/ai-bot/actions/runs/50226645589) 通过。四项资产、安装和升级回执见[证据清单](evidence/release-v0.2.4-rc.8-20261218/manifest.json)。
- 0.2.4-rc.7 → 0.2.4-rc.8: https://github.com/zhshenry/ai-bot/actions/runs/50226645854
- 0.2.3 → 0.2.4-rc.8: https://github.com/zhshenry/ai-bot/actions/runs/50226650449

## 交付范围

2026-12-18 · 本轮按用户在发布会话中要求的「继续发布」推进 Windows x64 预发布。Coding 应用、公司应用和权限管理已完成开发交接。准备基线为 `457e1899c25214d320176c9dabb6a3dc66f60d42`。对照上一预发布 v0.2.4-rc.7 和正式版 v0.2.3，准确候选和发行结果由公开后的验收记录绑定。

本次涉及待办、记忆、应用权限与操作审核、任务进度、桌面会话、消息渠道、网络诊断和 CodeHub 多站点。用户可见变化以[本版更新记录](../../../../CHANGELOG.md)为准。华为云 WeLink 会议仅为技术原型。CodeAI 窗口定位、果办与企业账号的真实环境能力受客户端版本、用户授权和网络条件限制。

## 验收边界

- 原交接分别保留。重新核对共享文件和受影响的关键用例，按审批与任务、连接应用与消息渠道两组复验失效的范围，另核对会话卡片和结果展示。未修改的间接依赖由同一候选完整 Windows 八片认证。
- RC7 数据格式兼容检查 20 项通过、2 项跳过。更新弹窗在 960 × 820 亮色和 360 × 560 暗色下核对摘要、展开、滚动及收起。旧客户端最多提取前四项。
- RC7 基线定时检查中两个实时页面用例失败，本次开发快照上定向复测通过。此前 QQ 模拟网关出现心跳重连，定向复测通过。复测不表示消除了偶发时序风险。
- 候选阶段不预写发布结果。正式发行条件包括完整 Windows 验证、实际安装及 RC7 和 v0.2.3 两条升级路径的核对。
