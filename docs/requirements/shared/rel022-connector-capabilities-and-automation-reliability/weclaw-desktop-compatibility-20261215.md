# WeClaw Desktop 网关与分组映射兼容修复

后续状态：已收到内网只读协议报告，并继续完成[原生发送与登记协议适配](weclaw-protocol-20261215.md)。下文保留第一批事实和原始检查；“多分组发送仍拒绝／厂商回执未知”是该批次当时的边界。新批次按报告实现 requestContext、分组定向及回执区分，Chat 身份仍待[UUID 核查](weclaw-uuid-check-20261215.md)，不能沿用旧通过数或将新隔离验证当作厂商真实写入。

归属 [REL022](proposal.md)。2026-12-15；用户授权修复，并要求先处理已确认问题，缺少的厂商协议由内网 Agent 只读核查后补充。本轮不发版，不修改个人 Bot 指令、记忆、聊天、登录凭据或厂商数据库。

## 事实与范围

用户从另一台电脑提供的现场报告显示：WeClaw Desktop 7.11.100-1130.1 的网关由安装根目录 `WeClaw Desktop.exe` 监听，`resources/bundled/opencode/weclaw-opencode.exe` 负责执行，daemon 本身不监听。报告中的 AgentSession 主键为 `(agent_id, groupId)`，`session_id` 唯一。本机未找到可核验的厂商安装；这些是现场报告事实，未升级为本机厂商联调证据。

对照 rc.4 源码确认了两个不兼容条件：仅接受 engine 目录附近的 daemon／bridge 监听；要求 Agent ID 全表唯一。发送还把本地选中的 sessionId 写入仅确认 Agent／trace 的受理回执。实际 MCP 错误封装原本就保留 reason／outcome，不能把模型只说通用错误归咎于界面丢字段。

## 本轮修改

| 范围 | 行为 |
| --- | --- |
| 网关发现 | 根据已连接 CLI 旁的引擎路径识别安装树；兼容根目录 Desktop、daemon、bridge，读取实际监听端口，不扫描未知服务 |
| 可信关系 | 同一 Windows SID／登录 Session、规范化安装路径、引擎启动端口与实际监听一致；网关与引擎必须有可证明的受信宿主祖先，父进程创建时间不能晚于子进程 |
| 重启与冲突 | 身份包含网关路径、PID、创建时间、端口及引擎／共同宿主身份；双栈同端口归一，多实例／多端口冲突拒绝；调用前后沿用账号和环境复核 |
| AgentSession | 只读读取 groupId，验证复合键和 session 唯一；合法重复 Agent 不再使整表失败。无 groupId 的旧夹具结构仍兼容，但不当成真实旧厂商版本的证明 |
| 目标选择 | 指定 sessionId 可精确读到一组映射；只给多组 Agent 则返回 mapping-ambiguous。Bot 复用已有 ID，人员用标题／项目／时间选聊天 |
| 分组发送 | 明确选中 session 仍不能修复 Agent-only 路由；同 Agent 多组时返回 group-routing-unsupported，零 POST，不猜 groupId、当前活动分组或 requestContext |
| 映射竞态 | 发送前复制目标快照，发送后再次核对分组／会话／目录；变化则结果未知，不能把可变对象自身当成前后对照 |
| 回执 | 现有单映射适配只确认 Agent 和 trace；返回 requestedSessionId 与 agent-receipt-only，不再把本地 ID 当成服务器送达回执，完成仍须精确消息关联 |
| 错误 | 保留安全的 reason、stage、outcome、retryable、HTTP 状态和请求编号；预检错误明确“未开始写入”，POST 后失败维持 unknown，不自动重放，不泄漏原始输出 |
| 诊断 | 会话列表分别报告 CLI、执行服务、网关、映射、厂商协议待验；逐会话标出发送限制。注册映射不等于已读完整 Desktop Chat 列表或改名标题 |

未新增工具；原十项员工助手工具、Bot 访问范围、Full／定时逐次写确认、精确任务结果、停止、SSE 和保存历史的边界保留。WeLink、其它连接器和个人 CSV 不在本轮范围。

