# 灵动岛、反馈与发版流程迁移验收

日期：2026-11-28。目录 C:\Myself\vibe_coding\ai_bot。开发版本 0.1.0；本轮没有提交、推送、发版、部署生产或发送真实反馈/WeLink。原 ONOSAN、EchoBuddy 源码与用户数据不改动。

## 灵动岛与主 Bot

2026-11-29 在 Windows 桌面分别启动 OnoSan Workbench 和 AI Bot。两个 Electron 验证实例都使用独立数据目录，AI Bot 使用仓库脚本模型。Workbench 实例只启用置物架，以相同显示比例采集中文画面和 CSS 坐标。

| 实窗 | 核对结果 |
| --- | --- |
| 顶部、左侧、右侧置物架 | 三个停靠位置各核对 10 个元素。外壳、工具栏、圆环、内容区、文件与便利贴两栏、编辑框、保存按钮的位置和尺寸偏差均为 0 DIP。 |
| 助手小窗 | 400 × 610。标题栏、标签栏、对话区域和输入框的位置及尺寸与原版一致。快捷提问写入草稿，消息页显示待接入。 |
| 交互 | 悬停摘要展开，圆环单独打开助手，Esc 收起，顶部开关与关闭按钮同步。实测了文件拖入、便签编辑与删除、草稿恢复、侧边动画，以及往返助手与主窗口。 |
| 真实数据路径 | 小窗与主窗指向同一 Bot、同一条主聊天。使用脚本模型验证收发同步和独立草稿，检查小窗的历史消息收起与恢复。 |

前端类型检查、Vite 构建、灵动岛作用域检查、中英文语言目录、9 项原生灵动岛测试和 2 项桥接契约测试通过。`node --experimental-strip-types scripts/verify-island-feedback.mjs` 的隔离实窗脚本通过。99 项聊天与草稿回归中 79 项通过，另 20 项在改动前对照组中同样失败，失败用例名称一致。Windows 安装包、其他操作系统、真实收费模型和物理麦克风未在本次对照中验证。

实窗截图与几何读数保存在 `.aibot-scratch/verify-evidence/ai-bot-acceptance`。其中 `island-top-zh.png`、`island-left-zh.png`、`island-right-zh.png` 和 `island-assistant-zh.png` 对应三个停靠位置与助手。收起态展示 AI Bot 本机真实的文件和便利贴数量。

## 发布与自动开发

Issue 协议及三份模板、Windows 检查/安装工作流、从草稿或正式 Release 下载原字节再安装的只读工作流、五项产物/hash/版本/元数据校验、独立仓库/来源/批准 SHA 和准确安装验收匹配守卫已迁移。官方固定版本 actionlint 1.7.12 的 ZIP 已核 SHA256，两份新增工作流语义检查通过。源码构建通过；GitHub CI、真实 NSIS 安装、Linux 桌面和跨版本自动更新没有在本轮执行。真安装脚本限制在一次性 Windows Actions runner，避免写入用户账号的安装注册信息。

## 私有反馈与网络

本地测试覆盖 AI Bot 产品标识、脱敏白名单、幂等 UUID、错误回执与 202/Issue 提交分离、严格 WeLink 登录/JSON 回执、部分或未知送达不自动重发、真实公司接口/公网健康检查、拓扑缓存与并发检测。迁移的接收端测试保留原三产品，并覆盖 ai_bot。真实 FeedbackService → 本地 HTTP receiver → GitHub stand-in 的新产品链路和重复提交已单独验证；不涉及生产消息。

共享 HTTPS 接收端的 ai_bot 产品映射、私有仓库回执、WeLink 真实发送以及 GrokBot 任务范围尚待按 docs/operations/grokbot-handoff.md 执行，不能从本地通过推断已部署或已发版。

## 命令与结果

- node --test electron/island.node-test.mjs electron/feedback.node-test.mjs electron/network-environment.node-test.mjs scripts/release/release.node-test.mjs scripts/release/evidence.node-test.mjs scripts/feedback-receiver/server.test.mjs：最终 41 项中 40 通过；文件 symlink 创建被本机权限拒绝，保留 1 项失败，未跳过。真实父目录 junction 检查通过。
- 原菜单/草稿回归：src/components/SidebarProfileMenu.test.ts、src/lib/drafts.test.ts 共 74 项通过。桥接契约/版本/Cloud 文件边界 6 项通过。
- 前端 tsc -b、后端 tsconfig.server.json --noEmit、Vite 生产构建、本次新增模块 lint、en/zh 语言目录检查、严格 scoped premium UI audit 通过。
- 迁移前 preload 备份与当前 preload 各自 13/14：同一个退役 talk API 旧断言失败。与网络组合首次结果 19/20，不表述为全仓测试通过。原文件已有的行尾空白未顺手清理；本次新插入行经差异核对。

## 证据与恢复

所有变更前已有文件的首次快照在 .aibot-scratch/island-feedback-release-20261128/before。迁移准备脚本在该目录 migration-source，供核对来源；产品运行不依赖 scratch。证据体积约 1.1 MB，低于 19 MB 原始 / 20 MB 上传限制，CI 只上传这一份截图/报告 artifact，保留 3 天。文件原件、真实工作区、聊天正文、模型账号及 Cookie 均未作为测试或反馈发送目标。隔离测试启动的应用与假模型服务均由脚本清理，不以进程名停止其他应用。
