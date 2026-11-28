# AI Bot Pi 主引擎与持续聊天验收

日期：2026-11-26。本地改造，未发布安装包或部署云端。

## Pi 主引擎与 CLI 应用

- Bot 通过固定版本 1.6.0 的 Pi Agent Core／Pi AI 在 API 服务内执行；后台例行任务复用这一执行路径。
- Chat Completions、Responses、Anthropic Messages 的流式回复、真实 SDK 工具循环与错误回收经过测试。
- 主模型菜单来自「设置 → AI → 模型连接」，只列该连接配置的模型 ID；API 元数据不返回密钥。编辑保留原密钥与上下文限制，变更地址需要重新提供密钥。
- 七种 CLI 位于「连接应用 → 本机 CLI 应用」。`run_cli` 创建独立子调用，保留本机配置，结果返回 Pi。审批、拒绝和取消经过回归；受限访客不开启本机 CLI。
- 实窗验证了 Pi → 模拟 Claude CLI → Pi 最终回答；CLI 结果确为项目夹具的 `hello from fake claude`，最终回答通过宿主消息完成事件持久化。
- 手动触发一个独立例行任务，实际进入后台执行队列并通过 Pi 模型接口完成；Bot 主聊天 ID 保持不变。

## 一个 Bot 的持续聊天

- 侧栏、顶部按钮／标签、简洁与高级菜单均不再提供普通 Bot 新建或切换会话。旧新建 API 重复调用返回同一主聊天；分叉返回 410，历史切换和主聊天单独删除／归档被拒绝。
- 迁移保持 Bot ID、消息与文件；普通非主聊天归档。首次备份不被重复启动覆盖，失效的旧主聊天缓存不作为新的主聊天依据。
- 完整服务重启后，Bot ID、主聊天 ID、已保存回复和 Pi SDK 工具上下文均恢复。
- Start fresh 保留同一聊天；下一轮请求不再重放重置前的 SDK 上下文。刷新和切换主题保留已保存的聊天记录。

## 持续聊天能力声明与内部入口

- 补齐了每轮系统提示；Bot 不再收到“每轮最多新开五个独立会话”的说明。旧历史回复不改变当前聊天规则。
- 原始 MCP、工具搜索／桥接及打包代理均不提供 `start_thread`、`close_thread`、`burst`。旧内部写入路径与队友 `thread: new` 请求被拒绝；历史读取和普通队友派发仍保留。
- `server/self-threads.e2e.test.ts` 使用隔离服务、真实 Pi SDK 和本地模拟模型：保存一条旧能力回复，再发送用户问题并强制尝试四种旧调用，确认工具拒绝、主聊天 ID／数量不变、旧回复保留、公开旧新建接口仍复用主聊天、分叉仍返回 410。模拟模型不构成个人真实模型账号的自由回答测试。
- 补验共 9 个文件、478 项测试通过；最后类型声明调整后单独复验 Pi 场景通过。最终构建、相关 lint 和空白检查通过。日志位于证据目录的 `continuous-chat-capabilities/`，包括 `regression.log`、`isolated-pi.log`、`build.log`。

## 2026-11-27：持续聊天提示一致性

