# 兼容代码清理完成记录（2026-11-28）

本轮完成“先清理 OpenMausBot 兼容代码”及随后“做完”的剩余范围。核对对象是当前本地源码和本次生成的产物；未提交、推送、发布安装包或重启用户的正式应用。许可证和来源署名、历史数据及已有外部资源所必需的兼容标识继续保留，不能把完成理解为全文搜索旧字符串为零。

后续“继续”的新增清理、Windows 源码 CLI 修复和 Pi 端到端迁移，以及最新 **116 文件／2526 项通过**的结果，见[续清验收](compat-residue-cleanup-20261128.md)。本文以下数字是上一轮检查结果。

## 已完成的清理

| 范围 | 当前结果 |
|---|---|
| 独立服务 | 删除 control-plane、独立 relay、companion sidecar 的实现、专用测试、工作区包、CI 与打包入口。保留其许可／来源文件，不部署、撤销或删除用户已有外部服务。 |
| 共用协议 | phone-protocol 中保留功能使用的实现与资产迁入 shared，去掉再导出壳和旧包构建；原 live-call 的定制分块逻辑保留。手机描述符只保留历史读取需要的类型，不再生成链接或连接 relay。 |
| 手机专用能力 | 删除配对、旧手机应用权限卡、UI 控制器、云账号、HPKE 凭据上报、密钥生成及其原生转发。旧手机／推送／provide 接口返回 410；旧 relay 请求头一律拒绝。USB Android 的 ADB／scrcpy 与本机保险库、凭据恢复独立保留。 |
| 旧企业授权 | 删除插件加载层，替换为显式退役策略；旧 hosted 配置除健康检查外返回 503，不加载本地授权脚本，也不退回更宽的本地权限。组织技能库和受管桌面的现有独立连接没有恢复旧授权层。 |
| CLI 与邮箱 | 默认入口和命令为 ai-bot；拒绝旧托管账号、relay、tunnel 和手机选项。个人自建服务的浏览器认证保留，桌面应用的终端授权走现有批准卡。邮件验证码只走自有 SMTP，未配置时明确不可用，不向旧账号服务回退。 |
| 原生身份 | 桌面授权头的 CJS 发送端与服务端统一为 X-AI-Bot-Desktop-Owner；CUA 主机标识统一为 com.aibot.app，项目自有 SDK 环境变量改为 AI_BOT_CUA_SDK_LIBRARY，SDK 装配与真实启动检查同步更新。第三方二进制本身的 ABI 保留。 |
| 产品输出 | 当前提示、错误、Bot 工具说明、窗口标题及 MCP 元数据使用 AI Bot；主 MCP 名为 ai-bot-mcp。旧链接／存储键、备份格式、容器及启动项身份等按已有数据和资源的边界兼容，不批量改写用户数据。 |
| 构建产物 | 构建前核验并清空 dist-server 生成目录，防止陈旧 JS 混入产物；移除未使用的 connector-proxy 路径注册，所有 13 个现存代理均能在产物中找到。移除无调用方的 QR／HPKE 依赖与手机权限组件，安装资源不包含其旧服务或专用测试。 |

原有 aibot:// 注册、ai-bot:* IPC、当前环境描述地址与旧地址的只读 308 兼容继续生效。本机原生 CLI 仍是 Pi 可以调用的应用，不恢复旧多引擎主聊天流程。

主要入口：[退役策略](../../server/deployment-policy.ts)、[请求授权](../../server/request-auth.ts)、[原生授权头](../../electron/desktop-server-auth.cjs)、[手机旧路由](../../server/phone-pairing-retired.ts)、[构建](../../scripts/bundle-server.mjs)、[防回归检查](../../scripts/testing/compat-retirement.test.ts)。

## 自动回归与类型检查

