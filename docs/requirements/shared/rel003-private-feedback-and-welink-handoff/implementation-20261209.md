# REL003 · 图片反馈正式实现与隔离验证

2026-12-09。用户评审精简高保真后同意落地。本轮实现 AI Bot，ONOSAN、CMO 和 EchoBuddy 的客户端未修改。历史文字反馈的线上验收不代表本轮图片服务已经部署。

## 已实现

- 设置 → 关于 → 发送反馈支持主动选图及粘贴。最多 5 张，每张 5 MiB，接受 PNG/JPEG/WebP/GIF；粘贴 BMP 转 PNG。客户端、可信原生 IPC 和接收端分别校验实际字节；不自动读取剪贴板或截图。
- 正式确认页采用单标题、描述原文、缩略图及文件名、短隐私提示、单行发送方式与固定底部操作。“反馈详情”默认收起，包含原编号和实际脱敏 JSON。查看图片复用同一弹窗，返回归还缩略图焦点。
- 预览先冻结 JSON 与附件到本机，同一内容返回修改后保留 UUID；明确点击才发送。重启后可从记录重开原图；图片读取失败阻止发送，损坏历史不丢弃，保存失败回滚本次新附件目录。
- 文字单继续 JSON，图片单通过 multipart。回执分开展示正文和图片状态；失败补传、旧文字单补图沿用原编号，已有 Issue 不重复创建。图片永久转交失败可主动重新排队，原有效期不变。
- 内网先保存 JSON／图片 ZIP，再仅发送 WeLink 脱敏摘要；完整包需人工转交。ZIP 保留冻结 JSON 和原图，人工提交脚本校验目录、名称、大小、CRC 和编号。摘要、包保存与完整送达保持不同状态。
- 服务端随机能力链接展示原图，30 天后清理，1 GiB 存储上限；本机图片保留。未知 GitHub 写入先查询原单，补图 PATCH 以原编号及图片标记校验、去重。旧产品映射、文字协议、限流和“已修复”判定保留。
- 安装包补齐共享图片模块；接收端部署文件、Nginx 图片专用请求限制与 systemd 内存上限同步。反馈源码变更进入 CI 专项选择、现有 migration 集合及开发交接必测。

## 隔离验证

| 检查 | 实际结果与边界 |
| --- | --- |
| 原生与接收端 | 41 项：旧文字协议、秘密与路径脱敏、同 UUID 去重、multipart 原图、BMP 像素转换、可信 IPC 拒绝、重启读取、ZIP 原件／CRC、配额回滚、未知写入、到期清理、失败重试、原生打包依赖闭包 |
| 正式组件交互 | 11 项：中英文冻结与明确发送、批量上限、原编号重用／编辑分叉、通道变化阻止发送、图片返回焦点、草稿关闭保存、附件丢失阻止发送、失败图片补传、新反馈不夹带上一条附件 |
| 预检选择 | 28 项，包含四类反馈源码选择对应的 DOM 与原生／接收端专项，未分类源码的保守选择保留 |
| 构建与静态检查 | TypeScript／生产 UI 构建、402 个实际 Electron 模块语法、反馈范围 Oxlint、翻译目录检查通过；最终命令与日志由开发交接回执保存 |
| 真实隔离桌面 | 12 项通过，[native-ui.json](evidence/implementation-20261209/native-ui.json)：真实 React、preload、IPC、FeedbackService、磁盘及 Electron net.fetch 接本机接收端，合成 GitHub；原始图片字节、唯一 Issue、ZIP 导出和历史重开均核对 |

桌面夹具使用新的 `.aibot-scratch/verify-evidence/feedback-native-*` 私有目录与 loopback 接收端，未连接用户的服务或数据。文件通过 Chromium 的文件输入接口选入，描述通过 DOM 输入事件设置，点击通过 DOM 执行；未把这些检查当成操作系统键盘、剪贴板或系统文件选择器的验收。截图来自隔离 Electron 的 `capturePage`。用于隔离的网络映射、保存对话框和剪贴板替身只在验证工具中，未进入正式代码。

1440×900 中文浅色与 390×844 英文深色均实际渲染；原生控制台没有运行错误或框架遮罩。开发 Vite 页面产生 Electron 开发态 CSP 提醒，已原样保留，不能替代准确安装包的 CSP 验收。早期夹具启动／导航／控制台采样失败记录保留在同目录的 `native-ui-attempt-*`；最终结果以 `native-ui.json` 和交接命令日志为准。

## 视觉对照

定稿参考：[560×506 高保真](evidence/feedback-preview-cleanup-20261208/02-preview-dialog.png)。正式组件为 560×489，沿用共享标题与关闭按钮，保持单标题、原文、缩略图、发送方式、折叠详情及底部按钮的次序；没有为了压缩高度缩小正文。已实际查看两张同宽图及五图窄窗，无按钮或正文裁切。

![正式确认页](evidence/implementation-20261209/02-confirm-zh.png)

[填写页](evidence/implementation-20261209/01-compose-zh.png) · [真实回执](evidence/implementation-20261209/03-receipt-zh.png) · [历史记录](evidence/implementation-20261209/04-history-en-dark.png) · [五图窄窗](evidence/implementation-20261209/05-confirm-en-narrow-dark.png) · [内网摘要](evidence/implementation-20261209/06-intranet-en-narrow.png)。

## 开发交接与外部边界

最新接续：用户安排由「版本发布」统一执行剩余完整候选回归，本聊天已停止自有重复回归及预览，临时唤醒请求已释放。完整源码清单、逐文件哈希、真实通过／失败／中断状态和线上兼容要求见[发版交接](handoff-20261209.md)；以下原始轮次记录保持。

源码、测试、文案、配置和文档精确范围以及必测命令见 [交接输入](evidence/implementation-handoff-20261209/input.json)，实际哈希、检查与结果见 [checked handoff](evidence/implementation-handoff-20261209/receipt.json)。该回执的 `status` 与原始日志决定是否交接通过；定向通过不代替完整交接。

首次交接的构建、Electron、翻译、对比度、全项目 Lint、CI 契约、源码守卫和 Windows 文件保护准备均通过。关联回归为 14,370 项通过、84 项跳过、3 项 todo；另有 `SettingsPage.approval.dom.test.ts` 的 worker 启动超时，整轮因此失败。不能把该轮当成交接通过。测试期间有已确认的系统长时间休眠，详见[恢复记录](legacy-verification-20261209.md#休眠中断后的复核)，原件均保留。

旧桌面验收脚本的反馈记录与折叠详情也已同步，补充 7 项真实隔离验证通过，见[验收入口对齐](legacy-verification-20261209.md)。最终完整本地交接在临时保持运行的环境下使用既有双 worker 配置，合并声明本次文件范围，见[恢复后输入](evidence/implementation-handoff-20261209-recovered/input.json)与[恢复后回执](evidence/implementation-handoff-20261209-recovered/receipt.json)。自动发布的单 worker 默认未修改；后续完整 Windows 与安装验收仍独立执行。所有计数按各轮报告展示，存在重叠，不累计为独立用例数。

本轮不含生产接收端部署、真实私有 GitHub 图片访问、真实 WeLink 收信及 ZIP 人工转交、完整准确候选 Windows 门禁、安装／升级或发行。图片接口必须先完成后端部署验收，再纳入客户端发行；当前用户安装版不会因源码变更而更新。

入口：[proposal.md](proposal.md) · [tasks.md](tasks.md) · [接收端说明](../../../../scripts/feedback-receiver/README.md)。
