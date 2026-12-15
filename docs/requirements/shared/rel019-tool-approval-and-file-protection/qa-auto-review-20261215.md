# REL019 历史授权与模型否决转人工验收

范围：Pi 的 Auto 审核读取宿主证明的人类指令历史和实际工具定义；模型 deny 与 ask 均交给人工单次决定。程序拒绝和文件／桌面强制确认继续生效。

完成条件：来源筛选、历史限制、超预算、指令变更、人工批准和拒绝、Stop，以及隔离 HTTP 服务与实际假 MCP 进程。Windows、Node v24.16.0、单 worker。未连接真实模型、MCP 服务或用户数据。

| 实际检查 | 结果 |
| --- | --- |
| `pnpm exec vitest run server/tool-approval-context.test.ts server/drivers/pi-tool-review.test.ts server/drivers/pi-agent.test.ts server/drivers/chat-mcp-tools.test.ts --maxWorkers=1` | 4 文件、283 项通过 |
| `pnpm exec vitest run server/pi-tool-review.e2e.test.ts --maxWorkers=1` | 1 项通过，覆盖以下五种实际服务场景 |
| Pi 策略、通用审批、auto-approve、权限档位、文件恢复、OpenAI 工具及源码守卫关联批次 | 333 项通过；两项失败来源如下，不相减或冒充全量通过 |
| `pnpm typecheck` | 最终通过 |
| 范围 `pnpm exec oxlint --deny-warnings ...`、`git diff --check -- ...` | 通过 |
| `pnpm release:handoff --input .aibot-scratch/verify-tools/rel019-auto-review-20261215/handoff-input.json --report .aibot-scratch/verify-evidence/rel019-auto-review-20261215/handoff/receipt.json` | 实际状态、构建及必测清单见[最终记录](evidence/auto-review-20261215/final-status.md)，不以定向通过代替交接就绪 |

隔离服务记录了 ALLOW、DENY_ALLOW、DENY_REJECT、INVALID、HISTORY。真实假 MCP 进程执行次数依次为 1、1、0、0、1；人工卡片出现时均先断言调用次数未变，再提交允许或拒绝。历史场景先发送准确授权，下一轮只说 Continue，检查审核请求中保留原用户消息、来源和实际 paint_board 定义。原始记录见[初次完整流程](evidence/auto-review-20261215/flow-initial.json)与[最终复测](evidence/auto-review-20261215/flow-final.json)。这证明请求构造、审批状态和执行顺序，不证明真实模型总能正确理解授权。

保留失败及修正：初始测试断言未兼容供应商把 user content 序列化为文本块数组，修正读取方式后完整流程通过；关联测试发现远端 call_tool 包装定义被误当目标定义，现改为无法解析目标时直接交人工，保留对应断言。受限工具环境中的启动器联网／子进程问题与标准 Windows 执行分别记录，没有改动 pnpm、产品依赖或全局配置。

关联批次中的服务启动失败来自并行新增 `welink-mail-cache.ts` 的 Node 不支持语法，该文件随后由原改动方修复，最新隔离服务及类型检查通过，本轮未修改它。另一失败为 `AttachmentPreview.tsx` 1038 行超过既有 1025 行守卫，本轮未改该组件或守卫阈值。原日志在 `.aibot-scratch/verify-tools/rel019-auto-review-20261215/`；最终标准交接结果单独记录。

未覆盖：真实供应商模型的判断质量、完整候选 Windows 门禁、安装版和发行。无真实用户文件、浏览器或原生 CLI 配置变更。
