# REL027 · 侧边栏连接器更新提示与快览升级任务清单

[v0.4.0-rc.7](../../shared/rel002-release-and-issue-workflow/release-v0.4.0-rc.7-20261230.md#rc-发行结果) 已发布 Windows 预发布版。侧栏应用入口只在有连接器更新或升级进行中时显示悬浮快览。

[v0.4.0-rc.2](../../shared/rel002-release-and-issue-workflow/release-v0.4.0-rc.2-20261228.md#rc-发行结果) 修复公网环境下企业更新源不可达时的侧栏误报。

[v0.4.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) 已发布 Windows 预发布版，通过[完整回归](https://github.com/zhshenry/ai-bot/actions/runs/52040900992)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52047826701)和两条升级验收。企业部署、连接器分发与厂商账号联调单独验收。

2026-12-25 · 状态：**本地开发与隔离验证通过（已随 RC 发布）** · 入口：[proposal.md](proposal.md) · 交互原型：[prototype/index.html](prototype/index.html) · 隔离验收：[qa.md](qa.md)

> 开工前须运行 `pnpm release:status --development` 确认 `dev` 可写；改动不涉及连接器包内容时 `connectorImpact.distribution` 记为 `none`、`host: true`，不绕过更新前确认安全边界。

---

## 1. 数据层：轻量连接器更新摘要与后台进度同步
- [x] [按网络区分更新提示](qa.md#按网络区分更新提示)。分别验证公网、内网和网络切换，以及已安装企业连接器、目录校验失败和有可用更新的场景。RC1 后本地修复，待发版。
- [x] 抽离或复用跨界面共享的连接器更新摘要状态（合并公网/企业内网 `availableUpdate(status, !!connected)` 与动态托管应用 `source.update`，按产品去重严格对齐 `PluginsPanel` 顶栏 `可更新 N`，并汇总前三项元数据：`id`、`product`、`name`、`installed`、`available`、`changes`、`inUse`、`addedPermissions`、`reauthorize`），不将未安装且未连接应用计入提醒（[connector-updates.ts](../../../../src/lib/connector-updates.ts)）。
- [x] 后台检查复用既有 `server/connector-packages/catalog-refresh.ts` 指数退避、`packages.discovery`（内网 OpenX 发现重试）与 `preloadConnectedApps` 连接清单（绝不静默下载或安装）；直接订阅 `BatchUpgrade.tsx` 既有的全局 `batch`（`useSyncExternalStore`）状态以实时驱动底栏旋转微章与进度条，单项/批量完成后立即扣减计数，离线或检查失败时清零误报并保留离线错误态。
- [x] 通过轻量 `pendingPluginsIntent` 意图桥扩展应用面板直达路由（未增大 `store.tsx` 行数），支持从侧边栏一键打开「应用」弹窗并自动落到「可更新」筛选、直达指定应用详情，或直接唤起 `BatchUpgrade` 批量更新确认弹窗。

## 2. UI 与交互：方案 B（蓝环升级态 + 悬浮快览卡片）
- [x] 升级 `src/components/SidebarConnectApps.tsx`：保持 `36×36` 原占位与零位移；有更新时渲染 `1.5px` 主题蓝细环 + 右上角 `ring-2 ring-panel` 镂空描边数字角标（`1`–`9` / `9+`）；后台批量升级运行中切为旋转进度微章；全部完成后恢复平静白圆。
- [x] 实现悬浮 / 聚焦更新快览 Popover（[SidebarConnectorUpdatePopover.tsx](../../../../src/components/SidebarConnectorUpdatePopover.tsx)）：`180ms` 进入延迟防路过误弹、`220ms` 移出桥接允许鼠标平滑滑入点击、`Tab` 聚焦展开、`Esc` 收起并焦点回原按钮、点击外部关闭、触屏免悬停直达。
- [x] [仅在有更新时显示快览](qa.md#仅在有更新时显示快览)，保留待更新列表、刷新、查看全部、全部更新和后台升级进度。无待更新项且未在升级时，悬停与聚焦不弹卡片，点击打开全部应用。
- [x] 适配 `SimpleSidebarFooter`（含与实心蓝圆 `UpdateIndicator` 同框不裁切）、`SimpleRailFooter`（折叠 `80/92px` 窄栏向右弹出不裁切），以及 Daylight / Midnight / ONOSAN 皮肤与中英文文案（已更新 `src/locales/zh.json`、`en.json`、`source-hashes.json` 并通过 `generate-locale.mjs --check`）。

## 3. 隔离验证与开发交接
- [x] 补充组件与状态单测（[connector-updates.test.ts](../../../../src/lib/connector-updates.test.ts)、[SidebarConnectApps.updates.dom.test.ts](../../../../src/components/SidebarConnectApps.updates.dom.test.ts)、[PluginsPanel.updates-intent.dom.test.ts](../../../../src/components/PluginsPanel.updates-intent.dom.test.ts)，覆盖 `0` / `1` / `3` / `12 (9+)` / 升级中 / 离线 / `inUse` / 新增权限 / 单点扣减 / 后台完成清零 / `Esc` 焦控与窄栏定位）。
- [x] 在隔离夹具下通过真实 Chrome 渲染检查浅色、深色、ONOSAN、折叠窄栏、与主程序蓝圈同框及英文界面，截图归档至 `evidence/` 并在 [qa.md](qa.md) 登记。
- [x] 已获用户明确授权并将侧边栏蓝环与悬浮快览视觉规范写入 [DESIGN.md](../../../../DESIGN.md)；已完成双端 `tsc`、范围 `oxlint` 与官方 `pnpm release:handoff`（填妥 `releaseNotes.items` 与 `connectorImpact`）。
- [ ] 候选完整 Windows 回归、真实公网/内网签名目录更新与安装包验收（发版阶段单列）。

2026-12-27 · 与应用独立升级联测。后台检查只读清单，确认前按需预览变更。[联合验收与兼容范围](../../shared/rel025-native-agent-connection-parity/evidence/rc04.md)记录联测及外部待验项目。
