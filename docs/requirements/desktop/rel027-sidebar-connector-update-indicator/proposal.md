# REL027 · 侧边栏连接器更新提示与快览升级

[v0.4.0-rc.7](../../shared/rel002-release-and-issue-workflow/release-v0.4.0-rc.7-20261230.md#rc-发行结果) 已发布 Windows 预发布版。侧栏应用入口只在有连接器更新或升级进行中时显示悬浮快览。

2026-12-29 · [仅在有更新时显示快览](qa.md#仅在有更新时显示快览)。展开侧栏和折叠窄栏采用相同规则。没有待更新项且没有升级任务时，悬停或键盘聚焦均不弹卡片，点击仍打开全部应用。

[v0.4.0-rc.2](../../shared/rel002-release-and-issue-workflow/release-v0.4.0-rc.2-20261228.md#rc-发行结果) 修复公网环境下企业更新源不可达时的侧栏误报。

2026-12-27 · RC1 后续修复。[按网络区分更新提示](qa.md#按网络区分更新提示)已在本地验证，尚未发布。公网目录检查成功、仅企业网络不可达时，外网用户不再看到离线快览。网络判断只决定是否展示提示，不阻断双源检查。

[v0.4.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) 已发布 Windows 预发布版，通过[完整回归](https://github.com/zhshenry/ai-bot/actions/runs/52040900992)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52047826701)和两条升级验收。企业部署、连接器分发与厂商账号联调单独验收。

适用范围：桌面端侧边栏底栏与折叠窄栏的「应用」入口（[SidebarConnectApps.tsx](../../../../src/components/SidebarConnectApps.tsx)、[SidebarFooter.tsx](../../../../src/components/SidebarFooter.tsx)、[SidebarSimpleRail.tsx](../../../../src/components/SidebarSimpleRail.tsx)）及「应用」弹窗更新筛选/详情直达（[PluginsPanel.tsx](../../../../src/components/PluginsPanel.tsx)、[BatchUpgrade.tsx](../../../../src/components/BatchUpgrade.tsx)）。界面与交互规则遵循 [DESIGN.md](../../../../DESIGN.md)、[UX-CONTRACT.md](../../../../UX-CONTRACT.md) 与 [应用与连接器规范](../../../standards/connectors.md)；关联需求：[REL007 国内应用目录与连接器分发](../../shared/rel007-domestic-app-catalog-and-im-channels/proposal.md)、[REL025 本机 AI 应用连接能力对标](../../shared/rel025-native-agent-connection-parity/proposal.md)、[REL026 应用详情「当前连接状态」重排](../rel026-app-detail-connection-status/proposal.md)。

2026-12-25 · **本地开发与隔离验证通过（已随 RC 发布）** · 已在 `dev` 完成**方案 B（蓝环升级态 + 悬浮快览卡片）**全量主程序实现、共享连接器更新状态源与 `BatchUpgrade` 后台进度订阅、19 项新增单测/DOM 测试、多皮肤/窄栏/英文隔离 Chrome 真渲染截图验收（见 [qa.md](qa.md)）、经授权写入 [DESIGN.md](../../../../DESIGN.md) 视觉规范，并完成官方 `pnpm release:handoff` 交接；未改动任何连接器包，真实公网与内网目录联调单列。

[交互原型](prototype/index.html) · [原型说明](prototype/README.md) · [任务清单](tasks.md) · [隔离验收](qa.md) · [组件预览](../../../../dev/previews/sidebar-connector-updates.html)

---

## 业务目标与范围

### 用户问题
当前连接器版本检查仅在打开「应用」弹窗（`PluginsPanel`）后才触发，主界面侧边栏底部的 `36×36` 圆形「应用」按钮无任何更新提示。当公网或企业内网连接器发布新版本（例如 REL025 批量将本机 AI 应用连接器由 `1.0.0` 升级至 `1.1.0`）时，用户日常在侧边栏和聊天区无法感知，必须主动点开「应用」才能发现。

### 交付范围（方案 B · 蓝环升级态 + 悬浮快览）

1. **底栏按钮视觉态（严格保留 `36×36` 原位，零挤占用户名）**
   - **无更新**：维持现有白底（暗色下深灰 `#1f1f1f`）细边 `36×36` 圆形按钮与 `Grid2X2Plus` 图标不变。
   - **有连接器可更新**：按钮外圈亮起 `1.5px` 主题蓝细环（`--color-accent`）与克制柔和外晕，图标切为主题蓝文本色，右上角叠加带侧边栏底色镂空描边（`ring-2 ring-panel`）的主题蓝数字角标（`1`–`9`、`9+`）。白底蓝环与旁侧实心蓝圆的主程序更新按钮（`UpdateIndicator`）天然分层，并排同框不混淆。
   - **后台升级中**：批量更新切至后台继续运行时，按钮保持蓝环并将右上角角标切为旋转加载微章；全部升级完成后自动恢复平静白圆，蓝环与角标彻底消失。
   - **折叠窄栏适配**：在 `80px / 92px` 折叠图标栏（`SimpleRailFooter`）保持同样 `36×36` 蓝环与角标，悬浮快览卡片改为向右弹出且不裁切。

2. **悬浮 / 聚焦更新快览卡片（不打断当前聊天）**
   - **防误触与桥接**：鼠标悬停在应用按钮上经约 **180ms 延迟**后弹出 `268px` 快览卡片（快速划过底栏不乱闪）；鼠标从圆按钮滑向卡片有约 **220ms 移出宽容桥接**；键盘 `Tab` 聚焦按钮自动展开，按 `Esc` 收起且焦点稳留按钮上；触屏设备不依赖悬停，点击直达列表。
   - **状态内容**：
     - **可更新态**：展示「连接器可更新」+ 数量胶囊 + 手动刷新图标；最多列出前 3 条待更新项（应用标、名称、`v旧 → v新`、单行变更摘要，若含新增权限或当前任务使用中 `inUse` 显示弱提示标签）；超出 3 条显示「另有 N 个连接器可更新…」；底部提供「查看全部」（打开应用弹窗并切至「可更新」筛选）与「全部更新」（打开批量更新确认弹窗）。
     - **后台升级中**：展示总完成计数（`已完成/总计`）、总进度条、当前正在更新的应用名及「查看升级进度」按钮。
     - **没有可更新项**（含全部最新、检查中、离线或检查失败）时不弹快览。最后一项更新清除且升级结束时自动收起。

3. **点击直达与后台轻探测（不破坏现有确认与安全边界）**
   - **点击入口**：有更新时直接左键点圆形应用按钮，打开「应用」弹窗并自动切至既有的「可更新」筛选；点快览卡单条记录，打开「应用」弹窗并直达对应应用详情页；点「全部更新」，直接唤起既有 `BatchUpgrade` 批量更新确认弹窗。
   - **更新前确认红线**：遵守 [connectors.md](../../../standards/connectors.md)，后台仅做只读元数据检查，**绝不静默下载或安装**；单点与批量更新均须经现有确认弹窗（含版本、大小、`changes`、新增权限复选确认、使用中 `inUse` 暂缓与失败保留旧版）。
   - **统计口径（与弹窗顶栏严格一致）**：按产品去重计数，严格对齐 [PluginsPanel.tsx](../../../../src/components/PluginsPanel.tsx) 顶栏 `可更新 N`（复用既有 `availableUpdate(status, !!connected)` 覆盖公网/企业内网已安装或存量活跃连接器，加上动态托管应用 `source.update`），不将未安装且未连接的应用计入提醒；后台轮询复用现网 [catalog-refresh.ts](../../../../server/connector-packages/catalog-refresh.ts) 退避与 `packages.discovery` 机制，不新增高频无效请求；后台进度直接订阅 [BatchUpgrade.tsx](../../../../src/components/BatchUpgrade.tsx) 既有的全局 `useSyncExternalStore` 批量状态。

### 不在范围
- 不改变主程序更新按钮（`UpdateIndicator`）的设计、位置或升级逻辑；
- 不改变连接器签名格式、公网/企业内网分发链路或「更新前确认」安全策略；
- 不修改 [REL025](../../shared/rel025-native-agent-connection-parity/proposal.md) 的各 Agent 驱动连接改造范围（两者解耦，可独立交付）。

---

## 验收条件

| 场景 | 旧预期 | 新预期 | 继续兼容 |
| --- | --- | --- | --- |
| 有 1–9 个连接器可更新 | 侧边栏应用按钮无提示，须手动打开「应用」查看 | 按钮亮起主题蓝细环与右上角数字角标（`1`–`9`），不挤占用户名 | 36px 按钮占位、账号菜单、任务行与键盘焦点不变 |
| 超过 9 个连接器可更新 | 无提示 | 角标显示 `9+`，快览卡列出前 3 条并显示「另有 N 个连接器可更新…」 | 弹窗内完整「可更新」列表与批量升级不变 |
| 鼠标快速划过 vs 悬停停留 | 无浮卡 | 快速划过不误弹；停留 ~180ms 弹出快览卡，滑入卡片有 ~220ms 桥接宽容；`Esc` 关闭并还焦 | 直接左键点击按钮无需等待浮卡即可秒开弹窗 |
| 点击按钮 / 快览单条 / 全部更新 | 始终打开「应用」全部视图 | 有更新时点按钮直达「可更新」筛选；点单条直达对应应用详情；点「全部更新」唤起批量确认弹窗 | 无更新时点按钮仍打开「应用」全部视图；更新前确认弹窗、新增权限复选与 `inUse` 暂缓不变 |
| 后台批量升级进行中与完成后 | 关闭弹窗后侧边栏无进度反馈 | 按钮角标切为旋转微章，悬停显示总进度与当前项；全部完成后蓝环与角标自动消失 | 单项失败保留旧版且其余项不受影响 |
| 目录检查离线 / 失败 | 可能弹出离线提示 | 没有待更新项时不弹卡片，其他来源已确认的更新仍可查看 | 后台检查和应用面板不变 |
| 折叠窄栏（80/92px）与主程序更新同框 | 仅显示普通圆按钮或与蓝圈并排 | 窄栏保留 36px 蓝环角标，浮卡向右弹出不裁切；与实心蓝圆 `UpdateIndicator` 同框清晰分层、浮卡左侧不裁切 | 主程序更新点击、进度环与弹窗不变 |
| 主题与语言 | 明暗皮肤与中英文 | Daylight / Midnight / ONOSAN 皮肤对比度合规，中英文文案无截断溢出 | 既有皮肤 Token 与 `i18n:check` 规范 |

---

## 交付进展

- [x] 2026-12-24 · 完成 A / B / C 三套侧边栏 UI 方案对比，确认采纳 **方案 B（蓝环升级态 + 悬浮快览卡片）**。
- [x] 2026-12-24 · 完成纯离线可交互高保真原型（[prototype/index.html](prototype/index.html)），完整演练悬停延迟/桥接、单点更新、后台批量升级、`9+` / 新增权限 / `inUse` / 离线 / 窄栏 / 主程序更新同框等全部状态。
- [x] 2026-12-25 · 完成主程序前端、共享只读更新摘要与 `BatchUpgrade` 后台进度订阅实现（详见 [tasks.md](tasks.md)）。
- [x] 2026-12-25 · 完成 19 项单测/DOM 测试、既有回归与守卫、隔离 Chrome 真渲染截图（浅色/深色/ONOSAN/窄栏/主程序同框/英文，归档于 `evidence/` 与 [qa.md](qa.md)）及 `pnpm release:handoff` 交接。
- [ ] 候选完整 Windows 回归、真实公网/内网签名目录更新实测与发版验收。

---

## 实施资料

- 完整交互高保真原型：[prototype/index.html](prototype/index.html)（启动与验收说明见 [prototype/README.md](prototype/README.md)）
- 共享组件预览：[dev/previews/sidebar-connector-updates.html](../../../../dev/previews/sidebar-connector-updates.html)
- 任务拆解与交接门禁：[tasks.md](tasks.md)
- 隔离验收记录与截图：[qa.md](qa.md) · `evidence/`
- 关联规范：[docs/standards/connectors.md](../../../standards/connectors.md) · [DESIGN.md](../../../../DESIGN.md) · [UX-CONTRACT.md](../../../../UX-CONTRACT.md)

2026-12-27 · 与应用独立升级联测。后台检查只读清单，确认前按需预览变更。[联合验收与兼容范围](../../shared/rel025-native-agent-connection-parity/evidence/rc04.md)记录联测及外部待验项目。
