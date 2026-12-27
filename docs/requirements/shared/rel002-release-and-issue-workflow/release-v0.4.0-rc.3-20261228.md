# AI Bot v0.4.0-rc.3 Windows 预发布

## RC 发行结果

[v0.4.0-rc.3](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.3) 已发布 Windows x64 预发布版。候选提交为 978dbaa28941963938f494451016b4c41ee317b1。

[完整 Windows 八片](https://github.com/zhshenry/ai-bot/actions/runs/52170555293)、[草稿安装](https://github.com/zhshenry/ai-bot/actions/runs/52176987183)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52177401019)和三条升级路径均通过。

- 0.4.0-rc.2 → 0.4.0-rc.3: https://github.com/zhshenry/ai-bot/actions/runs/52177400911
- 0.3.0-rc.6 → 0.4.0-rc.3: https://github.com/zhshenry/ai-bot/actions/runs/52177400940
- 0.2.4 → 0.4.0-rc.3: https://github.com/zhshenry/ai-bot/actions/runs/52177401004

## 本次变化

- Codex 桌面端默认列出主会话，也可以按需查询子会话。读取多轮长对话时会自动缩小分页，正文超限会说明哪些内容未能读取。
- 使用多个编程助手时，AI Bot 按连接方式和授权选择会话操作，减少把命令行操作发给桌面端的情况。
- 查看编程进度时，可以把后台任务与对应的原生会话一起核对。追加要求时区分实时传递和本轮成功后排队。

## 交接范围

以下为开发交接时的验收边界。安装及升级结果以上方实测为准。

- REL025: 18 个本机编程助手来源的能力和任务控制统一、Codex 桌面会话读取、历史与智能 UI 卡片兼容
