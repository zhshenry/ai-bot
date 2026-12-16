# REL002 · v0.2.4-rc.6

## RC 发行结果

[v0.2.4-rc.6](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.4-rc.6) 已公开为预发布。正式版仍为 v0.2.3。候选 b2d13a5df081864df157c2c9849be68b7636df57，前序 df79d15be4a72ac3a9b17a080ccf4f5f83935d12。

- [完整 Windows](https://github.com/zhshenry/ai-bot/actions/runs/49743651000) 第 1 次运行，八片 3223 个文件，40254 项通过、0 项失败、1062 项跳过、3 项待办。跳过和待办不计入通过。
- [开发交接](https://github.com/zhshenry/ai-bot/actions/runs/49743657958) 与本机单 worker 预检通过，核对同一候选。手工浏览器遗留见下文。
- [草稿安装](https://github.com/zhshenry/ai-bot/actions/runs/49750628159) 与 [公开安装](https://github.com/zhshenry/ai-bot/actions/runs/49751759597) 均通过，四项资产及原始回执见 [证据清单](evidence/release-v0.2.4-rc.6-20261216/manifest.json)。
- 0.2.4-rc.5 → 0.2.4-rc.6: https://github.com/zhshenry/ai-bot/actions/runs/49751758441
- 0.2.3 → 0.2.4-rc.6: https://github.com/zhshenry/ai-bot/actions/runs/49751766828

完整发布说明与弹窗四项按本轮变更核对。资料库相关的旧浏览器菜单定位及真实企业环境不属于此次实机验证结果。


用户于 2026-12-16 要求发布下一 RC，明确沿用聊天授权，记录准确候选后按完整流程发布。本轮以 RC5 标签 792c96bca4aaab2e7f4e0261c0ce4dc829630159 和两分支共同基线 df79d15be4a72ac3a9b17a080ccf4f5f83935d12 为对照。在 main 验证并发布 GitHub 预发布，保留 v0.2.3 正式版和 RC5 资产。安装与两来源升级分别验收。

## 首轮 Windows 回归修正

[首轮 CI](https://github.com/zhshenry/ai-bot/actions/runs/49738442289) 对应 94d732df1b94987e5a4c03ea29916d81a67b06a7。第 4 片的标题栏测试发现 Electron 使用旧底色。按主题 CSS 同步八个 Windows 标题栏背景值，保留原有颜色一致性断言。预检增加主题、样式表和原生标题栏之间的交叉检查。修正后标题栏、主题和预检三文件共 67 项通过。首轮未打标签或构建发行包，修正候选独立取证。

## 改动与发布说明核对

| 依据 | 对应内容 |
| --- | --- |
| REL005 应用任务卡、右栏页签、主题 | 动态与只读详情、资料库及设置导航、主题和多行输入。未接入的原型与原窗口跳转不列为已交付 |
| REL022 通讯卡片、WeLink 查询与 WeClaw Desktop | 多会话、邮件串和正文、历史归属与任务管理。保留权限、缓存和厂商验证限制 |
| REL020 安装版代理启动 | TRAE CN 和 Qoder CN 签到工具启动修复 |
| REL003 反馈网络 | 内外网判断及手动通道 |
| REL002 预检、夹具和收尾 | 工程流程，不作为客户端新功能。历史界面失败见[专项记录](release-reliability-20261207.md#rc5-后的开发交接与收尾) |

旧格式验证 20 项通过、2 项按平台和格式条件跳过。源码与类型检查通过。发布结果以本版准确候选的 Windows、安装和升级回执为准。企业网络、真实账号与本机浏览器遗留测试单列，不由 Windows 跳过项替代。