## 预期、夹具与检查选择

| 行为 | 原预期／夹具 | 本轮预期 | 保留的契约 |
| --- | --- | --- | --- |
| 网关 | 平面目录的 daemon／bridge | 根目录 Desktop＋深层 engine、真实共同宿主；错误 SID／Session／路径、无关进程、多实例拒绝 | 不向未知本机 HTTP 服务探测，不硬编码端口 |
| 映射 | 三列 AgentSession，重复 Agent 全表拒绝 | 复合主键／唯一 session 夹具，合法重复 Agent 可读；重复复合键／session 仍拒绝 | SQLite 只读、已提交 WAL 不改写 |
| 发送 | 本地 sessionId 直接出现在 Agent／trace 回执 | requestedSessionId 与实际送达分开；多组零 POST，分组变化结果未知 | 已确认、原模型／规则、未知不重发 |
| 未确认写入 | 已拦截但通用 operation_failed | permission_denied、validation、not_started，三类会话写均覆盖 | Full 与定时来源仍不能绕过确认 |

现有 CI／交接选择器已覆盖 `server/native-office` 和 MCP 入口，本轮不改选测规则。checked handoff 自动发现依赖消费者，执行修改测试与关键契约；只有未修改消费者按完整 Windows 八片计划后移。服务 bundle 使用原打包入口，通过实际独立产物检查，未用源码扫描替代 MCP 运行验证。

## 验证与交接

所有 HTTP、数据库、账号与进程验证使用自有夹具。运行程序从隔离目录复制的 Node 创建，以证明 Windows 的真实 PID、父子关系、SID、Session 和监听获取链路；它不是厂商客户端联调。

可执行打包检查：[独立 MCP 产物验证](prototype/verify-weclaw-desktop-compat-20261215.mjs)。先 `pnpm build:server`，再传入一个不存在的结果路径运行该脚本；脚本复制实际 bundle 到隔离目录，验证多组列表、指定 session 不能绕过组路由、写确认、完整错误和零原生 POST。不会修改或启动真实 Desktop。

实际检查和源码哈希记录在本轮 evidence，最终交接状态由 checked handoff 回执决定。早期沙箱阻止 localhost 的失败、后续目标快照竞态断言及修正结果保留，不覆盖原报告。

最终检查：1,038 项相关回归、43 项历史／SSE／Agent、4 项委派预算命名场景、257 项 CI 契约、70 项 Node 发布工具、类型、范围／全局 Lint、服务构建及[独立 bundle 五项](evidence/weclaw-desktop-compatibility-20261215/bundled-final-3.json)通过。命名场景的其余 69 项 skipped，不计作通过。15 文件原始哈希前后相同。

[核心交接第三轮](evidence/weclaw-desktop-compatibility-20261215/handoff-core-attempt-3/receipt.json)仍未通过：附件预览增长超过既有行数限额，资料库绕过统一复制方法，共三项公共断言失败。此前完整 Lint 的原型脚本告警由原 UI 聊天修复后已恢复；其余两处保留为本轮之外的阻塞。没有修改相关 UI 文件、放宽守卫或伪造 passed 回执。准确候选完整 Windows 后移计划只适用于未修改消费者，本轮不宣称已完成该矩阵。

## 仍需内网证据

请直接转发[只读核查指令](weclaw-intranet-check-20261215.md)。优先拿到创建／发送处理函数、精确请求与响应、显式分组路由、Chat 注册／标题关联和完整 DDL；不能从 OPTIONS 404 推断真实方法不存在。

新建／单映射发送沿用现有隔离适配，并不等于当前厂商版本已验；多组发送保持拒绝。完整 Chat 可见列表和标题、真实 SQLite 历史格式、当前厂商写入、准确候选完整 Windows／安装与发行均不能因本轮测试通过而勾为完成。收到证据后继续同一 REL022 的协议适配，无需新建连接器或复制用户聊天。
