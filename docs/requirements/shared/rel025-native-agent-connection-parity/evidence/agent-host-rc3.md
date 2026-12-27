# RC3 阶段二 · 18 个本机 AI 包功能审查

基线为 0.4.0-rc.2。逐个核查连接器声明和宿主调用路径。下表为各来源实际可请求的能力上限，连接成功和已取得权限各自独立。

## 来源和操作

复查 connector-sources/apps/*/connectors/*/package.json 中 runtime=local-app 的 18 份清单，均 1.1.0、API 1、最低 0.4.0、win32-x64，均声明 discover、session。加星号的 3 个来源还声明独立 checkin。6 对双入口、6 个单入口，共 12 个产品展示，REL025 按 11 组实施。cli 和 desktop 各 9 个。各包主要提供身份和版本适配，授权、调度和全部模型动作由宿主判定。

以下“详情”特指 server/native-history-actions.ts 提供的历史编辑，需授权且原生能力可用。所有来源的列表、历史、绑定和写入仍有各自的连接、账号、可执行文件、项目、动态权限和原服务条件。

| 连接 ID | 宿主路径和真实可请求动作 | 容易误报的边界 |
| --- | --- | --- |
| claude | SDK 或受控 CLI。/bg 列表、日志与停止。详情分叉、改名 | /bg 的 jobId 与本聊天后台任务 ID 无关，不能接管前台 |
| claude-desktop | 内置 CLI，引擎会话与历史。详情分叉、改名 | 未验证独立窗口，无 /bg 控制 |
| codex | App Server，活跃列表、状态、排队与回执、插话、打断、改名。详情分叉、压缩 | 具体轮次及共享服务需匹配，历史落盘不保证桌面可见 |
| codex-desktop | 内置引擎，状态、改名。详情分叉、压缩 | 仅匹配共享服务已加载线程，不能套用 CLI 的所有控制 |
| grok | ACP 与共享 leader，活跃列表、状态、改名、删除、插话、打断。详情分叉、压缩 | 保留旧 cursor 配置和来源。子任务停止核对本次委派与目标身份 |
| cursor-desktop | Grok Build 内置引擎与历史 | 不直接继承 grok 共享 leader 操作，原 ID 保留 |
| deepseek | DSH 余额、历史，启用桥后活跃列表、状态、插话、排队、打断、改名 | 需原 Host，不能把余额缺失视作登录失效 |
| deepseek-desktop | 桌面内置 DSH 配置与历史、余额 | 无 CLI 原终端控制 |
| pi | RPC 与可选原进程扩展，活跃列表、状态、插话、排队、打断、改名。详情分叉、改名、压缩 | 未启用桥时历史不等于实时进度 |
| hermes | ACP、Profile 与 Gateway，活跃列表、状态、改名、删除、插话、打断。详情分叉、压缩 | 原 Gateway 版本及身份需一致，旧目录绑定按 Bot 单独切换 |
| trae-cn | ACP 新建与续聊。详情分叉 | 仅保存历史，无通用实时控制 |
| qoder-cn | ACP、JSONL，qoderclicn 兼容 qodercn | 仅保存历史，无通用实时控制，旧目录按 Bot 选择 |
| workbuddy-code | CodeBuddy CLI 与 ACP。详情分叉、压缩 | 不共享 WorkBuddy 桌面权限和签到 |
| codeai-desktop | 独立桌面服务，活跃列表、改名、当前引擎模型，已绑定会话打开 | 没有通用前台 status；不支持临时会话 |
| workbuddy-desktop * | 独立桌面桥，活跃列表、状态、改名、删除、打断 | 注册项目或已有会话，读授权不能代替命令与计划审批 |
| qoder-cn-desktop * | 共享 peer 通道，活跃列表、状态、改名、删除、打断 | 平台校验和原窗口处理条件依旧有效 |
| trae-cn-desktop * | 同一 peer 通道，活跃列表、状态、改名、删除、打断 | 原生审批和本机项目范围不能绕过 |
| officeace-desktop | peer 通道，活跃列表、状态、改名、删除影响检查、单目标打断，云端创建/发送/停止 | 本地与云端不互通，不能用 run_cli 续云端，删除不能承诺执行 |

