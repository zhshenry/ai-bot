# REL028 · 应用通用能力组合与动态化架构技术规格

## RC2 兼容规则

- 公网新版默认从 `dist/current/` 读取签名目录，按连接器 ID 和主程序最低版本从主条目和已签名历史版本中选择最高兼容包。仅在首次访问且新目录明确不存在时延用旧入口。验签失败、超时、部分缺失或已接受新版目录后均拒绝回退。保留安装时的原始签名凭证，按已安装文件摘要复核。主程序升级本身不会替换连接器，不扩展原授权。
- 公网一次生成新入口六份、原根目录两份和 `host-0.4/` 六份清单。旧入口不添加新字段。每个入口的 V1 序号比 V2 少一，兼容目录和新目录各自单调前进。撤销集只增不减，已撤销的版本仍保留签名版本记录，禁止同版本换包或重新发布更低版本。若用户原版本被撤销且新版超出当前宿主能力，停用原包并等待适用版本。企业源继续按独立签发和 OpenX 配置运行。
- 使用自研 Chrome 且管理员未禁止时，「启用网页版应用增强能力」缺省开启。保留既有浏览器选择和手动关闭的偏好。使用 agent-browser 时不可启用，管理员可设置 `AI_BOT_OPEN_WEB=0` 禁用。变更仅控制适配过的受控 Web 连接器，已有普通表单、安装记录、账号及授权保持不变。未安装、未连接或未经授权的能力仍不可使用。智能 UI 为独立设置。

2026-12-25 · 入口：[proposal.md](proposal.md) · 实施清单：[tasks.md](tasks.md) · 原型：[prototype/app-capability-composition/index.html](prototype/app-capability-composition/index.html)

---

## 1. 数据模型与契约（Schema v4）

### 1.1 五层实体关系与四概念解耦

- **连接**（应用详情）→ **授权**（B+ Bot 授权）→ **审批**（Bot 三档 + 宿主强制保护）→ **Skill**（Bot 技能页），四者相互配合、互不替代。
- **低门槛动态接入目标**：标准 MCP、简单 Web、纯 Skill 应用只需提供 `app.json` + `icon.svg` + `<way>/connector.json` + `skills/*/SKILL.md`，由主程序通用框架自动生成展示、安装更新、B+ 授权、Skill 挂载、能力发现、统一审批与权限不足提示，无需为单个应用修改主程序。

```text
SoftwareSource (public | enterprise)
  └─ App (app.json, 独立应用描述与展示分组)
       ├─ Connector / Way (connector.json, cli | desktop | mcp | web | api | local)
       │    ├─ description (必填，完整独立自然语言能力描述，开发者只维护一份)
       │    ├─ routingHint (可选，多方式并存时的自然语言选择偏好)
       │    ├─ origins (按需：business / sso / asset 三类声明，支持 http / https)
       │    ├─ capabilities[] (必填，结构化能力声明 + 工具/端点/参数与资源范围 + ConfirmationPolicy)
       │    ├─ attachedSkills[] (可选，打包在连接器包内，聚焦拆分并绑定 requiresCapabilities)
       │    └─ ConnectionInstance[] (本机运行态：账号 / 保险库凭据 / 浏览器分区 / 可选账号权限声明)
       │         └─ BotCapabilityGrant[] (Bot × 明确能力快照 + 单能力权限摘要 + grantInstance)
       └─ AppSkill[] (可选，应用级独立签名包，按能力声明依赖)
```

### 1.2 连接器能力声明契约

版本（`version`）、标识（`id`）、`minHost` 等已有字段**复用现有签名 Manifest**，不重复维护。新增/完善逻辑字段如下：

