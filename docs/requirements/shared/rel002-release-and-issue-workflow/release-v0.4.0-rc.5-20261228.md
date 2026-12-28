# AI Bot v0.4.0-rc.5 Windows 预发布

## RC 发行结果

[v0.4.0-rc.5](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.5) 已发布 Windows x64 预发布版。候选提交为 ccb10e3884f828f659332c286edf215484086bfd。

[完整 Windows 八片](https://github.com/zhshenry/ai-bot/actions/runs/52248839195)、[草稿安装](https://github.com/zhshenry/ai-bot/actions/runs/52262579016)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52263274659)和三条升级路径均通过。

- 0.4.0-rc.4 → 0.4.0-rc.5: https://github.com/zhshenry/ai-bot/actions/runs/52263274951
- 0.3.0-rc.6 → 0.4.0-rc.5: https://github.com/zhshenry/ai-bot/actions/runs/52263274908
- 0.2.4 → 0.4.0-rc.5: https://github.com/zhshenry/ai-bot/actions/runs/52263274824

## 本次变化

- Codex 运行概览按已授权来源显示查询时间、主任务与子会话。无法从共享服务确认的任务标为状态未核实。
- 内部审核记录按原生类型识别。普通会话即使使用相同标题也会保留。
- 桌面和命令行连接器支持独立更新部分厂商字段映射，原授权范围保持不变。连接器分发与独立窗口实机联调分别记录。

## 交接范围

以下为开发交接时的验收边界。安装及升级结果以上方实测为准。

- REL025: Codex 桌面与 CLI 连接器独立字段适配、运行总览与会话快照；遗留：完整 Windows 八片、安装覆盖、真实独立窗口与账号验收、签发分发及发布另验
