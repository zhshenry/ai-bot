# REL010 · K／M 与 Bot／模型明细验收

2026-12-07 · [需求](proposal.md) · [已采纳方案](design/token-usage-bot-model-20261207.md)

本地实现和隔离验收完成，尚未提交、推送、打包或发布。原已发布总览的验收保留在 [qa.md](qa.md)，不将本项当作 RC3 已有能力。

## 行为与回归

| 旧行为 | 本次行为 | 保留与验证 |
| --- | --- | --- |
| 全部显示完整整数 | 小于 1,000 显示整数，随后用 K／M，最多两位小数；完整值仍可查看 | 测试 999,994／999,995 的单位进位、零、语言数字格式、末尾零和百万以上；`≥` 缩写不抬高已知下界 |
| 只有三个周期的工作区总量 | 同一只读接口增加三个周期的 Bot／模型连接分组 | 先按原始整数汇总；模型与 Bot 小计逐项对齐总览，缓存不重复计入 |
| 页面无法查看模型归属 | 按账本中的 Bot ID 与连接／驱动／模型分组，当前选模不改写历史 | 覆盖 Bot 改名、同名 Bot、历史已移除 Bot／模型、不同连接同名模型、未知模型、未来／无效记录排除及跨月时区 |
| 加载、失败及缺失上报与零区分 | 总览保留原状态，明细增加可见空状态及未知模型行 | 真实空账本、503 读取失败及重试、已知正数带下界和未上报行 `—` 均通过 |
| 原 owner/admin、客户端入口边界 | 使用原接口和权限，不添加价格或新权限 | 原请求鉴权回归通过；实际配对 client 请求返回 403，非法时区 400，响应 no-store 且不含价格字段 |

原聊天／上下文的 `formatTokens` 未改，相关回归保持通过；新增格式只用于此设置功能。搜索新增「模型用量」「Bot 用量」等词，同时更新由同一索引生成的 Bot 设置地图。

## 检查结果

| 检查 | 实际结果 |
| --- | --- |
| 基线 | 原统计、页面和请求鉴权三文件 84 项通过 |
| 最终回归 | 8 文件 179 项全部通过，见 [单次报告](evidence/bot-model-20261207/targeted-tests.json) |
| 前后端类型 | `pnpm run typecheck` 通过 |
| 代码检查 | 变更 TS／TSX 文件 `oxlint --deny-warnings` 通过 |
| 中英文目录 | `node scripts/generate-locale.mjs --check` 通过，两个语言目录完整，本次新文案源哈希已记录 |
| 前端构建 | `pnpm exec vite build --logLevel error` 通过；未改动的全局 `::highlight` 规则仍有优化器提示 |
| 服务端构建 | `pnpm run build:server` 通过，新增统计仍由现有入口打包，无新增运行依赖或单独打包资产 |
| 隔离 API | [实际结果](evidence/bot-model-20261207/api.json)：总览、小计、历史、访问和缓存响应头通过 |
| 真实 UI | [结果及控制台](evidence/bot-model-20261207/ui-result.json)：八组中英文／主题／宽窄窗，展开、周期、刷新、连接、缺失、空、失败重试、指针及键盘完整值通过 |
| 视觉对照 | [设计 QA](evidence/bot-model-20261207/design-qa.md)为 passed；真实渲染发现的空分组隐藏和英文标签裁切已修复 |

最终回归命令：

```text
pnpm exec vitest run server/token-usage.test.ts src/lib/token-count.test.ts src/components/settings/pages/TokenUsagePage.test.ts server/request-auth.test.ts src/lib/usage.test.ts src/components/settings/settings-index.test.ts src/components/settings/settings-places.test.ts src/components/settings/SettingsWindow.test.ts --reporter=json --outputFile=.aibot-scratch/verify-evidence/token-usage-20261207/targeted-tests.json
```

## 隔离与证据

用 `launchVerificationServer` 创建本次独立临时 home／数据目录，用 `mountPreview` 打开真实 App；未读取或写入用户正在使用的账本，也未调用真实模型。合成总览对齐用户提供的三个总数，Bot／模型分配为演示数据。2023 年记录验证累计不受一年范围限制。

IAB 运行时因 `CreateProcessSecurityEnvironment 0x800705AA` 无法启动，使用仓库现有独立浏览器 profile。语言配置经应用已有的设备语言存储事件同步。所有变更、空账本和故意失败均只发生在本次临时目录，验证后关闭会话及服务。

- [中文桌面](evidence/bot-model-20261207/zh-daylight-1594.png)、[中文窄窗](evidence/bot-model-20261207/zh-daylight-390.png)、[英文深色窄窗](evidence/bot-model-20261207/en-midnight-390.png)
- [原稿对照](evidence/bot-model-20261207/comparison.png)、[完整值](evidence/bot-model-20261207/exact-tooltip.png)、[窄窗完整值](evidence/bot-model-20261207/narrow-exact.png)、[窄窗滚动到底部](evidence/bot-model-20261207/zh-phone-bottom.png)
- [缺失上报](evidence/bot-model-20261207/partial.png)、[空记录](evidence/bot-model-20261207/empty.png)、[读取失败](evidence/bot-model-20261207/error.png)
- [验证时的源码指纹及检查范围](evidence/bot-model-20261207/verified-sources.json)

CI 既有 web／server／locales 范围会选择构建、renderer、server 和相关 UI 检查；本项未修改流水线。没有运行全部 Windows 冻结候选门禁或真实安装验收，也没有发布产品。真实模型若不提供用量，仍只能显示已记录下界或未提供，不补造数据。
