# WeLink 过期状态格式兼容与续期

2026-12-13：本增量已随 v0.2.4-rc.2 发布，准确交接、完整 Windows 及安装／升级结果见 [本次发行](../rel002-release-and-issue-workflow/release-v0.2.4-rc.2-20261211.md#rc-发行结果)。下文 2026-12-10 的原始状态和失败保留；真实厂商账号与现场仍待验。

2026-12-10，归属 [REL007](proposal.md)。修复用户提供的 `User Token: EXPIRED`、UID 和 `Hint: Token will auto-refresh on next command.` 被当成需要扫码的问题。已发布的 v0.2.4-rc.1 仍包含原解析，本增量仅开发源码与隔离验收，不改版本、不发版。

## 行为与范围

| 触发 | 原行为 | 本次行为 |
| --- | --- | --- |
| 新格式过期，带明确自动刷新提示与 UID | needs-login，恢复分支不执行 | refreshable，执行一次只读探针，再核对有效状态和同一 UID |
| 首次连接时已过期 | 空账号触发扫码 | 先恢复与复核，成功才保存绑定；网络失败、客户端关闭和换账号不启扫码 |
| 已连接 Bot 或直接 MCP 读取前过期 | 状态检查先挡住命令 | 使用同一状态解析和恢复类；并发共用本进程一次续期 |
| 只有 UID／EXPIRED，没有刷新依据 | 不可用 | 继续拒绝，不把 UID 当成认证成功 |
| 明确退出登录／刷新凭据已失效或撤销 | 需要登录 | 保持；旧 Hint 不覆盖硬失效，失败退避不被 force 查询绕过 |
| 人工重新登录后再次过期 | 子进程可能保留上次失败状态 | 观察到有效新登录后复核并清除失败状态，下一次过期可重新恢复 |
| 状态命令非零退出，但诊断含完整续期提示 | 首次连接或直接 MCP 调用提前失败 | 共用状态读取器解析完整诊断；超时或取消时不采信局部输出 |
| 写操作执行后状态失效或回执未知 | 不自动重发 | 保持；恢复只发生在派发前，写后校验不触发恢复或重放 |

共享解析器在 `welink-auth-status.ts`，原 `welink-auth.ts` 导出继续兼容。保留旧 `Refresh Token: valid` 的可续期识别；`welinkAccount` 只返回已确认 ready 的账号，可续期账号不能冒充已经在线。

首次连接、后台维护与 MCP 账号检查共用 `readWelinkAuth`，兼容命令以非零状态退出时附带的完整认证诊断。超时、取消和非 CLI 执行异常继续作为调用失败，避免局部有效文本被当成真实登录成功。

首次恢复通过后，将该维护实例交给已保存连接，保留实际续期结果、退避和最近成功时间。后台维护、Bot 工具调用仍使用原进程内共享维护；原生 MCP 子进程有自己的共享维护实例，覆盖不经过主进程包装的读取。代理 stdin 结束或进程退出时取消挂起的恢复请求。

探针沿用 `im query-recent-conversation --count 1`，结果只在程序内部丢弃，不进入 Bot 上下文。组件自己管理凭据，AI Bot 不读取或保存真实 token，不改 CLI 安装，不改 Bot 权限和逐次写入确认，不改界面布局。

## 验收

全部使用独立环回 CLI 服务、临时 HOME／USERPROFILE 和实际 MCP 子进程；未调用真实 WeLink 账号或修改平台凭据。

- [初始复现](evidence/welink-auth-format-20261210/red-chain.json)：9 项失败，覆盖新格式解析、首次连接及普通／直接 MCP 链路。
- [首次修复](evidence/welink-auth-format-20261210/green-first.json)：三个认证／连接／恢复文件通过。
- [失败状态复位红例](evidence/welink-auth-format-20261210/fresh-login-red.json)：人工恢复后下一次过期仍失败，已保留原件。
- 非零退出诊断已分别在[首次连接](evidence/welink-auth-format-20261210/status-diagnostic-red.json)和[直接 MCP](evidence/welink-auth-format-20261210/status-diagnostic-mcp-red.json)复现，原件保留。
- [最终专项与兼容](evidence/welink-auth-format-20261210/compatibility-final-3.json)：123 项通过，包含新旧格式、非零退出诊断、超时／取消拒绝、失败退避、缺 UID、撤销、换账号、并发恢复、只提交一次写入、消息分页／预算、错误分类及 WeClaw MCP 兼容。
- 服务端类型与全仓 Lint 已通过；实际检查单在 checked handoff 中再次记录本次范围类型／Lint。
- [最终独立代理](evidence/welink-auth-format-20261210/packaged-final-3/result.json)：将实际 bundle 复制到仓库外，用 Electron 43.7.9 自带 Node 运行；无 node_modules，非零过期诊断、续期、同账号复核、只写一次、重新登录后再次过期、撤销拒绝及挂起恢复的退出清理通过。

保留 [第一轮代理原件](evidence/welink-auth-format-20261210/packaged-final/result.json)：验证脚本在换账号后未先校准新登录就期待跳过退避，断言准备不正确；结束时也未等待子进程退出，清理 EPERM 遮住断言。已补齐状态准备及进程等待，未放宽产品退避或权限断言。Windows SIGTERM 用例证明进程终止后连接释放，不声明 POSIX 信号处理函数执行通过。

## 开发交接与遗留

准确文件范围、检查命令、前后哈希和实际状态以 [checked handoff](evidence/welink-auth-format-handoff-20261210-attempt-2/receipt.json) 为准。schema 3 继续执行新增／修改用例和关键契约；未修改依赖消费者登记到后续准确候选完整 Windows 八片。矩阵尚未执行，不作为本次通过证据。

[首次交接中止记录](evidence/welink-auth-format-handoff-20261210/stop.json)保留原件：补测确认非零退出诊断在首次连接和直接 MCP 的处理不一致，因此停止旧快照，修复后在新目录重新执行。

真实 CLI 的版本／原始状态、实际续期、断网和扫码仍待受控实机验证。新版输出据用户材料及隔离服务构建，不据 fixture 推断厂商改版日期，也不承诺每次刷新必然成功。完整候选 Windows、安装／升级及发布另验；其它聊天正在修改的引用界面不属于本次交接。
