# REL003 · 图片反馈原型 QA

## 2026-12-08 核对页精简（当前）

按用户本轮截图反馈完成单标题、紧凑图片元数据、单行发送方式，以及诊断与编号折叠。正式功能和协议未修改。

- 同图比较已实际查看：[before-after.png](../../evidence/feedback-preview-cleanup-20261208/before-after.png)。参考为用户本轮截图 codex-clipboard-3b3075f5-2ee7-4f3a-8d9e-37662c25d9be.png 和保留的初版核对图；前后均为相同问题描述、1 张图片、1×、560px 宽。
- 桌面核对图从 560×709 收紧到 [560×506](../../evidence/feedback-preview-cleanup-20261208/02-preview-dialog.png)。截图 CSS 视口仍为 1440×900、deviceScaleFactor=1。
- [390×844 深色](../../evidence/feedback-preview-cleanup-20261208/08-preview-narrow-dark.png)和[浅色](../../evidence/feedback-preview-cleanup-20261208/09-preview-narrow-light.png)均实际查看；正文可读，动作保持在对话框内，没有横向溢出。
- 五项表面已比较：字体字号沿用原型；纵向分组收紧且左边界一致；主题令牌未更换；原图片和 Lucide 图标保留；移除重复说明但不改写问题描述。未发现待修正的 P0／P1／P2。
- [25 项模拟交互](../../evidence/feedback-preview-cleanup-20261208/interaction-checks.json)通过，浏览器异常／控制台错误为 0；没有发送外部反馈或 IM 请求。详情展开后仍可查看原编号，内网摘要按钮仍明确，冻结和补传继续通过。
- 首次新增折叠断言采用 getClientRects 判断隐藏，在 Chrome 原生 details 的内容可见性行为下不准确；改为实际折叠高度和可见文字检查后通过，展开断言另证编号可见。没有为检查而修改产品折叠行为。
- Vite 7.3.8 构建通过，输出在 .aibot-scratch/build/ui/rel003-feedback-preview-cleanup/。沿用隔离 headless Chrome，不使用真实应用或用户浏览器 profile。

范围和操作见 [核对页精简](../../design/feedback-preview-cleanup-20261208.md)。当前结果 passed；以下初版记录和证据保留，供追溯。

## 初版记录（保留）

日期：2026-12-08。结果只适用于本目录浏览器原型，不代表正式 FeedbackDialog、原生 IPC、接收端部署、WeLink 或安装版通过。

## 视觉依据与取证

- 原始来源：用户附件 C:/Users/henry/AppData/Local/Temp/codex-clipboard-7828e274-ab99-4b06-9aa6-35d99586aed1.png，1200×1214。
- 对比保留原弹窗区域（199,217）至（1079,1079），880×862；按约 2× 界面密度归一化为 440×431。保存为 [reference-feedback-dialog-1x.png](../../evidence/feedback-images-20261208/reference-feedback-dialog-1x.png)。裁剪不保留附件背景中的用户聊天。
- 同为空白填写态的新方案：[00-empty-dialog.png](../../evidence/feedback-images-20261208/00-empty-dialog.png)，560×637，1×。
- 已将两者放在同一比较图中实际查看：[qa-comparison.png](../../evidence/feedback-images-20261208/qa-comparison.png)。原截图 440px、新方案 560px 的差异是方案明确提出的反馈局部宽度调整，不是密度误差。新增图片区、记录页签、单一主操作和缩短隐私说明均为设计增量，不按旧界面的像素复制验收。
- 完整新方案：[01-compose-desktop.png](../../evidence/feedback-images-20261208/01-compose-desktop.png)，CSS 视口及截图均为 1440×900、deviceScaleFactor=1；填写对话框 560×688。
- 核对态：[02-preview-dialog.png](../../evidence/feedback-images-20261208/02-preview-dialog.png)，560×709、1×。
- 窄窗深色：[08-preview-narrow-dark.png](../../evidence/feedback-images-20261208/08-preview-narrow-dark.png)，CSS 视口及截图均为 390×844、deviceScaleFactor=1。实测对话框 x=12、width=366、right=378，位于 390px 画布内。
- 填写和核对已合并为 [overview.png](../../evidence/feedback-images-20261208/overview.png)，1208×849；它是实际浏览器截图排版，不是以文字或占位图代替界面。

