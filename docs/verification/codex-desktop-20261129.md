# Codex Desktop 安装来源适配

本记录保留合并入口时期的验收事实。当前 CLI 与桌面端已分组并使用独立连接，入口、迁移及验证边界以 [REL006 验收](../requirements/shared/rel006-native-cli-and-desktop-connections/qa.md) 为准。

日期：2026-11-29。Codex 保持一个应用，分别识别独立 CLI 和 Codex Desktop 内置运行程序，两种来源共用现有 Codex 适配器、本机配置与 Pi 的 `run_cli` 委派流程。

## 发现与选择

- Windows 使用 `Get-AppxPackage -Name OpenAI.Codex` 读取当前安装包，再查找其 `app/resources/codex.exe`；也识别 `%LOCALAPPDATA%/OpenAI/Codex/bin` 中直接或哈希目录下的迁移缓存。不会把安装包 `app/Codex.exe` 图形界面启动器列为候选。
- 包信息查询隐藏执行、禁用 PowerShell Profile，限制 4 秒和 64 KiB 输出；查询失败仍可发现本机迁移缓存。一般读取缓存一分钟，用户重新检查或打开 Codex 候选列表时重新读取安装位置。
- 自动选择优先独立 CLI，保留独立 CLI 之间的 PATH 顺序；Desktop 安装包按版本选择。Windows 候选去重忽略大小写，Linux 保持路径大小写与已有 CLI 查找行为。
- 手动固定的路径优先，失效后保留该选择供用户修复；自动模式重新扫描后采用当前 Desktop 安装位置。密封测试、不信任 HOME 的进程和 Vitest 不扫描宿主 Desktop 安装。

「连接应用」保留一张 Codex 卡片。状态及展开内容显示程序来源与路径；现有路径编辑表单可选择已检测到的 CLI 或 Desktop 程序，再检查并保存。搜索 Desktop 也能找到这一张 Codex 卡片。检测不会自动连接；修改路径后需要重新连接。配置终端使用实际选中的运行程序，避免只安装 Desktop 时依赖外部终端的 PATH。

## 隔离验收

通过 `launchVerificationServer({})` 创建独立数据与 Home，使用模拟 Windows 包信息和模拟 Codex 程序。测试专用 preload 仅把夹具目录中的程序重定向到仓库的 fake Codex app-server，阻止外部 HTTP 请求；没有读取真实 Codex 登录或聊天数据。

23 项检查通过：

- Desktop 程序不在 PATH 时仍能发现；图形启动器不进入候选；更新安装包位置后重新扫描获得新路径。
- 同时存在独立 CLI 和 Desktop 时优先独立 CLI；手动选择 Desktop 后使用该程序，保持一个 Codex 应用。
- 真实路径表单保存所选来源；检测及保存不自动连接。连接后，真实 Pi Bot 的 `run_cli` 到达所选 Desktop 来源的模拟 app-server，并发起 `turn/start`。切换到 CLI 后应用恢复为未连接。
- 中文浅色、英文深色宽屏及中文 430px 窄屏没有横向溢出；检查了来源选择、长路径换行和保存后的 Desktop 状态，浏览器没有运行时异常。另有 DOM 回归覆盖保存失败保留草稿与错误、Escape 取消及终端命令。

证据：`C:\Users\henry\AppData\Local\Temp\ai-bot-codex-desktop-da606e6a2e8d4b7188ce4161e4848bd5`。`qa.mjs` 是完整隔离服务及真实组件浏览器脚本，`qa.json` 保存检查结果，`native-processes.jsonl` 和 `codex-dump.json` 记录模拟程序路径及协议调用，四张 PNG 记录中英文与窄屏状态。

已核对 48 个自有测试进程全部退出，隔离数据、浏览器资料、Vite 缓存和测试临时目录均已清理；最终报告和截图保留，见 `cleanup.json`。

没有 Browser 插件工具或 Playwright 依赖，因此使用隐藏的临时 Chrome，通过 CDP 验证真实 NativeCliAppCard、NativeCliSetup 和 StoreProvider。界面沿用现有组件与主题，未将静态审计脚本视为通过依据。

## 自动检查与真实环境边界

回归覆盖发现、超时与损坏元数据、Desktop 缓存、安装更新、候选排序、CLI 启动解析、应用搜索、连接状态、模型配置、Codex 模拟协议和程序信任规则。详细结果保留在 `tests.json`。

10 个测试文件共 141 项通过、0 失败、29 项按运行平台或既有条件跳过。新增来源与扫描测试在 Windows 上执行；Linux 的大小写及独立 CLI 排序另有纯逻辑回归。

前端及服务端类型检查、修改文件的 lint、语言目录检查与前端构建通过。构建保留第三方包注解和既有分包大小提示。

使用新发现函数只读核对了本机实际安装，成功识别 Windows 商店安装包及 Desktop 迁移缓存中的运行程序，结果见 `local-discovery.json`。这项读取未启动真实 Codex、未读取账号凭据。真实账号登录、权限及实际模型任务没有验收；完整任务验证使用的是隔离模拟协议。未安装、打包、发布或改变用户已保存的 Codex 来源和连接状态。
