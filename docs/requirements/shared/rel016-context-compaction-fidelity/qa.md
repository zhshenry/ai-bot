# REL016 验收记录

2026-12-21 · [v0.2.4 正式版](../rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) 已发布，沿用 RC12 已验收的功能范围。

2026-12-21 · [v0.2.4-rc.12](../rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果) 改进对话摘要合并、来源摘录和展开收起，保留旧摘要显示。

## 上下文摘要展开与收起

2026-12-20 · 新增测试复现收起时立即移除正文的问题。修改后 CompactionChip、DigestChip 和 ToolApprovalCard 共 53 项测试通过，覆盖收起期间禁止交互、反向展开、Escape 还焦及无过渡时立即关闭。

隔离服务挂载实际组件，Chrome 核对 9 种布局及状态，包括中英文、深色、窄窗口、来源、旧摘要与摘录。对照自动批准明细，正文高度和透明度均为 200 毫秒，缓动为 cubic-bezier(0.32, 0, 0.2, 1)，摘要箭头同步旋转。长摘要使用聊天底部跟随逻辑逐帧测量，高度从 0 连续增至 444px 后收回，结束时保持在底部。系统与应用两种减少动态效果设置均无过渡。未验证安装版。

## 续聊摘要与来源

2026-12-20 · 新增服务用例 6 项和界面用例 4 项在原实现复现问题。修正后服务端 9 个文件、204 项通过，包含 Pi 轮中压缩、检查点恢复、阈值、停止及重新开始。界面 2 个文件、20 项通过。全项目类型与双语词条检查通过。沙箱内首次就绪探测超时，服务验证使用独立临时目录和脚本模型在沙箱外重跑。未连接用户数据或调用真实模型。

在临时服务上挂载实际 CompactionChip，Chrome 验证[桌面](evidence/summary-card-20261220/desktop-open.png)、[来源](evidence/summary-card-20261220/desktop-sources.png)、[深色](evidence/summary-card-20261220/dark-open.png)、[窄窗口](evidence/summary-card-20261220/narrow-open.png)、[长标识](evidence/summary-card-20261220/long-sources.png)、[英文](evidence/summary-card-20261220/english-open.png)、[仅摘录](evidence/summary-card-20261220/excerpts-open.png)与[旧摘要](evidence/summary-card-20261220/plain-open.png)。检查鼠标、Enter、Space、Escape 还焦、横向溢出和复制文本，剪贴板使用测试替身。[布局测量](evidence/summary-card-20261220/result.json)

示例数据不代表历史消息被重新生成。保留用户最近一次更正仍不能保证模型正确理解每一处冲突。本轮未验证真实模型语义质量、安装或公开发行。

