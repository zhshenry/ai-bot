# REL028 · P1 实施与隔离验收记录（2026-12-25）

2026-12-25 · 对应需求：[proposal.md](../proposal.md) · 技术规格：[spec.md](../spec.md) · 任务清单：[tasks.md](../tasks.md) · 前置验证：[P0-B 迁移验证](p0b-migration-spike-20261225.md) / [P0-A 浏览器验证](p0a-browser-spike-20261225.md)

> **边界说明**：本记录仅覆盖授权范围内的 `docs/standards/connectors.md` 第 4 条更新、`REL028 P1` 后端底座、统一自动续签工具、贯穿 `P1`–`P5` 的零主程序代码未知测试应用夹具（`acme-travel`）以及 `P0` 转化后的正式自动化回归测试。**未启动 `P2`–`P5`，未发布主程序，未更新线上公网/企业连接器目录，未改动内网生产环境，未计入完整 Windows CI 或正式安装升级门禁。**

---

## 一、本轮交付清单

### 1. 授权规范更新
- [docs/standards/connectors.md](../../../../standards/connectors.md#L8)：按用户 2026-12-25 明确授权更新第 4 条，允许企业 `connector_pages` 放置同一发布清单生成的 5 份签名 JSON（`connectors.json`、`applications.json`、`connectors-v3.json`、`applications-v4.json`、`connectors-v4.json`），公网支持至最多 6 份签名 JSON（保留 `connectors-v2.json`），保持旧客户端兼容与全部既有安全约束（OpenX Release 放包、密钥/凭据/源码/状态不入清单分支）。

### 2. P1 主程序与发布基础设施源码（全部 < 1,000 行）
| 文件 | 职责与核心能力 |
| --- | --- |
| [shared/app-capabilities.ts](../../../../../shared/app-capabilities.ts) | 浏览器安全纯 TS 能力契约：`CapabilityDeclaration`（含 `tools / endpoints / actions / parameterScope / resourceScope`、`ConfirmationPolicy`、`runtimeDependencies`）、`ConnectionInstance`、`BotCapabilityGrant`、`CapabilityAvailability`；`isolatedBrowserProfileKey`（`bot:<botId>:<connectorId>:<instanceShortId>` 同 Bot 同应用多账号隔离）；`resolveAccountPermission`（Vault `readOnly` 严格优先于连接器上报）；`evaluateCapabilityAvailability`（三轴状态 + 未知依赖 Fail-Closed）；打包/加载强校验 |
| [server/connector-packages/legacy-capabilities.ts](../../../../../server/connector-packages/legacy-capabilities.ts) | 存量老应用能力映射表骨架（含 WorkBuddy 签到/会话解耦）与缺省推导回退；单能力 `capabilityPolicyDigest` 与 `connectorPolicyDigest`；`deriveLegacyDynamicCapabilities` 严格按旧版实际安装包范围派生迁移能力（禁借旧 `write: true` 自动获取新版新增能力） |
| [server/connector-packages/catalog-watermark.ts](../../../../../server/connector-packages/catalog-watermark.ts) | 按源独立持久化的单调水位 `CatalogWatermarkStore`（`public` 与 `enterprise` 独立存储 `0 \| 1 \| 2 \| 3 \| 4` 与单调 `revoked` 集） |
| [server/connector-packages/app-catalog.ts](../../../../../server/connector-packages/app-catalog.ts) | `readPair` 兼容 `schema: 3` 与 `schema: 4`；V4 解禁 `legacy + dynamic + skill` 同应用混装；加载期强校验未归属工具、同应用跨连接器 `operation` 一致与 `attachedSkills` |
| [server/connector-packages/download.ts](../../../../../server/connector-packages/download.ts) | 放行企业本地 `file:` 的 `applications-v4.json` / `connectors-v4.json` 白名单；新增 `MissingCatalog` 与 `readLegacyCatalogWithVersion`，强制公网接受过 V2 后严禁回退 V1 |
| [server/connector-packages/openx.ts](../../../../../server/connector-packages/openx.ts) | 企业 5 文件 OpenX 探测（优先探测 V4，支持同序号 V3→V4 平滑升级并校验 `legacyHash`，V4 仅存在单文件时拒降级，接受过 V4 后 V4 404 抛 `catalogRollback`） |
| [server/connector-packages/host.ts](../../../../../server/connector-packages/host.ts) | 将 `CatalogWatermarkStore` 与 `readLegacyCatalogWithVersion` 接入 `ConnectorHost.refresh()` |
| [server/connector-packages/app-host-state.ts](../../../../../server/connector-packages/app-host-state.ts) | V4 `storageVersion: 2` 持久化结构、`migrateLegacyStorage`（旧版实际能力范围派生 + 保留旧 V3 Web `grant.profile` 登录态与 `legacyProfileMigrated: true`）、`loadAndMigrateAppHostState`（`.v3-backup` 落盘保护 + 异常中断自愈恢复 + 幂等重复加载）、`reconcileConnectorUpgrade`（按单能力摘要差分） |
| [server/connector-packages/app-host.ts](../../../../../server/connector-packages/app-host.ts) | 升级单 `grant` 为多 Bot / 多账号 `ConnectionInstance + BotCapabilityGrant`；V4→V3→V2 单调防降级刷新；新增能力默认关闭且须显式 `confirmNew: true`；首次默认绑账号后锁定 `instanceId`；过期目标改绑终止保护；六态生命周期（停用/断开/卸载/升级/原位修复/重装）；单连接器独立更新不连带影响同应用其他连接器 |
| [server/connector-packages/managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts) | 工具发现与调用过滤 `skill` 包，保持旧版 MCP/Web 零回归兼容 |
| [scripts/release/connector-apps.ts](../../../../../scripts/release/connector-apps.ts) | 新增 `stageAppsV4()`：统一制品输入同时生成 V3 + V4 目录，混装应用的 legacy 链接留在 V3、V4 专属动态/技能包仅入 V4，共享全局 `revoked` |
| [scripts/release/connector-catalog-renew.ts](../../../../../scripts/release/connector-catalog-renew.ts) | 统一配置化自动续签工具：支持公网 6 文件（保留 V1 `seq - 1` / V2 `seq` 兼容规则）与企业 5 文件，共用 30 天 TTL / 满 20 天续签 / 7 天告警 / 不重打包 / 本地全量交叉验签 / 幂等重试策略，公网与内网独立私钥与配置 |
| [scripts/release/preflight.mjs](../../../../../scripts/release/preflight.mjs) | 纳入 P1 新增源码路径与全部 5 份 P1/P0-A 自动化回归测试至 `priorityFlows` |

### 3. 零主程序代码未知测试应用夹具与正式自动化回归测试（含 P0 转化）
- 贯穿 `P1`–`P5` 夹具：[server/connector-packages/testing/unknown-app-fixture.ts](../../../../../server/connector-packages/testing/unknown-app-fixture.ts)（未知应用 `acme-travel`，含 `acme-travel-mcp`、`acme-travel-web` 与应用级 `acme-travel-policy` 技能包，支持企业 5 文件与公网 6 文件 `v1.0.0 → v1.0.1 → v1.1.0 → v1.2.0 → 撤销` 全生命周期）。
- 5 份正式 Vitest 回归套件：
  1. [server/connector-packages/p1-capabilities-availability.test.ts](../../../../../server/connector-packages/p1-capabilities-availability.test.ts)（6 项）
  2. [server/connector-packages/p1-migration-persistence.test.ts](../../../../../server/connector-packages/p1-migration-persistence.test.ts)（2 项，含真实 V3 落盘迁移/中断恢复/幂等重启/严格旧版范围限制 + 真实 WorkBuddy 定时任务连续性）
  3. [server/connector-packages/p1-catalog-v4-renewal.test.ts](../../../../../server/connector-packages/p1-catalog-v4-renewal.test.ts)（3 项，含公网 6 / 内网 5 生成、双源独立防降级、V2 禁退 V1、不完整 V4 拒降级、同序号 V3→V4 升级与统一自动续签）
  4. [server/connector-packages/p1-unknown-app-e2e.test.ts](../../../../../server/connector-packages/p1-unknown-app-e2e.test.ts)（3 项，含仓库零引用扫描 + 企业/公网双源零主程序代码端到端闭环）
  5. [server/browser/cdp/p0a-open-web-isolation.test.ts](../../../../../server/browser/cdp/p0a-open-web-isolation.test.ts)（2 项，真实 Google Chrome 拦截 REST/GraphQL/OOPIF/文件框/Basic Auth + REL019 接管 + 同 Bot 同应用多账号 Cookie/Storage 零串用）

---

## 二、补充要求逐条核对

| 补充要求 | 实现位置 | 自动化验证结论 |
| --- | --- | --- |
| 1. 存量授权迁移严格依据旧版本实际能力范围，禁借旧 `write` 自动获新版新增能力 | `deriveLegacyDynamicCapabilities` + `migrateLegacyStorage` + `reconcileConnectorUpgrade` | ✅ `orders-web` 旧版 `write: true` 仅迁出 `web.read/fill/submit`；升级 v1.1.0 新增 `web.cancel` 默认 `false`、入待审列表且无 `confirmNew: true` 拒授 |
| 2. 真实持久化迁移、异常中断恢复、重复迁移及重启后验证 | `loadAndMigrateAppHostState`（`.v3-backup` 原子写 + 断电截断自愈 + 幂等） | ✅ 截断主文件自愈恢复、二次加载字节零变化、重启 `new AppHost` 后 V4 状态/锁账号/待确认新能力完好 |
| 3. 同 Bot 同应用多账号浏览器独立分区 + 旧登录态兼容迁移 | `isolatedBrowserProfileKey`（`bot:<botId>:<connectorId>:<instanceShortId>`）+ `legacyProfileMigrated: true` | ✅ 迁移 V3 Web 保留原 `bot:bot-owner` 登录态；同 Bot 新增 2/3 账号各得独立分区；真实 Chrome 验证 Cookie 与 `localStorage` 零串用 |
| 4. P4 正式实现补齐请求语义、站点白名单、GraphQL 解析与 Electron 实窗拦截 | 已写入 [spec.md](../spec.md) 与 [tasks.md](../tasks.md) P4 条目 | ✅ 已冻结为 P4 准入门禁（P4 尚未开工） |
| 5. P0 关键验证转化为正式自动化回归测试 | `p0a-open-web-isolation.test.ts`、`p1-migration-persistence.test.ts` 等 5 份套件，已接入 `preflight.mjs` | ✅ 5 份套件 16 项全部通过 |
| 6. 仅规范调整与 P1 开发，不发布、不更新线上目录、不改内网生产，P1 后专项审核 | 严守边界 | ✅ 未触发任何发布、线上目录修改或内网环境变更；P2–P5 未启动 |

---

## 三、实测命令与结果（全部在最终代码修订后重跑）

### 1. 静态检查与类型校验
- `oxlint --deny-warnings`（全部 22 份新增/改动 TS/MJS 源码与测试）：**0 warnings, 0 errors**（21ms）。
- `tsc -b` + `tsc -p tsconfig.server.json`：**exit 0，0 错误**。

### 2. 新增 P1 / P0-A 自动化回归测试（含真实 Google Chrome）
- 命令：`$env:AI_BOT_CDP_E2E="1"; $env:AI_BOT_BROWSER_SANDBOX="0"; $env:AI_BOT_CDP_TEST_TMP="$PWD\.aibot-scratch\verify-evidence\p1-cdp-tmp"; node ./node_modules/vitest/vitest.mjs run server/connector-packages/p1-capabilities-availability.test.ts server/connector-packages/p1-migration-persistence.test.ts server/connector-packages/p1-catalog-v4-renewal.test.ts server/connector-packages/p1-unknown-app-e2e.test.ts server/browser/cdp/p0a-open-web-isolation.test.ts`
- 结果：**5 / 5 文件通过，16 / 16 用例通过**（16.35s）。

### 3. 既有连接器底座、发布规则、护栏与下游组件回归（隔离环境）
- 批次 A（9 文件：`comment-history`、`file-size-ratchet`、`PluginsPanel.native`、`preflight`、`openx`、`app-catalog`、`download`、`BatchUpgrade.dom`、`web`）：**9 / 9 文件通过，273 / 273 用例通过**（27.79s）。
- 批次 B（10 文件：`McpServersPanel.hosted`、`adapter`、`store`、`EnterpriseConnectorPackage.dom`、`publisher`、`hosted`、`app-mcp`、`distribution`、`connector-updates`、`problem`）：**10 / 10 文件通过，172 通过 / 1 跳过**（22.11s）。
- 批次 C（12 文件：`preflight-vitest`、`connector-switch`、`verification-docs`、`email/host`、`ConnectorPackage.dom`、`mcp-network`、`desktop-apps/connector`、`tmeet-download`、`codehub/adapter`、`ride-mcp`、`connector-inventory`、`web.e2e` 真实 Chrome）：**12 / 12 文件通过，206 / 206 用例通过**（35.48s）。
- 批次 D（`packages.e2e.test.ts`）：**1 / 1 文件通过（1 通过 / 1 缺 OpenSSL 跳过）**（5.34s）。
- 批次 E（真实隔离主服务进程 `managed-apps.test.ts` + `enterprise.test.ts`，在非沙箱本机环境运行以允许 NTFS `data-dir-lease` 硬链接）：**2 / 2 文件通过，9 通过 / 1 缺 OpenSSL 跳过**（18.63s）。

**合计：39 个测试文件、677 项用例通过（3 项因环境缺 OpenSSL/可选前置跳过），0 失败。**

---

## 四、P1 第一轮专项审核 7 项问题修补记录（2026-12-26）

针对 2026-12-26 P1 专项审核提出的全部 7 项问题，严格按「先用 `acme-travel` 与模拟 OpenX 复现失败（7/7 失败）→ 原地修补 → 全量回归」闭环落地，新增回归套件 [p1-review-regressions.test.ts](../../../../../server/connector-packages/p1-review-regressions.test.ts)（已接入 [preflight.mjs](../../../../../scripts/release/preflight.mjs)）：

| 审核问题 | 修补位置 | 验证结论 |
| --- | --- | --- |
| **1. 只读 / 未授权 Bot 仍可发现并申请执行写入工具** | [legacy-capabilities.ts](../../../../../server/connector-packages/legacy-capabilities.ts)（`authorizedMcpTools`）、[app-host.ts](../../../../../server/connector-packages/app-host.ts)（`ActiveApp.authorizedTools` / `canInvoke()`）、[managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts) | ✅ 工具发现仅暴露已授权且通过保险库 `readOnly` 校验的工具；未授权工具调用在进审批前直接拒绝（不触发 `notify`）；审批中发生停用/撤权/重启用后仍永久拒执行 |
| **2. 网页版只授权填写却仍暴露提交工具** | [legacy-capabilities.ts](../../../../../server/connector-packages/legacy-capabilities.ts)（`authorizedWebActions`）、[web.ts](../../../../../server/connector-packages/web.ts)（`WebGrant.actions`）、[app-host.ts](../../../../../server/connector-packages/app-host.ts)、[managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts) | ✅ 取消全局 `write=true` 折叠；仅授权 `search + fill` 时发现仅含 `["status", "query", "fill"]`，`submit` 在进浏览器/审批前直接拒绝；`runWeb` 层二次拦截 |
| **3. 多账号浏览器分区与实际运行未完全接通 / 跨 Bot 绑定 / 无效实例静默新建** | [app-host.ts](../../../../../server/connector-packages/app-host.ts)（`instanceOwnedBy`、新建实例一律使用 `isolatedBrowserProfileKey`、显式无效 `instanceId` 拒静默新建、跨 Bot 禁止绑他 Bot 独立实例）、[managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（向 `turn.browser(browserProfileId)` 传分区键）、[browser.ts](../../../../../server/host/browser.ts)（`managedAppBrowser` 含防跨 Bot 伪造校验）、[index.ts](../../../../../server/index.ts#L12709) | ✅ 新建独立实例可被 `active()` 与 `ManagedApps` 发现并向浏览器传递精确实例分区键；旧授权入口连两账号生成两个不同 `bot:<botId>:<connectorId>:<shortId>` 分区（仅 V3 迁移保留旧 `bot.profile`）；跨 Bot 绑定与跨 Bot 分区伪造均拒绝；无效 `instanceId` 直接报错 |
| **4. 实际 URL 与声明 `origins` 不一致未拦截 / 扩权未强制确认 / 停用再启用恢复旧句柄** | [app-catalog.ts](../../../../../server/connector-packages/app-catalog.ts)（`validateDynamicPackageOrigins` 在打包/解包/加载/运行时强校验 `config.url` 与能力 `endpoints` 均落于 `origins.business`）、[legacy-capabilities.ts](../../../../../server/connector-packages/legacy-capabilities.ts)（`connectorPolicyDigest` 纳入实际 `serviceUrl`）、[app-host-state.ts](../../../../../server/connector-packages/app-host-state.ts)（扩权/改址能力移出 `knownCapabilityIds` 统一待确认；升级递增 `connectionEpoch`）、[app-host.ts](../../../../../server/connector-packages/app-host.ts)（`disable` 与 `expired` 递增 `connectionEpoch`，`valid()` 校验 `connectionEpoch`） | ✅ `outside.invalid` 越界在 `unpack` 与打包期拒收；同源换路径（`/mcp → /v2-admin-mcp`）触发全量重审；扩权能力不传 `confirmNew: true` 拒绝重开；停用再启用后旧句柄永久保持 `false` |
| **5. 发布 V4 导致旧 V3 客户端连接器被停用与丢授权** | [connector-apps.ts](../../../../../scripts/release/connector-apps.ts)（`stageAppsV4` 自动保留 V3 目录中最后一个兼容且未撤销的连接器版本，仅显式撤销时移除） | ✅ 升 V4 `v1.1.0` 时 V3 目录保留 `v1.0.0`，V3 客户端刷新后连接器仍启用、授权完好；显式撤销 `v1.0.0` 后从 V3 移除并停用 |
| **6. 自动续签工具缺包/缺半目录仍报成功，缺事务回滚、告警与线上回读** | [connector-catalog-renew.ts](../../../../../scripts/release/connector-catalog-renew.ts)（强校验所有已启用目录成对存在、全量 legacy/dynamic `.aibot` 必填验签、`.renew-journal.json` 事务写与中断回滚、新增 `runCatalogRenewal` 编排发布、失败告警 `onAlert` 与发布后远端字节+签名回读校验） | ✅ 缺动态包、缺半份 V4 均抛错并触发告警；写盘中途故障自动全量回滚零混合态；发布后远端回读匹配通过、远端陈旧/篡改拦截并触发告警 |
| **7. V4 未接入公网正式发布入口，企业原生连接器缺 OpenX Release URL 映射** | [connector-publish.ts](../../../../../scripts/release/connector-publish.ts)（导出 `stagePublicRelease` 并接入 `stagePublicAppsV4`，产出全部 6 份公网签名目录）、[connector-apps.ts](../../../../../scripts/release/connector-apps.ts)（`stageAppsV4` 支持 `releaseUrls` 与单连接器 `url` 映射到原生、动态与独立 Skill 包，经 `releaseUrl()` 强校验并同时写入 V3/V4 签名目录） | ✅ `stagePublicRelease` 产出公网全部 6 份签名目录（23 产品、27/30 兼容目录完整）；模拟 OpenX Pages + Release 全链路验证 `welink`、`codehub`、`weclaw` 及动态/Skill 包的安装、升级（`1.0.0 → 1.0.1`）与换址（零相对路径 `.aibot` 请求） |

### 修补后全量复验结果（2026-12-26）
- **静态检查**：`oxlint --deny-warnings`（23 份 P1 源码与测试）**0 警告 0 错误**；`tsc -b` 与 `tsc -p tsconfig.server.json` 均为 **exit 0**；全部修改文件均低于 1,000 行（`file-size-ratchet.test.ts` 通过）。
- **新增 + 核心 P1 / P0-A + 真实 Chrome 套件（8 文件）**：`p1-review-regressions`（7/7）、`p1-capabilities-availability`（6/6）、`p1-migration-persistence`（2/2）、`p1-catalog-v4-renewal`（3/3）、`p1-unknown-app-e2e`（3/3）、`p0a-open-web-isolation`（2/2 真实 Chrome）、`web.e2e`（1/1 真实 Chrome）、`verification-docs`（8/8）——**8 / 8 文件通过，32 / 32 用例通过**。
- **既有连接器、发布规则与护栏套件（17 文件）**：`preflight`（159）、`openx`（40）、`store`（24）、`download`（9）、`app-catalog`（3）、`adapter`（3）、`publisher`（2）、`hosted`（8）、`app-mcp`（13）、`web`（4）、`problem`（3）、`distribution`（1）、`packages.e2e`（1）、`PluginsPanel.native`（52）、`BatchUpgrade.dom`（4）、`file-size-ratchet`（1）、`comment-history`（1）——**17 / 17 文件通过，327 通过 / 2 跳过，0 失败**。
- **真实隔离主服务进程套件（2 文件，`managed-apps.test.ts` + `enterprise.test.ts`）**：**2 / 2 文件通过，9 通过 / 1 缺 OpenSSL 跳过，0 失败**。
- **浏览器宿主与引擎回归套件（`server/host/*browser*` + `server/browser/*`，30 文件）**：**28 通过 / 2 未开 Chrome E2E 跳过（314 通过），0 失败**。

---

## 五、P1 第二轮专项审核 5 项问题收口记录（2026-12-26）

针对 2026-12-26 P1 第二轮专项审核发现的全部 5 项异常边界，按「先复现失败（5/5 失败）→ 原地修补 → 全量回归」完成收口，新增回归套件 [p1-review-round2.test.ts](../../../../../server/connector-packages/p1-review-round2.test.ts)（已接入 [preflight.mjs](../../../../../scripts/release/preflight.mjs)）：

| 审核问题 | 修补位置 | 验证结论 |
| --- | --- | --- |
| **1. 已绑定账号过期后修改权限自动切到默认账号并继承授权** | [app-host.ts](../../../../../server/connector-packages/app-host.ts)（`setBotCapabilities` 严格锁定已绑定 `existing.instanceId`，过期/缺失直接报错提示重登或显式改绑，绝不回落默认账号或静默新建；改绑不同账号须经 `switchBotInstance` 或 `confirmAccountSwitch: true`） | ✅ Alice 过期后改权限报错并保留原 Alice 绑定（绝不自动切 Bob）；显式切 Bob 须确认后生效 |
| **2. 旧 `manage("authorize")` 绕过扩权确认 + 断开后新接口重授留 `connected=false`** | [app-host-state.ts](../../../../../server/connector-packages/app-host-state.ts)（抽离共用 `computeGrantSnapshot()`）、[app-host.ts](../../../../../server/connector-packages/app-host.ts)（`manage("authorize")` 与 `setBotCapabilities` 共用同一份差分与 `confirmNew` 校验，新增 `confirmNew` 参数；`setBotCapabilities` 授权非空能力时自动将 `disconnected` 恢复为 `connected`）、[managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（透传 `confirmNew`） | ✅ 旧入口未传 `confirmNew: true` 拒恢复已扩权能力且保留待确认提示；断开后用新接口重授自动恢复 `connected=true` |
| **3. 运行依赖未满足或未知依赖时模型仍可发现/进审批** | [app-host.ts](../../../../../server/connector-packages/app-host.ts)（新增 `evaluateCap()` 与默认 Fail-Closed `DependencyChecker`，`evaluateCapability()`、`active()` 与 `canInvoke()` 全部复用同一份 `evaluateCapabilityAvailability()`）、[managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（支持注入 `checkDependency`） | ✅ 未知依赖工具不出现在模型发现列表、调用前直接拒绝且不触发审批；审批窗口期间依赖掉线后审批确认仍拒执行、零远端请求 |
| **4. 已有动态应用新增原生连接方式形成 V4 混装后，V3 旧客户端丢失原动态连接器与授权** | [connector-apps.ts](../../../../../scripts/release/connector-apps.ts)（`stageAppsV4` 解除 `!hasLegacy` 限制，为 V3 单独维护纯类型兼容视图：原动态应用 `app.id` 保留最后兼容动态版本及原父应用映射，原生连接器归入独立纯 legacy V3 应用条目） | ✅ `acme-travel` 新增 `welink` 形成 V4 混装后，V4 同应用含双通道，V3 保留 `acme-travel → acme-travel-mcp v1.0.0` 及独立 `welink`，V3 旧客户端刷新后保持启用且授权完好 |
| **5. 续签本地签发成功但远端发布或回读失败后，后续运行误判跳过重试** | [connector-catalog-renew.ts](../../../../../scripts/release/connector-catalog-renew.ts)（新增持久化状态机 `.renew-state.json`：`pending-publish → pending-readback → completed`，支持外部 `--state-file` 与非 Shell 注入 `--publish-script` / `createScriptPublisher()`；发布或回读失败后次日重试复用原签名目录继续发布不递增序号；即使状态文件缺失，远端过期/落后仍触发自动自愈） | ✅ Day 24 发布失败→Day 25 自动续发同一 seq 2→Day 26 回读失败留待回读→远端恢复后闭环校验通过→Day 27 跳过→Day 31 远端异常自愈→外部发布脚本钩子实测通过 |

### 第二轮收口后全量复验结果（2026-12-26）
- **静态检查**：`oxlint --deny-warnings`（24 份 P1 源码与测试）**0 警告 0 错误**；`tsc -b` 与 `tsc -p tsconfig.server.json` 均为 **exit 0**；全部修改文件低于 1,000 行（`file-size-ratchet` 通过）。
- **全部 P1 + P0-A + 真实 Chrome + 文档验证（9 文件）**：**9 / 9 文件通过，37 / 37 用例通过**（含 `p1-review-round2` 5/5、`p1-review-regressions` 7/7、真实 Chrome `p0a-open-web-isolation` 2/2 与 `web.e2e` 1/1、真实 WorkBuddy `p1-migration-persistence` 2/2）。
- **既有连接器底座、发布规则与护栏（17 文件）**：**17 / 17 文件通过，327 通过 / 2 跳过，0 失败**。
- **真实隔离主服务进程（`managed-apps.test.ts` + `enterprise.test.ts`，2 文件）**：**2 / 2 文件通过，9 通过 / 1 缺 OpenSSL 跳过，0 失败**。

---

## 六、P1 第三轮专项复审 7 项问题 + 原始字节校验收口记录（2026-12-26）

针对 2026-12-26 P1 第三轮专项复审提出的全部 7 项交叉边界问题与 UTF-8 BOM 原始字节回读校验，按「先写失败用例复现（8/8 失败）→ 原地修补 → 全量回归」完成收口，新增回归套件 [p1-review-round3.test.ts](../../../../../server/connector-packages/p1-review-round3.test.ts)（已接入 [preflight.mjs](../../../../../scripts/release/preflight.mjs)）：

| 审核问题 | 修补位置 | 验证结论 |
| --- | --- | --- |
| **1. 旧授权入口在原账号过期后重授新建无限制实例，丢失保险库绑定与只读限制** | [app-host-state.ts](../../../../../server/connector-packages/app-host-state.ts)（抽离统一 `resolveLegacyAuthorizeInstance()`）、[app-host.ts](../../../../../server/connector-packages/app-host.ts) | ✅ 经 `/api/managed-apps` 重授过期账号 Alice 后保留原 `instanceId`、`vaultCredentialId`、`readOnly: true` 与 `browserProfileId`，写入能力继续拒曝拒执行 |
| **2. 确认一项新增/扩权能力会清除其他能力的待确认状态** | [app-host-state.ts](../../../../../server/connector-packages/app-host-state.ts)（`computeGrantSnapshot` 支持精确 `confirmedCapabilityIds` 且布尔 `confirmNew` 仅确认本次 `desired === true` 项）、[app-host.ts](../../../../../server/connector-packages/app-host.ts)、[managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts) | ✅ 升级同时扩权 `travel.search` 与新增 `travel.cancel` 后，仅确认 `travel.search` 时 `travel.cancel` 仍保留待确认，后续未经确认直接开启仍报错 |
| **3. 自动续签在远端更新（高序号）、同序号异内容、签名无效或 HTTP 503 时仍误触发发布** | [connector-catalog-renew.ts](../../../../../scripts/release/connector-catalog-renew.ts)（新增 `inspectRemoteCatalogSet()` 六态分类与发布前 `guardRemoteBeforePublish()` 二次核验） | ✅ 远端序号更高、同序号内容不同、签名无效、HTTP 503 均严格拒绝发布并触发对应结构化告警（`publishCalls === 0`）；仅已验证远端落后才允许补发 |
| **4. 不同批次目录混合（V3 seq 2 / V4 seq 1）仍被重新签发成同一批次导致旧包回退** | [connector-catalog-renew.ts](../../../../../scripts/release/connector-catalog-renew.ts)（续签前强校验 V1/V2/V3/V4 序号关系、签发/过期时间、撤销集与共同制品版本一致性） | ✅ 混合有效签名批次（V3 seq 2 + V4 seq 1）在续签前直接报错终止 |
| **5. 仅撤销 V4 新版本（1.0.0）误伤未撤销的 V3 兼容旧版本（0.9.0）** | [connector-apps.ts](../../../../../scripts/release/connector-apps.ts)（`stageAppsV4` 独立判定 V4 与 V3 各自 SHA-256 撤销状态） | ✅ 仅撤销 V4 `1.0.0` 时，V4 移除 `1.0.0`，V3 保留未撤销的 `0.9.0`，旧 V3 客户端刷新后保持启用且授权完好 |
| **6. 发布失败进入 `pending-publish` 后，缺 `--publish-script` 重跑被误标为 `completed`** | [connector-catalog-renew.ts](../../../../../scripts/release/connector-catalog-renew.ts)（`pending-publish` 缺发布器 / `pending-readback` 缺校验器均保留原状态并报错告警） | ✅ 真实 CLI 实测：发布失败留 `pending-publish` → 缺脚本重跑报错且保持 `pending-publish` → 恢复脚本后执行发布并转 `completed` |
| **7. Web 未绑定明确账号时自动生成 `"default"`，显示可用但 `runWeb` 拒执行** | [app-host-state.ts](../../../../../server/connector-packages/app-host-state.ts)（`hasRealWebAccount()` + `resolveBPlusInstance()` 禁止为 Web 合成 `"default"` 实例）、[app-host.ts](../../../../../server/connector-packages/app-host.ts)（`createInstance` / `evaluateCap` / `active` 统一要求真实 Web 账号） | ✅ 未绑账号 Web 授权直接拒收，可用性为 `false`，模型零发现 |
| **8. 远端回读以 `response.text()` 比较放过 3 字节 UTF-8 BOM** | [connector-catalog-renew.ts](../../../../../scripts/release/connector-catalog-renew.ts)（`arrayBuffer()` 原始字节 + SHA-256 精确核对 + 显式拒收 UTF-8 BOM） | ✅ 远端返回带 3 字节 UTF-8 BOM 的签名目录时回读直接拦截报错 |

### 第三轮收口后全量复验结果（2026-12-26）
- **静态检查**：`oxlint --deny-warnings`（25 份 P1 源码与测试）**0 警告 0 错误**；`tsc -b` 与 `tsc -p tsconfig.server.json` 均为 **exit 0**；全部源码低于 1,000 行（`app-host.ts` 缩减至 910 行，`file-size-ratchet` 通过）。
- **全部 P1 + P0-A + 真实 Chrome + 文档验证（10 文件）**：**10 / 10 文件通过，45 / 45 用例通过**（含 `p1-review-round3` 8/8、`p1-review-round2` 5/5、`p1-review-regressions` 7/7、真实 Chrome `p0a-open-web-isolation` 2/2 与 `web.e2e` 1/1、真实 WorkBuddy `p1-migration-persistence` 2/2）。
- **既有连接器底座、发布规则与护栏（17 文件）**：**17 / 17 文件通过，327 通过 / 2 跳过，0 失败**。
- **真实隔离主服务进程（`managed-apps.test.ts` + `enterprise.test.ts`，2 文件）**：**2 / 2 文件通过，9 通过 / 1 缺 OpenSSL 跳过，0 失败**。

---

## 七、P1 第四轮专项复审 4 组问题与连续场景收口记录（2026-12-26）

针对 2026-12-26 P1 第四轮专项复审发现的全部 4 组问题及连续操作场景建议，按「先写连续场景失败用例复现（4/4 失败）→ 原地修补 → 全量回归」完成收口，新增回归套件 [p1-review-round4.test.ts](../../../../../server/connector-packages/p1-review-round4.test.ts)（已接入 [preflight.mjs](../../../../../scripts/release/preflight.mjs)）：

| 审核问题 | 修补位置 | 验证结论 |
| --- | --- | --- |
| **1. 到期当天自动续签先递增序号掩盖同序号冲突 / 全 404 自动补发 / 503 重试遗漏 `verifyRemote` 仍发布并标完成** | 拆出远端核验模块 [connector-catalog-remote.ts](../../../../../scripts/release/connector-catalog-remote.ts)（新增 `remote-empty` 态、`findRemoteDominanceConflict()` 撤销/版本单调保护）+ 更新 [connector-catalog-renew.ts](../../../../../scripts/release/connector-catalog-renew.ts)（调整为「读取原本地目录 → 先比对远端原始序号/制品/撤销 → 无冲突再签发 → 发布前二次核验」；默认拒绝对全 404 自动补发，仅显式 `allowInitialPublish` / `--allow-initial-publish` 允许首次部署；持久化 `requiresPublish` / `requiresRemoteVerification` / `expectedPrePublishRemoteSequence`，重试缺配置保留 `pending-publish` 报错） | ✅ 连续链路验证：同序号版本/撤销冲突在第 21 天签发前即拦停（本地停留在 seq 2、零发布）；全 404 默认拒发、`allowInitialPublish: true` 允许首次部署；503 拦停后省略 `verifyRemote` 拒绝发布且维持 `pending-publish`，次日恢复 `verifyRemote` 后完成发布并回读通过 |
| **2. MCP 空账号重连替换原绑定实例、丢失保险库只读限制与显式能力拒绝** | [app-host-state.ts](../../../../../server/connector-packages/app-host-state.ts)（`resolveLegacyAuthorizeInstance` 对已有绑定且账号为空时严格锁定原实例；原实例过期时返回错误要求重新登录或显式改绑，绝不静默生成 `"default"`）、[app-host.ts](../../../../../server/connector-packages/app-host.ts)（已知能力保留原有显式拒绝，不默认重置 `read=true`） | ✅ 连续链路验证：经 `/api/managed-apps` 传空账号重连后保持 Alice 实例、`vaultCredentialId`、`readOnly: true` 与 `travel.search: false`；Alice 过期后空账号重连返回 HTTP 409；显式以 `"Alice"` 重登恢复可用且继续受保险库只读硬限（仅暴露 `search_trips`，拒调 `create_booking`） |
| **3. 公网正式发布入口 `stagePublicRelease` 仅撤销摘要失败 + 撤销 V4 后单更其他应用将 V3 0.9.0 重新拉回 V4** | [connector-publish.ts](../../../../../scripts/release/connector-publish.ts)（`stagePublicRelease` 传入 `revoke` 且省略 `selected` 时对已有目录按纯撤销处理）、[connector-apps.ts](../../../../../scripts/release/connector-apps.ts)（`stagePublicAppsV4` 彻底分离 V3/V4 历史、`StageV4AppInput` 支持 `v4Omitted` 仅保留未撤销 V3 兼容项且永不回填 V4、校验历史磁盘资产防撤销后版本倒退） | ✅ 连续链路验证：发布 V3 `0.9.0` → 升 V4 `1.0.0` → 仅传 V4 摘要撤销成功 → 仅更新 `github` 不再将 `0.9.0` 拉回 V4（V4 客户端刷新无 `Immutable version` 报错，V3 客户端保持 `0.9.0` 启用与授权）→ 企图发回退版 `0.9.5` 被拒、发布修复版 `1.0.1` 正常升级 |
| **4. 实际 `/api/managed-apps` 授权入口无法精确部分确认新增只读能力** | [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（`/api/managed-apps` `authorize` 接入显式 `capabilities` 映射并校验 `confirmedCapabilityIds`，复用 `host.setBotCapabilities` 底层逻辑）、[app-host.ts](../../../../../server/connector-packages/app-host.ts)（`manage("authorize")` 传入 `confirmedCapabilityIds` 时仅请求确认清单内的新增能力，未确认同级能力保持关闭并留在待确认列表） | ✅ 升级新增 `travel.invoice` 与 `travel.budget` 两项只读能力后：仅确认 `travel.invoice` 返回 HTTP 200 且保留 `travel.budget` 待确认；未经确认以 `capabilities` 开 `travel.budget` 返回 HTTP 409；附带 `confirmedCapabilityIds: ["travel.budget"]` 返回 HTTP 200 |

### 第四轮收口后全量复验结果（2026-12-26）
- **静态检查**：`oxlint --deny-warnings`（26 份 P1 源码与测试）**0 警告 0 错误**；`tsc -b` 与 `tsc -p tsconfig.server.json --noEmit` 均为 **exit 0**；全部文件均低于 1,000 行（`connector-catalog-renew.ts` 拆出 `connector-catalog-remote.ts` 后降至 894 行，`file-size-ratchet.test.ts` 通过）；7 份 REL028 文档相对链接 0 断裂。
- **全部 P1 + 四轮专项 + 真实 Chrome CDP + 预检/文档校验（11 文件）**：**11 / 11 文件通过，207 / 207 用例通过**（含 `p1-review-round4` 4/4、`p1-review-round3` 8/8、`p1-review-round2` 5/5、`p1-review-regressions` 7/7、真实 Chrome `p0a-open-web-isolation` 2/2、`p1-migration-persistence` 2/2、`preflight` 159/159、`verification-docs` 8/8）。
- **既有连接器底座、发布规则与源码护栏（16 文件）**：**15 通过 + `web.e2e` 真实 Chrome 单独复跑通过，0 失败**（含 `file-size-ratchet`、`comment-history`、`openx` 40/40、`app-catalog`、`download`、`store`、`PluginsPanel.native` 52/52、`BatchUpgrade.dom` 4/4）。
- **真实隔离主服务进程（`managed-apps.test.ts` + `enterprise.test.ts`，2 文件）**：**2 / 2 文件通过，9 通过 / 1 缺 OpenSSL 跳过，0 失败**。

---

## 八、P1 第四轮终审（第五轮修补）4 项边界收口记录（2026-12-26）

针对 2026-12-26 P1 第四轮终审复现的 4 项授权一致性与续签可靠性边界，按「先写失败用例复现（4/4 失败）→ 原地修补 → 全量回归」完成收口，新增回归套件 [p1-review-round5.test.ts](../../../../../server/connector-packages/p1-review-round5.test.ts)（已接入 [preflight.mjs](../../../../../scripts/release/preflight.mjs)）：

| 审核问题 | 修补位置 | 验证结论 |
| --- | --- | --- |
| **1. 切换账号后，未携带 `instanceId` 的旧确认请求仍授权给新账号** | [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（`authorize` 确认新增/扩权能力强制校验非空 `instanceId` 并透传至 `setBotCapabilities` 与 `manage`）、[app-host-state.ts](../../../../../server/connector-packages/app-host-state.ts)（`computeGrantSnapshot` 校验 `confirmedInstanceId === inst.instanceId`）、[app-host.ts](../../../../../server/connector-packages/app-host.ts)（`manage("authorize")` 新增 `expectedInstanceId` 核对；`list()` 输出当前 `instanceId`） | ✅ Alice 切 Bob 后：未传 `instanceId` 或传旧 Alice `instanceId`（无论走 `capabilities` 还是旧路由、或直调 `AppHost`）均返 HTTP 409/抛错，Bob 未获权；显式携带 Bob 当前 `instanceId` 确认返 HTTP 200 |
| **2. Web 部分确认受旧 `write` 布尔影响，意外关闭 `fill` 或意外开启 `submit`** | [app-host.ts](../../../../../server/connector-packages/app-host.ts)（`manage("authorize")` 在确认新增/扩权能力时严格保留全部已知能力的既有授权与拒绝，不受 `write` 省略或 `write=true` 覆盖）、[managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（保留 `write` 三态 `boolean \| undefined`，不把缺省值折成 `false`） | ✅ 升级仅需重审 `travel.search` 时：仅确认 `travel.search`（无论不传 `write` 还是传 `write: true`）均保留 `travel.fill: true` 与 `travel.submit: false` |
| **3. 续签首次远端检查遇 503 后，次日重试遗漏 `verifyRemote` 仍签发更高序号并覆盖线上** | [connector-catalog-renew.ts](../../../../../scripts/release/connector-catalog-renew.ts)（新增 `pending-precheck` 阶段并在首次远端检查**之前**即持久化 `requiresRemoteVerification: true`；在线发布默认强制要求 `verifyRemote`，仅保留不传 `publish` 的纯本地签发模式与显式 `allowUnverifiedPublish` 离线脚本开关） | ✅ 第 21 天首次远端检查 503 后落盘 `pending-precheck`；第 22 天遗漏 `verifyRemote`（即使传 `allowUnverifiedPublish`）仍在签发前被拦截，本地维持 seq 2、零发布；恢复 `verifyRemote` 后正确捕获冲突；全新在线发布缺 `verifyRemote` 亦被拒，纯本地签发正常 |
| **4. 远端已收到并写入全部目录但发布响应丢失后，次日重试卡死在 `pending-publish`** | [connector-catalog-renew.ts](../../../../../scripts/release/connector-catalog-renew.ts)（`deliverAndVerify` 在 `pending-publish` 发布前若检测到远端已通过验签且与待发布目录原始字节 100% 一致，直接标记 `completed` 并跳过重复发布） | ✅ 第 21 天上传 5 份 seq 2 目录后模拟断连抛错留 `pending-publish` → 第 22 天核验字节与签名一致后直接转 `completed`（`publishCalls` 仍为 1）→ 第 23 天正常 `skipped-fresh` |

### 第五轮收口后全量复验结果（2026-12-26）
- **静态检查**：`oxlint --deny-warnings`（27 份 P1 源码与测试）**0 警告 0 错误**；`tsc -b` 与 `tsc -p tsconfig.server.json --noEmit` 均为 **exit 0**；全部文件均低于 1,000 行（`file-size-ratchet.test.ts` 通过）。
- **全部 P1 + 五轮专项 + 真实 Chrome CDP + 预检/文档校验（13 文件）**：**13 / 13 文件通过，212 / 212 用例通过**（含 `p1-review-round5` 4/4、`round4` 4/4、`round3` 8/8、`round2` 5/5、`regressions` 7/7、真实 Chrome `p0a-open-web-isolation` 2/2 与 `web.e2e` 1/1、`p1-migration-persistence` 2/2、`preflight` 159/159、`verification-docs` 8/8）。
- **既有连接器底座、发布规则与源码护栏（15 文件）**：**15 / 15 文件通过，165 通过 / 2 跳过，0 失败**（含 `file-size-ratchet`、`comment-history`、`openx` 40/40、`app-catalog`、`download`、`store`、`PluginsPanel.native` 52/52、`BatchUpgrade.dom` 4/4）。
- **真实隔离主服务进程（`managed-apps.test.ts` + `enterprise.test.ts`，2 文件）**：**2 / 2 文件通过，9 通过 / 1 缺 OpenSSL 跳过，0 失败**。

---

## 九、P1 第五轮终审（A/B/C/C2/D 独立验收脚本 + `botGrants` 联调支持）收口记录（2026-12-26）

针对 2026-12-26 第五轮终审独立脚本 `.aibot-scratch/verify-tools/rel028-p1-r5-acceptance.mjs` 复现的全部 5 项异常及 P5 界面待确认实例查询提示，统一抽离共享校验完成收口，并将全部 5 项 + `botGrants` 断言并入正式回归套件 [p1-review-round5.test.ts](../../../../../server/connector-packages/p1-review-round5.test.ts)：

| 验收项 | 修补位置 | 验证结论 |
| --- | --- | --- |
| **A / B. 断开后旧确认重建授权、账号过期后确认静默激活登录** | [app-host-state.ts](../../../../../server/connector-packages/app-host-state.ts)（新增统一 `assertPendingConfirmationTarget()`，强制校验原授权存在且未暂停、目标 `instanceId` 匹配且账号仍为 `valid`、确认的能力仍处于待确认状态）、[app-host.ts](../../../../../server/connector-packages/app-host.ts)（`setBotCapabilities` 与 `manage("authorize")` 共用该校验，确认与重新登录彻底解耦） | ✅ 断开后旧确认（两条路由）均返 HTTP 409、零重建；过期 Web 账号确认（无论是否附带 `account`）均返 HTTP 409、保留待确认项且不激活账号；已确认能力重放返 HTTP 409 |
| **C / C2 / D. 续签离线导出恢复缺显式许可、在线 503 未持久化校验要求、`pending-readback` 二次一致误报冲突** | [connector-catalog-renew.ts](../../../../../scripts/release/connector-catalog-renew.ts)（`deliverAndVerify` 统一处理新/恢复任务：进入在线验证即持久化 `requiresRemoteVerification: true`；每次无验证发布均须显式 `allowUnverifiedPublish`；抽离共用 `checkRemoteBeforePublish()`，`pending-publish` 与 `pending-readback` 核对字节与签名一致时均直接转 `completed` 不重复发布） | ✅ 独立验收脚本 A/B/C/C2/D **5/5 全通过**；正式 Vitest `R6 #C/#C2/#D` 全通过 |
| **P5 界面联调支持：唯一已授权能力升级重审后保留待确认实例查询** | [app-host.ts](../../../../../server/connector-packages/app-host.ts)（`AppHost.list()` 新增按 Bot 维度的 `botGrants` 字段，返回 `{ botId, instanceId, account, status, suspended, pendingCapabilities }`，同时维持 `connected: false` 与工具不可调用） | ✅ `GET /api/managed-apps` 保持 `connected: false` 且返回精确 `botGrants` 待确认实例信息，不新增 P1 UI |

### 第五轮终审修补后全量复验结果（2026-12-26）
- **独立验收脚本**：`node --experimental-strip-types --test --test-reporter=spec .aibot-scratch/verify-tools/rel028-p1-r5-acceptance.mjs` **5 / 5 通过**。
- **静态检查**：`oxlint --deny-warnings`（27 份 P1 源码与测试）**0 警告 0 错误**；`tsc -b` 与 `tsc -p tsconfig.server.json --noEmit` 均为 **exit 0**；全部源码低于 1,000 行（`app-host.ts` 991 行、`connector-catalog-renew.ts` 946 行，`file-size-ratchet.test.ts` 通过）。
- **全部 P1 + 五轮专项 + A/B/C/C2/D + 真实 Chrome CDP + 预检/文档（13 文件）**：**13 / 13 文件通过，215 / 215 用例通过**。
- **既有连接器底座、发布规则与源码护栏（15 文件）**：**15 / 15 文件通过，165 通过 / 2 跳过，0 失败**。
- **真实隔离主服务进程（`managed-apps.test.ts` + `enterprise.test.ts`，2 文件）**：**2 / 2 文件通过，9 通过 / 1 缺 OpenSSL 跳过，0 失败**。

---

## 十、P1 正式交接（`pnpm release:handoff`）回执记录（2026-12-26）

P1 通过独立终审（独立脚本 5/5 + 15 个相关套件 255 通过）后，已按项目规范执行独立 `pnpm release:handoff` 校验并存档冻结快照：

- **回执路径**：`.aibot-scratch/verify-evidence/handoffs/rel028-p1-20261226-d/receipt.json`
- **回执状态**：`status: "passed"` · `schema: 3` · `requirement: "REL028"` · `files: 37` · `blockers: []`
- **回执 SHA-256**：`877818a294c81f2c5a47c841dcf793b4b05de35c5542cbd6ab30524aa1f18096`
- **完成时间**：`2026-12-26T06:20:36.413Z`
- **9/9 强制检查全通过**：`check-1`（`tsc -p tsconfig.server.json --noEmit`）、`check-2`（`ci-contracts`）、`check-3`（`source-guards`）、`check-4`（`build:file-guard`）、`check-5`（`affected-contracts` 77 项含全部 P1/Chrome CDP）、`check-6`（`affected-contracts` 29 项）、`check-7`（`delegated-budget`）、`check-8`（`feedback-contracts`）、`check-9`（`release-tools`）。
- **明确剩余范围**：完整候选 Windows 8 分片 CI、正式安装包安装/升级验证、公网 `ai_bot_connectors` 与内网 OpenX `connector_pages` 部署，以及 `P2`–`P5` 后续阶段（`P2` 见 [p2-implementation-verification-20261226.md](p2-implementation-verification-20261226.md)）。
