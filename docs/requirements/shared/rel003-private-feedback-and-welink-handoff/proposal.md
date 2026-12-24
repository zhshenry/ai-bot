# REL003 · 私有反馈与 WeLink 人工转交

[v0.3.0-rc.6](../rel002-release-and-issue-workflow/release-v0.3.0-rc.6-20261224.md#rc-发行结果) 已包含简化企业网络检测。Windows 主程序安装和升级已验收。

2026-12-24 · REL003 / REL007 暂停 HiWen 探测，企业网络自动判断只使用 W3，保留独立公网健康检查和手动选择。OpenX 试点可手动刷新签名目录。已通过隔离网络单测，真实 VPN 和整机重启待验，未发布。

[v0.3.0-rc.2](../rel002-release-and-issue-workflow/release-v0.3.0-rc.2-20261221.md#rc-发行结果) 已包含单条本地反馈记录删除。Windows 主程序安装和升级已验收。

2026-12-21 · 本机反馈历史支持逐条删除。删除只移除本机记录，需行内确认；不删除远端反馈单或已导出反馈包。组件与服务测试已通过，见[验证记录](feedback-history-delete-20261220.md)。Linux 隔离桌面、Windows 安装和发布另验。

2026-12-21 · [v0.2.4 正式版](../rel002-release-and-issue-workflow/release-v0.2.4-20261221.md) 已发布，沿用 RC12 已验收的功能范围。

2026-12-21 · [v0.2.4-rc.12](../rel002-release-and-issue-workflow/release-v0.2.4-rc.12-20261221.md#rc-发行结果) 反馈支持诊断预览、可选日志摘要、截图遮挡与本机清理。WeLink 文件发送依赖企业环境及命令行能力，接收端部署另验。

2026-12-20 · [统一诊断与 WeLink 文件发送](feedback-unified-20261220.md)已接入。预览和确认使用同一份内容。支持文件发送的 WeLink CLI 依次发送摘要和反馈包，保留旧版手动转交。客户端及接收端源码已隔离验证，未部署或发布。

2026-12-20 · [v0.2.4-rc.10](../rel002-release-and-issue-workflow/release-v0.2.4-rc.10-20261220.md#rc-发行结果) 反馈对话框支持图文一起编辑和发送前预览，记录入口移到标题栏。真实企业网络和扫码登录另验。

2026-12-20 · [问题反馈对话框方案与验证](design/feedback-20261220.md) · [交互高保真](prototype/feedback-20261220/index.html)。填写时在同一框内写字和附图，反馈记录收进标题栏。预览时再核对去向，只展示反馈通道可用性。已按确认方案接入正式界面并完成[隔离验证](feedback-product-20261220.md)，未发布。

2026-12-16 · [v0.2.4-rc.6](../rel002-release-and-issue-workflow/release-v0.2.4-rc.6-20261216.md#rc-发行结果) 已发布反馈网络判断改进。真实内网及 VPN 切换仍待实测。

2026-12-16 [自动判断内外网](network-20261216.md)已在本地改为并行检查 W3、iData 和公网反馈服务。内外网都可用时优先 WeLink，两边均未确认时保留本地草稿。界面不区分网络区域。隔离验证与本机外网实测已完成，真实公司内网和 VPN 仍待验证，未发布。

2026-12-16 RC5 发行补记：扫码登录、CLI 定位与安装入口已发布；仍由用户确认发送，真实企业账号与人工转交另验。 [v0.2.4-rc.5 发行与认证](../rel002-release-and-issue-workflow/release-v0.2.4-rc.5-20261216.md#rc-发行结果)。以下带日期开发状态及原始失败保持历史原样。

2026-12-09 发行补记：图片反馈、精简确认页、同编号补图与 ZIP 随 v0.2.3 发布；共享接收端最小兼容补丁已部署，服务用户隔离 7 场景及公网健康检查通过。真实私有 GitHub 图片访问、WeLink 收信和完整包人工转交仍另验。 [准确来源与发行验收](../rel002-release-and-issue-workflow/release-v0.2.3-20261209.md#正式版发行结果)。下文带日期的开发记录及原失败状态按原样保留。

[2026-11-30 收尾复核](../rel005-upstream-retirement-and-identity/closure-20261130.md)：以本轮记录区分源码、隔离验收、真实账号、平台、交接和发布。

范围：AI Bot 客户端反馈、共享接收端、私有 GitHub Issue 与内网人工转交。原始迁移范围见[2026-11-28 需求记录](../../../archive/migrations/2026-11-28-onosan-capabilities.md#rel003)。

2026-12-15：反馈的 WeLink CLI 自动发现、选择与安装同步 EchoBuddy 今日实现，共用 REL007 的定位／安装模块。实际范围和验收见 [专项记录](../rel007-domestic-app-catalog-and-im-channels/welink-cli-20261215.md)；选择或安装不会提交反馈或登录账号，真实内网和收信另验，未发布。

## 业务目标与范围

2026-12-15 界面精简：扫码区只保留检查与更多，完整工具路径、手动转交改为按需展开；[宽窄窗及原登录流程复验](../rel007-domestic-app-catalog-and-im-channels/welink-login-compact-20261215.md)已完成，登录及明确发送规则保持。

2026-12-15 追加：[一键扫码登录](../rel007-domestic-app-catalog-and-im-channels/welink-login-20261215.md)已接入正式反馈入口，图片二维码、独立复核、重生成／取消、后备登录及发送前失效恢复已隔离验证并截图。登录不自动提交反馈，真实公司网络和账号另验，交接状态以专项为准。

用户先保存并预览脱敏反馈，再明确发送；通过同一 UUID 跟踪服务器接收、反馈建单与修复版本。产品标识为 ai_bot，反馈不得混入其他产品的队列或调度范围。

- 公网经共享 HTTPS 接收端持久化并转交私有 GitHub Issue。
- 仅 W3 有效回包可自动确认内网。W3 不可达时仍能手动选择 WeLink。保留发送确认，WeLink 仅发送脱敏摘要，完整 JSON／图片 ZIP 由人工转交。
- 保留原 UUID 与幂等重试；部分发送、超时或未知结果不自动重发。
- 保存反馈、摘要送达、服务器接收、Issue 创建、处理结束和修复版本分别展示。
- 真实发送、生产服务运维与 GrokBot 接管按实际授权范围执行。

## 验收条件

1. 客户端可预览和保存脱敏 JSON，显式发送后保留准确回执，失败时可重试或导出。
2. ai_bot 请求可被服务器接收并持久化，生成带产品标签的唯一私有 Issue；同编号重投不创建第二单。
3. 客户端查询与服务器、GitHub 的 UUID 和状态一致；202/pending 与已建单明确区分。
4. WeLink 登录、成功 JSON、未知结果与人工完整包转交分别验证，复制摘要或导出包不标记服务器已收到。
5. 只有实际发布并验收的修复版本才能登记 fixed-in；单纯关闭 Issue 不显示为已修复。

## 交付进展

2026-12-09 发版接续：本地图片反馈与精简确认页已实现并通过专项、真实隔离桌面及构建检查。主交接首轮有 worker 启动失败，重复通用关联回归已按用户统一发版安排中断；补充验收脚本交接恢复轮通过。准确源码清单、哈希、全部失败／中断状态及接收端兼容要求见[发版交接](handoff-20261209.md)。剩余完整候选回归、兼容部署及发行由「版本发布」聊天统一继续，本聊天没有部署或发布。

2026-12-09：用户同意落地后，已在 AI Bot 正式组件、共享契约、可信原生 IPC、本机附件保存与导出、接收端图片接口及部署资产中实现主动选图／粘贴、精简确认页、图片独立回执、同编号补传和 ZIP 转交。ONOSAN、CMO、EchoBuddy 客户端未改动，旧文字协议保留。41 项原生／接收端回归、39 项界面／预检选择检查通过；隔离真实 Electron 的预览、发送、重开、导出及宽窄主题检查通过。构建及开发交接的实际结果见[实施与验证](implementation-20261209.md)。本轮没有生产部署、真实 WeLink 发送、完整 Windows 候选门禁或安装包发布。

2026-12-08 核对页修订：按用户「字太多、排列杂乱」的反馈完成 [核对页精简](design/feedback-preview-cleanup-20261208.md)。标题合并，发送方式单行，诊断与编号折叠；描述原文及明确发送保持。25 项模拟交互、宽窄主题和原型构建通过，仍只更新高保真，没有正式功能改造或部署。

2026-12-08：新增 [AI Bot 图片反馈方案与高保真](design/feedback-images-20261208.md)，参考 EchoBuddy 的主动选图／粘贴、附件预览、独立回执和 ZIP 转交。用户明确 ONOSAN 为独立产品，本轮只设计 AI Bot。已形成可交互原型与原型级验证，正式客户端、AI Bot 接收端改造、外部部署和发布尚未执行；详见 [任务清单](tasks.md) 和 [原型 QA](prototype/feedback-images/design-qa.md)。

🟡 待验收。2026-11-29 的真实核查记录确认 ai_bot 映射已部署，公网服务器接收、持久化、私有 Issue #11、客户端回执与同编号去重通过，合成测试单已关闭。

WeLink 送达、内网人工转交及 GrokBot 接管仍未完成真实验收。该结论引用已有记录；本次文档整理未发送反馈或变更生产服务。

## 实施资料

| 资料 | 入口 |
| --- | --- |
| 图片反馈设计与高保真 | [2026-12-08 方案](design/feedback-images-20261208.md)、[原型](prototype/feedback-images/README.md) |
| 图片反馈正式实现与隔离验证 | [2026-12-09 实施](implementation-20261209.md)、[真实组件截图](evidence/implementation-20261209/02-confirm-zh.png) |
| 分阶段任务与原型验证 | [tasks.md](tasks.md)、[design-qa.md](prototype/feedback-images/design-qa.md) |
| 本地迁移验证 | [灵动岛、反馈与发版迁移验收](../../../verification/island-feedback-release-20261128.md#私有反馈与网络) |
| 公网真实结果与证据 | [反馈链路验收](../../../verification/feedback-live-20261129.md) |
| 接收端工具 | [scripts/feedback-receiver](../../../../scripts/feedback-receiver/README.md) |
| 人工转交与调度 | [GrokBot 交接](../../../operations/grokbot-handoff.md) |
