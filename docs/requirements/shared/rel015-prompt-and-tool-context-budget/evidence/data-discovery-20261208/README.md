# 数据工具按需发现 · 证据

2026-12-08；[范围、任务与实际验收](../../data-discovery-20261208.md)。

106 份原件来自 `.aibot-scratch/verify-evidence/data-discovery-20261208/`，逐份 gzip 压缩，保留原始字节。每份的原路径、原始字节数、解压后 SHA-256 和压缩文件 SHA-256 见 [manifest.json](manifest.json)。`.gitattributes` 禁止 Git 文本换行转换。归档前已解压比较；本目录不包含用户真实应用或数据。

- `before/`、`after/`：主助手、普通 Bot、30 技能三组新会话的实际请求、正文、预览及预算摘要。预览与实际派发分别记录。
- `flow-before/`、`flow-final/`：同一临时 checkout 的干净 RC5 基线与准确候选，包含实际 Pi SDK 请求、工具事件、脚本证据和汇总。其他 `flow-*` 是开发过程复测，最终对照使用这两组。
- [最终专项报告](isolated-final-clean.json.gz)：7 文件 450 项全部通过。其余失败和复验报告保留原历史，不能将旧失败当作最终终态。
- [验证摘要](validation-summary.json.gz)：准确候选、命令退出码、类型／Lint／打包日志及一次并发依赖污染失败的说明。类型和 Lint 成功日志为空，退出码另行保存。
- [源码冻结清单](source-freeze.json.gz)：9 个任务文件的 SHA-256，仅此清单按 UTF-8 文本统一 LF 后计算；请求和日志原件不做文本转换。候选是 `44e164b57873bf0062c1ac8c32a9d081551d8b3e` 加上这 9 个文件，其他任务 WIP 未进入隔离候选。
- [实际请求不变量](offline-invariants.json.gz)：21 个非 Data 工具定义完全一致，搜索取得的 5 个 Data 描述／参数与原首轮一致，三组消息和系统正文的字节数不变、完整首轮均减少 4,380 字节；完整数据结果一致。原验证工具亦保留为 `verify-rel015-data.mjs.gz`。

所有 token 数均为实际请求 UTF-8 字节除以 4 的粗估。脚本模型 usage、回环 elapsedMs 不能代替真实分词、费用或模型时延。首次数据脚本累计输入增加约 19.5%，已计入主验收记录。本目录的专项结果不代表完整 Windows、安装／升级或真实模型质量验收；本次没有发布。
