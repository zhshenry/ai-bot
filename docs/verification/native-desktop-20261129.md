# Cursor、DSH、Claude Code Desktop 连接

本记录保留合并入口时期的验收事实。当前 CLI 与桌面端已分组并使用独立连接，入口、迁移及验证边界以 [REL006 验收](../requirements/shared/rel006-native-cli-and-desktop-connections/qa.md) 为准。

日期：2026-11-29。范围：Windows 桌面引擎的发现、启动、来源选择与 Pi 委派。

每家保留一张本机 AI 应用卡片，在「连接应用 → 本机 AI 应用 → 模型与配置」选择程序来源。自动选择优先独立 CLI，其次使用 Desktop 引擎；手动路径优先。保存路径不会自动连接，切换路径后需要重新连接。重新检查会刷新桌面缓存位置；失效的手动路径保留供修复。

| 应用 | 新增发现位置 | 任务入口 |
| --- | --- | --- |
| Cursor | 桌面扩展存储中的 `anysphere.cursor-agent-worker/agent-cli/.local/share/cursor-agent/versions/<build>` | 配套 `node.exe index.js … acp`，沿用 Cursor ACP 驱动 |
| Claude Code | `Claude/claude-code/<version>/claude.exe`，含 MSIX 的 `LocalCache/Roaming` 重定向目录 | Code 引擎的 stream-json 接口，沿用 Claude 驱动 |
| DSH | 当前用户和全机 DeepSeek Harness 安装目录中的 `resources/runtime/cli/bin/dsh.cmd` | 保留 Electron Node 环境及 asar 调度入口，使用 `--profile acp` |

Cursor 和 Claude Desktop 的任务程序可能需要先在桌面版运行 Agent／Code 后下载。连接使用本机 CLI 的配置与登录，不读取或复制桌面账号令牌，不接管已有桌面会话。DSH 的 ACP profile 与 Desktop 插件 profile 分开。

扫描只读取安装及缓存文件的元数据。CLI 与 Desktop 去重，缓存版本按新旧排序，缺失文件及 Cursor 缺失配套 Node 的不完整下载不进入自动候选。密封测试环境和 Bot 可写 HOME 的程序信任边界保持有效。搜索 Desktop 显示四家支持桌面来源的现有卡片；Claude Code 也可按完整名称搜索。

## 本机程序检查

使用隔离 HOME、AppData 和临时目录，实际执行检测到的程序的 `--version` 与协议帮助，不使用真实凭据或发起模型请求：

- Cursor：`2026.11.22-e9042b2`；`acp --help` 确认 ACP 子命令。
- DSH：`0.2.2-rc.5`；帮助包含 profile 参数。
- Claude Code：`2.1.197 (Claude Code)`；帮助包含流式输出参数。

Cursor 的 ACP 在该版本根帮助中为隐藏命令，因此用子命令帮助检查。发现结果和实际启动参数分别保存在 `local-discovery.json`、`installed-engines.json`。

## 回归与隔离验收

- 11 个测试文件：158 项通过、0 项失败、29 项按环境条件跳过。覆盖安装位置、版本排序、CLI 优先、显式路径、缓存刷新、不完整下载、DSH 调度、Cursor 配套 Node、沙箱信任边界、真实组件来源选择和原生协议回归。
- 46 项隔离验收通过：临时服务、临时 HOME、模拟原生程序和本机假模型端点；真实 API、真实组件与 Pi `run_cli` 均参与。三家都经过选源、检查保存、显式连接、原生协议任务、结果返回 Pi、切源断开。
- 本机已装程序仅用于版本和帮助检查；完整委派中的原生程序被精确映射至仓库的假 Claude／ACP 程序。模拟结果不代表真实厂商任务已验收。
- 浏览器插件和 Playwright 不可用，使用独立隐藏 Chrome 的 CDP 检查实际组件；中文浅色、英文深色、430px 窄窗及长路径换行已截图检查，无横向溢出或运行异常。
- 前端及服务端类型检查、变更文件 lint、中英文目录检查、Vite 生产构建通过。构建保留第三方注解及分块体积提示。

验收证据：`C:\Users\henry\AppData\Local\Temp\ai-bot-native-desktop-HofNJd`，包括 `qa.mjs`、`qa.json`、`tests.json`、安装探测结果、进程启动记录、协议记录、构建日志和三张界面截图。85 个记录到的测试进程均已退出；服务数据、浏览器配置、Vite 缓存和组件预览已清理，详见 `cleanup.json`。

## 边界

本次新增自动发现针对 Windows；未验证 macOS／Linux 桌面安装布局。真实账号、订阅额度及厂商模型任务尚未实测。未重启用户应用、未修改真实配置或凭据、未打包发布。桌面版内部缓存布局将来变化时，需要更新发现规则或使用手动路径。

接口依据：[Cursor ACP](https://cursor.com/docs/cli/acp)、[Claude Code Desktop](https://code.claude.com/docs/en/desktop)、[DeepSeek Harness Desktop](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.md)。
