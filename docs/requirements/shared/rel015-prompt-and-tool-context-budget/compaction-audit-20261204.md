# REL015 · 上下文压缩补充审查

[原需求](proposal.md) · [固定开销优化验收](qa.md)

日期：2026-12-04。审查源码为 `dc0cba6ba72f2fdcf45424e35272c4d77f535589`，只读分析及隔离取证，没有修改压缩实现。固定提示词精简与历史压缩分别计量。

## 当前默认 Pi 主聊天

- 默认 128,000 tokens 窗口；通常在前次上下文读数达到 80%（102,400 tokens）后，于下轮开始前折叠旧历史。配置可覆盖；无供应商读数时使用字节数除以 4 估算。已压缩会话有防止反复折叠的增长门槛。
- 自动模式保留最近两轮及新请求，手动模式折叠已有历史。实际恢复仍受回放预算限制，超大的近期消息也可能被缩短。
- 摘要由当前连接的模型单独生成，要求保留最新目标、纠正、约束、标识、完成及待办状态，并区分报告与已核实事实。模型正文最多 2,600 字节，另附最多 3,200 字节的原文摘录，总摘要上限 6,000 字节，按字节除以 4 粗估约 1.5K tokens。
- 摘要超时为 20 秒；失败或空结果采用有来源标识的原文摘录兜底。原文摘录是截取机制，不能当成高质量语义总结。
- 重建历史默认预算 24,000 字节，默认最多保留 40 条，约 6K tokens。系统指令、工具定义、记忆、技能和新任务另计。压缩记录应用时不沿用旧 resume cursor，而重建模型输入；原始聊天消息继续保存在应用里。
- 后台可在空闲期预先总结；Pi 的空闲折叠使用默认门槛乘 0.85，在 128K 默认窗口下约 87,040 tokens。只有满足状态与资格检查才执行，不是每次空闲都发模型请求。
- 房间另有按成员使用量重置的逻辑，默认门槛 90%，不宜与私聊摘要当成同一机制。

来源：[触发预算](../../../../server/context-budget.ts)、[私聊折叠](../../../../server/host/conversation-compaction.ts)、[摘要生成](../../../../server/compaction-summary.ts)、[回放选择](../../../../server/context-rebuild.ts)、[恢复决定](../../../../server/resume-plan.ts)、[后台总结](../../../../server/host/warm-summary-host.ts)、[房间上下文](../../../../server/room-context.ts)。

## 节省量

合成八轮历史，包含重复诊断文本和明确纠正，经回环模型走真实 Pi SDK 请求。总结回复为预先编写的夹具响应，不能用于判断真实模型的摘要质量。自动样本注入 102,400 的 usage 读数，仅用于触发实际门槛；节省量只按真实请求的全部 messages 和工具 schemas 的 UTF-8 字节数除以 4 计算，完全不采用该假 usage 作为 token 测量。

| 路径 | 压缩前请求粗估 | 压缩后请求粗估 | 减少 |
| --- | ---: | ---: | ---: |
| 手动压缩 | 89,760 | 11,811 | 86.84% |
| 自动压缩 | 89,761 | 11,748 | 86.91% |

摘要实际为 3,441 字节。压缩后，两个样本均未携带旧 resume cursor；自动样本仍带近期历史。压缩前的原始消息 ID 全部保留。数字说明这组样本的窗口释放量，不是平均压缩比，也不是账单节省比例。压缩模型调用、缓存命中和重新读取资料均影响最终费用。

## 已确认的保真风险

1. 送给摘要模型的历史先被硬限制为 60,000 字节，保留头尾并省略中部。两个样本的摘要输入约 60.5KB，放在中段的测试标记未进入摘要输入。模型无法可靠保留未送达的原始信息；这不是调长摘要输出就能解决的问题。
2. 历史恢复有 24KB／40 条限制。近期对话超大时，最近两轮并不保证完整保留。6KB 总摘要也适合普通对话，对复杂工程任务可能不足。
3. 大量工具原始回包不会原样进入重建历史。可保留工作摘要；可选工具回放最多 20 条、每条 120 字符，默认关闭。它不能替代关键工具结果中的标识、数据和验证证据。
4. Pi 这一层主要在轮次边界折叠；单轮内大量工具回包仍可能快速占满窗口，不能把下一轮的压缩能力视为单轮容量保证。

当前 5 个压缩相关测试文件共 109 项通过，证明现有触发、取消、持久化和恢复契约；这些测试不证明真实模型信息保留率。建议后续先做分段摘要、明确的任务状态与关键事实保留，以及压缩调用成本和压缩前后实际 tokens 的观测，再评估压缩率。

## 与 Codex 和 Claude Code 的对照

共同思路是保留关键状态、缩短旧上下文、继续工作；具体实现不同。

- Codex 官方连接可使用 `/responses/compact` 返回专用 compaction 项，包含不透明的压缩状态；开源客户端也有本地文本摘要路径。不能将 AI Bot 的 6KB 纯文本摘要等同于该专用协议。其阈值取决于模型、配置和连接，并非统一 80%。[OpenAI 工程说明](https://openai.com/index/unrolling-the-codex-agent-loop/)、[配置文档](https://learn.chatgpt.com/docs/config-file/config-reference)、[当前开源压缩逻辑](https://github.com/openai/codex/blob/main/codex-rs/core/src/compact.rs)。
- Claude Code 官方说明使用会话摘要保留请求和关键代码，支持 `/compact` 的保留重点及 CLAUDE.md 的 Compact Instructions；还有旧工具结果清理和模型相关的自动压缩窗口。其闭源内核未在本机做同条件测量，不声称摘要格式或压缩比与本项目一致。[工作机制](https://code.claude.com/docs/en/how-claude-code-works)、[自动压缩窗口](https://code.claude.com/docs/en/model-config#context-window-and-auto-compaction)、[工具结果清理与成本](https://code.claude.com/docs/en/costs)。

## 取证与交接材料

[测量摘要](evidence/compaction-audit/summary.json)、[109 项测试结果](evidence/compaction-audit/regression.json)、[压缩请求归档及 SHA-256](evidence/compaction-audit/manifest.json)。gzip 仅用于保存原始取证文件，与模型的有损摘要流程无关。

以下路径均为本旧工作树内的临时材料，可由统一 dev 的交接流程决定是否保留：

- `.aibot-scratch/verify-tools/compaction-audit.mjs`：本次合成测量工具。
- `.aibot-scratch/verify-evidence/context-compaction-audit/`：未压缩的实际请求与测量摘要。
- `.aibot-scratch/verify-evidence/compaction-audit-regression.{json,log}`：专项回归。
- `.aibot-scratch/verify-tools/rel015-packaged-smoke.mjs`：上轮打包应用隔离启动工具。
- `.aibot-scratch/verify-evidence/rel015-package/`：上轮未发布的 Windows unpacked 验证产物。
- `.aibot-scratch/build/`：上轮构建及 vendor 缓存。

这次分析没有启动需要长期运行的服务；隔离 fixture 均在 finally 中关闭。本轮未产生新发布，开发需等待统一 dev 可用后继续。
