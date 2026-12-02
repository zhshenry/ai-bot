# 兼容残留续清与 CLI 独立修复（2026-11-28）

这是[上一轮兼容清理](compat-cleanup-20261128.md)之后，针对“还有没清理的，继续”的补充验收。修改仍在本地，未提交、推送或发布；验证全部使用独立临时数据，没有重启或修改用户的正式应用。

## 兼容残留续查

| 范围 | 本轮处理 |
|---|---|
| 旧发布与安装服务 | 删除无人调用的服务器安装／更新、Podman 服务工作流及其脚本、专用夹具；修正当前 Windows 安装程序匹配和 Podman 项目目录。自有 GitHub 更新与反馈接入仍是另外的后续工作。 |
| 远程手机 App | 删除剩余 phone Apps、推送任务、云手机共享及内部 device MCP 装配；旧入口返回 410，不再发放或转发 device MCP 能力。USB Android 的 ADB／scrcpy、手机控制驱动及其验证继续保留。 |
| 共用状态 | 将仍在使用的发送历史迁到独立模块，删除旧手机目录；只保留读取历史记录需要的最小类型，避免删除有用的发送功能。 |
| 云试用主引擎 | 删除试用聊天提供方、迁移和密钥占用模块及装配；保留历史结果读取和旧请求的拒绝。Pi 调用本机 CLI 应用的能力保留。 |
| 当前身份 | CLI、MCP、临时缓存、内部租约环境变量、模型连接和原生注入配置改用 AI Bot 当前名称；旧秘密的加密绑定及已有外部资源身份按数据兼容边界保留。 |
| 文案与布局契约 | 修正 Jev 密钥的设置路径、文件夹授权标题、例行任务启动提示的本地化；补充共享 Select 与系统弹出菜单的责任说明，未替换已有选择器实现。 |

源码地址扫描只在两个启动诊断分类器中找到旧域名判断，以及一条上游问题来源链接；它们不发送请求。扫描范围为 `server`、`src`、`electron`、`scripts`、`deploy`、`shared`，排除测试、JSON 和 Markdown，不能据此声称整个仓库旧字符串为零。见地址扫描（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/remaining-runtime-addresses.txt`）、域名扫描（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/remaining-runtime-domains.txt`）。

## Windows 源码 CLI 退出修复