2026-12-06：摘要分割线随 v0.2.3-rc.2 发布，完整 Windows、真实安装、公开下载及两条自动升级通过，见 [RC2 最终验收](../rel002-release-and-issue-workflow/release-v0.2.3-rc.2-20261205.md#最终发行结果)。原历史、展开阅读与草稿语义保留，真实模型质量、分词和净收益仍待验收；下方保留各开发阶段原结果。

## 上下文摘要分割线

2026-12-05：已按确认方案完成本地 UI 与专项隔离验收。与操作回执共同执行 18 文件 148 项回归通过；摘要／摘录／引擎事件与重新开始区分、原消息不变、长内容、键盘、草稿及中英文深浅色宽窄窗均通过。未改变压缩调用、模型、预算或计量，不作为真实模型语义质量通过证据。见[本次界面验收](qa-context-summary-divider-20261205.md)，完整 Windows、安装与发布未执行。

## 基线

2026-12-04，Windows、Node v24.16.0，统一根目录 dev，源码基线 `48849a62ab91ca4b0d3c58b5bab0b416b89330c2`。`context-budget`、`context-rebuild`、`compaction-summary`、`host/conversation-compaction`、`context-compaction.e2e` 共 109 项通过。测试使用独立夹具，不对个人运行数据变更。

机器可读报告：[baseline.json](evidence/baseline.json)。源码 CI 47309614615、47316050686 属于仓库整理的各自候选，其结果不作为本需求改动的验证。开发期间只在统一根目录 dev 写入，旧工作树未恢复，未使用个人运行服务或个人对话数据验收。

## 实施后验证

按每个测试文件最新结果去重，14 文件、261 通过、8 跳过、0 失败，见 [回归汇总](evidence/regression-summary.json)。其中 Windows 跳过 helper 原生 CLI 的 7 项 POSIX 专项及 delta 的 1 项既有平台条件用例；没有把跳过项算成通过。

| 检查 | 实际结果 | 证据 |
| --- | --- | --- |
| 摘要、分段、来源、取消、UTF-8、超长消息、二次 JSON 包装、重复压缩、显式小预算 | 通过 | [单测最终报告](evidence/unit-final.json) |
| 主机工具提取、脱敏、来源身份、失败结果、统计与 side-job 一次入账／回调 | 通过 | [单测最终报告](evidence/unit-final.json) |
| 手动／自动、触发边界、重启、编辑分支、并发压缩、停止、上下文分类 | 14 项通过 | [端到端最终报告](evidence/isolated-final.json) |
| 新会话固定上下文 ≤12K，主助手／普通 Bot／30 技能索引三样本 | 3 项通过 | [首轮报告](evidence/isolated-initial.json)中 context-budget 文件 |
| delta 恢复与房间兼容 | 49 项通过、1 项 Windows 跳过 | [首轮报告](evidence/isolated-initial.json)中对应两文件 |
| 完整类型检查、改动文件 lint | 通过 | [类型](evidence/typecheck.log.gz)、[lint](evidence/lint.log) |
| 前后端构建、打包服务路径／MCP／doctor／备份／信任门禁／桌面入口冒烟 | 通过；Vite 有现有体积提示 | [构建](evidence/build.log.gz)、[打包服务](evidence/packaged.log.gz) |

首轮有两项失败，原报告完整保留：context-breakdown 的脚本 helper 仍返回旧自由文本，已迁移到结构化 JSON 及真实消息来源；另一次启动日志显示隔离端口 EADDRINUSE，重跑时分配独立 `AI_BOT_TEST_PORTS` 范围。两文件完整 14 项在最终源码上通过，不将这两项标成无关历史失败。

## 实际请求对照

合成历史、脚本摘要、真实 Pi SDK 与回环协议。测量实际派发请求的 `messages + tools` UTF-8 JSON 字节／4，既不是供应商分词，也不是实时模型质量。原始请求 gzip 保留，散列见 [manifest.json](evidence/manifest.json)，数据见 [request-summary.json](evidence/request-summary.json)。

| 路径 | 压缩前粗估 tokens | 压缩后粗估 tokens | 本次缩减 | 原消息 ID 全保留 | 中段标记进入新请求 |
| --- | ---: | ---: | ---: | --- | --- |
| 手动 | 89,760 | 11,847 | 86.80% | 是 | 是 |
| 自动 | 89,761 | 11,736 | 86.93% | 是 | 是 |

对照 REL015 审查时，摘要前首尾截断导致该中段标记未送入 helper；本次完整输入并在新请求中保留。默认固定提示词继续通过 ≤12K 检查，本轮主要改善历史保留；不把 REL015 已实现的固定开销收益重复计算。

该样本约 312KB 原始摘要文本，按保守字节上界拆为 6 段、7 次调用。手动摘要 prompt 合计 329,450B（粗估约 82.4K tokens），自动 328,867B；比旧的约 60KB 截断输入需要读取更多历史，也增加调用延迟。摘要分别为 3,429B／3,271B，16KB 是上限而非每次固定消耗。本次脚本调用约 34–40ms 不代表真实供应商延迟。

夹具返回的 `input=10/output=3`、自动触发读数 102,400 以及 stats 中的后续读数均是脚本值，只证明采集链路，不能用于推算真实节省或费用。真实金额、缓存收益和净成本尚未验证。

## 真实模型质量与限制

已准备 [固定输入用例](../../../../tests/evals/compaction-fidelity/cases.json)，覆盖中段财年限制、LOCAL_ONLY、NO_PUBLISH、9001、负数／不等号、路径、失败工具、跨段汇总与后续重复摘要。

本机已保存 DeepSeek Flash、GLM Flash 连接。使用合成输入、独立数据目录准备调用时，读取保存凭据被 `The Vault is locked` 拒绝；未越过锁、未发出真实模型请求，见 [原始尝试日志](evidence/live-attempt.log.gz)。因此本轮无法给出真实摘要质量通过率或实测 token／费用，后续需要在已解锁的测试连接上验收。

来源 ID 存在与角色标签正确，不等于模型陈述正确。完整历史处理仍是有损摘要，失败降级也可能遗漏旧信息；保守字节策略可能提前分段，极长历史可能超过总计 60 秒并降级。本轮未做全仓完整 Windows 候选门禁、完整安装发行或生产部署，未改变 main／标签。

临时工具与原始本机输出在 `.aibot-scratch/verify-tools/rel016-*` 和 `.aibot-scratch/verify-evidence/rel016-*`；所有本任务夹具均已关闭，没有遗留验证服务。保留报告按原始字节复制或 gzip，不做文本重排。
