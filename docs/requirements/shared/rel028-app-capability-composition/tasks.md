# REL028 · 应用通用能力组合与动态化架构实施清单

[v0.4.0-rc.7](../rel002-release-and-issue-workflow/release-v0.4.0-rc.7-20261230.md#rc-发行结果) 已发布 Windows 预发布版。主程序包含应用详情、按来源查看历史和连接器字段映射支持。16 个本机连接器包的签发与分发独立进行。

## 第 6 步 · 现有应用逐项迁移

- [x] [逐应用核对与取舍](design/application-migration.md)，含 18 个本机 AI 来源和其余 15 个来源。
- [x] 本机 AI 按来源加载、弹窗、旧版包与签名升级，逐应用交叉测试。
- [x] 消息、邮件、会议、受管 MCP 与三个内网应用迁移和交叉测试。
- [x] 统一核对[固定宿主适配范围和隔离证据](evidence/application-migration-dev.md)。正式交接以独立回执为准。
- [ ] 候选完整 Windows 回归、真实厂商账号、发行签名、安装与公开升级由发布阶段另验。

[v0.4.0-rc.6](../rel002-release-and-issue-workflow/release-v0.4.0-rc.6-20261229.md#rc-发行结果) 发布时，六类连接方式的公共框架只用于 Codex 桌面与 CLI。该版未改动连接器包，真实账号登录另验。

## 连接方式模板实施顺序

[设计方案](design/connection-templates.md) · [需求入口](proposal.md#应用详情与连接方式模板)。[连接方式统一高保真](prototype/connection-templates/index.html) · [独立评审](evidence/connection-templates-review.md)。前四步为设计与规范，步骤 5 和 6 已本地实现，与既有 P0–P5 分开记录。

- [x] 记录三层职责、六类字段、统一布局、复用范围和主程序与连接器分工。
- [x] Codex 独立与合并高保真采用[模型选择方案 A](design/connection-templates.md#模型选择)。本地 Chrome 已检查常态浅底、悬浮加深、鼠标与键盘选择、深浅色和 320 像素下模型区无横向溢出。仅限原型。
- [x] 1. 补齐 Codex 桌面客户端与命令行工具高保真。已在离线样板核对未安装、部分连接、全部连接、授权过期、取消和恢复。
- [x] 2. 从样板提炼通用应用框架及桌面客户端、命令行工具两套设计模板。用 WorkBuddy 和 Claude Code对照，确认差异只来自实际能力和所需配置。
- [x] 3. 补齐网页版、MCP 服务、开发接口（API）、本地服务（Local）四套高保真。六套放入同一预览，逐类验收添加、登录或认证、检测、权限边界和异常恢复。
- [x] 4. 六类设计评审后，列明与旧版并列展开布局的差异和影响，按本轮授权更新公共设计、交互及组件复用规范。
- [x] 归档本轮独立预览，六类连接方式共用上述入口。已复验 API 和 MCP 令牌配置合并、地址变更与取消保留，详见[验证记录](evidence/connection-templates-review.md#统一入口复验)。
- [x] 5. 开发公共框架并用 Codex 验证。[本地实现与隔离验证](evidence/connection-templates-dev.md)，实机登录及发行安装另验。覆盖新旧主程序与新旧连接器四种组合，核实兼容版本选择、保留旧连接和新增能力确认。用隔离数据核对工具、运行卡片和智能 UI。
- [x] 6. 按应用逐个迁移并完成隔离验证，见本页开头的逐项记录。
- [ ] 结合真实账号、安装和升级验收逐个核对实有能力、接口、工具、Skill、账号范围、可恢复故障与用户影响。验证迁移和回退后再退出对应旧路径。

### 复用与迁移验收

- [x] 合并原型在 880 和 320 像素下复核超长模型名。收起时单行省略，箭头固定在选择区右端，读取按钮可见。展开后长选项可换行显示全名。
- [x] 补画并评审[原账号重新登录、模型变更、取消与恢复](design/connection-templates.md#交互边界与处理选择)。
- [x] 在桌面和 CLI 的 Codex 详情中拆分四项能力。已检查超时重试、授权变更、已绑定会话核验及不完整的运行状态。[隔离验证与待验项](evidence/codex-detail-dev.md)
- [x] 调整桌面客户端的四行文案、授权和任务统计。核对续聊与改名权限差异、后台任务与桌面会话去重、账号及窗口对话隔离。[桌面端四行卡片](evidence/codex-detail-dev.md#桌面端四行卡片)
- [x] 点击「会话历史」打开只读弹窗，每次打开只取一页主会话。已验证无绑定或管理操作、按 Bot 权限切换、取消读取、焦点返回及窄窗滚动。[弹窗验证](evidence/codex-detail-dev.md#只读历史弹窗)
- [x] 固定 Codex 详情顶部和连接方式页签，仅滚动下方正文。切换方式回到正文顶部，矮窗口中管理菜单保持可用。[滚动验证](evidence/codex-detail-dev.md#固定详情顶部)
- [x] 删除连接能力卡片底部的 Bot 选择行，沿用侧栏当前 Bot。覆盖切换权限与多个 Bot 未选中的情况。[权限验证](evidence/codex-detail-dev.md#沿用侧栏当前-bot)
- [ ] 按[运行概览与历史会话](design/connection-templates.md#运行概览与历史会话)核对卡片和智能 UI。隔离环境下用 2–3 个真实 Codex 会话与桌面逐项对照运行、等待审批、完成和中断，覆盖自定义供应商、无插件、超时及部分可见。记录无法验证的来源，不能以历史读取成功替代实时验收。
- [x] 为网页版、MCP 服务、开发接口（API）、本地服务（Local）分别列出两个对照应用及其连接方式。逐个标明使用模拟数据或真实服务，缺少真实样本的部分保留待验。
- [x] 六类离线模板均按[连接设置单行布局](design/connection-templates.md#连接设置单行布局)验收。覆盖常规窗口、556 与 555 像素宽度切换及 320 像素窄窗。用长路径、长账号和版本信息检查三列始终同一行、等高居中、按钮不挤压、值可省略且悬浮和聚焦可查看。新原型 12 组样例在四种宽度下均保持单行，详见[评审记录](evidence/connection-templates-review.md)。
- 同类至少两个应用共用一套组件，其中一个支持多种连接方式。接入第二个应用时，在既有接口支持范围内无需新增应用专属宿主页或判断分支。逐类记录例外和原因。
- 检测、换账号和取消只作用于目标连接实例。单独更新连接器时检查该包及附属技能对其各实例的影响，新增能力和扩权部分须重新确认。保留完整能力描述与授权引导，未授权工具不向 Bot 暴露参数定义且不可调用。区分不支持、未授权、暂不可用和未核实，不能用历史活动推断运行状态。
- 固定主程序版本与 SHA-256，模拟厂商字段变化，先复现旧包失败，再只升级对应签名包并验证恢复。核对主程序哈希、其他应用和连接方式、历史账号、会话、权限、任务及绑定均未意外变化。
- 原型评审、正式代码、隔离测试、真实厂商与安装升级、交接、生产部署和发布分别记录。

## 已有版本与阶段记录

[v0.4.0-rc.2](../rel002-release-and-issue-workflow/release-v0.4.0-rc.2-20261228.md#rc-发行结果) 包含兼容版本选择与网页版应用增强 BETA 设置。公网签发和内网部署另验。

## RC2 候选

- [x] 公网单一版本目录、旧客户端兼容清单、续签和撤销，[本地验收记录](evidence/rc2-distribution.md)。
- [x] BETA 网页增强按浏览器、管理员策略和用户偏好联动，保留原有授权与固定表单。
- [ ] 验证真实安装包从 0.3.0-rc.6 和 0.4.0-rc.1 覆盖升级，完成生产目录签发、公开回读与线上续签任务切换。

[v0.4.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) 已发布 Windows 预发布版，通过[完整回归](https://github.com/zhshenry/ai-bot/actions/runs/52040900992)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52047826701)和两条升级验收。企业部署、连接器分发与厂商账号联调单独验收。

2026-12-27 · **P1 已交接，P2 已通过终审，P3–P5 完成本地实现与隔离验收。P2–P5 各阶段已完成正式交接，详见分项回执。** · 入口：[proposal.md](proposal.md) · 技术规格：[spec.md](spec.md) · P1 验收与交接：[evidence/p1-implementation-verification-20261225.md](evidence/p1-implementation-verification-20261225.md) · P2 验收记录：[evidence/p2-implementation-verification-20261226.md](evidence/p2-implementation-verification-20261226.md) · 高保真原型：[prototype/app-capability-composition/index.html](prototype/app-capability-composition/index.html)

> 开工前须运行 `pnpm release:status --development` 确认 `dev` 可写；改动共享默认值、目录契约或夹具时同步更新 [scripts/release/preflight.mjs](../../../../scripts/release/preflight.mjs)；每个阶段独立完成隔离验证与 `pnpm release:handoff`（填妥 `releaseNotes.items` 与 `connectorImpact`）。修改 [docs/standards/connectors.md#L8](../../../standards/connectors.md#L8) 规范前须先说明影响并获得用户明确授权。**原型交互验证与正式运行时隔离验证分开记录，互不替代。**

---

## 解耦阶段总览

```text
P0-A 浏览器请求拦截验证 ────────────────────────────┐
                                                   ↓
P0-B 存量迁移验证 → P1 (能力/目录/授权迁移) → P2 (调度/Skill) → P3 (MCP/域名) → P4 (Web-A/B/C)
                     │                        │
                     └────────────────────────┴──────→ P5 (B+ 主体 UI 与 REL027 对齐)
```

| 阶段 | 范围 | 前置依赖 | 交付状态 |
| --- | --- | --- | --- |
| **P0-C** | 方案定稿与高保真原型状态联动修复（含 4 轮评审收口） | 无 | **已完成（仅文档与离线原型）** |
| **P0-B** | 存量授权与定时任务迁移技术验证 | 无 | **已完成（隔离 Spike 通过，见 [P0-B 证据](evidence/p0b-migration-spike-20261225.md)）** |
| **P0-A** | 开放式 Web 浏览器请求拦截与独立分区隔离技术验证 | 无 | **已完成（真实 Chrome Spike 通过并锁定 2 项 P4 约束，见 [P0-A 证据](evidence/p0a-browser-spike-20261225.md)）** |
| **P1** | 能力声明与老应用兼容 + 三轴状态/可选账号上限 + 公网 6 / 内网 5 目录与续签 + B+ 快照授权与迁移 + 零代码未知应用夹具 | P0-B | **已通过终审并完成 `pnpm release:handoff` 交接（见 [P1 验收与交接](evidence/p1-implementation-verification-20261225.md)）** |
| **P2** | 完整描述与权限分离 + 确定性调度 + 两步按需加载 + 五元键双层托管 Skill | P1 | **已通过终审（交接按最终快照分项记录，见 [P2 验收记录](evidence/p2-implementation-verification-20261226.md)）** |
| **P3** | 动态 MCP 统一审批（收编 `managed-apps.ts` + `ApprovalBinding` 冻结）+ 保险库只读标签 + HTTP/HTTPS 域名防线 | P1 | 本地实现，见 [审批验证](evidence/p3-approval-and-origins.md) |
| **P4** | 开放式 Web（RC2 自研 Chrome 下默认开启，按 `Web-A → Web-B → Web-C` 渐进开放 + 固定表单共存） | P0-A + P2 + P3 | [本地双浏览器验证](evidence/p4-web.md) |
| **P5** | B+ 应用详情与多 Bot 授权（含新增能力确认弹窗）、Bot 技能页、`REL027` 组件更新对齐 | P1 + P2 | [本地界面与接口验证](evidence/p5-apps.md) |

---

## P0 · 方案闭环与解耦技术验证

- [x] **P0-C 方案定稿与原型修复**：完成两轮评审全量对齐（[proposal.md](proposal.md)、[spec.md](spec.md)、[tasks.md](tasks.md)），修复高保真原型 [index.html](prototype/app-capability-composition/index.html) 全部状态与交互问题并通过本地脚本验证（注：此项为原型交互验证，不代替正式运行时隔离验收）。
- [x] **P0-B 技术验证（存量授权与定时任务迁移，仅前置 P1）**：已用真实 `AppHost`（`enterprise-apps.json`）与真实 `WorkBuddyConnection` / `RoutineAppActions` / `checkinProblem` 完成隔离验证，证实 V3→V4 无损迁移、按能力差分升级、停用/启用不断联、账号锁定不漂移，并锁定 `ConnectionInstance.authorizationRevision` 约束（见 [evidence/p0b-migration-spike-20261225.md](evidence/p0b-migration-spike-20261225.md)）。
- [x] **P0-A 技术验证（开放式 Web 网络请求拦截与浏览器独立分区隔离，仅前置 P4，不阻塞主体开发）**：已在真实 Google Chrome + 本地环回双站点夹具上完成 8 项实测，验证只读写阻断（0 命中）、GraphQL 区分、文件框接管、`REL019` 接管中止及同账号多 Bot 独立分区零串用，并实证捕获 `AuthChallenges` 竞态与跨站 OOPIF 子会话 2 项关键约束（见 [evidence/p0a-browser-spike-20261225.md](evidence/p0a-browser-spike-20261225.md)）。
- [x] **规范授权申请**：2026-12-25 已获用户明确授权并更新 [docs/standards/connectors.md#L8](../../../standards/connectors.md#L8) 第 4 条（允许企业 5 份、公网最多 6 份签名目录，保留旧客户端兼容及现有安全约束）。

---

## P1 · 能力模型、多目录兼容与续签、B+ 授权与生命周期

- [x] **能力声明 Schema 与校验**：已落地 [shared/app-capabilities.ts](../../../../shared/app-capabilities.ts)（`CapabilityDeclaration` 含 `tools / endpoints / actions / parameterScope / resourceScope`、`ConfirmationPolicy`、`runtimeDependencies`、连接器必填完整 `description` 与可选 `routingHint`，以及打包/加载期未归属工具拒曝与同应用同能力 `operation` 一致性校验）。
- [x] **存量老应用渐进兼容**：已落地 [server/connector-packages/legacy-capabilities.ts](../../../../server/connector-packages/legacy-capabilities.ts)（宿主内建能力映射表骨架，含 WorkBuddy 签到/会话解耦，及缺省推导回退与严格旧版实际能力范围派生 `deriveLegacyDynamicCapabilities`）。
- [x] **三轴状态、可选账号权限上限与能力级可用性**：已落地 `installState × enabled × connectionState`、`resolveAccountPermission()`（严格遵循「保险库只读限制 → 账号明确拒绝 → 账号明确允许或未知 → Bot 授权与审批」）、`evaluateCapabilityAvailability()` 与未知依赖 Fail-Closed。
- [x] **公网 6 文件 / 内网 5 文件兼容、统一自动续签工具与单调防降级**：
  - 已落地 [scripts/release/connector-apps.ts](../../../../scripts/release/connector-apps.ts) `stageAppsV4()`，统一制品输入生成公网最多 6 份（保留 `connectors-v2.json` 与 V1 `seq - 1` / V2 `seq` 兼容规则）与内网 5 份签名目录，全局共享 `revoked`；
  - 已落地统一配置化自动续签工具 [scripts/release/connector-catalog-renew.ts](../../../../scripts/release/connector-catalog-renew.ts)（30 天 TTL / 满 20 天续签 / 7 天告警 / 不重打包 / 本地全量交叉验签 / 幂等重试，公网与内网独立私钥与配置）；
  - 已放行 [server/connector-packages/download.ts](../../../../server/connector-packages/download.ts) 企业本地 `file:` 的 V4 白名单与公网 V2 禁退 V1；
  - 已落地 [server/connector-packages/catalog-watermark.ts](../../../../server/connector-packages/catalog-watermark.ts)、[server/connector-packages/openx.ts](../../../../server/connector-packages/openx.ts) 与 [server/connector-packages/host.ts](../../../../server/connector-packages/host.ts) 按源独立持久化单调水位（含同序号 V3→V4 平滑升级与不完整 V4 拒降级）。
- [x] **解禁 `legacy` + `dynamic` 混装 & 单连接器独立更新**：已放开 [server/connector-packages/app-catalog.ts](../../../../server/connector-packages/app-catalog.ts) V4 混装限制并保证单连接器独立更新不连带升级或影响同应用其他连接器。
- [x] **多 Bot B+ 快照授权、按能力差分摘要与六态生命周期**：
  - 已将 [server/connector-packages/app-host.ts](../../../../server/connector-packages/app-host.ts) 与 [server/connector-packages/app-host-state.ts](../../../../server/connector-packages/app-host-state.ts) 升级为 `ConnectionInstance + BotCapabilityGrant`（明确能力快照、单能力 `capabilityPolicyDigests`、`authorizationRevision` 与 `connectionEpoch`）；
  - 已实现按单能力粒度权限差分、六态生命周期（停用/断开/卸载/升级/原位修复/重装）与卸载保护；
  - 已实现严格依据旧版实际安装包能力范围的真实落盘 V3→V4 迁移、`.v3-backup` 异常中断自愈恢复、幂等重复迁移与重启复读；
  - 已实现 `bot:<botId>:<connectorId>:<instanceShortId>` 同 Bot 同应用多账号浏览器独立分区，并保留存量 V3 Web `grant.profile` 兼容旧登录态（`legacyProfileMigrated: true`）；
  - 已实现首次默认绑账号后锁定 `instanceId`、过期目标改绑中止及受限渠道只读硬上限。
- [x] **P1 零主程序代码未知测试应用夹具 + 正式自动化回归测试与正式交接**：已建立贯穿 `P1`–`P5` 的 `acme-travel` 夹具（[unknown-app-fixture.ts](../../../../server/connector-packages/testing/unknown-app-fixture.ts)），将 `P0-B`、`P0-A` 及 2026-12-26 P1 五轮专项复审与独立验收（A/B/C/C2/D 及待确认 `botGrants` 查询）全部问题转为 10 份正式 Vitest 回归套件并接入 [preflight.mjs](../../../../scripts/release/preflight.mjs)，已通过独立终审并完成 P1 `pnpm release:handoff`（回执 `.aibot-scratch/verify-evidence/handoffs/rel028-p1-20261226-d/receipt.json`，见 [P1 验收与交接](evidence/p1-implementation-verification-20261225.md)）。

---

## P2 · 完整描述与权限分离、确定性调度与五元键双层 Skill

- [x] **完整自然语言描述 + 已授权能力清单 + 两步按需加载**：已落地 [server/connector-packages/app-router.ts](../../../../server/connector-packages/app-router.ts)（`buildManagedAppsOverview` / `renderManagedAppsPromptOverview` / `loadCapabilityExecutionBundle`）、[managed-apps.ts](../../../../server/connector-packages/managed-apps.ts)、[agents-catalog.ts](../../../../server/drivers/agents-catalog.ts)、[system-prompt.ts](../../../../server/system-prompt.ts) 与 [index.ts](../../../../server/index.ts)：首轮保留完整应用与连接器自然语言描述 + 区分已授权与未授权能力清单及精确原因（零工具 Schema、零 `SKILL.md` 正文，单可用方式省略 `routingHint`，无安装应用 0 字节且遵守 `REL015` 字节上限），第二步按需仅加载选定连接器该能力已授权工具与生效可注入 Skill。
- [x] **确定性调度引擎与失败切换红线**：已落地 `AppPriorityStore`（本地持久化、出厂为空、应用升级不覆盖）、五步选择顺序 `selectConnectorForCapability()`（显式指定拒偷换 → 原会话/任务锁定拒漂移 → `CapabilityAvailability` 过滤 → 本地 `priority` → `routingHint` 与更小权限/更低成本兜底，MCP 与 CLI 同成本级不硬编码优先）与失败切换红线 `planFailureFallback()`（仅同账号等价 `read` 允许切换并附来源说明，异账号要求确认，`write / outbound / transaction` 严禁自动重试或切换且超时/未知仅返回同账号只读核对候选）。
- [x] **五元来源键双层托管 Skill 与打包校验**：已落地 [shared/app-skills.ts](../../../../shared/app-skills.ts)、[server/connector-packages/managed-skills.ts](../../../../server/connector-packages/managed-skills.ts)、[app-catalog.ts](../../../../server/connector-packages/app-catalog.ts) 与 [connector-apps.ts](../../../../scripts/release/connector-apps.ts)：严格按 `(botId, source, appId, connectorId | "_app", skillId)` 隔离启停、自定义副本、升版不覆盖与上游更新检测、一键切回、断连/缺能力防幻觉停注预警与卸载保护；用户侧仅在同名冲突时附带应用名消歧且不暴露五元键；方式附属 Skill 校验全部 `requiresCapabilities` 可用；纯 Skill v1 禁止跨应用依赖，打包校验拦截顶层 `_app` 误引用单一通道专属工具/命令。
- [x] **P2 隔离单测与交接**：已完成 [p2-routing-two-step.test.ts](../../../../server/connector-packages/p2-routing-two-step.test.ts)、[p2-managed-skills.test.ts](../../../../server/connector-packages/p2-managed-skills.test.ts) 及全部专项复审回归 [p2-review-regressions.test.ts](../../../../server/connector-packages/p2-review-regressions.test.ts)、[p2-review-round2.test.ts](../../../../server/connector-packages/p2-review-round2.test.ts)、[p2-review-round3.test.ts](../../../../server/connector-packages/p2-review-round3.test.ts)、[p2-review-round4.test.ts](../../../../server/connector-packages/p2-review-round4.test.ts)（全部 6 份未改动独立复验脚本合计 54/54 通过、贯穿 `acme-travel` 零主程序代码夹具，保留全部 P1 回归且已接入 [preflight.mjs](../../../../scripts/release/preflight.mjs)，详见 [P2 验收记录](evidence/p2-implementation-verification-20261226.md)）。**独立终审通过。与后续阶段按同一份源码分别办理交接。**

---

## P3 · 动态 MCP 统一审批、`ApprovalBinding` 冻结与协议域名防线

- [x] **协议与域名边界（方案 2 + 允许 HTTP）**：支持 `https://` 与 `http://`（`http://` 弹窗高亮提示明文协议；禁非 HTTP(S)、禁 URL 账密、禁未声明跨站重定向）；企业源在 [source.ts](../../../../server/connector-packages/source.ts) 预设根域后缀边界 + `AI_BOT_ENTERPRISE_APP_ORIGINS` 取交集收紧；公网源硬性防 SSRF 黑名单 + 可选 `AI_BOT_PUBLIC_APP_ORIGINS` 上限。
- [x] **收编 `managed-apps.ts` 统一审批与 `ApprovalBinding` 冻结**：
  - 淘汰 [server/connector-packages/managed-apps.ts#L144](../../../../server/connector-packages/managed-apps.ts#L144) 私有逐次确认，接入 [server/auto-approve.ts](../../../../server/auto-approve.ts)（`autoVerdict`）与统一聊天审批卡；
  - 落实 `ConfirmationPolicy`（`inherit | required | always`，宿主可上调、连接器不可降级）及「审批不可突破授权上限」硬规则；
  - 实现 12 字段 `ApprovalBinding` 冻结与确认前全量复核——连接器升级、切换账号或浏览器实例、参数摘要变化、撤销后重授均触发单向终态 `invalidated`（永不复活）并**立即解除聊天阻塞**；
  - 接入保险库凭据绑定 `ConnectionInstance`（含通用 `readOnly?: boolean` 标签）与远端权限不足准确提示。
- [x] **P3 隔离单测与交接**：覆盖审批 12 字段冻结与全部失效路径、解除聊天阻塞、企业域后缀/公网 SSRF/HTTP 提示、动态 MCP 统一审批。正式交接见最终分项回执。

---

## P4 · 渐进开放式 Web（仅依赖 P0-A + P2 + P3）

- [x] 保留现有 [server/connector-packages/web.ts](../../../../server/connector-packages/web.ts) 固定表单模式零回归共存；复用现有内置浏览器，不在用户侧暴露任何模式选择按钮（统一称「网页版」）。
- [x] **`Web-A`（只读查询与基础挂载）**：完成应用注册、浏览器登录态隔离、Skill 挂载、三类域（`business / sso / asset`）校验与物理阻断非白名单写请求的只读查询能力；硬保仅授权查询的 Bot 绝不可经普通审批临时获得提交权。
- [x] **`Web-B`（多页与复杂表单）**：支持多页面导航、复杂表单填写与动态页面操作；无法可靠确定操作影响时暂停自动执行并交由用户接管（集成 `REL019`）。
- [x] **`Web-C`（文件上传与业务提交）**：宿主接管文件选择框、网络层双层安全网 + 高频写端点映射友好确认卡、`ApprovalBinding` 全量冻结与防页面/表单漂移、第三方 `iframe` 写阻断、同源写串行锁与结果核验；补齐请求语义分类、站点白名单、正式 GraphQL 解析及 Electron `PaneBackend` 实窗拦截验证。
- [x] **P4 隔离端到端验收与交接**：用本地环回模拟站点覆盖 `Web-A/B/C` 全部场景并交接。

---

## P5 · B+ 主体 UI 与 `REL027` 组件更新契约对齐

- [x] **通用动态授权界面与 B+ 交互**：主程序根据连接器 `capabilities` 自动生成授权界面（零应用专属 UI 代码）；实现三轴状态展示、单连接器独立更新与显式应用级全部更新、B+ 快捷档快照（涉及新增或扩大权限时弹集中确认弹窗；切至「仅查询」/「未授权」不得无意清除待确认提示）、**全入口统一的新增能力二次确认弹窗**（按钮、业务能力勾选框、按连接方式勾选框均走精确五元目标确认，默认不直接授权，已有能力勾选与取消立即生效）、**按态失效恢复动作**（`重新登录 / 改绑默认账号 / 选择其他账号 / 重新连接` + 提交前目标有效性复核 + 单连接实例作用域）、浏览器独立分区标识展示、保险库只读最高优先级置灰「账号不支持」、业务能力半选态 `⊟` 与异账号拆行、`http://` 确认提示；通道卡片内不设附属 Skill 重复开关。
- [x] **Bot 技能页集成**：对齐 `SkillsSection.tsx`，按五元来源键支持多 Bot 切换与严格隔离、断源/缺能力防幻觉预警、升版不覆盖与一键切回。
- [x] **`REL027` 更新统计契约对齐**：升级 [src/lib/connector-updates.ts](../../../../src/lib/connector-updates.ts#L229-L251) 为「侧边栏按应用计数、详情按组件（连接器 + 应用级独立 Skill）计数、附属 Skill 不额外计数」，`reauthorize` 与 `addedCapabilities` 由宿主基于权限摘要差分返回。
- [x] **中英文文案与隔离界面验收**：更新 `src/locales/{zh,en}.json` 与 `source-hashes.json` 通过 `i18n:check`，按 [docs/verification/README.md](../../../verification/README.md) 在隔离夹具下覆盖浅色/深色/宽窄窗实窗验收并归档证据至 `evidence/`。

---

## 强制验收门禁与第二轮专项验收清单

以下勾选表示本地实现与隔离回归。P1、P2 证据见上方表格，后续见 [审批及来源](evidence/p3-approval-and-origins.md)、[浏览器](evidence/p4-web.md)和[界面](evidence/p5-apps.md)。正式交接按各自回执确认，完整 Windows、安装升级、内网联调和发布单独验收。

### 第一性核心架构门禁（贯穿 P1–P5）
- [x] **零主程序代码新增测试应用验收**：构造一个主程序此前完全不认识的标准测试应用（仅发布 `app.json` + `connector.json` + `SKILL.md`），在不向主程序新增任何应用枚举、专属授权 UI 组件、专属提示词分支或专属下载逻辑的前提下，端到端自动跑通应用展示、能力描述、账号/分区管理、多 Bot B+ 授权、模型调度、统一审批与版本更新全闭环。

### 核心安全与迁移门禁
- [x] **老用户无感升级**：V3 升 V4、兼容修复升级与原位修复安装后，存量有效长期授权与 WorkBuddy 签到类定时任务无需重连即可继续运行。
- [x] **最小权限扩张**：快捷档仅作当次快照；升级新增连接方式、新增账号实例或新增能力均默认未授权；仅授权查询的 Bot 不得通过普通审批临时获得提交能力。
- [x] **单账号首次默认后锁定**：已授权 Bot 锁定原账号实例，切换应用默认账号绝不静默改绑。
- [x] **停用、断开、卸载与重装分离**：停用休眠保留授权，主动断开与主动卸载清除授权，卸载后重装绝不自动恢复原有授权，卸载绝不连带删外部 CLI/桌面端/业务文件/共用凭据/任务历史/私有 Skill。
- [x] **未知依赖 Fail-Closed**：无法识别的能力依赖一律判不可用。
- [x] **V4 防降级与撤销不可逆**：已见过 V4 禁静默回退 V3；V4 已撤销不可借 V3 恢复。
- [x] **写操作幂等安全**：`write / outbound / transaction` 失败/超时严禁自动换方式重试；结果未知绝不二次提交。
- [x] **Web 只读物理兜底（P4）**：仅授权 `read` 的开放式 Web 会话在网络层无法发出非白名单写请求。

### 第二轮评审 16 项专项验收清单
- [x] 公网 V1（`connectors.json`）、V2（`connectors-v2.json`）、V3、V4 兼容性验证（含升级、续签、撤销、过期与新旧客户端交叉测试）。
- [x] 企业目录 V1、V3、V4 兼容性验证（含升级、续签、撤销、过期）。
- [x] 所有仍在使用的签名目录（公网 6 份 / 内网 5 份）均覆盖自动续签及撤销。
- [x] 连接器升级后原待决审批永久失效并立即解除聊天阻塞。
- [x] 切换账号或切换独立/共享浏览器实例后原待决审批永久失效并立即解除聊天阻塞。
- [x] 审批目标、金额、收件人、附件等操作参数变化后禁止使用旧审批执行。
- [x] 已知只读账号（含保险库 `readOnly` 标记与可选权限声明 `"denied"`）无法获得写入权限（快捷档「完整使用」亦不可突破）；未知权限不阻塞配置且远端拒绝时准确提示权限不足。
- [x] 新增能力必须先弹出查看确认框再授权（默认全不勾选，支持部分选择与暂不授权）。
- [x] 同能力 ID 下新增工具、写端点或扩大参数/资源范围必须触发该能力重新评估权限，未变能力不受牵连。
- [x] 卸载后重新安装不得自动恢复原有授权。
- [x] 原位修复安装经校验通过后保留有效长期授权。
- [x] 同名 Skill 在不同应用及连接方式之间按五元来源键严格隔离、互不影响。
- [x] 单个连接器更新不得连带升级或影响同应用下其他连接器。
- [x] 完整自然语言描述与当前 Bot 实际已授权工具范围正确区分（未授权能力给出授权引导而不谎称应用不支持）。
- [x] `P0-A` Web 技术验证失败或延期不阻塞 `P1 / P2 / P3 / P5` 主体开发。
- [x] 新增能力确认弹窗按 `(botId, appId, connectorId, instanceId, capabilityId)` 精确授权，绝不误恢复其他连接方式或其他账号已撤销的能力。
- [x] 主动切换账号或失效改绑均弹出一次确认（展示原账号、新账号与拟保留能力），仅作用于目标单个连接实例，绝不影响同应用其他连接器及其待审批任务；同账号正常刷新凭据保留原有效授权。
- [x] 保险库只读标签严格高于连接器上报权限（即使连接器返回 `allowed` 仍强制判为 `denied` 禁止写入）。
- [x] 切换「完整使用」快捷档若涉及新增能力或权限扩大须弹出集中确认弹窗，取消不改任何权限；不涉及扩权则一步直接切换。
- [x] 新增能力全入口统一确认：从「查看并授权新增能力」按钮、业务能力列表勾选框或按连接方式勾选框首次授予升级新增能力时均弹出精确五元绑定确认框（列出全部受影响连接方式），取消不变，已有能力勾选与取消立即生效；切换「仅查询」等快捷档不得无意清除新增能力的待确认提示。
- [x] 失效账号按态恢复与提交前复核：默认账号本身失效时提供「重新登录」而非改绑自身；有其他有效默认账号提供「改绑默认账号」；有多个有效账号提供「选择其他账号」；全部失效提供「重新连接」；确认改绑期间目标账号又失效时立即终止并保留原配置。
- [x] 浏览器独立分区真实隔离（`P0-A` 与 `P4`）：同一 `accountIdentity` 下不同 Bot 独立模式分别持有独立 `instanceId` 与 `browserProfileId`，Cookie/Storage/登录态严格隔离；仅显式选择共享模式时复用分区。
- [x] 公网与企业目录双源独立防降级：公网源与企业源各自保存 `highestSeenCatalogVersion`，已接受 V2 的公网客户端在 V2 返回 404 时严禁回退 V1，公网升级 V4 不影响仍在 V3 的企业源。
- [x] 统一自动续签工具在公网与企业独立配置下均可全量续签在用目录、本地交叉验签后发布并支持幂等重试。
- [x] 原型交互验证与正式运行时隔离验证、企业内网联调、完整 Windows CI 及公开发布各自独立记录，不混为一谈。

2026-12-27 · 与应用独立升级联测。后台检查只读清单，确认前按需预览变更。[联合验收与兼容范围](../rel025-native-agent-connection-parity/evidence/rc04.md)记录联测及外部待验项目。
