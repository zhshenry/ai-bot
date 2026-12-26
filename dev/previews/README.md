# 开发预览

这里存放可维护的 HTML 预览入口。对应的 React 模块位于 `src/*-preview.tsx`，方便继续参与类型检查和复用应用组件。

启动 Vite 开发服务后，在其地址后追加下表路径。例如 `/dev/previews/onboarding-preview.html`。截图命令通过 `--url` 指定实际的 Vite 地址：

```text
pnpm shots /dev/previews/question-cards-preview.html?state=question --url http://127.0.0.1:<UI端口> --name before
```

| 页面 | 用途 |
| --- | --- |
| `bot-overview.tsx` | 复用真实 Bot 面板和 StoreProvider 的任务优先概览；须通过隔离验证服务挂载，入口示例在 `.aibot-scratch/verify-tools/bot-overview.html`，不连接实际数据 |
| `computer-ask-preview.html` | 电脑使用提示 |
| `feedback.html` | 正式反馈组件；支持 `?lang=zh&skin=daylight`，完整原生功能须使用隔离 Electron 夹具 |
| `handoff-preview.html` | 任务交接 |
| `lend-preview.html` | 电脑借用交互 |
| `mascot-preview.html` | 吉祥物动作 |
| `move-preview.html` | Bot 迁移交互 |
| `onboarding-preview.html` | 欢迎页 |
| `one-home-preview.html` | 工作区归属交互 |
| `question-cards-preview.html` | 问题与审批卡片 |
| `storage-preview.html` | 存储状态 |
| `workbuddy-control.tsx` | 隔离验证通过 `mountPreview` 挂载原 WorkBuddy 详情；请求只连接合成夹具 |
| `desktop-peers.tsx` | Qoder CN／TRAE CN 原应用卡片与详情；通过隔离预览测试连接、取消及 Bot 权限 |
| `local-ai-slots.html` | REL025 0B 本机 AI 应用顶栏订阅额度快览弹窗、目录预警点、4 类详情摘要卡与原生会话轻调度台；支持 `?lang=zh\|en&skin=daylight\|midnight`，纯隔离 mock 夹具 |
| `sidebar-connector-updates.html` | REL027 侧边栏应用按钮蓝环角标、后台升级微标与悬浮快览卡片（展开/窄栏/主程序更新并存/Daylight·Midnight·ONOSAN）；支持 `?lang=zh\|en&skin=daylight\|midnight\|onosan-mist&mode=expanded\|rail&state=0\|3\|12\|updating\|offline&mainUpdate=0\|1` |

这些是开发与回归素材，不代表当前产品开放全部同名入口。正式构建仍只使用项目根目录的 `index.html` 和 `rail.html`。

跨需求复用的组件预览放在本目录，由需求正文链接；具体需求的专属原型及依赖放在所属需求的 `prototype/`，写法见[需求文档规范](../../docs/requirements/README.md)。一次性验证输出和生成缓存放在 `.aibot-scratch/`。服务和对话变更的验收按[验证指南](../../docs/verification/README.md)使用隔离夹具。
