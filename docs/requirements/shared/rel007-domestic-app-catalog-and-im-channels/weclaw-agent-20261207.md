# 员工助手模型查询与任务下发

2026-12-07。用户在 [CLI 补充调研](weclaw-cli-tasks-20261206.md) 后确认「接入吧」。沿用公司分类中的员工助手连接，增加查模型和一次任务下发；不新建应用卡、Bot 或消息渠道。

## 交付范围与契约

| 工具 | 行为与边界 |
| --- | --- |
| `WECLAW_AGENT_MODELS` | 调用 `agent models`，返回员工助手配置的提供方、模型 ID；调用前后核对原绑定账号，仅读取模型公开字段 |
| `WECLAW_AGENT_TASK` | 调用 `agent task`，支持最多 8,000 字符的任务文字与可选 `providerID:modelID`；任务文字作为单独参数并使用 `--` 分隔，不提供任意命令、端点、项目或聊天参数 |

任务交给员工助手自己的默认 Agent，由员工助手的上下文、项目、权限及执行规则决定实际工作。AI Bot 不把此调用冒充原生 CLI 工作副本执行，不承诺新建独立聊天或写回已有对话。

任务提交沿用办公写入的逐次确认，Full 和保存的授权也不能跳过，不提供会话／永久允许；原生 CLI 直接挂载代理时拒绝下发，仅主聊天工具链可在确认后调用。每 Bot 的员工助手权限、工具选择和撤权继续沿用现有 MCP 机制。

状态只区分受理与未知，完成情况始终为未验证：

- 成功解析当前 CLI 的 Agent／trace 回执且提交后账号仍一致，返回 `status: accepted`、`completion: unverified`、Agent ID 与 trace ID。文字明确“已受理，未确认完成”，不能据回执宣称已经编码、测试或获得最终结果。
- 提交前账号不一致或输入无效，不下发任务。CLI 启动后遇错误、超时、取消或回执不完整，返回 `status: unknown`，不自动重发。受理后不能核对账号时同样返回未知，不暴露该回执的 ID。
- 停止等待或取消 AI Bot 调用不等于取消员工助手任务；未知提交须在员工助手核对。任务列表、进度、最终结果、取消及指定原聊天续聊仍未接入。

原会议纪要、逐字稿和 WeNote 两项只读工具保留原名称、参数及账号／场次核验。WeLink 登录维护与读写规则保持。

## 兼容与检查计划

| 原有预期 | 新预期 | 验证 |
| --- | --- | --- |
| 员工助手工具目录只有两项资料读取 | 同一连接增加两项 Agent 工具，连接和探测不下发任务 | MCP 子进程、原会议资料读取 |
| 办公硬确认只识别 WeLink 写入 | 员工助手任务下发也逐次确认，模型查询仍只读 | Full／授权边界、真实 Pi 允许与拒绝 |
| CLI 帮助已有任务入口但应用未接 | 支持默认／指定模型提交，仅返回受理回执 | 参数分隔、账号变化、未知回执及超时不重发 |
| 详情说明只提会议材料 | 简短说明资料、模型、任务及受理边界 | 中英文、深浅主题、窄窗、权限 disclosure |

新增测试由现有 `server/**/*.test.ts` 与 E2E 选择规则选入；服务端及共享契约变更继续选原服务／打包门禁。新模块沿办公 MCP 入口的静态导入进入现有 bundle，不新增依赖、安装资源或另一份 CLI。

## 实施与验收状态

本地实现及隔离验证完成，尚未提交、推送或发布。全部业务测试使用自有 CLI／模型夹具和隔离 HOME，不向真实员工助手提交任务。

