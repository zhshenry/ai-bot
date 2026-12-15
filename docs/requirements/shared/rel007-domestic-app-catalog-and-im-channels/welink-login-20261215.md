# WeLink 一键扫码登录追加（2026-12-15）

入口：[REL007](proposal.md)、[REL003](../rel003-private-feedback-and-welink-handoff/proposal.md)；前置：[定位与安装](welink-cli-20261215.md)。

用户要求继续同步 EchoBuddy 刚补齐的一键登录，并展示 AI Bot 的实际截图。来源是同一 [EchoBuddy 会话](codex://threads/01a27940-ff80-7d00-8384-a1cbb6151368) 与当前 `feedback-welink-login.ts`、`feedback-welink-qr.ts`。本次补齐反馈入口，原应用卡账号绑定与授权规则保持。

## 目标与验收

1. 现有安装／选择之后检查登录 → 显式点击扫码 → Unicode 半块二维码转图片 → 手机确认 → 独立 `auth status` 复核 → 用户确认发送。
2. 重生成只结束本次子进程，保留迟到输出隔离、60 秒无二维码和五分钟到期处理、取消及关闭窗口清理。
3. 提供 HTTPS 浏览器扫码与本人点击的命令行窗口登录后备；不会自动发送、注销账号、读取凭据文件或将原始 CLI 输出写入反馈包。
4. 登录中不换工具或发送；显示二维码／进程退出零都不能当作登录确认。发送前失效重新回到登录入口，未知投递不重发。
5. 原反馈预览、图片、同编号、路径发现和一键安装继续兼容；同步原生打包依赖与测试选择，保存标准交接结果。

| 行为 | 原预期 | 本次预期与检查 |
| --- | --- | --- |
| 反馈登录 | 发送前检查，不提供扫码 | 安装后／进入内网检查，图片二维码及状态；Node 与真实 preload／IPC 夹具 |
| 可发送 | 找到 exe 即可点击 | 独立登录复核 ready 后才开放；仍由用户确认发送 |
| 扫码与确认 | 无独立面板 | requesting／waiting／scanned／verifying／ready 独立，不根据输出的成功文字追认 |
| 清理与改路径 | 无扫码子进程 | 取消、重生成、窗口关闭清理自有进程，登录中拒绝换路径与发送 |
| 后备 | 手工打开 WeLink 转交 | 保留原转交，新增浏览器／命令行扫码与返回检查 |

## 执行状态

- [x] 运行控制器、二维码解析、可信 IPC 与生命周期。
- [x] 正式反馈界面、文案、发送门禁与失效恢复。
- [x] Node／DOM、实际隔离 Electron、宽窄窗截图。
- [x] 类型、范围 Lint、打包依赖通过；已执行准确范围交接，公共守卫失败，未就绪。
- [ ] 真实公司网络、手机扫码、账号和收信另验，本次不发布。

修改前原件保存在 `.aibot-scratch/verify-evidence/welink-login-20261215/before/`。截图只使用合成二维码，不能作为真实登录成功证据。

## 实际结果

| 检查 | 结果与原件 |
| --- | --- |
| 登录／QR／IPC、路径、安装及原反馈兼容 | [7 文件 60 项 Node 通过](evidence/welink-login-20261215/node-final.log)，包含原生依赖完整打包图、安装后只检查不自动扫码、关闭窗口／退出清理、未知结果不重发 |
| 正式反馈组件、语言、选测契约 | [17 文件 86 项通过](evidence/welink-login-20261215/dom-locales-final.json)，扫码／手机确认禁发、独立复核开放、重生成、取消、关闭清理及发送前过期恢复 |
| 类型、Lint、UI 构建 | UI／server 类型通过，[范围 Lint](evidence/welink-login-20261215/lint-final.log)及[最终 UI 构建](evidence/welink-login-20261215/build-final.log)通过；服务逻辑与既有共用 server 产物未重建 |
| 真正的 Windows 子进程与 Electron | [九项流程通过](evidence/welink-login-20261215/electron.json)：本地编译 CLI 替身实际执行 `auth status`／`auth login`，生产 preload／IPC、重生成、扫码后待确认、独立复核、过期恢复、后备登录、关闭对话后精确 PID 退出；未执行 IM 发送 |
| 标准交接 | [20 文件 schema 2 回执](evidence/welink-login-20261215/handoff-source/receipt.json)，Windows x64／Node 24.16.0／单 worker，检查期间文件哈希稳定。259 项 CI 契约通过；公共守卫 98 通过、3 失败、3 todo 后停止，1106 个已发现关联文件及未到达的用例不算已通过 |

公共失败仍是本项未改的 `LibraryTab.tsx` 直接剪贴板调用两项与 `AttachmentPreview.tsx` 行数上限一项。没有放宽断言、跳过检查或修改这两个页面；公共问题修复后及准确候选整合时重新交接。早期普通沙箱下的回环反馈用例失败，在允许隔离回环的环境重跑通过；第一次实窗重生成断言误读了旧 waiting 状态，改为等待实际新子进程后通过，原失败留在 scratch，产品等待条件未放宽。

真实手机／WeLink 账号、公司软件源与收信仍未验证。本次不部署、不发布。原应用卡授权与 Bot 账号绑定保持原协议。

## 实际截图与复查

扫码面板：[780px](evidence/welink-login-20261215/01-qr-780.png)、[390px](evidence/welink-login-20261215/04-qr-390.png)。登录复核后：[780px](evidence/welink-login-20261215/02-ready-780.png)、[390px](evidence/welink-login-20261215/03-ready-390.png)。登录二维码编码的是 `example.test` 合成地址。

项目根目录执行 `node docs/requirements/shared/rel007-domestic-app-catalog-and-im-channels/prototype/welink-login-20261215/verify.mjs` 可重跑隔离实窗；需要本机 Electron 与 Windows .NET Framework 编译器，所有产物进入新的 scratch 目录。扫码、浏览器和命令行后备只使用替身；测试不会打开真实网页登录或终端。最终哈希与剩余范围见 [final-status.json](evidence/welink-login-20261215/final-status.json)。
