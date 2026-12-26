# REL028 · P2 实施与隔离验收记录（2026-12-26）

2026-12-26 · 对应需求：[proposal.md](../proposal.md) · 技术规格：[spec.md](../spec.md) · 任务清单：[tasks.md](../tasks.md) · 前置阶段：[P1 验收与交接记录](p1-implementation-verification-20261225.md)

> **边界说明**：本记录仅覆盖 `REL028 P1` 正式交接（`pnpm release:handoff` 回执 `rel028-p1-20261226-d/receipt.json` 通过）后完成的 `REL028 P2`（完整自然语言能力描述与权限分离、确定性五步调度与失败切换红线、两步按需加载、五元来源键双层托管 Skill、打包校验加固与 `acme-travel` 零主程序代码回归验证）。**当前暂停提交 P2 专项审核；未执行 P2 `pnpm release:handoff`，未启动 `P3`–`P5`，未发布主程序，未修改公网或内网生产连接器目录。**

---

## 一、本轮交付清单（全部源码 < 1,000 行）

| 文件 | 职责与核心实现 | 当前行数 |
| --- | --- | --- |
| [shared/app-capabilities.ts](../../../../../shared/app-capabilities.ts) | 扩展 `attachedSkillDeclarationSchema` 支持 `optionalCapabilities` 与包内联 `content`（`SKILL.md` 正文） | 245 |
| [shared/app-skills.ts](../../../../../shared/app-skills.ts) | 新增五元来源键 `ManagedSkillKey`（`(botId, source, appId, connectorId \| "_app", skillId)`）、严格序列化/解析 `formatManagedSkillKey` / `parseManagedSkillKey`、`PURE_SKILL_HOST_DEPENDENCIES`（`browser / files / memory / routines / computer`）、`ResolvedManagedSkill` 与用户侧短名冲突消歧 `disambiguateManagedSkillNames()`（唯一短名原样展示，仅同名冲突时附带应用名，绝不暴露内部五元键） | 149 |
| [server/connector-packages/app-catalog.ts](../../../../../server/connector-packages/app-catalog.ts) | `skillConfig` 支持 `requiresCapabilities` / `optionalCapabilities`；导出严格 `toolInputSchema`（`z.strictObject` + `$defs` / `definitions` + JSON Schema 语法感知遍历：区分 `properties` / `patternProperties` / `dependentSchemas` 业务字段名映射与真实子 Schema，保留名为 `definitions`/`$defs` 的正常业务参数，同时拦截真实嵌套 `$defs`/`definitions`、非字符串/空 `$ref`/`$id`、悬空或外链 `$ref` 及动态引用关键字，签名包与远端补录共用同一校验）；拒绝重复技能 ID 并加固 `validateApplicationPackages()` | 479 |
| [server/connector-packages/legacy-capabilities.ts](../../../../../server/connector-packages/legacy-capabilities.ts) | `authorizedMcpTools()` 与 `McpToolSpec` 保留已签名 `inputSchema` | 255 |
| [scripts/release/connector-apps.ts](../../../../../scripts/release/connector-apps.ts) | `stageAppsV4()` 传入 legacy 兄弟能力并拒绝缺失 `SKILL.md` 正文的附属技能；新增 `hydratePackageSkillFiles()` 在构建期从受控源码目录读取并打包签名真实 `SKILL.md`（防路径穿越/符号链接越界/空文件/未闭合 Frontmatter）；带 `inputSchema` 的包自动归为 V4-only 兼容旧 V3 客户端 | 602 |
| [server/connector-packages/app-host-state.ts](../../../../../server/connector-packages/app-host-state.ts) + [server/connector-packages/app-host.ts](../../../../../server/connector-packages/app-host.ts) | 抽离 `ActiveApp`（含 `packageSha256`）、`assertNoDuplicateInstalledAppSkill()` 与 `buildInspectedApps()` 至 `app-host-state.ts`，保持 `app-host.ts` 严格 < 1,000 行；安装期二次拦截重复应用级 `skillId` | 782 / 986 |
| [server/connector-packages/app-mcp.ts](../../../../../server/connector-packages/app-mcp.ts) | 新增 `inspectAppMcpToolSchemas()` 供未签名 `inputSchema` 的旧 MCP 包在第二步仅按已授权工具名拉取并经 `toolInputSchema` 严格核验的参数 Schema | 168 |
| [server/connector-packages/managed-skills.ts](../../../../../server/connector-packages/managed-skills.ts) | 按五元来源键隔离多 Bot 启停与自定义副本；自定义副本升级后严格沿用副本自身保存的 `requiresCapabilities` 与 `requiredDependencies`（切回官方版后才切换新版依赖）；缺已签名正文的技能标为 `missing-content` 并停注，禁止模板占位文字标为就绪 | 471 |
| [server/connector-packages/app-fallback.ts](../../../../../server/connector-packages/app-fallback.ts) + [server/connector-packages/app-router.ts](../../../../../server/connector-packages/app-router.ts) | 拆出宿主核验失败切换引擎 `app-fallback.ts`（同源隔离、宿主核验账号、严格按冻结快照评估不随升级改写、透出 `originExecutionFailed` 区分实败与仅加载）；`app-router.ts` 落地 `AppPriorityStore`、Step 1 零 Schema 概览（含可调用 `skillId` 与 `description`）、确定性五步调度（`sessionBinding` 约束在携带 `explicitConnectorId`/`explicitType` 时仍强制生效并保留 `sessionId`；跨公网/企业源未指明 `source` 在可用性过滤前统一 Fail-Closed；支持 `sessionRegistryDegraded` 损坏降级拦截）、纯 Skill 独立加载与 Step 2 按需加载 | 296 / 948 |
| [server/connector-packages/managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts) | 统一按可信对话/回合作用域隔离旧版 `{}` 发现、两步 `load` 选路、实际执行与失败切换记录（`failedFallbackOrigins` 在回合层与对话层统一检测范围冲突，同回合不等价多次失败亦标为 `ambiguous` 强制提供 `selectionId`）；`managed-app-sessions.json` 采用先原子写主备双文件、再提交内存与返回 `selectionId` 的事务式持久化（`sessionRegistryDirty` 确保单边失败重试补齐主备双写，启动 `loadSessionRegistry()` 同步比对主备绑定内容并在备份缺失/损坏/落后时自动补写，留存 `.corrupt` 并提供双损 Fail-Closed）；异步 `inspectAppMcpToolSchemas()` 后全量复核连接/授权/技能 | 990 |
| [server/drivers/agents-catalog.ts](../../../../../server/drivers/agents-catalog.ts) + [server/system-prompt.ts](../../../../../server/system-prompt.ts) + [server/index.ts](../../../../../server/index.ts) | 扩展 `managed_app` 工具 Schema 支持 `action: "overview" \| "load" \| "load-skill" \| "fallback"`、`skillId`、`selectionId`；`server/index.ts` 向 `managedApps.invoke` 注入可信 `threadId` 与 `turnId`（`internalCapability.generation`）；将 `"managed-apps"` 纳入 `VOLATILE_SECTIONS`（无安装应用 0 字节） | 891 / 333 / 15152 |
| [server/connector-packages/testing/unknown-app-fixture.ts](../../../../../server/connector-packages/testing/unknown-app-fixture.ts) | `acme-travel` 零主程序代码夹具补充真实内联 `SKILL.md` 正文与 MCP 工具必填参数 `inputSchema`（`tripRef`） | 292 |
| [scripts/release/preflight.mjs](../../../../../scripts/release/preflight.mjs) | 纳入 P2 全部新增源码（`app-fallback.ts`、`app-router.ts`、`managed-skills.ts`、`shared/app-skills.ts`）与 6 份 P2 自动化回归套件至 `priorityFlows` | 492 |