| 检查 | 实际结果 |
| --- | --- |
| 最终受影响回归 | 12 文件、182 项通过，0 失败／跳过；覆盖新工具、账号、旧资料读取、WeLink 恢复、写操作确认及应用目录。[原始结果](evidence/weclaw-agent-20261207/targeted-tests.json) |
| 最终文案组件复查 | 3 文件、49 项通过；与上行重叠，不累计用例数。[结果](evidence/weclaw-agent-20261207/final-ui-tests.json) |
| 真实 CLI | 5 组检查通过：带框身份与模型归一化、`--` 参数分隔、默认模型保留、缺失回执不重发、服务拒绝不重发。使用真实本机 CLI 及生产适配函数，对端为自有随机端口服务。[报告](evidence/weclaw-agent-20261207/real-cli.json) |
| 实际 Pi SDK | 同一 Full Bot 查询模型和原会议资料；每次任务独立确认，允许提交一次，拒绝不提交；未知回执不重发；撤权后下一回合移除工具；账号变化即使已确认也不发送。工具事件记录真实回执和 `completion: unverified`。[报告](evidence/weclaw-agent-20261207/ui-results.json)、[SDK 工具事件](evidence/weclaw-agent-20261207/pi-prompts.jsonl.tools.jsonl)、[运行证据](evidence/weclaw-agent-20261207/room-plan.json.evidence.jsonl) |
| 实际界面 | 中英文、深浅主题、1280／430 宽度共 8 组通过；权限 disclosure 保留、WeNote 搜索可达，无横向溢出。任务卡使用通用单次确认提示，显示任务／模型参数、允许与拒绝，不显示错误的叫车提示。[待确认](evidence/weclaw-agent-20261207/task-confirmation-zh.png)、[受理但未确认完成](evidence/weclaw-agent-20261207/task-accepted-zh.png)、[英文窄窗](evidence/weclaw-agent-20261207/employee-en-midnight-430.png) |
| 生产打包 | 3 组检查通过：编译后的连接与四项工具、直接挂载拒绝任务、确认上下文返回受理、未知不重发与原逐字稿兼容。原配置不保存确认标志，临时数据已清理。[报告](evidence/weclaw-agent-20261207/bundle-smoke.json) |
| 静态与 CI 契约 | UI／服务类型、定向 Lint、语言、UI 构建及服务打包通过；新 E2E 自动进入原选择规则，未缩小 CI 范围。[检查汇总](evidence/weclaw-agent-20261207/checks.json)、[CI 选择](evidence/weclaw-agent-20261207/ci-scope.json) |

真实 CLI 检查发现原 `whoami` 解析不支持带框的 `User ID` 输出，会误判账号；已兼容实际格式并保留 JSON、普通文本旧格式，夹具同步使用真实格式。界面检查发现办公任务共用了叫车专属的硬确认提示；已将共享原因码的文字改为通用操作提示，确认规则、永久授权边界及叫车行为保持原样。

确认卡仍展示完整任务／模型参数，响应只代表默认 Agent 接受了请求。CLI 响应格式无法确认时保守返回未知，不以退出码 0 当作完成。源码、执行说明及脚本摘要见 [检查汇总](evidence/weclaw-agent-20261207/checks.json)。

真实员工助手服务、实际账号、任务执行及界面聊天落点另行联调；任务查询、取消、完整聊天管理和员工助手代办 WeLink 登录继续 pending。

## 使用与重跑

在「应用 → 公司 → 员工助手」连接原账号，给使用默认 Pi 运行时的 Bot 保留该应用／工具权限。可让 Bot 查询可用模型，再要求将指定任务交给员工助手；也可省略模型，使用员工助手的默认选择。界面逐次确认后返回 Agent ID 与 trace；不需要经过全局总 Bot。

定向回归重跑：

```powershell
pnpm exec vitest run server/native-office/weclaw-agent.test.ts server/native-office/weclaw-agent.e2e.test.ts server/native-office/connections.test.ts server/native-office/meeting-content.test.ts server/native-office/welink-auth.test.ts server/native-office/welink-recovery.e2e.test.ts server/auto-approve.test.ts server/drivers/chat-tool-approval.test.ts src/components/PluginsPanel.test.ts src/components/PluginsPanel.i18n.test.ts src/components/PluginsPanel.native.test.ts scripts/testing/file-size-ratchet.test.ts
```

保留的验证脚本为 `.mjs.txt`，复制到 `.aibot-scratch/verify-tools/weclaw-agent-20261207/` 并去掉 `.txt` 后可按脚本路径运行。真实 CLI 检查要求本机已有对应组件；UI 检查使用独立 `.aibot-scratch/build/ui-weclaw-agent-20261207` 构建并核对其服务 PID；打包检查使用 `.aibot-scratch/build/server`。这些结果不是完整 Windows 发行、真实账号或安装升级验收。
