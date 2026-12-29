# REL027 · 侧边栏连接器更新提示与快览升级隔离验收记录

## 仅在有更新时显示快览

2026-12-29 · 本地 dev 隔离验证。下面的结果取代旧版本关于无更新和离线快览的预期。

| 场景 | 旧预期 | 新预期与保留行为 | 验证 |
| --- | --- | --- | --- |
| 全部最新、首次检查或离线且无更新 | 悬停或聚焦可能弹出说明 | 不弹卡片，不因悬停查询网络环境。点击仍打开全部应用 | 侧栏 DOM 和隔离 Chrome 通过 |
| 有更新或正在升级 | 提供快览和进度 | 保留角标、进度、刷新和原有跳转。最后一项清除且升级结束时收起 | 侧栏、应用面板和批量升级测试通过 |

使用模拟更新源和真实侧栏按钮，在无头 Chrome 中分别检查展开和折叠布局，确认有更新时向上或向右显示，清零时无需移开鼠标。检查中和键盘聚焦由 DOM 用例覆盖。侧栏、面板、更新状态、语言和选测共 9 个测试文件 252 项通过，网络环境 8 项通过。前端类型、范围 lint 和语言目录检查通过。

仅调整宿主侧栏，不改连接器包、后台检查、权限、数据或打包依赖。未在真实环境安装升级，完整 Windows 回归和发布另验。

## 历史验收