### 新增 P2 自动化回归套件（贯穿 `acme-travel` 未知应用夹具）
1. [server/connector-packages/p2-routing-two-step.test.ts](../../../../../server/connector-packages/p2-routing-two-step.test.ts)（5 项）：完整自然语言描述与授权能力分离、确定性五步调度、失败切换红线、Step 2 按需加载与 `ManagedApps` 工具/HTTP 路由端到端闭环。
2. [server/connector-packages/p2-managed-skills.test.ts](../../../../../server/connector-packages/p2-managed-skills.test.ts)（6 项）：五元来源键解析与跨公网/企业源/双层/多 Bot 同名 Skill 隔离与短名消歧、自定义副本生命周期与卸载存活保护、纯 Skill 依赖 Fail-Closed、打包校验拦截与全仓零硬编码 `acme-travel` 扫描。
3. [server/connector-packages/p2-review-regressions.test.ts](../../../../../server/connector-packages/p2-review-regressions.test.ts)（7 项）：覆盖 2026-12-26 P2 第一轮专项审核全部 7 项问题（Finding A–G）。
4. [server/connector-packages/p2-review-round2.test.ts](../../../../../server/connector-packages/p2-review-round2.test.ts)（5 项）：覆盖 2026-12-26 P2 第二轮专项复审全部 5 组问题（A1–A3、B1–B2、G1–G2、D、G3）。
5. [server/connector-packages/p2-review-round3.test.ts](../../../../../server/connector-packages/p2-review-round3.test.ts)（5 项）：覆盖 2026-12-26 P2 第三轮专项复审全部 5 组问题（A1–A3、B1/B3、C1–C2、B2、E1）。
6. [server/connector-packages/p2-review-round4.test.ts](../../../../../server/connector-packages/p2-review-round4.test.ts)（4 项）：覆盖 2026-12-26 P2 第四轮专项复审全部 4 组问题（A 主文件或 `.bak` 写入失败禁提前提交内存、重试补齐主备双写并经重启拦停 Bob；B 同回合内不等价两次失败冲突检测与同范围重复失败对照；C 停用企业源后省略来源自动选择在可用性过滤前统一拒收；D1/D2 业务参数名 `definitions`/`$defs` 在签名包与在线 `tools/list` 均保留且真实嵌套定义与 `$ref: null` 仍拦截）。

