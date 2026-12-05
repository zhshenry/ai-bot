# REL017 · 默认开启的眼睛开关验收

2026-12-05，按用户提供的设置截图与明确要求，将图片能力下拉框改成眼睛按钮，放在删除键左侧：点亮为多模态（图片理解），灰色为关闭，默认开启。本次修订尚未发布，原 v0.2.3-rc.1 三态版的发行结果保留原范围。

## 行为与兼容

| 场景 | 原三态版 | 本次修订 |
| --- | --- | --- |
| 每个模型的设置 | 支持／不支持／未确认下拉框 | 原位改成紧挨删除键左侧的小眼睛，蓝色开启、灰色关闭 |
| 缺省、新增、旧 unknown | 未确认，过滤图片 | 默认开启，设置、模型目录、选模菜单、附件与 Pi 请求一致 |
| 明确 unsupported | 过滤图片 | 继续关闭，不覆盖已有选择 |
| 读取列表、保存与取消 | 草稿保存流程 | 保留；读取清单不覆盖显式关闭，点击眼睛不自动保存，Enter 可切换，取消恢复保存值 |
| 工具与历史图片 | 依模型能力过滤 | 关闭后继续过滤，重新开启可发送保留的原图；工具审批和文件访问规则保持原边界 |

为保持旧配置兼容，API 仍接受旧 unknown 值；共享解析将其按开启默认处理。没有新增能力字段、供应商推断、自动测试请求或音视频配置。本开关声明的是图片输入，不证明实际厂商模型已经通过视觉验收。

## 环境与实际界面

Windows、Node v24.16.0，根目录 dev，基础提交 `f96de2fd2bd064497cc79c282ce3ce769562df33`。开工时工作区干净。本轮未切换分支、提交、推送或发版。

使用仓库 `control-ai-bot` 的真实 App 与 Pi SDK、临时目录 `aibot-verify-data-XewNwI`、回环模型和服务。Browser 插件未提供（`Browser plugin not available`），复用仓库 agent-browser 路径与现有 headless Chrome 程序，仅创建临时配置，不接触用户正在使用的应用或模型账户。

验证路径：设置 → AI → 编辑连接 → 默认亮眼 → 点击关闭 → 读取模型 → 保存 → Enter 临时开启 → 取消 → 重开仍关闭；随后切换中英文、深浅主题及窄窗口。

| 渲染检查 | 结果 |
| --- | --- |
| 页面身份／非空 | `Isolated AI Bot Chat`，包含 Pepper 与实际设置表单 |
| 框架错误浮层 | 无 Vite error overlay |
| 图标位置 | 两行眼睛按钮的下一相邻元素均为删除按钮 |
| 亮／灰状态 | 深色开启 `rgb(127,192,255)`、关闭灰色；浅色开启 `rgb(11,105,204)`、关闭灰色 |
| 布局 | 1440×1000 与 520×1000；窄窗模型行宽及 scrollWidth 均 425px，无横向溢出 |
| 持久化与键盘 | 保存后第一模型为 unsupported、第二模型默认 supported；Enter 仅改变草稿，取消后恢复关闭 |
| 选模菜单 | 仅显示支持图片／不支持图片，不显示未确认，保留所选模型 |
| 控制台 | 0 error／warning，仅开发服务提示 |

与用户参考对比：移除占宽的下拉框及弹出菜单，使用与原删除键相同尺寸的图标按钮；保留原模型输入框、删除键、读取模型和底部保存／取消。

界面与请求证据见 [设置检查](evidence/eye-toggle-20261205/settings-ui.json)、[实际会话](evidence/eye-toggle-20261205/conversation-ui.json)。截图：[英文深色](evidence/eye-toggle-20261205/eyes-en-dark.png)、[英文窄窗](evidence/eye-toggle-20261205/eyes-en-dark-520.png)、[中文浅色](evidence/eye-toggle-20261205/eyes-zh-light.png)、[中文窄窗](evidence/eye-toggle-20261205/eyes-zh-light-520.png)、[选模菜单](evidence/eye-toggle-20261205/menu-zh-light.png)。

## 请求与自动检查

先更新断言，在旧实现复现 16 项失败，分别覆盖按钮类型、默认值、菜单和图片请求；修改实现后，7 个文件 208 项通过，见 [原始报告](evidence/eye-toggle-20261205/targeted.json)。

```powershell
pnpm exec vitest run src/components/PiModelSettings.dom.test.ts server/drivers/pi-agent.test.ts server/routes/instances.test.ts src/components/Composer.simple.test.ts src/components/ModelPicker.simple.test.ts src/components/ModelPicker.primary.dom.test.ts server/provider-key-flow.test.ts --reporter=dot --reporter=json --outputFile=.aibot-scratch/verify-evidence/model-image-eye/targeted.json
```

专项包含三种协议各自的 supported／unsupported／unknown／缺省共 12 组图片请求、截图工具结果、历史恢复、单聊与房间图片草稿、跨模块连接凭据及菜单保存权限。原有 Composer happy-dom 背景请求的 `localhost:3000 ECONNREFUSED` 日志仍存在，未造成未处理错误；真实隔离 UI 的控制台另行通过。

真实隔离会话绑定 Bot `1a9e8d49-3f8d-4139-b853-7c9ab46a92dc`、线程 `b8b26eac-7297-4a99-aadc-37742cd65bef`。默认开启、关闭、重新点亮三轮请求的图片数量为 1、0、1；只有关闭时有 SDK 的 image omitted 占位，原图恢复通过。

类型检查、变更文件严格 Lint、本地化检查通过。本地化目录两种语言、12223 个英文键对齐；更新眼睛提示文案，保留生成器补齐的既有 nativeCli.formerCursor 哈希。

`pnpm build` 通过，含前后端类型检查与生产 UI；保留既有 CSS `::highlight`、Zod 注释和大 chunk 构建提示。沿用现有 CI 对 shared／server／renderer 的范围分类，没有缩小门禁；没有新增依赖或打包资源。

追加 `pnpm test:packaged-server` 首轮时，工作区同时出现其他开发会话的 Codex 历史查询改动；服务端编译在 `server/drivers/pi-agent.ts:262` 报 TS2322：`CodexConversationQuery` 不能赋给 `Record<string, unknown>`。并行写入随后已把审批输入修正为字段副本，本轮未覆盖其内容。基于修正后的实际代码重新执行打包检查通过：独立目录、不可达 node_modules 启动、13 个代理路径、MCP、CLI、加密备份、回环信任和编译缓存复启均通过；同文件 Pi 运行回归追加 47 项通过，见 [追加报告](evidence/eye-toggle-20261205/pi-agent-final.json)，与原专项有重叠，不叠加为新的总数。前面各项结果保留各自验证时点，不替代整个工作区的完整候选门禁。

验证后已停止隔离启动器；22210、5173、24948 端口无监听，临时目录 `aibot-verify-data-XewNwI` 已清理。

## 边界

本轮不代表已发布 RC、安装包或真实厂商模型通过验收。默认开启是用户要求的配置行为，不依据模型名称推断；实际不支持图片的模型应关闭眼睛。完整 Windows 候选门禁与真实安装仍由下一发行候选记录。
