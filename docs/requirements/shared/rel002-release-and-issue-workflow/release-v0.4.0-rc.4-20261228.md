# AI Bot v0.4.0-rc.4 Windows 预发布

## RC 发行结果

[v0.4.0-rc.4](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.4) 已发布 Windows x64 预发布版。候选提交为 82461b6f4f3e29a48aacccc3e19e65b640f10040。

[完整 Windows 八片](https://github.com/zhshenry/ai-bot/actions/runs/52183596828)、[草稿安装](https://github.com/zhshenry/ai-bot/actions/runs/52200736707)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52201279711)和三条升级路径均通过。

- 0.4.0-rc.3 → 0.4.0-rc.4: https://github.com/zhshenry/ai-bot/actions/runs/52201279770
- 0.3.0-rc.6 → 0.4.0-rc.4: https://github.com/zhshenry/ai-bot/actions/runs/52201279684
- 0.2.4 → 0.4.0-rc.4: https://github.com/zhshenry/ai-bot/actions/runs/52201279661

## 本次变化

- 员工助手任务卡能根据后续核实的结果更新状态。不同助手的同名会话分别展示，避免把任务受理误当成完成。
- 应用能力说明会区分连接器权限与当前 Bot 的授权，减少明明只能查看却提示可以写入的情况。
- 邮件发送后可查看服务器接受和拒收的人数及副本保存情况。飞书和 QQ 的私聊定时权限按当前配对显示。
- 通过 AI Bot 托管的打车、点餐服务操作时，下单、取消及未确认用途的操作都需要逐次确认。

## 交接范围

以下为开发交接时的验收边界。安装及升级结果以上方实测为准。

- REL022: 员工助手任务卡按原 Agent、会话和追踪回执更新状态
- REL022: 托管服务的工具发现、调用、代理与逐次审批
- REL022: 邮件四项读取、发送结果与消息清单中配对私聊定时状态
- REL022: 办公应用和托管来源能力诊断、任务审批卡与智能 UI 共存
- REL022: 15 个应用逐项验收、方案取舍与跨模块关联选测
- REL025: 记录其余 15 个应用分批复核结果并关联 REL022