扩展检查复现了 Windows Node 24.16.0 的 `UV_HANDLE_CLOSING` 退出崩溃：源码 CLI 已输出结果，但强制 `process.exit()` 时返回 3221226505。新增回归在修复前失败，见复现记录（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/cli-exit-before.txt`）。

用户明确授权独立修复并要求保留验证覆盖后，将正常结束路径改为设置 `process.exitCode`，由事件循环排空输出并退出。回归连续三轮并发执行 doctor／bots／models，共九个真实源码 CLI 子进程，验证退出码和完整 JSON；最终打包产物也执行 doctor／bots 和 MCP stdio 输出检查。未改变持续聊天、权限或服务生命周期规则。

## Pi 端到端夹具迁移与覆盖

新增可显式选择的本地 OpenAI-compatible 模拟后端。实际运行 Pi 适配器、Pi SDK、协调工具和已连接的 fake Claude CLI；只模拟模型回复、测试产物和等待门闩，不给旧 Claude 适配器伪装 Pi 身份。其他调用方的默认夹具行为保留。

| 原验证能力 | 最终验证 |
|---|---|
| 团队 YAML、Chief、房间、角色 | 创建、重复应用零变更、重命名、裁剪和成员关系均保留。 |
| 多 Bot 协作与超时 | 真实 Pi 工具协调两位成员，验证任务图、进度、报告、超时取消和成员空闲状态。 |
| 报告与团队导出 | 保留报告和两张图片、三份双格式转录、任务图、重复目录拒绝、强制覆盖、团队技能导出及原样导入零变更。 |
| 工具限制 | Pi 支持原生工具限制；不支持该能力的 Claude CLI 配置被明确选择，仍验证拒绝且 Bot 数据未改动。没有删除原拒绝断言。 |
| 登录与授权 | 保留 Allow、取消、确认、团队删除、chat-only 范围、退出登录，以及 Pi 调用 CLI 后真实子进程环境不能借用人的登录。 |
| 持续聊天与执行记录 | 按现有产品规则验证持续主聊天删除被拒绝且原聊天完整保留；另验证已结束的后台执行记录可删、主聊天仍保留。 |
| 文件名与令牌文件 | 保留长文件名、扩展名、目录、冲突与链接检查；另跑令牌文件拒绝覆盖、不消耗授权码及秘密不出现在输出的检查。 |

最初整段替换 E2E 文件的临时方案被自动审批拒绝，未执行；该临时脚本已删除。实际修复保留原有场景，针对当前 Pi 与持续聊天契约调整输入和期望，并补充正反向断言。测试工作目录改到仓库以外，避免继承仓库技能影响导出断言。

## 最终验证

- 最终联合回归：**116 个 Vitest 文件、2526 项通过、100 项按平台或运行条件跳过、0 失败**，包含兼容清理、全部 CLI 单元测试和夹具环境验证。见目标清单（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/authorized-test-targets.json`）、完整输出（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/tests-authorized-final.txt`）和JSON 结果（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/compressed-records-20261129/archive/legacy-experiments/compat-residue-20261128/authorized-test-result.json.gz`）。
- Pi／源码 CLI E2E：**3 个文件、7 项通过**；另有令牌文件 E2E **1 个文件、2 项通过、1 项 Windows 平台跳过**。见主要 E2E（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/tests-cli-e2e.txt`）、令牌文件 E2E（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/tests-cli-token-file.txt`）。
- 原生租约／启动探测：**2 个文件、44 项通过、11 项平台跳过**。工具预算与 Windows 文件系统的额外定向检查 **6 项通过**，同次运行另外 375 项因名称过滤未选中，不能算作已验收。见原生检查（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/native.txt`）、定向检查（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/tests-focused.txt`）。
- UI 与服务端 TypeScript、完整 `oxlint --deny-warnings`、397 个 Electron 模块和桌面测试父端口的语法检查通过；中英文目录 **12014 键、中文 100%**。
- Vite 与最终服务 bundle 构建通过。最终服务复制到无法访问项目 node_modules 的目录后，13 个代理、MCP stdio、doctor／bots、加密备份、服务信任门禁及编译缓存重启全部通过。见打包检查（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/packaged-smoke.txt`）。Vite 仍报告现有大 chunk／注解提示，Vitest 仍报告现有 runners 导入弃用提示。
- 独立 HTTP 夹具验证六个退役入口 410、当前描述符 200、旧地址只读 308、旧 relay 写入请求 403。见HTTP 记录（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/http-verification.json`）。
- Chrome 独立资料目录通过 CDP 检查七项设置导航及通用／外观／运行环境／保险库，1440×1000 与 780×920 无水平溢出、无控制台错误，Escape 关闭设置；已人工检查宽窗截图（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/runtime-desktop.png`）和窄窗截图（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/runtime-narrow.png`）。严格 UI 静态检查仅针对设置、Bot 面板、Bot 编辑器和本轮提示宿主，0 发现。Browser 插件不可用，CUA 的 Windows GetCursorPos 访问失败，未将其计为成功。见UI 记录（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/ui-verification.json`）。

各次检查存在目标重合，不将通过数简单累加为唯一测试总数；未执行全库所有测试。

## 保留边界与未包含的工作

许可／来源说明、历史 DTO、旧备份与秘密的加密材料保留。已有系统服务、容器标签、AppArmor 和存储标识中，部分仍用原名称管理已有资源；这些并不全是只读别名，直接改名会改变资源归属或破坏存量数据。本轮不批量改写用户数据或重新创建这些资源。

真实供应商／组织账号、真实 CLI 开发任务、USB 真机、Linux 安装升级和回滚未在本轮验收；GitHub Releases 更新与自有反馈接入仍未实现。此前移除九步聚光导览、保留欢迎页的决定继续生效。这里的完成指本轮兼容续清和已授权的两项独立修复，不代表所有历史字符串、所有可选组织能力或全软件视觉逐页验收完成。

验证进程与临时目录清理结果见清理记录（仅本地记录，未随仓归档；原路径：`../../.aibot-scratch/archive/legacy-experiments/compat-residue-20261128/authorized-cleanup.json`）。日志、截图、测试结果与修改前备份保留在项目的 `.aibot-scratch/archive/legacy-experiments/compat-residue-20261128`。