[v0.4.0-rc.2](../../shared/rel002-release-and-issue-workflow/release-v0.4.0-rc.2-20261228.md#rc-发行结果) 修复公网环境下企业更新源不可达时的侧栏误报。

[v0.4.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) 已发布 Windows 预发布版，通过[完整回归](https://github.com/zhshenry/ai-bot/actions/runs/52040900992)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52047826701)和两条升级验收。企业部署、连接器分发与厂商账号联调单独验收。

2026-12-25 · 状态：**本地开发与隔离验证通过（已随 RC 发布）** · 入口：[proposal.md](proposal.md) · 任务清单：[tasks.md](tasks.md)

> 本记录仅覆盖本地开发分支 `dev` 上的隔离单元测试、DOM 交互测试、静态守卫与隔离预览页无头 Chrome 真渲染验收；不包含完整 Windows CI 矩阵、真实公网/内网签名目录更新实测或公开安装包验收。

---

## 1. 实现清单

- **共享更新状态与路由意图桥**：[src/lib/connector-updates.ts](../../../../src/lib/connector-updates.ts)
  - `summarizeConnectorUpdates` 复用 `availableUpdate(status, connected)` 严格按产品去重，覆盖公网/企业内网已安装与存量活跃连接器及动态托管应用 `source.update`，排除未安装且未连接应用。
  - `refreshConnectorUpdates` / `useConnectorUpdatesMonitor` 仅发只读元数据查询（绝不静默调用 `prepare`/`install`），遵守 `60s` 自动冷却、离线指数退避（`65s / 195s / 445s`）、`online` 与 `visibilitychange` 恢复；非本机 owner/admin（`403`）静默记为不支持而不误报离线。
  - 订阅 [BatchUpgrade.tsx](../../../../src/components/BatchUpgrade.tsx) 全局 `useSyncExternalStore` 后台批量状态，升级结束后自动刷新扣减；同时由 [PluginsPanel.tsx](../../../../src/components/PluginsPanel.tsx) 在目录就绪与单项更新后实时同步，保证与顶栏 `可更新 N` 完全一致。
  - 提供 `setPendingPluginsIntent` / `usePendingPluginsIntent` 路由意图桥（无需增大 `src/state/store.tsx`），支持打开弹窗直接落到「可更新」筛选、直达指定应用详情或直接唤起 `BatchUpgrade` 确认/进度弹窗。
- **侧边栏蓝环角标与悬浮快览**：[src/components/SidebarConnectApps.tsx](../../../../src/components/SidebarConnectApps.tsx)、[src/components/SidebarConnectorUpdatePopover.tsx](../../../../src/components/SidebarConnectorUpdatePopover.tsx)、[src/components/SidebarSimpleRail.tsx](../../../../src/components/SidebarSimpleRail.tsx)
  - 严格保持 `36×36`（`size-9`）圆形占位不变；`1–9` / `9+` 渲染 `1.5px` 主题蓝细环 + `ring-panel` 镂空角标；后台升级中切换为旋转微章；离线或无更新保持平静默认圆按钮（零红点误报）。
  - Popover 通过 `createPortal` 固定定位与视口夹紧，实现 `180ms` 悬停延迟、`220ms` 移出桥接、键盘聚焦展开、`Esc` 收起还焦、点击外部关闭、触屏免悬停直达；折叠窄栏（`rail`）向右越过侧栏边线弹出且带桥接热区。
- **应用面板与批量升级联动**：[src/components/BatchUpgrade.tsx](../../../../src/components/BatchUpgrade.tsx)、[src/components/ProductSources.tsx](../../../../src/components/ProductSources.tsx)、[src/components/PluginsPanel.tsx](../../../../src/components/PluginsPanel.tsx)
- **多语言与共享预览**：[src/locales/en.json](../../../../src/locales/en.json)、[src/locales/zh.json](../../../../src/locales/zh.json)、[src/locales/source-hashes.json](../../../../src/locales/source-hashes.json)、[dev/previews/sidebar-connector-updates.html](../../../../dev/previews/sidebar-connector-updates.html)、[dev/previews/sidebar-connector-updates.tsx](../../../../dev/previews/sidebar-connector-updates.tsx)

---

## 2. 自动化测试与静态守卫

| 检查项 | 范围 | 结果 |
| --- | --- | --- |
| 单元与去重测试 | `src/lib/connector-updates.test.ts`（9 用例：产品去重、未安装未连接过滤、动态应用、离线/部分离线、只读轮询与 `force`、面板同步扣减、意图桥） | 通过（9/9） |
| 侧边栏组件 DOM 测试 | `src/components/SidebarConnectApps.updates.dom.test.ts`（7 用例：`0/1/3/12(9+)`、`180ms/220ms` 延迟与桥接、触屏免悬停、键盘聚焦/`Esc` 还焦/外部点击、路由意图、离线无红点、后台升级微章与窄栏向右定位、中英文） | 通过（7/7） |
| 应用面板意图联动测试 | `src/components/PluginsPanel.updates-intent.dom.test.ts`（3 用例：「可更新」筛选直达与计数同步、单条应用详情直达、`openBatchUpgrade` 自动打开批量确认弹窗） | 通过（3/3） |
| 既有回归套件 | `SidebarConnectApps.{test,dom.test}`、`BatchUpgrade.dom.test`、`PluginsPanel.{native.test,test}`、`ConnectorPackage.dom.test`、`Sidebar.simple-layout.test`、`src/locales/` | 全部通过 |
| 静态守卫与构建检查 | `tsc --noEmit`（UI + Server）、`oxlint`（0 warnings / 0 errors）、`generate-locale.mjs --check`、`file-size-ratchet`、`store-read-ratchet`、`control-scale`、`Select.guard`、`copy-text.guard`、`touch-actions`、`comment-history` | 全部通过 |

---

## 3. 隔离无头 Chrome 真渲染验收

验收脚本：`.aibot-scratch/verify-tools/verify-rel027-chrome.ts`（挂载真实组件预览 `dev/previews/sidebar-connector-updates.html`，视口 `920×640 @ 2x`）。所有场景 `console` 错误 `0`、水平溢出 `0px`、按钮占位恒定 `36×36px`、用户名宽恒定 `60px`、弹窗零裁切：

| 场景 | 皮肤 / 语言 | 状态与定位指标 | 留存证据 |
| --- | --- | --- | --- |
| 有 3 项更新 + 主程序蓝圈同框 | Daylight / 中文 | `state=updates` · 角标 `3` · `placement=top` · `popRect=(8, 318, 268×260)` | [daylight-zh-updates-main.png](evidence/daylight-zh-updates-main.png) |
| 12 项更新（`9+` 截断） | Midnight / 中文 | `state=updates` · 角标 `9+` · 前 3 条 + 另有 9 项 · `popRect=(8, 296, 268×282)` | [midnight-zh-9plus.png](evidence/midnight-zh-9plus.png) |
| 后台批量升级中 | ONOSAN Mist / 中文 | `state=updating` · 旋转微章 · 进度 `1/3 (33%)` · `popRect=(8, 415, 268×163)` | [onosan-zh-updating.png](evidence/onosan-zh-updating.png) |
| 折叠窄栏（`92px`） | Daylight / 中文 | `state=updates` · `placement=right` · `left=99`（越过 92px 边线零遮挡） | [daylight-zh-rail.png](evidence/daylight-zh-rail.png) |
| 英文更新快览（头栏无截断） | Daylight / English | `state=updates` · `Connector updates` + `Keeps accounts & bindings` 完整显示 | [daylight-en-updates.png](evidence/daylight-en-updates.png) |
| 英文离线态 | Daylight / English | `state=idle` · 无红点/无角标 · 离线说明 + `Retry check` / `Open apps` | [daylight-en-offline.png](evidence/daylight-en-offline.png) |
| 无更新平静态 | Daylight / 中文 | `state=idle` · 无蓝环/无角标 · 用户名 `60px` 零位移 | 指标已校验（见 `summary.json`） |

---

## 4. 尚未完成项（明确分离）

- [DESIGN.md](../../../../DESIGN.md) 已获用户明确授权并写入侧边栏蓝环更新提示与悬浮快览视觉规范。
- 完整 Windows CI 回归、真实公网/企业内网签名目录更新实测及正式安装包验收留待发版阶段单列执行。

## 按网络区分更新提示

2026-12-27 · RC1 后本地修复，尚未发布。

- 公网目录有正常结果且仅企业源网络不可达时，只在用户悬停或聚焦后读取现有网络状态。内网显示企业连接器检查失败，公网、检测中或无法确定环境时收起快览，避免误报离线或全部最新。点击仍打开应用。
- 单独的公网源故障显示公网提示。两个源均失败、来源未知或企业目录验签、证书、有效期异常时保留失败提示。已有可用更新和升级进度优先。保留后台重试、手动检查及 OpenX 直连。
- 原实现上 4 个新增用例均复现问题。修复后更新摘要、侧栏及应用面板 3 组共 26 项通过。TypeScript、范围 oxlint 和双语目录校验通过。隔离 Chrome 使用真实侧栏组件及模拟目录与网络状态，核对 11 个状态点，包括公网 → 内网 → 公网、已安装 CodeHub、单源及双源失败、验签失败、更新、全部最新和点击打开应用。
- 未执行真实 VPN 切换、生产目录联调、安装升级或 Windows 全量 CI。
