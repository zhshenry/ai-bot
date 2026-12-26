# REL025 桌面连接器、会话管理与 Grok 子任务验收

2026-12-27，Windows，Node.js 24.16.0，Vitest 4.1.11。对应[任务清单](../tasks.md) 0B 服务端、3.1 精准停止、6B、10、11。验收依据见[规格](../spec.md)。以下为本地隔离测试，使用临时目录、模拟客户端、本机环回服务和 ACP 子进程，未操作用户账号或线上目录。

## 实现与老用户影响

| 范围 | 行为和限制 | 主要代码（相对 server/） |
| --- | --- | --- |
| WorkBuddy Desktop | 不同会话可并行，更新按任务和会话匹配。读操作可在用户明确同意后复用同一会话的同一授权。命令、计划与人工问答不复用这项授权。只展示可验证的运行状态。 | `desktop-apps/workbuddy-chat.ts`、`desktop-apps/workbuddy-renderer.ts` |
| CodeAI Desktop | SDK 版本从长期身份中分离。迁移可校验的旧摘要时保持原绑定和连接修订号。兼容旧摘要中的当前 SDK 和 1.6.8，无法匹配的其他旧摘要仍需核验。安装位置、配置目录、主机、认证模式继续参与身份校验。按当前引擎给出明确模型，停止仅针对本 Bot 创建的任务。 | `desktop-apps/codeai-api.ts`、`desktop-apps/discovery.ts`、`native-cli-control.ts` |
| 果办 OfficeAce | 兼容版本从 1.11.0 起，校验登录和会话响应，区分云端和本地。等待用户时继续跟踪任务，保留最多 32,000 字符的回答。停止前检查实际的代理与回合，缺失依据时拒绝。 | `desktop-apps/officeace.test.ts`、`desktop-apps/desktop-parity.test.ts` |
| TRAE CN、Qoder CN 桌面端 | 原生问答在原请求上下文中处理，回复后继续跟踪。打开原窗口前校验目标，避免靠猜测 URL 新开会话。 | `desktop-apps/peer-bridge.ts`、`host/local-apps.ts` |
| 桌面审批 | 统一处理工具确认、计划、表单、自由问答。仅将可识别的工具操作交给权限判定，未知或无法安全表达的输入保守处理。原始工具参数保留在服务端，卡片摘要经过脱敏。 | `desktop-apps/desktop-permission.ts`、`drivers/pi-agent.ts` |
| 本机会话 | 仅限本机所有者或管理员，拒绝配对设备和代理请求。变更需明确确认，按应用与授权复核。保留不透明分页游标，未知状态单独显示，按实际适配器返回历史操作结果。CodeAI 仅允许打开已绑定会话。停止凭证与当前 Bot、应用、会话及实际运行目标关联，提交前复查，拒绝已换回合的旧请求。 | `routes/local-ai-sessions.ts`、`native-history-actions.ts` |
| Grok Build | 只跟踪本次委派的 ACP 事件，忽略回放。按原 Bot、原会话和子任务身份单独调用 `_x.ai/task/kill` 或 `_x.ai/subagent/cancel`。复核当前来源、授权、活动任务和返回标识。协议不支持、状态过期或目标不符时拒绝，保留主会话及其他子任务。 | `drivers/acp/grok-task-control.ts`、`drivers/acp/grok-native.ts`、`drivers/acp/core.ts`、`native-cli-apps.ts` |

这些改动由主程序宿主提供。此项验收没有重签、上传或替换任何连接器包，不改写已有用户的账号和授权，未额外授予模型权限。原生窗口聚焦只表示通过身份检查并向目标窗口发起了聚焦请求，具体厂商版本能否切到目标会话须在安装环境复核。

## 隔离复验

在项目根目录运行以下命令。涉及环回连接和模拟子进程的用例需要本机测试环境允许相应操作。

```powershell
node node_modules/vitest/vitest.mjs run --maxWorkers=1 server/desktop-apps server/drivers/pi-agent.test.ts
node node_modules/vitest/vitest.mjs run --maxWorkers=1 server/desktop-apps/peer-checkin.test.ts
node node_modules/vitest/vitest.mjs run --maxWorkers=1 server/drivers/acp/grok-task-control.test.ts server/drivers/acp/grok-native.test.ts server/routes/local-ai-sessions.test.ts server/drivers/acp/grok-session.test.ts server/drivers/acp/grok-steer.test.ts
node node_modules/typescript/bin/tsc -p tsconfig.server.json --noEmit --pretty false
```

| 批次 | 实测结果 |
| --- | --- |
| 桌面连接器与 Pi 宿主 | 首轮 21 文件，519 通过、3 失败。3 项均位于 `peer-checkin.test.ts`，模拟登录返回 `problem: network`。 |
| 单独复跑签到 | 25/25 通过，首轮失败原因未确定。 |
| 桌面连接器与 Pi 宿主整组复跑 | 02:58 以相同命令再次运行，21/21 文件、522/522 用例通过。 |
| Grok 与会话路由 | 5 文件，59/59 通过。含 [Grok 精准停止](../../../../../server/drivers/acp/grok-task-control.test.ts) 11 项、[会话路由](../../../../../server/routes/local-ai-sessions.test.ts) 20 项。独立模拟 ACP 子进程验证单个子任务停止后同一通道及其他子任务继续可用。 |
| 服务端类型检查 | `tsc` 退出码 0。 |

本地原始日志在 `.aibot-scratch/verify-evidence/` 下，前缀 `rel025-desktop-`，对应 `final.log`、`checkin-retry.log`、`recheck.log`、`grok-final.log` 和 `last-tsc.log`。

## 仍需独立验收

在隔离的真实安装环境核验厂商版本、登录、原窗口切换、实际审批与任务停止。验证旧安装升级后各自已有绑定和授权，核对各连接器包与宿主版本。真实账号联调、Windows 完整分片、安装包升级和 GitHub 发布结果须由各自的回执确认。
