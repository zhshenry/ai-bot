# WeClaw 协议续接原始证据

对应[协议专项](../../weclaw-protocol-20261215.md)。本目录所有账号、服务、库和任务均为隔离夹具；`protocol-provenance.json` 区分内网报告与开发机实际操作。没有真实办公账号 POST、厂商数据库写入或发版。

- `source-before.json`：本次核心交接前的 23 个范围文件原始 SHA-256。
- `source-after.json`：核心检查结束后的原始 SHA-256，23 个均未变化。
- `completion.json`：本批实际通过数、公共守卫失败与待验边界；核心交接未通过。
- `pi-permission-proof.json`：从实际隔离 Pi 结果提取的权限结果与工具输出，记录原始文件位置和 SHA-256，不携带无关系统提示词。
- `handoff-core-input-1.json`：实际执行清单，保留所有必需守卫；仅未修改消费者按完整 Windows 计划后移。
- `handoff-core-attempt-1/`：新 checked handoff 原始回执和日志，实际状态以 receipt 为准。
- `attempts/focused-1.json`：237 项首轮定向通过，之后补充创建映射竞态等验证，不能当最终指纹证明。
- `attempts/focused-2.json`：58/59 通过；创建回查中映射引用随原对象变化，旧快照丢失的测试失败，随后复制快照修复。
- `attempts/focused-3.json`：58/59 通过；新增权限夹具在异步线程创建前查询 undefined，随后按明确 run ID 等待。
- `attempts/permissions-4.json`：新权限夹具期待 completed，但未知后台 trigger 正确拒绝、例行状态为 failed；后续断言应同时核对 trigger-unsupported 与零 POST，不将拒绝当完成。
- `attempts/bundled-1.json`：本批实际独立 MCP bundle 十项检查通过。

早期失败原件保留。最终是否通过、文件是否稳定、哪些是未验证边界，以本轮完成记录和专项为准；前一批兼容修复的 evidence 不覆盖。