## 宿主能力落差

- shared/native-cli.ts 和 shared/native-products.ts 定义 9 个 CLI、4 个内置引擎及历史 cursor 别名和 6 对默认路由。仅新任务可选默认来源。续聊原样使用来源、配置、授权、项目和会话。另 5 个独立桌面适配器不提供一次性临时委派，不能套用 CLI 后台任务。
- server/drivers/pi-agent.ts:379–410、554–642 的参数由所有来源并集生成。模型/推理参数仅适用于 Codex 两来源及 CodeAI 的新建/空闲会话。overview、追踪和进程后台任务限 nativeApp 来源，还要过当前回合及授权检查。coding_threads、codex_threads 兼容别名和 DESKTOP_SESSION_* 只读入口应继续保留。根据 server/native-cli-control.ts 的权限和动作表生成来源指引，避免复制另一份全量工具目录。
- server/connector-capabilities.ts:72–112 另行枚举部分实时操作，不能覆盖所有独立桌面动作。优先共用动作表。server/routes/local-ai-sessions.ts 另有本机所有者权限、历史编辑与打开/停止条件，勿把详情按钮改成全局模型权限。
- server/coding-overview.ts、coding-jobs.ts 和 coding-session-evidence.ts 呈现三类证据。原始历史、当前服务、AI Bot 委派进程分别记录。按来源、会话和项目关联本聊天任务，不合计重叠数字。查 jobs 复用真实 jobId；job_append 可能是插话或成功后排队；job_stop 只发停止请求。用户确认、换号、断连及能力变化时再次校验。高风险操作保留现有审批卡和原生确认。
- server/native-history-profile.ts、native-conversations.ts、desktop-apps/*-coding.ts 保留账号、配置目录、旧连接 ID、授权 revision、Bot 与项目绑定。无需全量历史迁移。原生任务卡继续读取旧记录，智能 UI 可选择展示受信的结构化摘要，关闭时仍有原生卡与文本。Skill 仅按需提供指导，不承担鉴权和执行。

## 路径评估

1. 仅更新连接器包或 Skill 文案。无法改变宿主生成的工具可见性和执行约束，包字节变化还要求升版、签名和用户确认。
2. 推荐复用宿主的 run_cli 和 coding_threads，保留旧名称与现有桌面工具，按来源裁剪动作、按权限复核、以同一任务 ID 衔接会话和后台进度。控制改动在宿主，不新增厂商权限或包版本。
3. 为每个应用新增会话管理工具和独立卡片。适合确有独占协议的新增能力，目前会重复授权、接入、提示词和历史兼容工作。

## 兼容与验证

- 既有连接器包和分发目录不变。沿用原账号、绑定、工具名、原生审批与任务回执，无须导入技能或迁移登录。18 个包都不依赖随包 Skill。保留历史 cursor 身份。五个桌面服务须明确新建项目会话或提供会话 ID，不能投递临时任务。
- 设计评估还比较了提高读入上限、绕过原生程序直接读文件、使用原生分页三个方案。采用原生分页，控制内存、保持账号与来源边界。默认桌面列表聚焦主会话，显式 includeSubagents 可含子会话。精确读取、概览、跟踪和 CLI 列表继续支持原来源。详情列表在旧范围内按会话和原目录补回已绑定子会话，不凭历史绑定复活已失效的记录。相同项目路径的别名不能重复启动后台任务，追加回执未确认时须先核查原会话。
- Windows 隔离使用 Codex 0.180.0-alpha.5.1 与合成历史，默认 7 个主会话，含子任务时 8 个。20 轮各 1 MiB 的回复可缩页读取，延用每条 16000 字符的正文上限并保留游标。单轮 17 MiB 超限时仅返回轮次、截断和正文不可用标记。该边界不等于现场唯一原因。
- 18 种来源逐项验证动作与权限，复用 ChatView 的审批卡、任务卡和智能 UI。用合成消息和模拟 Worker 传输验证开启、关闭、交互和文本回退。没有向厂商真实账号下发任务。自动检查以交接回执和 Windows 记录为准。
