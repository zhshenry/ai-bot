# REL028 · 应用通用能力组合与动态化架构升级

[v0.4.0-rc.7](../rel002-release-and-issue-workflow/release-v0.4.0-rc.7-20261230.md#rc-发行结果) 已发布 Windows 预发布版。主程序包含应用详情、按来源查看历史和连接器字段映射支持。16 个本机连接器包的签发与分发独立进行。

第 6 步已在 dev 实施，见[逐应用对比、取舍和升级边界](design/application-migration.md)及[隔离验证和待验项](evidence/application-migration-dev.md)。下文版本记录按当时的发布范围保留。

[v0.4.0-rc.6](../rel002-release-and-issue-workflow/release-v0.4.0-rc.6-20261229.md#rc-发行结果) 已发布 Windows 预发布版。六类连接方式的公共框架已用于 Codex 桌面与 CLI，其他应用仍待逐项迁移。未改动连接器包，真实账号登录另验。

## Codex 连接能力与历史预览

详情弹窗固定返回、关闭、应用信息、连接器管理和连接方式页签。只有页签下方从「连接能力」开始的内容滚动。切换桌面客户端和命令行工具后从新页签顶部开始，窄窗下也能访问连接设置和管理菜单。

桌面客户端沿用原四行卡片，展示任务派发、会话管理、会话续聊和任务跟踪。派发和续聊标注侧栏当前 Bot 的授权，跟踪合并当前对话的后台任务和可核实的桌面主会话。命令行工具保留原有四项。

点击桌面端「查看会话」或命令行工具「会话历史」打开只读弹窗，按需读取最近一页主会话。弹窗保留搜索、刷新、加载更多和核对原生历史，不提供绑定、改名或续聊等管理操作。原有绑定、Bot 授权和其他应用的管理入口保持不变。见[交互与数据范围](design/connection-templates.md#codex-详情的四项能力)、[任务](tasks.md#连接方式模板实施顺序)和[本地验证记录](evidence/codex-detail-dev.md)。尚未完成真实独立窗口验收，未发布。

## 应用详情与连接方式模板

**第 5 步已在本地接入 Codex 桌面客户端和命令行工具。** [开发验证与边界](evidence/connection-templates-dev.md)。其他应用留在原有流程，逐项迁移另验。 以 Codex 为样板，统一应用头部与页签，按桌面客户端、命令行工具、网页版、MCP 服务、开发接口（API）和本地服务（Local）复用连接流程与设置。各应用声明实际能力和厂商差异，保留既有账号、授权和任务隔离。

[连接方式统一高保真](prototype/connection-templates/index.html#apps) · [评审与复验记录](evidence/connection-templates-review.md) · [设计方案与样例](design/connection-templates.md) · [六步实施与验收](tasks.md#连接方式模板实施顺序) · [Codex 登录样板](../rel006-native-cli-and-desktop-connections/proposal.md#codex-命令行工具登录)

设计稿统一维护上述原型及同目录依赖。[接口配置](prototype/connection-templates/index.html?settings#api-ready)与[令牌认证的 MCP 服务](prototype/connection-templates/index.html?settings#mcp-token)共用地址与令牌编辑弹窗。模型选择已选用[浅底选择区](design/connection-templates.md#模型选择)。[运行概览与历史会话](design/connection-templates.md#运行概览与历史会话)按能力复用。本轮不新增多账号管理。重新登录时账号不符、模型不可用及安装中断的[处理选择](design/connection-templates.md#交互边界与处理选择)已纳入离线原型。

## 已有版本与阶段记录

[v0.4.0-rc.2](../rel002-release-and-issue-workflow/release-v0.4.0-rc.2-20261228.md#rc-发行结果) 包含兼容版本选择与网页版应用增强 BETA 设置。公网签发和内网部署另验。

0.4.0-rc.2 候选将公网版本选择收敛到一个签名目录，继续为旧客户端生成原地址的兼容清单。BETA 页新增「启用网页版应用增强能力」，使用自研 Chrome 时默认开启。[分发与验证范围](evidence/rc2-distribution.md)。

[v0.4.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) 已发布 Windows 预发布版，通过[完整回归](https://github.com/zhshenry/ai-bot/actions/runs/52040900992)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52047826701)和两条升级验收。企业部署、连接器分发与厂商账号联调单独验收。

2026-12-27 · **P1 已通过独立终审并完成 `pnpm release:handoff` 交接；P2 已通过独立终审，P3–P5 已本地实现并隔离验证**（已按授权更新 [docs/standards/connectors.md](../../../standards/connectors.md#L8) 第 4 条，完成 `P1` 能力模型/多目录兼容与续签/B+ 授权与落盘迁移及正式交接，见 [P1 验收与交接记录](evidence/p1-implementation-verification-20261225.md)；完成 `P2` 完整自然语言描述分离、确定性五步调度、失败切换红线、两步按需加载与五元来源键双层托管 Skill，见 [P2 验收记录](evidence/p2-implementation-verification-20261226.md)；[P3 统一审批与来源验证](evidence/p3-approval-and-origins.md)、[P4 浏览器验证](evidence/p4-web.md)、[P5 应用与授权](evidence/p5-apps.md)见各分项记录，阶段交接以实际回执为准，内网生产部署另行验收）。适用范围：Windows 个人主机的跨界面与服务能力（五层应用能力模型、公网 6 文件 / 内网 5 文件目录演进与防降级、三轴状态与能力级可用性、多 Bot B+ 授权与无感迁移、五元来源双层托管 Skill、动态 MCP 统一审批、渐进开放式 Web 与「应用 / Bot 技能」界面）。

- 技术规格：[spec.md](spec.md)
- 分阶段任务与专项验收门禁：[tasks.md](tasks.md)
- 离线交互高保真原型（已合入 B+ 与两轮评审修复）：[应用通用能力组合高保真原型](prototype/app-capability-composition/index.html)
- 关联需求：[REL007 按应用组织连接器](../rel007-domestic-app-catalog-and-im-channels/application-catalog-v3.md)、[REL012 聊天修改后的任务授权](../rel012-routine-scheduling-alignment/proposal.md#聊天修改后的任务授权)、[REL015 数据工具按需发现](../rel015-prompt-and-tool-context-budget/proposal.md)、[REL019 内置浏览器接管与表单保护](../rel019-tool-approval-and-file-protection/proposal.md)、[REL025 本机 AI 应用连接能力对标与调度体验升级](../rel025-native-agent-connection-parity/proposal.md)、[REL026 应用详情重排](../../desktop/rel026-app-detail-connection-status/proposal.md)、[REL027 侧边栏连接器更新提示](../../desktop/rel027-sidebar-connector-update-indicator/proposal.md)。

**排期与解耦关系（2026-12-25 终版确认）**：`REL025 0A/0B` 与 `REL027` 已完成本地开发与隔离验收（未发布）；`REL028` 采用解耦并行路线——`P0-A`（浏览器网络请求拦截验证）仅前置 `P4` 开放式 Web，不阻塞 `P0-B → P1 → P2 → P3 → P5` 主体开发；先稳定 `REL028` 公共能力与授权接口（并与 `REL027` 对齐组件更新计数与宿主 `reauthorize`），再推进 `REL025` 剩余的 `Agent 1`–`Agent 11` 逐站改造。

---

## 一、第一性原理：五层能力模型与四概念解耦

用户连接应用是为了完成业务目标（查邮件、改代码、交报销），通常不关心底层协议。REL028 确立五层核心抽象：

| 核心问题 | 抽象层 | 职责边界 | 示例 |
| --- | --- | --- | --- |
| 用什么系统 | **应用（App）** | 组织展示与共享应用描述 | WeLink、Codex、报销系统 |
| 做什么业务 | **能力（Capability）** | 授权、调度、审批、可用性判断与 Skill 依赖的统一原子单位 | `mail.search`、`expense.fill`、`expense.submit` |
| 通过什么执行 | **连接方式（Connector）** | 具体协议通道与完整独立能力描述 | `cli`、`desktop`、`mcp`、`web`、`api` |
| 应该怎么操作 | **技能（Skill）** | 软性操作规范与业务方法论 | 网页填单指南、发票上传指南、PR 审查模板 |
| 谁能做、做到哪步 | **授权（Grant）** | Bot × 连接方式 × 连接实例 × 明确能力快照 | 财务审核助手可查询填写，不可上传和提交 |

界面与心智明确**四个相互独立、互不替代的概念**：**连接**（应用详情）· **授权**（B+ Bot 授权）· **审批**（Bot 三档 + 宿主强制保护）· **Skill**（Bot 技能页）。

### 核心第一原则

> **单独安装时能力完整，多种连接时能力互补，能力重叠时按需选择。**

- 每个连接器必填独立完整的自然语言 `description` 与结构化 `capabilities`（绑定到具体工具或端点，未归属工具默认不暴露），允许不同方式能力重叠；取消强制 `role`，保留可选 `routingHint`，`priority` 仅作可选用户本地偏好；版本与 ID 复用现有签名 Manifest。
- **保留完整描述与实际授权范围分离**：不要求开发者维护两套描述；运行时保留完整应用与连接器自然语言描述，同时附带当前 Bot 已授权且可用的能力清单与执行限制（未授权工具 Schema 绝不暴露，引导用户授权而非谎称应用不支持），已授权工具的详细参数仍按两步按需加载以兼顾 `REL015` 上下文预算。
- **低门槛零代码接入目标（第一性核心验收标尺）**：标准 MCP、简单 Web 与纯 Skill 应用只需配置 `app.json` + `connector.json` + `SKILL.md` 即可接入，无需为单个应用修改主程序。正式开发须准备一个**主程序此前完全不认识的独立测试应用**贯穿 `P1`–`P5` 验收：主程序零新增应用枚举、零专属授权组件、零专属提示词、零专属下载逻辑即可自动跑通展示、能力描述、账号管理、Bot 授权、模型调度、审批与版本更新全闭环。存量老应用通过「宿主内建能力映射表 + 缺省推导回退」渐进兼容，无需一次性全量整改。

---

## 二、已拍板的关键架构决策（两轮评审定稿）

### 1. 多 Bot B+ 授权、可选账号权限上限与新增能力二次确认
- **最终可执行能力公式**：`连接器声明的能力 ∩ 账号实际权限 ∩ Bot 已授权能力 ∩ 宿主及渠道允许的能力 ∩ 当前运行环境可用能力`。
- **可选标准账号权限声明（不提高接入成本）**：连接器可通过可选标准接口上报 `accountPermission: "allowed" | "denied" | "unknown"`，同时宿主「保险库凭据」提供通用可选 `readOnly?: boolean` 标签（零应用专属代码）。严格判定优先级：**保险库只读限制 → 账号明确拒绝 → 账号明确允许或未知 → Bot 授权及宿主审批**（连接器上报不可覆盖用户设置的保险库只读上限）。已知 `"denied"` 作为硬上限（UI 置灰提示「账号不支持」，「完整使用」快捷档与运行时均不可突破）；`"unknown"` 允许按 Bot 与宿主策略配置，执行时由远端服务校验并准确提示权限不足。
- **B+ 业务能力优先视图**：收起态一行快捷档（`未授权 / 仅查询 / 完整使用 / 自定义`，仅作当次快照写入，绝不存动态 `"full"`；切换快捷档若涉及新增能力或权限扩大须弹一次集中确认，缩权或只读切换直接生效）；展开默认按「业务能力」二态勾选（同账号重叠能力合并、部分启用呈**半选态 `⊟`**、异账号不合并、新增连接方式不自动扩权）；按需展开「连接方式与账号」及「按连接方式单独设置能力」；授权页不放 Skill 开关。
- **新增能力全入口统一二次确认**：升级新增能力默认不勾选；无论从「查看并授权新增能力」按钮、业务能力列表勾选框还是「按连接方式单独设置」进入，首次授予升级新增能力均走统一确认框（精确绑定 `(botId, appId, connectorId, instanceId, capabilityId)`，同时影响多个连接方式时明确列出，绝不误恢复其他连接方式或其他账号已撤销能力）；已有普通能力的勾选与取消立即生效；切换快捷档（如「仅查询」）不得无意清除新增能力的待确认提示。
- **单账号锁定与按态失效恢复**：单账号仅首次授权默认选用，之后严格锁定该 `instanceId`；原账号失效时按实际情况提供准确恢复动作（默认账号即本账号且无其他有效账号时显示「重新登录」，存在其他有效默认账号时显示「改绑默认账号」，存在多个有效账号时显示「选择其他账号」，全部账号失效时显示「重新连接」），并在确认提交瞬间复核目标账号仍有效且非原失效账号（若中途失效则终止改绑保留原配置）；改绑仅作用于目标单个连接实例，同一账号正常刷新凭据延续原有效授权。受限渠道（访客 / 外部 IM）硬上限仅只读、禁入共享实例。
- **浏览器三字段独立分区**：明确区分 `accountIdentity`（业务账号，可相同）、`instanceId`（独立模式下按 Bot 分别创建）、`browserProfileId`（独立模式下各自独立的数据分区，仅用户显式选共享模式时才复用），纳入 `P0-A` 真实隔离验证。

### 2. 三轴状态、能力级可用性、审批三档策略与审批绑定冻结
- **三轴状态**：拆清 **安装态**（`uninstalled | installed | builtin`）× **启停态**（`enabled / disabled` 休眠保留授权）× **连接态**（`connected | logged-out | expired | disconnected`），所有页面与调度共用 `CapabilityAvailability`（含 `accountPermission`、支持单能力专属运行依赖、**未知依赖默认 Fail-Closed 判不可用**）。
- **审批三档 `ConfirmationPolicy` 与收编 `managed-apps.ts`**：沿用四类 `operation`（`read | write | outbound | transaction`），审批策略分 `inherit` / `required`（非 Full 确认，Full 免确认）/ `always`（全档位含 Full 必确认，宿主可上调、连接器不可降级宿主保护）；**审批绝不可突破授权上限**（仅授权查询的 Bot 不得经普通审批临时获得提交能力）；淘汰 [managed-apps.ts#L144](../../../../server/connector-packages/managed-apps.ts#L144) 私有逐次确认，统一收编至 `server/auto-approve.ts` 与统一聊天审批卡。
- **审批绑定冻结（`ApprovalBinding`）与防聊天阻塞**：审批发起时冻结 `approvalId / botId / source / appId / connectorId / instanceId / accountIdentity / grantInstance / connectionEpoch / packageSha256 / capabilityId / operationDigest` 全部 12 项；确认前全量复核，任一变化（断连、连接器升级、独立/共享浏览器实例切换、重绑账号、参数变化、撤销再重授）即单向流转为终态 `invalidated`（永不复活），并**立即解除聊天阻塞**提示重新发起。

### 3. 存量无感迁移、按能力差分摘要与卸载生命周期
- **按能力计算权限摘要**：每个能力独立计算 `capabilityPolicyDigest`（纳入 `tools`、`endpoints`、允许动作、涉及权限的参数范围与可访问资源范围；排除普通描述文案、图标、名称、布局与不改权限的实现修复）；升级时仅实际扩权的能力需重新确认，未变能力继续保留授权，定时任务不断联。
- **六态生命周期边界**：停用（休眠保授权） / 主动断开（清授权、提示恢复任务） / **主动卸载（删包并清除对应授权，重装须重新确认）** / 兼容升级（留授权） / **原位修复安装（校验通过保留有效授权）** / 卸载后重装（重新确认）。卸载严禁连带删除外部 CLI、桌面客户端、用户业务文件、共用保险库凭据、原有任务与历史记录、以及用户私有 Skill。
- **单连接器独立更新**：单个连接器更新只更新自身及其附属 Skill，不影响同应用下其他连接器的版本、长期授权或待决审批；应用级全部更新须由用户显式触发。

### 4. 双层托管 Skill（五元完整来源键 + 聚焦拆分）
- 底层统一以五元键 `(botId, source, appId, connectorId | "_app", skillId)` 存储启停状态、自定义副本来源、更新检测、断源预警与切回状态，彻底规避不同应用同名 Skill（如多个 `code-review`）冲突，界面保持清爽短名。
- 方式附属 Skill 随所属连接器打包、按可独立授权能力聚焦拆分（如 `expense-form` 与 `invoice-upload`），四重条件满足方注入；通道卡片内不设重复开关，按 Bot 开关与复制自定义统一收敛至 Bot 技能页；纯 Skill 应用第一版限定无外部应用依赖（禁跨应用依赖）。

### 5. 公网 6 文件 / 内网 5 文件目录兼容、自动续签与防降级
- **完整兼容公网 `connectors-v2.json`**：公网最多维护 6 份签名目录（`connectors.json`、`connectors-v2.json`、`applications.json`、`connectors-v3.json`、`applications-v4.json`、`connectors-v4.json`），企业内网维护 5 份（无需 V2）；同一次发布共用统一制品输入与全局撤销集 `revoked`，**完整保留公网 V1（`seq - 1`）与 V2（`seq`）历史序号兼容规则**（不强求所有历史文件序号相同）。
- **统一自动续签工具与环境分离执行**：提供统一的连接器目录自动续签工具，支持公网与企业环境配置化部署，共用续签逻辑和策略（每日检查、有效期 30 天、满 20 天自动续签、到期前 7 天失败告警、连接器未变无需重打包），各自独立保管私钥、执行签发、发布（GitHub vs OpenX）及回读验证；覆盖全部在用签名目录，不新增用户界面。企业本地 `file:` 白名单（[download.ts#L47](../../../../server/connector-packages/download.ts#L47)）同步放行 V4 文件。
- **单调水位防降级与双源独立状态**：公网源（`public`）与企业源（`enterprise`）**各自独立持久化**单调水位 `highestSeenCatalogVersion`（`0 | 1 | 2 | 3 | 4`，公网升级 V4 绝不影响仍在 V3 的企业源）——从未接受过目录时按兼容顺序尝试（公网 V4 → V3 → V2 → V1；企业 V4 → V3 → V1）；一旦成功接受 V2，后续仅允许 V2 / V3 / V4（**严禁回退 V1**）；接受过 V3 仅允许 V3 / V4；接受过 V4 仅允许 V4 及后续兼容版本；签名失败、序号回退、两份 V4 不一致、目录过期均拒绝不回退；V4 已撤销不可借旧目录恢复。（修改 [docs/standards/connectors.md#L8](../../../standards/connectors.md#L8) 规则前须另行说明影响并获明确授权。）

### 6. 协议域名策略、渐进开放式 Web（`Web-A / B / C`）与 `REL027` 协同
- **协议与域名**：允许 `https://` 与 `http://`（`http://` 弹窗高亮明文协议提示；禁非 HTTP(S)、禁 URL 账密、禁未声明跨站重定向）；企业源在 `builtInEnterprise` 预设根域后缀边界（`AI_BOT_ENTERPRISE_APP_ORIGINS` 取交集收紧），公网源走 Ed25519 签名 + 弹窗钉死 + **硬性防 SSRF 黑名单**（禁回环、私有网段与企业根域后缀）；Web 细分 `business / sso / asset` 三类域。
- **渐进开放式 Web（`P4`，复用现有浏览器，用户侧统一称「网页版」）**：保留现有固定表单（`web.ts`）共存；开放式 Web 按成熟度分三步放开——**`Web-A`**（注册、登录态、Skill 挂载、站点访问与只读查询）→ **`Web-B`**（多页导航、复杂表单填写与动态页面操作）→ **`Web-C`**（文件上传、写操作识别、业务提交审批与结果核验）；不重造浏览器、不加用户侧模式选择按钮，无法可靠判断影响时暂停并交用户接管。
- **`REL027` 协同**：侧边栏按应用计数，应用详情按组件（连接器 + 应用级独立 Skill）计数，附属 Skill 不额外计数；`reauthorize` 与 `addedCapabilities` 由宿主基于权限摘要返回。

---

## 三、解耦开发路线与交付状态

```text
P0-A 浏览器网络拦截验证 ───────────────────────────┐
                                                   ↓
P0-B 存量迁移验证 → P1 (能力/目录/授权迁移) → P2 (调度/Skill) → P3 (MCP/域名) → P4 (Web-A/B/C)
                     │                        │
                     └────────────────────────┴──────→ P5 (B+ 主体 UI 与 REL027 对齐)
```

- [x] 2026-12-25 · 完成四轮评审与终版技术方案定稿（[proposal.md](proposal.md)、[spec.md](spec.md)、[tasks.md](tasks.md)）。
- [x] 2026-12-25 · 完成离线高保真原型 [index.html](prototype/app-capability-composition/index.html) 全部交互问题修复与本地 DOM/脚本验证（原型验证与正式运行时隔离验证分开记录）。
- [x] 2026-12-25 · 完成 [P0-B 存量授权与定时任务迁移验证](evidence/p0b-migration-spike-20261225.md) 与 [P0-A 真实 Chrome 网络拦截与独立分区隔离验证](evidence/p0a-browser-spike-20261225.md)（隔离夹具 Spike，未改动主程序源码）。
- [x] 2026-12-25 · 按用户明确授权更新 [docs/standards/connectors.md](../../../standards/connectors.md#L8) 第 4 条，完成 `P1` 本地开发、`acme-travel` 零主程序代码未知测试应用夹具与 5 份正式自动化回归套件（含 P0 转化），隔离验收通过（见 [P1 验收记录](evidence/p1-implementation-verification-20261225.md)）。
- [x] 完成 P1、P2 终审和 P3–P5 本地开发与专项验证。
- [ ] 完整 Windows CI、安装包新装和覆盖升级、企业内网 OpenX 联调与授权发布。

2026-12-27 · 与应用独立升级联测。后台检查只读清单，确认前按需预览变更。[联合验收与兼容范围](../rel025-native-agent-connection-parity/evidence/rc04.md)记录联测及外部待验项目。