```ts
export type CapabilityOperation = "read" | "write" | "outbound" | "transaction";

/** 审批策略声明：宿主可按业务风险上调为 always，连接器声明绝不可降级宿主既有保护 */
export type ConfirmationPolicy =
  | "inherit"   // 遵循 Bot 现有审批档位与既有白名单策略
  | "required"  // 普通确认：Ask / Auto 需确认，Full 档位下可自动放行
  | "always";   // 必须人工确认：全档位（含 Full）强制拦截

export interface CapabilityDeclaration {
  /** 应用内唯一业务能力标识，如 "mail.search"、"expense.fill"；同应用不同方式重叠能力须同 ID */
  id: string;
  name: string;
  description: string;
  operation: CapabilityOperation;
  confirmation?: ConfirmationPolicy;
  /** 强绑定到具体 MCP/CLI 工具名；未归属任何能力的工具默认不暴露 */
  tools?: string[];
  /** 开放式 Web 写操作端点映射 ID（可选） */
  endpoints?: string[];
  /** 允许执行的业务动作枚举（纳入权限摘要） */
  actions?: string[];
  /** 涉及权限的参数范围与可访问资源范围（纳入权限摘要） */
  parameterScope?: Record<string, unknown>;
  resourceScope?: string[];
  /** 单能力专属运行依赖（如 "desktop-running"、"browser"），支持同连接器部分能力可用 */
  runtimeDependencies?: string[];
}

export interface ConnectorCapabilityManifest {
  appId: string;
  type: "cli" | "desktop" | "mcp" | "web" | "api" | "local";
  /** 必填：完整、独立自然语言能力描述 */
  description: string;
  /** 可选：仅在多方式并存且重叠时注入给模型的选择建议；取消 role 字段 */
  routingHint?: string;
  requiredDependencies?: string[];
  capabilities: CapabilityDeclaration[];
  skills?: AttachedSkillRef[];
}

export interface AttachedSkillRef {
  id: string;
  title: string;
  entry: string;
  requiresCapabilities: string[];
  optionalCapabilities?: string[];
}
```

**强制校验规则**：
1. 单个连接器内，每个暴露给模型的工具必须且仅属于 1 个 `capability`；未归属工具默认拒曝。
2. 同一 `appId` 下不同连接器声明相同 `capability.id` 时，`operation` 必须一致。
3. 取消 `role` 字段；`priority` 仅作可选用户本地偏好（出厂为空）。

### 1.3 存量老应用渐进兼容

1. 宿主维护内置连接器的同格式能力映射表（按需分批补齐，如随 `REL025` 剩余 11 站与高频企业应用 WeLink / CodeHub 顺路接入），老包无需立刻重发。
2. 未写入映射表的存量老连接器，主程序按现有工具名结合 [shared/outbound.ts](../../../../shared/outbound.ts)、[shared/native-office.ts](../../../../shared/native-office.ts) 与 [server/ride-mcp.ts](../../../../server/ride-mcp.ts) 自动推导缺省能力组，原有连接、授权与审批零退化。
3. 所有新增 `schema: 4` 动态应用与组合应用强制校验 `description` 与 `capabilities`。

---

## 2. 三轴状态、可选账号权限上限与能力级可用性

### 2.1 连接器三轴独立状态

```ts
export type InstallState = "uninstalled" | "installed" | "builtin";
export type ConnectionState = "connected" | "logged-out" | "expired" | "disconnected";
export type AccountPermissionState = "allowed" | "denied" | "unknown";

export interface ConnectorLifecycleState {
  installState: InstallState;
  /** 停用（false）时休眠保留登录信息与长期授权；断开连接或卸载才清除授权 */
  enabled: boolean;
  connectionState: ConnectionState;
  revoked: boolean;
}
```

### 2.2 可选标准账号权限声明（零应用代码优先）

最终可执行能力严格满足五重交集：

```text
最终可执行能力 = 连接器声明的能力 ∩ 账号实际权限 ∩ Bot 已授权能力 ∩ 宿主及渠道允许的能力 ∩ 当前运行环境可用能力
```

- **可选标准上报接口（不强制实现）**：支持权限查询的 MCP / OAuth / CLI / Desktop 连接器可按标准格式向主程序返回 `{ account, permissions: Record<capId, AccountPermissionState> }`；未实现该接口的连接器（例如多数 Web 应用）默认为 `"unknown"`，**绝不要求每个应用单独写权限探测逻辑，也不建议通过解析网页猜测权限**。
- **保险库通用只读标签（零应用代码，最高优先级）**：宿主「保险库凭据」提供通用可选标记 `readOnly?: boolean`；凡绑定标记为 `readOnly` 凭据的连接实例，主程序自动将所有非 `read` 能力的 `accountPermission` 设为 `"denied"`，**连接器上报的权限不得覆盖保险库只读限制**。
- **严格判定优先级**：`保险库只读限制 → 账号明确拒绝 ("denied") → 账号明确允许或未知 ("allowed" / "unknown") → Bot 授权及宿主审批`。
- **处理规则**：
  - `"allowed"`：进入后续 Bot 授权与审批判定；
  - `"denied"`：**硬上限**——UI 置灰并标注「账号不支持」，快捷档「完整使用」与运行时调用均不可突破；
  - `"unknown"`：允许按 Bot 授权与宿主审批策略配置（不能借此绕过保护），执行时由远端服务校验，收到权限不足错误时准确提示用户「当前绑定账号权限不足」。