---

## 二、第一轮专项审核 7 项问题收口对照（2026-12-26）

| 审核问题 | 根因修复位置 | 独立复验与正式回归结论 |
| --- | --- | --- |
| **A. 选路后切换账号仍用新账号打开浏览器** | [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（`RecordedExecutionSelection` 冻结选路结果并在 `execute()` 打开浏览器/调远端前与 `valid()` 内核对 `botId/source/key/instanceId/accountIdentity/grantInstance/connectionEpoch/packageSha256/tool`）+ [app-router.ts](../../../../../server/connector-packages/app-router.ts)（`sessionRegistry` 校验 `sessionId` 一致性） | ✅ 独立复验 A 通过；切 Bob 后旧 Alice 请求在分配浏览器前拒收，`sessionId` 劫持与跨 Bot `selectionId` 盗用均拦截，新选 Bob 正常执行 |
| **B1–B4. 失败切换轻信调用方账号、缺连接器放行、忽略权限范围、跨公网/企业源** | [app-fallback.ts](../../../../../server/connector-packages/app-fallback.ts)（强制按原始来源单源隔离、宿主核验 `verifiedAccount`、缺失/歧义失败连接器 Fail-Closed、`areReadCapabilitiesEquivalent` 校验 `operation/resourceScope/parameterScope/confirmation`）+ [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（记录选路与失败执行源头） | ✅ 独立复验 Control + B1–B4 全通过；伪造账号、缺连接器、不同 `resourceScope`/弱化确认策略、省略 `source` 跨源全部拦停 |
| **C1–C2. 自定义 Skill 副本在官方放宽依赖后错误生效** | [managed-skills.ts](../../../../../server/connector-packages/managed-skills.ts)（附属与应用级 Skill 存在自定义副本时严格沿用副本自身 `requiresCapabilities / optionalCapabilities / requiredDependencies`，切回官方版后才切新版依赖） | ✅ 独立复验 C1–C2 通过；官方改只读后取消 `travel.fill` 时副本停注报警且不泄露，切回官方后正常生效 |
| **D. 纯 Skill 应用标就绪但无法按需加载正文** | [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（`hasAccess` 纳管可注入托管 Skill，新增 `action: "load-skill"`）+ [app-router.ts](../../../../../server/connector-packages/app-router.ts)（`loadManagedSkillBundle` 及 `load` 兼容直读纯技能，零业务工具暴露） | ✅ 独立复验 D 通过；验证仅纯技能、禁用技能及切换 Bot 三种场景，且 `invoke({})` 返回空数组 |
| **E1–E2. 同连接器/同应用重复 Skill ID 共用开关与副本** | [app-catalog.ts](../../../../../server/connector-packages/app-catalog.ts)（打包与解包期拒绝重复 `attachedSkills[].id` 与同应用重复 `skillId`）+ [app-host-state.ts](../../../../../server/connector-packages/app-host-state.ts) / [app-host.ts](../../../../../server/connector-packages/app-host.ts)（安装期二次校验） | ✅ 独立复验 E1–E2 通过；合法跨连接器/跨应用/跨源/跨 Bot 同名隔离保持不变 |
| **F. 仅提供 `SKILL.md` 路径时正文未打入签名包且运行期用占位符充就绪** | [connector-apps.ts](../../../../../scripts/release/connector-apps.ts)（`hydratePackageSkillFiles` 安全读取受控源目录 `SKILL.md` 随包签名，拒绝路径穿越/符号链接越界/缺文件/空正文；`stageAppsV4` 拒绝无正文附属技能）+ [managed-skills.ts](../../../../../server/connector-packages/managed-skills.ts)（缺正文标 `missing-content` 并停注） | ✅ 独立复验 F 通过；解包 `.aibot` 实得真实 `SKILL.md` 正文，穿越与缺文件构建期直接报错 |
| **G. 第二步缺失已授权 MCP 工具必填参数 Schema** | [app-catalog.ts](../../../../../server/connector-packages/app-catalog.ts)（工具可选 8KB `inputSchema`）+ [legacy-capabilities.ts](../../../../../server/connector-packages/legacy-capabilities.ts) + [app-mcp.ts](../../../../../server/connector-packages/app-mcp.ts)（`inspectAppMcpToolSchemas` 仅对旧包已授权工具拉取核验 Schema）+ [unknown-app-fixture.ts](../../../../../server/connector-packages/testing/unknown-app-fixture.ts) | ✅ 独立复验 G 通过；Step 2 返回必填 `tripRef` 参数 Schema，Step 1 与未授权能力零泄露，旧包兼容 |

---

## 三、第二轮专项复审 5 组问题收口对照（2026-12-26）

| 复审问题 | 根因修复位置 | 独立复验与正式回归结论 |
| --- | --- | --- |
| **1. 同 Bot 独立请求省略 `selectionId` 串账号、误伤旧版调用、重建服务后 `sessionId` 绑定丢失（A1/A2/A3）** | [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（移除全 Bot 共用最后选路，改按可信 `(threadId, turnId)` 与当前回合隔离；Step 2 选路后省略 `selectionId` 默认拒收，仅放行晚于 Step 2 的新鲜旧版 `{}` 发现且授权未变；新增 `managed-app-sessions.json` 原子持久化原会话绑定）+ [index.ts](../../../../../server/index.ts#L12729)（传入可信 `threadId` 与 `turnId`） | ✅ 独立复验 Control A + A1–A3 全通过；跨线程盗用 `selectionId`、切 Bob 后省略 ID、重启后 `trip-1` 改绑 Bob 均拦停，旧版 `{}` 发现不受无关 `travel.fill` 干扰 |
| **2. 连接器升级放宽范围后旧失败被重新解释为可切换；未知显式 `selectionId` 误回落最近选路（B1/B2）** | [app-fallback.ts](../../../../../server/connector-packages/app-fallback.ts)（`originSource` 与 `originCap` 严格优先冻结的 `recordedOrigin` 快照，绝不用升级后连接器重解释旧失败；透出 `originExecutionFailed` 区分实败与仅加载）+ [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（分离 `failedFallbackOrigins` 与 `loadedFallbackOrigins` 防后续仅加载覆盖实败记录；显式传入未知/过期/不匹配 `selectionId` 立即 Fail-Closed） | ✅ 独立复验 B1–B2 通过；升级 MCP 为 `all-company` 并确认加载后，原 `assigned` 失败仍拒切换且 `originExecutionFailed=true`，未知 ID 直接拒收 |
| **3. 异步 MCP `tools/list` 期间断连或停用 Skill，在途响应仍返回旧工具与旧正文（G1/G2）** | [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（`inspectAppMcpToolSchemas()` 返回与异常后均重跑 `loadCapability()` 核对 `key/instanceId/grantInstance/connectionEpoch/packageSha256` 与 `activeMcp.valid()`，任何断连/撤权/切换即刻丢弃整包；生效技能严格取复核后的 `fresh.skills`） | ✅ 独立复验 Control G + G1–G2 通过；断连/撤权返回 `ok=false` 与空工具/空技能/无 `selectionId`，停用自定义技能立即移除正文 |
| **4. 纯 Skill 在 Step 1 发现结果缺失可调用 `skillId` 与简介（D）** | [app-router.ts](../../../../../server/connector-packages/app-router.ts)（`OverviewSkillSummary` 新增 `skillId` 与 `description`，`renderManagedAppsPromptOverview()` 输出 `skillId=<id>: <desc>`，不暴露内部五元键与 `SKILL.md` 正文） | ✅ 独立复验 D 通过；仅凭 `overview` / `promptOverview` 即可拿到 `policy-note-q7` 并经 `load-skill` 加载正文 |
| **5. 签名 MCP `inputSchema` 打包后静默丢弃 `$defs` / 局部引用定义（G3）** | [app-catalog.ts](../../../../../server/connector-packages/app-catalog.ts)（`toolInputSchema` 改用 `z.strictObject` 保留 `$defs` 与 `definitions`，递归校验全部本地 `#/$defs/...` 与 `#/definitions/...` 目标存在性、最大深度 16 及 8KB 体积，显式拒收悬空/外链 `$ref`、`$dynamicRef` 与未支持关键字）+ [app-mcp.ts](../../../../../server/connector-packages/app-mcp.ts)（远端拉取 Schema 同样走 `toolInputSchema` 校验） | ✅ 独立复验 G3 通过；`#/$defs/TripId` 与 `#/definitions/DateRange` 经签名打包与 Step 2 完整保留，悬空/外链/未支持结构在校验期报错拒收 |

---

## 四、第三轮专项复审 5 组问题收口对照（2026-12-26）

| 复审问题 | 根因修复位置 | 独立复验与正式回归结论 |
| --- | --- | --- |
| **1. 不同对话的旧版 `{}` 发现与两步选路相互影响（A1/A2/A3）** | [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（统一 `scopeKeyFor(turn)`：`legacyDiscoveryByScopeKey` 与 `latestStep2SeqByScopeKey` 按可信对话隔离；执行前与 `valid()` 内始终核验旧版发现的 `instanceId / accountIdentity / grantInstance / connectionEpoch / packageSha256`；同作用域新鲜 `{}` 发现可覆盖省略 `selectionId` 的隐式选路，显式 `selectionId` 始终严锁工具范围） | ✅ 独立复验 Control A + A1–A3 全通过；B 刷新 `{}` 后 A 仍拒进入 Bob 分区，B 加载填单不干扰 A，同对话同回合 `{}` 后可查且原 `fill` 的 `selectionId` 仍拒查 |
| **2. 同时指定连接方式与原会话时丢失账号及来源约束（B1/B3）** | [app-router.ts](../../../../../server/connector-packages/app-router.ts)（将 `sessionBinding` 核验前置并与 `explicitConnectorId` / `explicitType` 联合校验，绝不因显式选路绕过原会话账号/实例/连接器锁且保留 `sessionId`；跨公网/企业源重名且省略 `source` 时在全部选路分支统一 Fail-Closed） | ✅ 独立复验 B1 + B3 全通过；同时验证 `explicitConnectorId` 与 `explicitType`，切 Bob 或同名公网源均无法越权切走企业源 Alice 原会话 |
| **3. 不同对话失败记录相互覆盖与跨线程 `selectionId` 借用（C1/C2）** | [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（失败切换显式 `selectionId` 与执行入口一致核对 `(selectedOrigin.threadId ?? "") === (turn.threadId ?? "")`；`failedFallbackOrigins` / `loadedFallbackOrigins` 按 `(turnScope, threadScope)` 隔离存储，同线程多回合冲突失败标为 `ambiguous` 强制提供 `selectionId`，未记录失败的第三方对话 Fail-Closed） | ✅ 独立复验 Control C + C1–C2 全通过；A 省略 ID 与借用 B 的 ID 均保持 `allowCrossWayFallback=false`，未参与线程 C 与同线程多回合冲突均 Fail-Closed |
| **4. 持久化会话绑定文件截断损坏后丢失旧会话保护（B2）** | [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts) + [app-router.ts](../../../../../server/connector-packages/app-router.ts)（`managed-app-sessions.json` 原子双写 `.bak` 备份；主文件解析失败时保留 `.corrupt` 并从 `.bak` 自动恢复；主备均损坏时置 `sessionRegistryDegraded=true`，拒绝恢复受影响 `sessionId` 续聊且普通无 `sessionId` 新对话仍可用） | ✅ 独立复验 Control B + B2 全通过；单主文件截断自动由 `.bak` 恢复拦截 Bob，主备双损亦拒绝 Bob 且不影响新对话 |
| **5. 非字符串 `$ref: null` 等畸形参数引用通过打包签名（E1）** | [app-catalog.ts](../../../../../server/connector-packages/app-catalog.ts)（`validateSchemaRefsAndDepth` 改为按属性存在性检查 `$ref` / `$id` 类型与非空、拒绝嵌套 `$defs`/`definitions` 及动态引用关键字，签名包与 `inspectAppMcpToolSchemas()` 远端补录共用同一校验） | ✅ 独立复验 Control E + E1 全通过；`$ref: null / 123 / {}`、`$id: null`、嵌套 `$defs` 在打包期与在线 `tools/list` 均拦截 |

---

## 五、第四轮专项复审 4 组问题收口对照（2026-12-26）

| 复审问题 | 根因修复位置 | 独立复验与正式回归结论 |
| --- | --- | --- |
| **A. 会话保存失败后，重试命中内存假成功及备份替换失败后重启未同步旧备份** | [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（`recordSelection()` 在提交内存与返回 `selectionId` 前先原子写入主备双文件并维护 `sessionRegistryDirty`；`loadSessionRegistry()` 启动时以 `sessionRegistriesEqual()` 比对主备绑定内容，备份缺失、损坏或落后时自动补写，失败则保持 `sessionRegistryDirty = true` 供重试补齐） | ✅ 独立复验 `rel028-p2-r4-review`（Control A + A）与终审补验 `rel028-p2-final-retry`（Control + A1 + A2）3/3 全通过；备份替换失败后先重启再重试，主备均含新会话，随后模拟主文件损坏从备份恢复仍拒绝 Bob |
| **B. 同一回合内两次不等价失败覆盖记录，当前回合省略 ID 给出错误切换建议** | [managed-apps.ts](../../../../../server/connector-packages/managed-apps.ts)（`recordFallbackOrigin()` 移除 `i > 0` 限制，在回合层与对话层统一执行范围冲突检测，不等价失败均标为 `"ambiguous"` 强制提供 `selectionId`，同范围重复失败不受影响） | ✅ 独立复验 Control B + B 通过；当前回合与下一回合省略 ID 均拒绝切换并提示 `selectionId`，带精确 ID 分别正确返回 `false`/`true` |
| **C. 停用企业源后，省略来源的自动选择与显式选择规则不一致** | [app-router.ts](../../../../../server/connector-packages/app-router.ts)（Step 3 在按可用性过滤前先校验 `allCandidates` 跨公网/企业源同名歧义，与 `sessionBinding` 及 `explicit` 分支完全一致） | ✅ 独立复验 Control C + C 通过；停用企业源后省略来源自动加载、显式连接器与显式方式均拒绝，显式指定 `public` 正常选 Bob |
| **D1/D2. 名为 `definitions` 的正常业务参数被误判为嵌套 Schema 定义** | [app-catalog.ts](../../../../../server/connector-packages/app-catalog.ts)（`validateSchemaRefsAndDepth` 改为 JSON Schema 语法感知遍历，区分 `properties` / `patternProperties` / `dependentSchemas` 字段名映射与真实子 Schema，保留 `definitions`/`$defs` 参数名，同时继续拦截真实嵌套定义与 `$ref: null`） | ✅ 独立复验 Control D + D1–D2 全通过；签名包校验与在线 `tools/list` 补录均完整保留 `definitions` 参数 |

---

## 六、实测命令与结果（全部在终审补修最终定稿后实跑）

| 验证批次 | 命令 / 范围 | 结果 |
| --- | --- | --- |
| **终审补验独立脚本（未改动，SHA-256 `b719e9fe...84b05e68`）** | `node --experimental-strip-types --test --test-reporter=spec .aibot-scratch/verify-tools/rel028-p2-final-retry.mjs` | ✅ **3 / 3 通过**（Control + A1 重启补齐旧备份 + A2 主损后双会话拒绝换号） |
| **前五份独立审核脚本全回归（均未改动）** | `r4`（`9b7c6b8a...cb69384`）+ `r3`（`fa64fde6...e2d2f336`）+ `r2`（`fc99a7d3...2ae14a2`）+ `r1`（`ffefdc8c...c20db73`）+ `p1-r5`（`de6c95ac...3241cfe`） | ✅ **51 / 51 通过**（合计 **54 / 54**） |
| **静态类型与 Lint** | `tsc -p tsconfig.server.json --noEmit` + `tsc -b` + `oxlint --deny-warnings`（21 份 P2 源码与测试） | ✅ **exit 0，0 warnings，0 errors** |
| **P2（6 套件 32 项）+ 全部 P1 + 代理/预算/护栏套件** | `vitest run` 25 份套件（含 `p2-review-round4`、`p2-review-round3`、`p2-review-round2`、`p2-routing-two-step`、`p2-managed-skills`、`p2-review-regressions`、`app-catalog`、`app-mcp`、9 份 `p1-*.test.ts`、`agents-tool-groups`、`agents-catalog-wire`、`agents-proxy`、`turn-prompt-budget`、`file-size-ratchet`、`comment-history`、`verification-docs`、`preflight`） | ✅ **25 / 25 文件通过，485 / 485 用例通过** |
| **隔离主服务进程、`REL015` 预算与既有技能回归（非沙箱）** | `vitest run` `managed-apps.test.ts`（3/3）+ `enterprise.test.ts`（6/6，1 缺 OpenSSL 跳过）+ `context-budget.e2e.test.ts`（3/3）+ `skills.test.ts`（77/77） | ✅ **4 / 4 文件通过，89 通过 / 1 缺 OpenSSL 跳过** |
| **真实 Chrome CDP 与 Web E2E** | `AI_BOT_CDP_E2E=1` `vitest run server/browser/cdp/p0a-open-web-isolation.test.ts server/connector-packages/web.e2e.test.ts` | ✅ **2 / 2 文件通过，3 / 3 用例通过** |

---

## 七、明确剩余范围（尚未开始）

1. **P2 专项审核与交接**：终审通过。六份原独立脚本 54/54，31 套 Vitest 578/578，其中隔离服务使用 Git 自带 OpenSSL 完成 HTTPS 回归。见 `.aibot-scratch/verify-evidence/rel028-p2-approval.md`。办理 `pnpm release:handoff`。
2. **后续阶段未开工**：`P3`（动态 MCP 收编统一审批、`ApprovalBinding` 12 字段冻结与协议域名防线）、`P4`（渐进开放式 `Web-A/B/C` 与 Electron `PaneBackend` 实窗拦截）、`P5`（B+ 动态授权界面、Bot 技能页与 `REL027` 更新计数对齐）均未开始。
3. **未包含的外部与发行门禁**：未执行完整 Windows 8 分片 CI、正式安装包安装/升级验证，未发布主程序，未修改公网 `ai_bot_connectors` 或企业内网 OpenX `connector_pages` 生产目录。
