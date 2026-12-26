# REL028 P0-B 技术验证记录：存量授权与定时任务迁移

- 日期：2026-12-25
- 性质：**隔离夹具技术验证（Spike）**，未改动主程序业务源码（`server/`、`src/`、`shared/`），不等同于正式 `P1` 实施验收或发布。
- 验证脚本：`.aibot-scratch/verify-tools/rel028-p0b-migration-spike.ts`
- 运行命令：`node --experimental-strip-types .aibot-scratch/verify-tools/rel028-p0b-migration-spike.ts`
- 运行结果：**通过**（退出码 `0`，输出 `P0B_MIGRATION_SPIKE_PASSED`）

---

## 一、验证目标与实际被测模块

在隔离临时目录中直接调用当前仓库的真实模块验证：
1. [server/connector-packages/app-host.ts](../../../../../server/connector-packages/app-host.ts)（真实 V3 签名目录加载、动态包安装与 `enterprise-apps.json` 单 `grant` 落盘格式）
2. [server/desktop-apps/workbuddy-connection.ts](../../../../../server/desktop-apps/workbuddy-connection.ts) + [server/routine-app-actions.ts](../../../../../server/routine-app-actions.ts) + [server/checkin-recovery.ts](../../../../../server/checkin-recovery.ts) + [server/vault-store.ts](../../../../../server/vault-store.ts)（真实 WorkBuddy 签到绑定、Vault 凭据封装、HMAC 定时任务授权与 `checkinProblem` 恢复判定）

---

## 二、实测结果汇总

| 编号 | 场景 | 结果 | 关键实测事实 |
| --- | --- | --- | --- |
| **B1** | 现网 `AppHost` 基线缺陷复现 | ✅ 复现确认 | 真实 `AppHost.install()` 在 v1.0.0 → v1.0.1 补丁升级时丢弃 `grant`（`app-host.ts#L180`），`disable → enable` 也丢弃 `grant`（`app-host.ts#L197`） |
| **B2** | V3 `enterprise-apps.json` 迁入 V4 与按能力差分升级 | ✅ 通过 | ① 仅迁移原获权 `bot-1`（`bot-2` 零继承）；② 补丁升级（策略摘要未变）完整保留 `grantInstance / instanceId` 与全部已授能力；③ 新增能力 `orders.cancel` 默认 `false` 且不进入 `knownCapabilityIds`；④ 仅扩大 `orders.lookup` 的 `tools` 时，仅 `orders.lookup` 回退重审，`orders.health` 保持已授权 |
| **B3** | 六态生命周期与默认账号锁定 | ✅ 通过 | `disable → enable` 通过 `suspended` 休眠保授权；应用默认账号由 `Ada` 切为 `Bob` 时 `bot-1` 仍锁定 `Ada` 原 `instanceId`；主动卸载清除授权并递增 `connectionEpoch` |
| **B4** | 真实 WorkBuddy 签到例行任务兼容与能力拆分 | ✅ 通过 | ① `WorkBuddyConnection` 已将 `revision` 与 `authorizationRevision` 拆分，同账号重新登录/刷新时 `revision` 轮转而 `authorizationRevision` 不变，`checkinProblem === null` 不断联；② 主动 `disconnect()` 触发 `checkin-reconnect`，重连后轮转 `authorizationRevision` 触发 `checkin-review`；③ 切换账号触发 `checkin-account`；④ Bot 粒度可将 `workbuddy.checkin: true` 与 `workbuddy.session.control: false` 独立隔离 |

---

## 三、对 `P1` 正式开发的关键架构约束

1. **`ConnectionInstance` 必须显式保留 `authorizationRevision`（与 `connectionEpoch` 分离）**：
   - `connectionEpoch` 用于一次性聊天审批（`ApprovalBinding`）与会话级失效；
   - `authorizationRevision` 用于长期例行任务（HMAC 签名 `RoutineAppAction`）的连续性：同账号正常凭据刷新与兼容升级保持不变，主动断开、卸载或更换账号时必须轮转。
2. **`checkinProblem` 的 `linked` 判定须同步承接连接器三轴状态**：
   - 实测显示若未区分“未连接（`linked === false`）”与“Bot 无权（`serves === false`）”，断开连接会被误归类为 `checkin-restricted`；`P1` 统一迁入 `CapabilityAvailability` 后应直接按 `installed / enabled / connected / authorized` 明确分流恢复原因。
3. **V3 → V4 迁移具备无损可行性**：
   - `enterprise-apps.json` / `public-apps.json` 中现有单 `grant: { bot, account, write, profile, instance }` 可无损转换为单个 `ConnectionInstance` + 单个 `BotCapabilityGrant`（含 `knownCapabilityIds` 与初始 `capabilityPolicyDigests`），不需要求存量用户重连。