### 2.3 单一真相源：`CapabilityAvailability`

应用目录、应用详情、Bot 授权、Bot 技能页、模型路由、聊天审批与定时任务全部调用同一函数 `evaluateCapabilityAvailability(appId, connectorId, capabilityId, botId)`：

```ts
export interface CapabilityAvailability {
  installed: boolean;
  enabled: boolean;
  connected: boolean;
  accountPermission: AccountPermissionState;
  authorized: boolean;
  dependenciesReady: boolean;
  available: boolean; // installed && enabled && connected && accountPermission !== "denied" && authorized && dependenciesReady
  reason?: string;
}
```

**强制安全不变量**：
1. **未知依赖 Fail-Closed**：任何无法识别的依赖项一律返回 `dependenciesReady: false`（`available: false`）。
2. **同连接器部分能力可用**：通过能力级 `runtimeDependencies` 支持同连接器内不同能力独立可用（如桌面客户端未启动时签到可用而桌面窗口控制不可用）。

---

## 3. 完整自然语言描述分离、确定性调度与两步加载

### 3.1 完整描述与实际可执行范围分离

不要求动态裁剪连接器描述，也不要求开发者维护两套描述。主程序首轮向模型同时提供：
1. **完整的应用描述 + 连接器完整自然语言 `description`**（仅 1 种可用方式时不注入 `routingHint`）；
2. **当前 Bot 已授权且可用的能力清单**（严格来自 `CapabilityAvailability.available === true`）；
3. **显式执行限制**：仅允许调用当前已授权且可用的工具；若用户提出未授权需求，模型应准确引导用户完成授权，**不得把未授权功能误述为应用不支持**。

配合 `REL015` 上下文预算：**首轮绝不暴露未授权能力的工具 Schema**；已授权能力的详细工具参数与生效 Skill 仍在模型选定能力、主程序确定连接方式后按第二步按需加载。

### 3.2 执行前确定性选择与失败切换红线

1. **选择顺序**：① 用户显式指定方式（不可用则按 `reason` 说明，禁止偷换）→ ② 原会话（`REL025`）/ 原例行任务（`REL012`）绑定的 `(connectorId, instanceId, accountIdentity, sessionId)` → ③ 基于 `CapabilityAvailability.available === true` 过滤 → ④ 用户本地 `priority` 偏好 → ⑤ 多候选并列时注入 `routingHint` 由模型择优，宿主按“权限范围更小、成本更低”兜底（不写死 MCP 或 CLI 优先）。
2. **失败切换红线**：仅 `read` 允许在同账号、权限等价的可用候选间切换并注明来源；`write / outbound / transaction` 失败或超时**严禁自动换方式重试**；结果未知仅可同账号 `read` 核对；跨账号切换必须重新确认。

---

## 4. 多 Bot B+ 授权、连接实例、权限摘要差分与生命周期

### 4.1 底层存储结构（取代 [app-host.ts](../../../../server/connector-packages/app-host.ts) 单 `grant`）

