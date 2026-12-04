# REL002 · CI 优化证据

应用候选：`690976b1bf2766da648fcc31716d664577ead6cf`。日期：2026-12-04（Asia/Shanghai）。本轮不提升版本，不创建 tag 或 Release。实施过程及此前失败见 [流水线记录](../../ci-optimization-20261204.md)。

## 本机定向取证

- [范围选择](observed-scope-selection.json)：读取选择器对文档、renderer、独立验收器、发布器及依赖锁路径的实际输出。
- [会话错误复现](cursor-trace-repro-system-node.json)：Node 24.16.0，修复前在测试中插入真实另一 Bot 回合，旧共享 trace 读取稳定导致 sessionId 比较失败。仅按名称执行该项，另外两项未选中；这不是最终候选的完整回归报告。
- [线程取证修正](cursor-thread-trace-fixed.json)：Node 24.16.0，该文件全部三项通过；保留会话、历史和原生工具结果断言。

## Windows UI

候选的 [UI 专项 47260477381，attempt 1](https://github.com/zhshenry/ai-bot/actions/runs/47260477381/attempts/1) 为 11 文件、18 通过、0 失败、0 pending、0 todo；三份原始报告在 [ui-specialized/renderer-1.json](ui-specialized/renderer-1.json)、[renderer-2.json](ui-specialized/renderer-2.json)、[renderer-3.json](ui-specialized/renderer-3.json)，[汇总](690976-ui-summary.json)。

同一候选的 [完整 CI 47261654616，attempt 1](https://github.com/zhshenry/ai-bot/actions/runs/47261654616/attempts/1) 中 UI 同样为 11 文件、18 通过、0 失败、0 pending、0 todo；原始报告在 [ui-full-ci/renderer-1.json](ui-full-ci/renderer-1.json)、[renderer-2.json](ui-full-ci/renderer-2.json)、[renderer-3.json](ui-full-ci/renderer-3.json)，[汇总](full-690976-renderer-summary.json)。不同执行结果不相加计作单轮数量。

## 完整 Windows 回归

[完整 CI 47261654616，attempt 1](https://github.com/zhshenry/ai-bot/actions/runs/47261654616/attempts/1) 全部检查通过。八份报告由现有汇总器拒绝重复文件后得到 3093 文件、39020 通过、0 失败、1080 pending、3 todo，见 [汇总及最慢 20 文件](690976-full-summary.json)。[Cursor 文件的完整 CI 结果](cursor-full-ci.json) 为三项通过。

- [run 与各 job 时间](690976-full-run.json)、[Actions artifact 元数据](690976-full-artifacts.json) 保留本次来源。
- [八份原始 JSON 的 SHA256](full-report-sha256.json) 对应临时证据目录中 `run-47261654616/` 的原始报告；大报告未加入 Git。
- [既有重试摘要](690976-existing-retry-summary.log) 的八片均为未触发清单内重试。
- 八份报告同属候选、attempt 1、win22 / ImageVersion 20261129.381.1 / X64 / Node 24.22.3。各分片 job 14 分 03 秒至 20 分 58 秒；基线最长 20 分 17 秒，本轮没有证明全量墙钟稳定提速。路径分层与是否实际重复启动八片分别核对，不能用不同 runner 负载下的单轮差值承诺加速比例。

## 复用与真实安装

[Windows 安装验收 47264771913，attempt 1](https://github.com/zhshenry/ai-bot/actions/runs/47264771913/attempts/1) 通过；[原始 context](context.json) 的 reusedVitest 精确引用 47261654616 / attempt 1，tested 和 head 都为上述应用候选。八片没有重复启动。首次调度 HTTP 500 未创建运行记录，确认后重新调度；实际验收仍只有 attempt 1。

[安装规划及安装 job 的实际运行日志摘录](acceptance-runtime.log) 均为 windows-2022 / ImageVersion 20261129.381.1 / Node 24.22.3 / x64；与八份报告的运行环境一致。[运行指标](run-metrics.json) 保留两条工作流各 job 的实际时间；[验收 run](690976-acceptance-run.json) 和 [唯一 artifact 元数据](690976-acceptance-artifacts.json) 保留来源。

[真实安装原始报告](installed-acceptance.json) 记录版本 0.2.1、准确候选与 verifier，三项均通过：NSIS current-user 安装、安装版便笺创建／读取、同版本重启后保留便笺。安装器 SHA256 为 `02caafd1b98e255051747cef09d6fccf449838ce907d9c698f6a0f56309fb741`，安装后 app.asar 为 `6d364cd3b9e8c2bfe5f8a38eec1be42fa0933e75c5986f912d1b087363592411`；[安装版截图](installed-shelf.png) 保留原始内容。

[独立原生 UI 原始报告](island-feedback-ui.json) 另外完成 18 组检查，使用开发 Electron、构建后的 renderer 与隔离模型，覆盖文件、便笺身份与草稿、主 Bot 对话、语言、反馈预览及完整 Electron 重启；[重启截图](island-restarted.png)。这些 18 组不是安装版报告的三项检查，不能混为一份安装版全 UI 证明。UAC／SmartScreen、跨版本自动升级、Linux 和真实外部反馈发送未由本轮覆盖。

原始报告和截图从 Actions artifact 直接复制；完整八片大报告继续保留在临时证据目录，Actions artifact 的当前保留期为三天。之后追加的提交仅更新文档／证据；应用验证范围固定为 `690976b1bf2766da648fcc31716d664577ead6cf`。
