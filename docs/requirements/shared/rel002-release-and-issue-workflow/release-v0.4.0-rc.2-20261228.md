# AI Bot v0.4.0-rc.2 Windows 预发布

## RC 发行结果

[v0.4.0-rc.2](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.2) 已发布 Windows x64 预发布版。候选提交为 1678e6555d9ad3765ca964b2be504be8d97f4657。

[完整 Windows 八片](https://github.com/zhshenry/ai-bot/actions/runs/52146958154)、[草稿安装](https://github.com/zhshenry/ai-bot/actions/runs/52159372394)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52159827822)和三条升级路径均通过。

- 0.4.0-rc.1 → 0.4.0-rc.2: https://github.com/zhshenry/ai-bot/actions/runs/52159827794
- 0.3.0-rc.6 → 0.4.0-rc.2: https://github.com/zhshenry/ai-bot/actions/runs/52159827785
- 0.2.4 → 0.4.0-rc.2: https://github.com/zhshenry/ai-bot/actions/runs/52159827913

## 本次变化

- 升级亮点展示应用架构和智能 UI 示例。查看示例不会自动开启智能 UI。
- 修复 Codex Desktop 和独立命令行连接详情重复显示设置的问题，桌面端标明内置引擎。
- 保留存量应用连接与有效签到授权。主动卸载后重装仍需重新确认自动领取。公网环境下，企业源不可达不再单独触发侧栏误报。
- 连接器按宿主版本选择兼容包。公开连接器清单签发及内网部署单独验收。
- BETA 的网页版增强沿用浏览器选择，启用 Chrome 控制引擎时默认开启。个人单聊智能 UI 默认关闭。

## 交接范围

以下保留交接时的验证边界，安装及升级结果以上方实测为准。

- REL025: 存量应用升级兼容，原生 CLI 历史来源、CodeAI 登录识别、果办按需启动偏好和三款签到应用的重装授权；遗留：Windows 八片、安装升级和真实客户端账号联调另验，未发布此修复。
- REL027: 桌面侧栏按软件源和当前网络区分连接器检查失败，避免公网误报企业源离线；遗留：完整 Windows 八片、安装升级和真实企业 VPN 切换另验。本次未发版。
- REL028: 统一连接器目录按主程序兼容性选择制品，保留旧版目录、续签和撤销；遗留：完整 Windows 八片、真实发行件安装及跨版本升级、生产目录部署与远端回读待独立验证。
- REL028: BETA 网页版应用增强开关与 Chrome 控制引擎联动；遗留：完整 Windows 八片、真实发行件安装及跨版本升级、生产目录部署与远端回读待独立验证。
- REL029: REL029 个人工作区智能 UI Beta，含开关、只读试算、数据与文稿、追问草稿、手动重新生成、打包首张卡片修正、协议验证及文档。共享文件仅纳入 REL029 的修改。；遗留：完整 Windows 回归、安装升级验收及发布未执行。第二模型与订单题未取得可评分结果，12 次预算用完。仅本机文件实测，未接企业实时业务库。
- REL002: RC2 共享语言资源、需求总表和关联回归选测
- REL006: Codex 桌面端与 CLI 连接详情刷新去重、内置引擎文案和窄屏模型显示
- REL002: Windows 0.4.0 从 RC2 起展示应用架构、智能 UI 两张更新亮点及本地示例，支持手动回看和跳转；遗留：需同时包含 REL028、REL029 及 RC2 共享语言、需求总表和预检选测。完整 Windows 回归、安装及真实跨版升级由发布会话验收。