```ts
export interface ConnectionInstance {
  /** 连接实例唯一标识：Web 独立模式下按 Bot 分别创建（即使同一业务账号也互不共用） */
  instanceId: string;
  connectorId: string;
  source: "public" | "enterprise";
  /** 实际业务账号身份（多个 Bot 在独立分区模式下可以相同） */
  accountIdentity: string;
  accountLabel: string;
  vaultCredentialId?: string;
  /** 保险库或实例声明的通用只读标记：true 时所有非 read 能力自动 accountPermission = "denied" */
  readOnly?: boolean;
  /** 可选标准账号权限声明（未提供视为 unknown） */
  accountPermissions?: Record<string, AccountPermissionState>;
  /** 浏览器数据分区标识：新建独立实例按 bot:<botId>:<connectorId>:<instanceShortId> 生成，确保同 Bot 同应用多账号也严格隔离；存量 V3 迁移实例保留原 grant.profile（legacyProfileMigrated: true）兼容既有登录态；仅显式选共享模式才复用 shared:<connectorId>:<accountHash> */
  browserProfileId?: string;
  /** 独立分区实例归属 Bot；共享实例为 undefined 且受限渠道禁入 */
  ownerBotId?: string;
  /** 是否沿用 V3 存量浏览器分区以兼容既有已登录 Cookie/会话 */
  legacyProfileMigrated?: boolean;
  allowSharedPersonalBots: boolean;
  /** 长期例行任务授权版本（P0-B 实证约束）：同账号凭据刷新与兼容升级保持不变，主动断开/卸载/换账号时轮转 */
  authorizationRevision: string;
  /** 断开重连、切换账号或浏览器实例时递增（用于一次性聊天审批失效判定） */
  connectionEpoch: number;
  createdAt: number;
}

export interface BotCapabilityGrant {
  grantInstance: string;
  botId: string;
  connectorId: string;
  /** 首次授权默认绑主账号后即严格锁定，切换应用默认账号绝不静默漂移 */
  instanceId: string;
  /** 明确能力快照（二态勾选）；缺失键默认 false */
  capabilities: Record<string, boolean>;
  /** 授权时刻已知能力 ID 列表，用于精准识别升级新增能力 */
  knownCapabilityIds: string[];
  /** 按能力粒度保存授权时刻的权限摘要，实现最小范围重审 */
  capabilityPolicyDigests: Record<string, string>;
  /** 连接器级公共策略摘要（source / origins / accountScope） */
  connectorPolicyDigest: string;
  suspended: boolean;
  grantedAt: number;
}
```

### 4.2 B+ 界面交互、全入口新增能力确认与按态失效恢复

1. **快捷档仅作当次快照写入（扩权/新增需集中确认，且不得静默清除待确认状态）**：`未授权 / 仅查询 / 完整使用 / 自定义` 永远将当前允许（且 `accountPermission !== "denied"`）的能力展开写入 `capabilities` 快照；升级新增能力、新增方式、新增账号实例或能力升权绝不自动获权。切到 `未授权` 或不扩权的 `仅查询` 直接生效，**且严禁无意将未授权的升级新增能力写入 `knownCapabilityIds` 而清除其待确认提示**；切换至 `完整使用` 若涉及尚未确认的新增能力或扩大非只读权限，须弹出一次集中确认弹窗列出本次将新增授权的能力清单，取消则回退原快捷档且不改任何权限。
2. **新增能力全入口统一二次确认（精确五元目标绑定）**：
   - 普通已有能力的勾选与任何能力的取消授权均立即生效；
   - **首次授予升级新增能力**，无论从「查看并授权新增能力」按钮、业务能力列表勾选框还是「按连接方式单独设置」勾选框进入，都必须弹出统一确认框——默认不直接改权限，每项精确绑定本次展示的五元目标 **`(botId, appId, connectorId, instanceId, capabilityId)`**，同时影响多个连接方式时明确列出全部涉及的连接方式与账号、审批要求，支持部分勾选、`[暂不授权]` 与 `[确认授权]`；提交时仅更新被勾选的精确目标，绝不误恢复其他连接方式或其他账号下已撤销的能力。
3. **主动切换账号与按态失效恢复（单连接实例作用域 + 提交时复核）**：
   - 原账号失效时按实际情况展示恢复动作：
     - 当前账号过期且应用默认账号也是该账号（无其他有效账号）→ **`重新登录`**（原位重新登录，保持 `accountIdentity` 与有效授权不变）；
     - 当前账号过期且存在其他有效默认账号 → **`改绑默认账号`**；
     - 存在多个其他有效账号 → **`选择其他账号`**（仅列出有效账号，可一并支持重新登录原账号）；
     - 所有账号均失效 → **`重新连接`**（禁止出现可确认改绑到失效账号的死循环）；
   - 主动更换绑定账号或改绑时，**仅作用于目标单个 `(appId, botId, connectorId)` 连接实例**（绝不影响同应用下其他连接方式及其待审批任务），弹窗展示原账号、新账号与准备保留的授权能力（含新账号只读自动移除提示），由用户一次确认完成；**确认提交瞬间须再次校验目标账号仍为 `valid` 且不同于原失效账号**，若确认期间目标账号又失效则立即终止改绑并保留原配置。同一账号（`accountIdentity` 不变）的正常凭据刷新继续无感延续原有效授权。
