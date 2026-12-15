# WeLink 反馈界面精简（2026-12-15）

入口：[REL007](proposal.md)、[REL003](../rel003-private-feedback-and-welink-handoff/proposal.md)；前置：[一键登录](welink-login-20261215.md)。

用户指出扫码区按钮过多、完整 CLI 路径占三行。本次只精简反馈界面，保留原登录、发送与工具选择的功能和权限。

| 状态 | 调整 | 验证 |
| --- | --- | --- |
| 扫码中 | 默认只显示检查登录与更多；重生成、浏览器／终端后备和结束扫码收进更多，选择后收起 | 原 DOM 流程与真实子进程／IPC 复验 |
| 未登录 | 扫码登录为主操作，更多提供后备与检查 | 原状态、禁发及取消规则 |
| 已登录 | 保留准确状态，低频检查收进更多 | 明确发送仍在固定底栏 |
| 已找到工具 | 默认一行命令行工具详情，展开后才显示完整路径及更换／恢复自动 | 宽窄窗默认高度与展开读取 |
| 工具缺失、保存路径失效或安装失败 | 自动展开工具详情，安装与修复入口保持可见 | 原工具与安装用例兼容 |
| 手动转交 | 说明和复制摘要／打开 WeLink 默认折叠 | 原手动转交能力保留 |

扫码图下不再重复显示已由扫码状态解释的客户端提示。更多为行内展开，沿用原对话框焦点和退出规则；本次不改服务端或 CLI。

## 实际结果

- [x] DOM／语言 56 项通过，UI 类型检查与范围 Lint 通过。
- [x] 正式组件、真实 Windows 测试程序／preload／IPC 的 10 项流程通过：扫码默认两项操作、工具详情默认单行并可展开读全路径，以及重生成、扫码不放行、独立登录复核、过期恢复、浏览器／终端后备与窗口关闭清理。
- [x] 宽窄窗四张截图完成，二维码为合成测试内容；未使用真实账号或发送反馈。
- [x] 10 文件准确范围标准交接已执行，前后 SHA256 一致；CI 契约 259 项通过，公共守卫 98 项通过、3 项失败、3 项 todo。失败仍为 `LibraryTab.tsx` 直接写剪贴板引起的两项守卫，以及 `AttachmentPreview.tsx` 1038 行超过登记 1025 行；本次没有修改这两个文件或放宽守卫。
- [ ] 公共守卫修复后重新交接；完整 Windows、安装、真实账号和发行不在本次，尚未发布。

可复跑入口：[正式组件隔离验证](prototype/welink-login-compact-20261215/verify.mjs)。原始记录：[DOM／语言](evidence/welink-login-compact-20261215/dom-final.json)、[Lint](evidence/welink-login-compact-20261215/lint-final.log)、[Electron 全流程](evidence/welink-login-compact-20261215/electron-final.log)、[交接检查单](evidence/welink-login-compact-20261215/handoff-input.json)、[schema 2 回执](evidence/welink-login-compact-20261215/handoff-source/receipt.json)、[最终哈希](evidence/welink-login-compact-20261215/final-status.json)。交接在公共守卫失败后停止，自动发现的后续消费者未执行，不能据此声明完整门禁通过。

截图：[宽窗扫码](evidence/welink-login-compact-20261215/01-qr-780.png)、[宽窗已登录](evidence/welink-login-compact-20261215/02-ready-780.png)、[窄窗已登录](evidence/welink-login-compact-20261215/03-ready-390.png)、[窄窗扫码](evidence/welink-login-compact-20261215/04-qr-390.png)。

修改前文件保存在 `.aibot-scratch/verify-evidence/welink-login-compact-20261215/before/`；前两轮登录原件保留，本次不覆盖旧截图或回执。
