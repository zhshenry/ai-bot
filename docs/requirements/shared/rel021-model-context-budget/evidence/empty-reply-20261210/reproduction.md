# 修改前复现

- 工作基线：`51a93f6f5520f182bcf44e4b44fdc510b1a01b07`，dev，`0.2.4-rc.1`。
- 先在 `server/drivers/pi-agent.test.ts` 新增 `recovers a thinking-only end_turn after a completed tool without repeating the tool`，当时尚未修改驱动。
- 实际命令：`pnpm exec vitest run server/drivers/pi-agent.test.ts -t 'recovers a thinking-only end_turn'`。
- 实际结果：exit 1；1 failed、82 skipped。断言 `requests` 期望长度 3，实际长度 2。
- 输入顺序：合成 Anthropic SSE 的正文开场白加 `fixture_sum` 调用；工具成功；下一次输出只有合成 thinking 块、`end_turn`。第三次预设结果正文未被请求。
- 同一测试在驱动修复后通过；最终命令和源码字节以 checked handoff 为准。

这是本轮工具输出的取证摘记，未另存当时的原始终端日志；最终通过的 JSON 报告、HTTP 请求与消息、服务日志另按原字节归档。以上不是 GLM 或远端真实现场复现。
