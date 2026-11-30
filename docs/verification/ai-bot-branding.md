# AI Bot 品牌文案验收

2026-11-26。本轮统一当前产品的名称和 Bot 身份说明，保留上游来源、真实外部服务名以及兼容标识。未迁移个人数据、密钥、协议或文件夹，也未执行发布。

## 修改范围

- 英文目录修改 160 条，简体中文修改 135 条。语言键、占位参数和既有语言选择保持一致。
- 托盘、窗口标题、更新与屏幕控制错误、登录启动提示和浏览器故障说明使用 AI Bot。
- Bot 身份、工具说明、历史召回、来源说明和电脑操作提示使用 AI Bot。默认 Bot 的职责写为主助手，保留用户自己取的 Bot 名字。
- macOS 语音组件的显示名称、组件名称和权限用途说明改为 AI Bot；这里只验证了元数据，未进行 macOS 实机验收。
- 关于页继续注明基于 OpenMausBot，代码常量明确命名为 `UPSTREAM_APP_NAME`。错误报告入口、工具说明及接收回执明确称为上游团队。

## 有意保留的名称

| 位置 | 保留原因 |
| --- | --- |
| 关于页、LICENSE、NOTICE、原作者和上游仓库链接 | 来源与许可说明 |
| MausBot Cloud、MausBot Relay、上游错误报告服务 | 对应实际外部服务，不能改名后冒充 AI Bot 自有服务 |
| 已发布的 `openmausbot` 命令和上游服务地址 | 当前可执行的命令与真实地址 |
| `openmausbot://`、请求头、IPC、`AI_BOT_*`、存储键、来源签名 | 现有数据和通信兼容标识，未做字符串级迁移 |
| `com.openmausbot.app` 和语音组件标识 | 原生 SDK 与权限兼容标识 |
| `OpenMausBot Speech.app` 和“文稿 › MausBot” | 实际组件路径与输出文件夹，提示仍指向真实位置 |
| 旧默认 Bot 名称判断、旧错误识别、测试输入 | 兼容旧记录和消息；更新提示同时验证新旧名称输入 |
| 未启用的旧推广目录文案、历史文档与注释 | 本轮没有删除上游历史资料，也没有重新开放推广入口 |

## 验证结果

| 检查 | 结果 |
| --- | --- |
| 构建与前后端 TypeScript 检查 | 通过 |
| 涉及模块的 Vitest 回归 | 15 个模块、498 项通过；工具目录及桥接目录另做只读复核，98 项通过，不重复计数 |
| 原生文字、更新错误、屏幕状态和窗口测试 | 4 个模块、34 项通过 |
| Cloud 首次问候的 AI Bot 名称 | 1 项通过，其余 4 项未在该单项运行中执行 |
| 隔离 Pi 调用与 Electron 实窗 | 17 项通过 |
| 中英文目录、键名和占位参数 | 通过，共 295 条修改 |
| 原生标识、来源签名、上游 URL、真实文件夹名称 | 通过 |
| 改动文件 oxlint 与 diff 空白检查 | 通过 |
| 字阶检查与关于页作用域 UI 审计 | 通过；未修改字号或布局 |

实窗使用一次性后端数据、一次性 Electron 配置及本机模拟 API。实际捕获的 Pi 请求包含 `You are Bamboo, a personal bot in AI Bot.`，并保留自定义名字 Bamboo。系统提示中的旧名称只剩真实 MausBot Cloud 服务；工具说明中的旧名称只剩明确标注的上游报告接收方。

Windows 实窗分别检查中英文、1280px 和 820px 桌面窗口：关于页产品标题正确、来源与许可清晰、内容未溢出，未观察到渲染异常。原生托盘与屏幕控制错误同时调用实际语言包工厂核对。

## 扩展检查发现的既有问题

以下检查未计入本轮通过项，也未宣称全库测试通过：

- `server/host/first-hour.test.ts` 仍要求德语问候；当前产品已只保留中英文，该选择会回退为英文。相关语言断言需要随已确认的语言范围更新。
- `src/components/settings/settings-places.test.ts` 的生成记录检查不通过：现有共享设置映射还保留已下线入口的旧 ID，与当前设置索引不同。本轮仅替换其品牌文字，保留原 ID，避免顺带改变设置协议和类型。
- ~~`server/first-hour.e2e.test.ts`~~（已移除，仅为当时记录，不是当前验证入口） 的旧 Cloud 引导夹具仍配置 Claude CLI 作为主运行时，没有给当前 Pi 主运行时配置模型；后续连接推荐、首次查看和里程碑断言未通过。AI Bot 首次问候已单独验证通过。本轮未改造这套 Cloud 夹具。

工具目录快照同时对齐了当前源码中此前已实施的导入下线和持续聊天记忆说明，没有借快照更新增加产品功能。

## 本机证据

目录：`C:\Users\henry\.codex\visualizations\2026\11\20\01a1f7f1-b340-7eb1-948a-b02bc2d2567a\onobot\brand-unification`

- `copy-verification.json`：语言目录与兼容检查。
- `native-qa.json`、`captured-system-prompt.txt`：实际 Pi 请求和隔离实窗结果。
- `about-zh.png`、`about-en.png`、对应 `-narrow.png`：关于页实窗截图。
- `regression-scoped.log`、`bridge-prompt-regression.log`、`catalog-confirmation.log`、`native-regression.log`、`first-hour-brand.log`：通过的回归证据。
- `regression-final.log`、`settings-map-existing-failure.log`、`first-hour-e2e.log`：扩展检查中的旧断言和夹具问题。
- `build.log`、`ui-audit.json`：构建与作用域审计。