字体、按钮和附件在独立 560px 对话框截图中可读，另查看了 390px 原尺寸截图，所以无需为文字另做放大裁剪。参考基底组件另核对了 src/components/settings/SettingsDialog.tsx、DESIGN.md 和 src/styles.css。

## Findings

最终未发现需要修正的 P0／P1／P2 视觉问题。以下五项已实际查看：

| 表面 | 结果 |
| --- | --- |
| 字体与排版 | Geist／系统中文回退；16/22 标题、13px 正文、12px 辅助说明；长描述换行，图片名省略，主次层级清楚 |
| 间距与布局 | 24px 桌面内边距、同一左边界；560px 局部对话框；正文滚动，底部动作固定；390px 下三列图片和换行通道行没有横向溢出 |
| 颜色与令牌 | Daylight／Midnight 的中性表面、墨色主按钮和状态色对应现有主题；原型独立声明对应令牌，不改全局样式 |
| 图片与资源 | 使用项目既有合成实窗截图；缩略图可查看原图；图标使用现有 Lucide；没有新增生成插画或模拟图片占位 |
| 文案与状态 | 本机预览、明确发送、文字回执、图片补传、摘要转交和到期分开；原型外框明确标记模拟，不伪称真实发送 |

## 比较与修正记录

1. 初稿示例图片实际是「关于」页，名称和描述却写成应用连接页。已把样例文案与文件名改为设置页截图，并使用真实文件大小 82142 bytes；最终总览已重新捕获。
2. 初次全页截图默认取景为 1425×902／375×866，无法用作 1440×900／390×844 的准确视口证据。已改为显式 clip；最终截图尺寸与目标一致，窗口右边缘不再被截图工具裁掉。DOM 边界和 footer 约束再次通过。
3. 首次控制台门禁未通过；补充页面 favicon 声明并复验后无控制台或运行异常。原型脚本另修正了重复使用 Chrome profile 的旧调试端口文件问题，后续使用一次性 profile，退出后清理。这些是原型／取证修正，不是正式产品回归结果。

## 交互检查

内置 IAB 因 CreateProcessSecurityEnvironment／0x800705AA 无法初始化；改用隔离的本机 headless Chrome，通过 Node 的 CDP 调用检查，没有使用用户 Chrome profile，也没有操作真实 AI Bot。

实际记录：[interaction-checks.json](../../evidence/feedback-images-20261208/interaction-checks.json)。20 项通过，运行异常／控制台错误为 0，没有向反馈服务或 IM 发送请求。

检查覆盖：附件展示、图片放大、预览冻结、诊断展开、明确发送与原编号、图片补传、内网摘要／完整包区分、历史重开、离线保存入口、空描述、图片粘贴、超限保留、移除、5 张限制、窄窗溢出、深色 footer、键盘焦点、到期本机附件、外部请求和控制台门禁。

本轮检查通过合成 File／ClipboardEvent 注入浏览器检查前端处理；不代表已完成 Windows 系统选择器、真实系统截图粘贴、位图转码或原生剪贴板兼容验收。

## 构建与范围

- Vite 7.3.8 构建通过；输出位于 .aibot-scratch/build/ui/rel003-feedback-prototype/，缓存位于同级 rel003-feedback-vite/。
- 本轮 npm 独立安装发生 TLS 下载错误，未通过关闭证书校验绕过；使用根工作区已有依赖完成预览及构建。
- 正式 src／electron／shared／scripts/feedback-receiver 功能源码未因本设计任务修改，没有生产部署、真实反馈提交、安装或发布。
- 文档设计状态同步到 REL003 proposal、tasks 与需求总表。本次是设计交付，不产生正式功能开发就绪回执。

## Open Questions

560px 的局部弹窗宽度、30 天服务器图片期限和 1 GiB 初始容量为建议默认值，待用户评审；不影响原型操作。正式实现还需要中英文、共享组件、实际通道改变、延迟回执和完整历史版本的原生验证。

## Implementation Checklist

- [x] 打开参考与实际截图，完成同图比较。
- [x] 修正样例内容、截图视口并重新捕获。
- [x] 20 项原型交互与无外部提交验证。
- [x] 原型构建与文档链接检查。
- [ ] 按 [tasks.md](../../tasks.md) 开始获准的正式开发与独立部署验收。

## Follow-up Polish

本轮仅中文。正式接入时补齐英文和系统级选图／粘贴验证；不将原型检查当作安装或真实图片服务验收。

final result: passed