- 总协调 Bot 的动态提示只要求读取既有任务记录、汇总结果，不再要求调用停用的 `close_thread`。个人应用的共享场景只允许已有、授权的私密协作路径，不再引导用 `start_thread` 新开自己的聊天。
- 每轮系统提示明确：旧角色说明、技能、记忆和历史工具回执不能授予当前工具集没有的多会话能力。旧消息与这些用户资料保持原样。
- 电脑借用、设置、Bot API、CLI 失败、消息过大和试用额度不足的文案不再建议新开 Bot 聊天。权限检查和审批卡未放宽；记忆审阅不能自动授权当前聊天的外部内容，Start fresh 也不授予权限。群聊与后台执行记录仍沿用各自规则。
- 新旧消息过大、试用额度错误均可识别；中英文当前文案与翻译源校验同步。模型默认值说明区分未来工作记录与现有主聊天的选择。
- 移除压缩通知下的「新聊天」提示、按钮与派生状态；压缩摘要、摘录与 Start fresh 分隔线保留。实窗调用真正的压缩接口后确认入口消失，再从输入框的上下文菜单执行 Start fresh，主聊天 ID 和所有已保存消息保持不变。
- 关键回归：`critical.log` 的其余 14 个文件通过；Bot API 文件一次分配到 fetch 禁用的临时端口，单独复验 25/25 通过（`bot-api-rerun.log`）。工具目录快照 55/55；本轮权限指导定向检查 6/6（77 项未纳入该定向运行）；隔离 Electron 7 项检查通过。构建、相关 lint、语言包与字阶检查通过，改动 UI 文件的严格静态审计为 0 项问题。
- 扩展回归未全绿：保留已有时间格式断言、旧配对夹具（接口已返回开发中）、已不提供的语言、原生词条／旧设置路径断言，以及 Windows 符号链接权限失败。没有为通过这些断言恢复已下线功能。完整初跑记录分别为 `focused.log`、`regression.log`、`integration.log`、`final-regression.log`。
- `fresh-runtime.json` 证明新启动服务下发了完整规则，未包含建议调用停用工具的动态段落；`live-after.json` 是个人 DEV 的只读检查，仍为旧进程且未包含新规则。本轮未停止个人实例、修改个人历史或向个人模型发测试问题。完整退出原 DEV 后重新运行 `npm run dev` 才会加载后端修复，刷新页面只更新前端。

本次证据位于下文证据目录的 `continuous-chat-prompts/`：`native.json`、`native.log`、`compacted-desktop.png`、`fresh-narrow.png`、`final-build.log`、`i18n.log`、`lint.log`、`ui-lint.log`、`premium-audit.json`、`typography.log`。

## 测试与界面

- 综合回归：20 个测试文件，402 项通过，9 项原有条件跳过。记录为 `pi-runtime-tests.json`。
- 最后服务端变更复验：Pi、模型连接和迁移三个文件，44 项通过。记录为 `pi-runtime-final-server-tests.log`。
- 隔离 Electron：29 项通过，无未捕获的页面脚本错误；包含浅色、深色、玻璃主题及 400／700／1280 逻辑像素窗口。
- 构建、服务端与界面类型检查、lint、多语言目录检查通过；字阶检查覆盖 30 个 CSS 文件。新增连接界面和 CLI 应用区域的严格 UI 源码审计为 0 个问题。

使用真实 Pi SDK、真实 AI Bot HTTP／事件／存储链路及现有 CLI Driver；模型 HTTP 服务和 Claude 可执行程序由隔离夹具模拟。没有验证个人真实模型账号、其他六种 CLI 的在线调用或云端生产部署。本次未运行全仓全部上游测试。

## 证据

证据目录：`C:/Users/henry/.codex/visualizations/2026/11/20/01a1f7f1-b340-7eb1-948a-b02bc2d2567a/onobot/`。

- `verify-pi-runtime.mjs`、`pi-runtime-native.json`、`pi-runtime-native.log`：实窗、服务重启与后台任务。
- `pi-runtime-ai-settings.png`、`pi-runtime-cli-apps.png`、`pi-runtime-chat.png`：配置、应用、聊天画面。
- `pi-runtime-midnight.png`、`pi-runtime-onosan-mist.png`：深色与窄窗。
- `pi-runtime-tests.json`、`pi-runtime-final-server-tests.log`：测试结果。
- `pi-runtime-build.log`、`pi-runtime-server-typecheck.log`、`pi-runtime-lint.log`、`pi-runtime-i18n.log`、`pi-runtime-typography.log`、`pi-runtime-ui-audit/audit.json`：静态检查。

浏览器插件在本任务中不可用，实窗使用 Playwright Electron。临时服务、模拟端点及独立桌面实例由夹具关闭；个人数据目录保持独立。