- 最终联合回归：**76 个 Vitest 文件，1628 项通过、82 项按平台或运行条件跳过，0 失败**。覆盖 Pi／本机 CLI、配置迁移、认证、SMTP、Bot 权限、USB 屏幕、保险库、MCP、代理与打包门禁。见目标清单（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-finish-20261128/test-targets.json`）和完整输出（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-finish-20261128/tests-final.txt`）。
- 原生 Node 回归：**12 个文件，120 项通过，0 失败**，见完整输出（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-finish-20261128/native-final.txt`）。
- UI／服务端 TypeScript、完整 oxlint --deny-warnings、397 个 Electron 模块语法检查、中英文目录检查通过；中文覆盖 **12011/12011**。严格静态 UI 审查限于设置、Bot 面板和 Bot 编辑器三个目录，0 发现。
- 此前旧 hosted-access 用例的 14 个失败预期已被退役契约取代。当前隔离 HTTP 用例验证旧授权插件从未加载、旧凭据不能恢复服务。没有通过恢复已删除的企业或计费能力来使旧用例转绿。
- 清理中发现并修复了原生 CJS 仍发旧授权头、陈旧代理路径被历史构建文件掩盖及旧测试预期问题。文案迁移发生的 CRLF 位置偏移已按本轮备份逐项校正；最终类型、lint、构建和联合回归重新通过。

## 真实进程与最终产物

- Windows CUA 0.45.4 用新主机标识成功启动／停止真实 embedded host，后台无控制台，CLI 代理枚举到 63 个工具；不点击、不输入，不据此声称 USB 真机或所有电脑动作已验收。见smoke 输出（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-finish-20261128/cua-smoke.txt`）。
- Vite 和服务 bundle 通过。将服务复制到 node_modules 无法触及的临时目录后，启动、13 个代理、MCP stdio、ai-bot doctor／bots、加密备份 worker、服务权限门禁及编译缓存重启检查均通过。见打包启动验收（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-finish-20261128/packaged-smoke.txt`）。Vite 仍有现存大 chunk 提示。
- 新建临时 HOME／数据库和假 CLI 的 HTTP 夹具：当前环境地址 200、旧地址 308；手机、推送、旧 companion 和手机凭据上报均 410；旧 relay 标记对配置写入返回 403。见HTTP 记录（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-finish-20261128/http-verification.json`）。

## 界面检查

检查路径为工作区 → 账号菜单 → 设置 → 通用／外观／运行环境／保险库。Browser 插件未提供；CUA 返回 Windows GetCursorPos 拒绝访问，隐藏 Electron 检查未成功完成，最终使用已安装 Chrome 的无头独立配置，通过 CDP 实测。非夹具网址请求全部拦截，不读取用户浏览器资料。

| 检查 | 结果 |
|---|---|
| 页面身份、非空和框架覆盖层 | AI Bot，页面有实际内容，无错误覆盖层 |
| 导航及交互 | 七项设置导航正确，四个相关页面可切换，无旧配对、添加设备、1Password 或旧产品标题 |
| 运行时与控制台 | 无 Runtime 异常或 console.error |
| 宽度与键盘 | 1440×1000 与 780×920 通过，无水平溢出；Escape 关闭设置 |
| 截图 | 桌面运行环境（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-finish-20261128/runtime-desktop.png`）、窄窗运行环境（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-finish-20261128/runtime-narrow.png`） |

这是相关页面的回归，不能扩展为整个软件的每个页面、所有主题及全部失败状态验收。旧九步聚光导览仍保持移除，欢迎导览继续保留。

## 保留边界与后续安排

- LICENSE／NOTICE、第三方真实名称与出处保留；历史数据、加密材料、原资源身份及必要的读兼容不作破坏性替换。
- 旧企业托管流程明确下线；没有宣称其供应商或多部署升级链路已恢复可用。
- GitHub Releases 自有更新、自有反馈接收、全软件逐页逐主题验收仍按原安排后续处理。原批注 57 的本轮兼容清理完成，不把这些独立工作计作本轮已完成。
- 未验证真实厂商／组织账号、真实 CLI 开发任务、USB 硬件、完整安装包安装升级与回滚；未运行全库所有测试。

## 夹具清理

本次浏览器与隐藏窗口已退出；HTTP 夹具子进程已停止，临时数据目录已删除。只保留日志、截图、结果和本轮修改前备份。见清理记录（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-finish-20261128/fixture-closed.json`）及汇总 JSON（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-finish-20261128/verification-result.json`）。
