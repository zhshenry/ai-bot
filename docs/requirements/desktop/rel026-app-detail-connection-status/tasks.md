# REL026 任务

[v0.4.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) 已发布 Windows 预发布版，通过[完整回归](https://github.com/zhshenry/ai-bot/actions/runs/52040900992)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52047826701)和两条升级验收。企业部署、连接器分发与厂商账号联调单独验收。

每项完成后写实际结果；未完成项写清还差什么。

- [x] 共用原件：`ConnectionHeader`、`ConnectionList`、`ConnectionBlock`、`ConnectionRow`、`ConnectionValue`、`ConnectionPill`、`RowAction`、`HeroAction`。块默认展开且互不影响，功能行默认收起，问题提示放在折叠外。
- [x] 多方式产品一页并列：`ProductSources` 改为「产品 + 方式列表」上下文，`PluginsPanel` 为每个方式各包一层连接器，第一个还能连接的方式带唯一的实心操作。
- [x] 命令行应用成行：`NativeCliRows`（状态、路径或运行程序、登录、模型、参考目录、本机配置），去掉「应用详情」「登录与配置」两层折叠；多来源的运行程序选择改为「来源」行。
- [x] WorkBuddy、TRAE CN、Qoder CN、OfficeAce、CodeAI：去掉「连接范围」，每个功能行自己连接；断开前确认。
- [x] 连接器：`ConnectorActions plain` 把更新、调用方操作和 ⋯ 排成块头的兄弟节点；`Gate.stateNote` 提供块副标题的状态行。
- [x] 微信／QQ／飞书表单成行，飞书「连接方式」分段，「开发者后台」放在 App ID 行，扫码等待的胶囊显示「等待扫码」「等待确认」。
- [x] 飞书多维表格、CodeHub（拆为「CodeHub CLI」「已保存的站点」）、邮件、托管 MCP 套用块与行。
- [x] WeLink 与 CodeHub 的命令行工具安装、检查更新：`CompanyCliRows` 成行，手动填路径收在行操作后。
- [x] DESIGN.md 新增「行内紧凑按钮 22px」（已获用户授权），`styles.css` 新增 `.ui-button-xs`，`control-scale.test.ts` 守卫高度。
- [x] 样式：引导线兼容行外再包一层容器；窄窗口（≤ 440px）规则补齐优先级；胶囊不换行；「能做什么」行距与原型一致；⋯ 为 24px；标签列随语言取 76px 或 124px。
- [x] 文案：新增 31 条中英文案，移除 8 条随旧交互失效的文案；`i18n:check` 通过，`--record-hashes` 已记录。
- [x] 清理：删除无人使用的「连接范围」下拉组件和本次添加的叙述性注释。
- [x] 受影响的 10 个测试文件按新交互更新并通过：WorkBuddyCard、DesktopPeerCard、CodeAICard、EmailCard、CodeHub、NativeCliSettings、EnterpriseConnectorPackage、McpServersPanel.hosted、PluginsPanel.native、control-scale。NativeOfficeCard、ConnectorPackage 和 CheckinRecovery 的测试未改即通过。
- [x] [开发版隔离验收](qa.md#开发版隔离验收)：真实渲染下点过折叠、悬停、扫码、连接器更新弹窗和 ⋯ 菜单，浅色、深色、窄窗和英文截图留档。
- [x] 开发交接 `pnpm release:handoff --snapshot`：见 [qa.md](qa.md#交接回执)。
- [ ] 候选版本完整 Windows 回归、安装和升级验收。
- [ ] 真实连接器源下的更新与安装、真实账号的连接，另验。

2026-12-27 · 与应用独立升级联测。后台检查只读清单，确认前按需预览变更。[联合验收与兼容范围](../../shared/rel025-native-agent-connection-parity/evidence/rc04.md)记录联测及外部待验项目。