4. **业务能力合并与 3 个边界态**：同应用同 `capabilityId` 且同 `accountIdentity` 默认合并为一行二态复选框；部分方式开启呈**半选态 `⊟`**；不同账号不合并；新增方式默认未授权并在行旁提示；点击「连接方式与账号」可查看锁定账号与浏览器分区标识（`browserProfileId`），并进入「按连接方式单独设置能力」。
5. **受限渠道硬上限**：访客与外部 IM 受限 Bot 仅允许 `read`，永不准加入共享连接实例或共享浏览器分区。

### 4.3 完善的权限摘要与按能力粒度差分

每个连接器的公共摘要包含：`source`、`origins`（含 `business / sso / asset`）、`accountScope`。
每个能力独立计算 `capabilityPolicyDigest = sha256(canonicalJson({ id, operation, confirmation, tools, endpoints, actions, parameterScope, resourceScope }))`：

- **纳入摘要（变动触发重审）**：实际工具绑定（`tools`）、Web 写端点（`endpoints`）、允许业务动作（`actions`）、涉及权限的参数范围（`parameterScope`）、可访问资源范围（`resourceScope`）、`operation` 与 `confirmation` 降级。
- **不纳入摘要（兼容升级免重审）**：普通自然语言描述修改、图标/名称/布局修改、不改变权限的实现修复。
- **按能力差分**：升级仅某一项能力工具范围扩大（如 `mail.manage` 新增 `delete_mail`）时，**仅该项能力回退待重审**，同连接器下未变的其他能力（如 `mail.search`）继续保留有效授权，避免全连接器重连。

### 4.4 完整生命周期与卸载保护清单

| 操作 | 安装包 | Bot 授权 | 关联定时任务 |
| --- | --- | --- | --- |
| **停用（`disable`）** | 保留 | 休眠保留（`suspended: true`） | 暂停相关执行 |
| **主动断开（`disconnect`）** | 保留 | 清除对应连接器授权 | 保留并提示恢复 |
| **主动卸载（`uninstall`）** | 删除 | **清除对应连接器授权** | 保留并提示恢复 |
| **兼容升级** | 替换 | 按能力摘要差分保留未变授权 | 正常继续 |
| **原位修复安装** | 替换 | 校验签名与摘要通过后保留授权 | 正常继续 |
| **卸载后重新安装** | 重新安装 | **须重新确认授权（不得自动恢复）** | 确认后恢复 |

**卸载保护清单（严禁连带删除）**：用户安装的外部 CLI、用户安装的桌面客户端、用户业务文件、其他连接器共用的保险库凭据、原有任务与历史记录、用户自行复制的私有 Skill。

**单连接器独立更新**：单个连接器更新只升级自身及所属附属 Skill，不影响同应用下其他连接器的版本、长期授权及待审批操作；应用级全部更新仅由用户显式触发。

### 4.5 审批身份冻结（`ApprovalBinding`）、统一收编与解除阻塞

淘汰 [managed-apps.ts#L144](../../../../server/connector-packages/managed-apps.ts#L144) 私有逐次确认，统一接入 [server/auto-approve.ts](../../../../server/auto-approve.ts)（`autoVerdict`）与统一聊天审批卡；**核心红线：审批绝不可突破授权上限（未授权能力硬禁止，绝不因临时审批放行）**。

每次审批发起时冻结完整上下文：

```ts
export interface ApprovalBinding {
  approvalId: string;
  botId: string;
  source: "public" | "enterprise";
  appId: string;
  connectorId: string;
  instanceId: string;
  accountIdentity: string;
  grantInstance: string;
  connectionEpoch: number;
  packageSha256: string;
  capabilityId: string;
  /** 目标、金额、收件人、附件等关键操作参数的规范化哈希 */
  operationDigest: string;
}
```

**审批确认前全量核验与单向终态失效**：
- 只要发生断连、连接器升级（`packageSha256` 变化）、切换账号或切换独立/共享浏览器实例（`instanceId / accountIdentity / connectionEpoch` 变化）、权限撤销后再重授（`grantInstance` 变化）、或操作目标/金额/收件人/附件变化（`operationDigest` 变化），审批卡立刻单向流转为终态 **`invalidated`**。
- **绝不复活**：即使随后恢复连接或重新授予权限，原审批卡禁止恢复、重复提交或重新执行。
- **立即解除聊天阻塞**：一旦流转为 `invalidated`，宿主立即向等待中的驱动回合返回结构化取消回执，释放聊天输入并明确提示用户重新发起操作。

| 操作 / 审批策略 | Ask | Auto | Full |
| --- | --- | --- | --- |
| `read`（已授权） | 按现有规则 | 自动 | 自动 |
| `write` + `inherit` | 确认（可记白名单） | 按已有白名单 | 自动 |
| `write` + `required` | 确认 | 确认 | **自动** |
| `outbound` + `inherit / required` | 确认（不进工具白名单；草稿任务硬拒） | 确认（同左） | 按 Bot 外发策略 |
| 任一操作 + `always`（含宿主强制保护） | 确认 | 确认 | **确认** |
| 未授权能力 | **禁止（不弹审批）** | **禁止（不弹审批）** | **禁止（不弹审批）** |

---

## 5. 双层托管 Skill（五元来源键 + 聚焦拆分）

- **底层五元来源键**：所有托管 Skill 的启停状态、自定义副本来源、更新检测、断源预警、切回官方版与同名冲突处理，均按以下完整复合键持久化：
  ```text
  (botId, source, appId, connectorId | "_app", skillId)
  // 示例：public/github/github/code-review、enterprise/codehub/codehub/code-review、public/codex/_app/code-review
  ```
  界面继续展示清晰短名（仅当同一 Bot 下存在同名 Skill 时附带所属应用名区分，不暴露底层内部键）。
- **方式附属 Skill**：随所属连接器打包、同装同升同退；按可独立授权能力聚焦拆分（如 `skills/expense-form` 仅需 `expense.fill`、`skills/invoice-upload` 仅需 `expense.upload`）；仅当全部 `requiresCapabilities` 满足 `CapabilityAvailability.available === true` 且该 Bot 未关闭时注入。通道卡片内不设重复开关。
- **应用级独立 Skill 与纯 Skill 应用**：按能力声明依赖；纯 Skill 应用第一版限定无外部应用依赖或仅依赖宿主内置能力（禁止跨应用依赖）；打包校验对引用单一通道命令/工具的顶层 Skill 告警拦截。
- **自定义副本**：按五元键记录来源，任一依赖能力不再 `available` 时在该 Bot 技能页给出防幻觉预警，原应用升版不覆盖副本并支持一键切回。

---

## 6. 域名协议策略与公网 6 文件 / 内网 5 文件防降级目录

### 6.1 协议与域名边界（支持 HTTP/HTTPS + 企业根域 + 公网防 SSRF）

- 允许 `https://` 与 `http://`（`http://` 在安装与授权确认弹窗高亮提示「明文 HTTP 连接」）；严禁非 HTTP(S) 协议、URL 明文账密、未声明跨站自动重定向。
- **企业源**：在 [source.ts](../../../../server/connector-packages/source.ts) `builtInEnterprise` 预设允许的企业根域后缀边界（默认禁裸 IP）；若配置 `AI_BOT_ENTERPRISE_APP_ORIGINS` 则与根域后缀取交集收紧（显式放行内网裸 IP 仅能经该环境变量指定）。
- **公网源**：Ed25519 签名 + 弹窗钉死（`AI_BOT_PUBLIC_APP_ORIGINS` 为可选硬上限）+ **硬性防 SSRF 黑名单**（禁 `localhost`、`127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、`::1`、`fc00::/7`、`*.local`、`*.internal` 及企业预设根域后缀）。
- Web 声明 `origins.business`、`origins.sso`、`origins.asset` 纳入连接器公共策略摘要，跳出范围暂停自动操作，第三方 `iframe` 写请求一律阻断。

### 6.2 公网 6 文件 / 内网 5 文件分发、V2 兼容与自动续签

| 签名目录文件 | 公网 | 企业内网 | 说明 |
| --- | --- | --- | --- |
| `connectors.json` | 保留 | 保留 | V1 封闭 ID 旧客户端兼容（公网沿用 `seq - 1` 偏移规则） |
| `connectors-v2.json` | **保留** | 无需增加 | 现役公网客户端优先读取（含 TRAE/Qoder/WorkBuddy Code CLI，[download.ts#L37](../../../../server/connector-packages/download.ts#L37)） |
| `applications.json` | 支持 | 保留 | V3 应用目录 |
| `connectors-v3.json` | 支持 | 保留 | V3 连接器目录 |
| `applications-v4.json` | 新增 | 新增 | V4 应用与能力目录 |
| `connectors-v4.json` | 新增 | 新增 | V4 连接器与独立 Skill 目录 |

- **统一制品输入与历史序号兼容**：同一次发布由同一份制品清单与全局撤销集 `revoked` 生成上述文件；**保留 [connector-catalog.ts#L47-L61](../../../../scripts/release/connector-catalog.ts#L47-L61) 既有的公网 V1 (`seq - 1`) / V2 (`seq`) 序号兼容规则**，不强求所有历史文件序号完全相同；V4 专属条目只进 V4，不影响旧客户端。
- **统一自动续签工具与环境分离执行**：提供统一的连接器目录自动续签工具，支持公网与企业环境配置化部署，共用续签逻辑和统一策略（每日检查一次、签名有效期 30 天、满 20 天自动续签、到期前 7 天失败告警、连接器未变化时不重新打包；单次续签先在本地完成全部在用目录签发与交叉验签再发布，支持幂等重试），公网（GitHub + `public-v1`）与内网（OpenX + `enterprise-prod-v2`）各自独立保管私钥、执行签发、发布与回读验签；覆盖全部在用目录（公网最多 6 份、内网 5 份），对普通用户透明且不新增 UI。
- **本地企业测试白名单同步**：[download.ts#L47](../../../../server/connector-packages/download.ts#L47) 的 `file:` 正则同步放行 `applications-v4.json` 与 `connectors-v4.json`。
- **单调水位防降级状态机（双源独立保存，V2 严禁回退 V1）**：公网源（`public`）与企业源（`enterprise`，[openx.ts](../../../../server/connector-packages/openx.ts)）**各自独立持久化**单调水位 `highestSeenCatalogVersion`（`0 | 1 | 2 | 3 | 4`），公网升级至 V4 绝不影响仍在 V3 的企业源：

| 历史成功接受的最高目录版本 | 后续允许使用 | 说明 |
| --- | --- | --- |
| `0`（从未接受过目录） | 按兼容顺序尝试 | 公网 V4 → V3 → V2 → V1；企业 V4 → V3 → V1 |
| `1`（仅接受过 V1） | V1、V2、V3、V4 | 仅在从未见过 V2 及以上时允许 V1 |
| `2`（已接受过 V2） | **V2、V3、V4** | **严禁回退 V1**；V2 突返 404 时保留最后可信状态并暂停更新 |
| `3`（已接受过 V3） | **V3、V4** | 严禁回退 V2 / V1 |
| `4`（已接受过 V4） | **V4 及后续兼容版本** | 严禁回退 V3 / V2 / V1 |

  - 签名失败、序号回退、两份 V4 不一致、目录过期 → **拒绝且禁止回退**；
  - V4 已撤销的包 → **禁止通过 V3 / V2 / V1 恢复执行**。
- 实施前按项目规范先说明修改 [docs/standards/connectors.md#L8](../../../standards/connectors.md#L8)“只替换三个签名 JSON”条款的影响并获取明确授权。

---

## 7. 渐进开放式 Web（`Web-A / Web-B / Web-C`）与 `REL027` 协同

### 7.1 开放式 Web 三步渐进开放（复用现有浏览器，用户侧统一称「网页版」）

保留现有 [web.ts](../../../../server/connector-packages/web.ts) 固定表单模式共存；不重造浏览器、不建独立 Web 市场、不在用户侧增加模式选择按钮。结合 [P0-A 真实 Chrome 验证结论](evidence/p0a-browser-spike-20261225.md)，`P4` 网络层拦截必须满足三项硬约束：
1. **单会话唯一 `FetchCoordinator`**：统一收编 [auth.ts](../../../../server/browser/cdp/auth.ts) 与开放式 Web 策略到同一个 `Fetch.enable({ patterns: ["*"], handleAuthRequests: true })` 及单一 `Fetch.requestPaused` 分发器，杜绝 `AuthChallenges` 无条件 `continueRequest` 竞态放行；
2. **全子会话覆盖（OOPIF + Worker）**：在 [page.ts](../../../../server/browser/cdp/page.ts) `CdpPage.#child` 与 [targets.ts](../../../../server/browser/cdp/targets.ts) 中，必须在 `Runtime.runIfWaitingForDebugger` **之前**为每个跨站子 `iframe` 与 worker 会话同步启用 `FetchCoordinator`；
3. **复用既有分区键规范与多账号/存量兼容**：新建独立分区实例采用 `bot:<botId>:<connectorId>:<instanceShortId>`（支持**同一 Bot、同一应用下的多个账号实例完全隔离**），共享实例采用 `shared:<connectorId>:<accountHash>`，天然复用 [profile.ts](../../../../server/browser/chrome/profile.ts) 独立用户目录与 [pane/backend.ts](../../../../server/browser/pane/backend.ts) `persist:aibot-pane-<hash>` 隔离分区；存量 V3 Web 授权迁移时保留原 `grant.profile`（`legacyProfileMigrated: true`）以无损兼容旧浏览器已登录状态，后续新增账号再分配全新独立分区。
4. **P4 正式实现补齐四项深度验证**：请求语义分类、站点白名单（`business / sso / asset`）、正式 GraphQL AST/词法级解析（取代 Spike 正则）以及 Electron `PaneBackend` 实窗环境下的 CDP 拦截与 OOPIF 隔离验证。

| 开放阶段 | 支持范围 | 核心安全边界 |
| --- | --- | --- |
| **`Web-A`** | 应用注册、浏览器登录态隔离、Skill 挂载、站点访问与只读查询 | 只读查询经可靠只读网络层验证后可提前开放；物理阻断非白名单写请求；未授权提交的 Bot 绝不可经普通审批临时获得提交权 |
| **`Web-B`** | 多页面导航、复杂表单填写、动态页面操作 | 写端点与表单状态受控；无法可靠判断操作影响时暂停自动执行并允许用户接管（集成 `REL019`） |
| **`Web-C`** | 文件上传、写操作识别、业务提交审批与结果核验 | 宿主接管文件选择框、网络层双层安全网 + 高频写端点映射友好确认卡、`ApprovalBinding` 全量冻结防漂移与防复活、同源写串行锁 |

### 7.2 仓库组织与 `REL027` 更新统计对齐

- 源码按应用组织、按连接方式与独立 Skill 发布（公网 `connector-sources/apps/` → `ai_bot_connectors`；企业独立 `ai_bot_enterprise_connectors/apps/`），附属 Skill 随所属连接器打包。
- [src/lib/connector-updates.ts](../../../../src/lib/connector-updates.ts#L229-L251) 统一口径：侧边栏按**应用**计数，应用详情按**组件**（连接器 + 应用级独立 Skill）计数，附属 Skill 不额外计数；`reauthorize` 与 `addedCapabilities` 由宿主基于权限摘要差分返回。

### 7.3 第一性通用化验收标尺（零主程序代码新增测试应用）

正式开发自 `P1` 至 `P5` 必须维护一个**主程序此前完全不认识的端到端测试应用夹具**（例如包含 MCP + 网页版 + 附属 Skill 的全新业务应用，仅通过目录发布 `app.json` + `connector.json` + `SKILL.md`）。验收硬标准：
- **零主程序专属代码**：主程序不得为该测试应用新增任何应用枚举、专属授权 UI 组件、专属提示词分支或专属下载逻辑；
- **全链路自动跑通**：发布并加载该测试应用后，自动具备应用展示、能力描述、多账号/分区管理、多 Bot B+ 授权、模型发现与调度、统一审批及组件版本更新能力。
