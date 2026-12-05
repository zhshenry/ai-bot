# 通知与收件箱旧会话导航修复 · 2026-12-05

归属 [REL005](proposal.md#通知与收件箱旧会话导航修复)。源码基线 `f96de2fd2`，本地 `dev`、`0.2.3-rc.1` 工作区；其他并行改动保留。本轮未提交、推送、更新个人已安装应用或发布。

## 问题与处理

用户截图中的红条来自 Bot 任务切换接口：通知和收件箱带旧 threadId 发起跳转，服务端依据一条持续聊天规则返回 409 和正确 threadId。前端仅展示错误，未处理返回地址。普通 Bot 侧栏还可能按未读或运行标记打开旧工作。主聊天输入框保留，是因为切换失败后原聊天仍在；历史原文没有因此删除。

最小修复保留服务端原规则。前端增加共用导航请求，在 409 含有效且不同的 threadId 时只回退一次；保持最新 80 条／搜索整段两种分页方式。回退开始时更新待打开线程，避免后续快照将未显示的旧工作误标已读。成功后使用现有普通提示：「已返回 {name} 的持续聊天。历史记录仍然保留。」

导航序号与用户选择序号共同限制回退及结果消费；离开之后不追加回退，不抢回聊天，也不把旧错误显示在新聊天。无法连接持续聊天仍报告真实失败并结束切换状态，不循环重试。导航请求只发送空 body，不重发消息或重跑任务。

## 行为与兼容

| 场景 | 修复前 | 当前预期及检查 |
| --- | --- | --- |
| 点击旧通知／收件箱原事项 | 409 直接变成红条 | 按服务端地址返回所属 Bot 持续聊天，以普通提示说明；历史原文、当前草稿保留 |
| 普通 Bot 列表／头像／Bot 链接 | 未读、后台运行或旧偏好可能打开旧工作 | 打开持续聊天；即使缓存任务列表未列出已知 mainThreadId 也沿用它 |
| 已经切到其他 Bot | 迟到错误可能出现在新聊天 | 不跟随旧回退、不抢回页面、不弹旧错误 |
| 搜索命中旧线程 | 同一拒绝可能冒成错误，或继续定位旧分支 | 使用守卫导航；已知旧线程不再改变分支或聚焦另一段聊天 |
| 合法聊天搜索／群聊 | 原消息定位与分页 | 保留原分页、正文高亮和群聊切换 |
| 收件箱答复／授权 | 原卡片的 threadId／requestId | 保留原身份；组件回归验证允许／拒绝、问题答复及失败重试 |
| 回退目标也失败 | 通用错误 | 明确报告真实错误，清除待切换状态，不继续重试 |
| 403／404／500、无效或相同地址 | 原失败语义 | 不当成历史回退，不改变访问权限 |

不新增历史阅读器；旧工作跳转会返回持续聊天，原事项仍可在收件箱阅读和处理。历史记录删除、迁移、实际模型执行和此前两项视觉方案均不在本轮修改范围。

## 实测结果

| 检查 | 结果 |
| --- | --- |
| 首轮复现 | 新增回归复现回退缺失、迟到错误和 Bot 默认入口问题；未直接放宽后端保护 |
| 最终定向集合 | 10 文件、131 项通过，无失败或跳过 |
| 前端类型／服务端类型 | `tsc -b`、`tsc -p tsconfig.server.json` 通过 |
| 变更范围静态检查 | `oxlint --deny-warnings` 通过 |
| 语言目录 | 2 个语言、12,224 个英文源键，中文 100%；新增键记录源哈希 |
| 生产前端构建 | `vite build` 通过；保留工具对既有 CSS highlight、第三方注释及大 chunk 的警告 |
| 空白检查 | `git diff --check` 通过，Git 的 LF/CRLF 提示不属于空白错误 |
| 全局源文件大小检查 | 1 项范围外失败：并行修改的 `server/drivers/codex.ts` 为 1,593 行，上限 1,585；本次 `store.tsx` 为 3,234 行，上限 3,260。未更改驱动或放宽门禁 |

最终集合：`src/state/thread-navigation.test.ts`、`src/state/chat-switch-page.test.ts`、`src/state/switch-bot-chat.test.ts`、`src/state/notification-open.test.ts`、`src/lib/focus-message.load.test.ts`、`src/lib/focus-message.test.ts`、`src/components/inbox/InboxEverywhere.dom.test.ts`、`src/components/ThreadRefs.test.ts`、`src/components/SidebarBotActivity.test.ts`、`server/routes/continuous-chat.test.ts`。

实际调用 `selectCiScope` 得到 `docs`、`web`，选中 `build`、`docs-tests`、`renderer-tests`、`ui-smoke`；新增 `src/state/*.test.ts` 自动进入 renderer 集合，无需修改流水线。语言目录另已执行本机校验。新增模块经正常导入打包，不新增外部依赖或原生打包资产。

## 实际界面与证据

使用 `launchRestartableServer` 在 `.aibot-scratch/verify-evidence/chat-navigation/` 下持有独立数据目录，停止后用 Store 种入旧工作及收件箱原事项，再启动真实服务。Vite 加载现有 App，预览标题为「持续聊天导航 · 隔离验收」。未操作个人应用、个人数据或真实模型账号。

Browser 插件在本会话不可用；按前端调试技能使用已有 Playwright 1.62.1 与本机 Chrome、全新无个人资料的浏览上下文，1440 × 1050。设备通知构造器与通知帧由浏览器夹具提供，点击执行真实通知回调；HTTP 导航实际收到服务端旧记录拒绝及持续聊天响应。此结果不代表 Windows 原生通知展示已验收。

| 实际操作 | 观察结果 |
| --- | --- |
| 在持续聊天输入草稿 → 打开收件箱 → 悬停旧消息 → 在聊天中打开 | 返回同一 Bot 持续聊天，普通提示出现，红条消失，真实 textarea 草稿原文保留 |
| 提供旧通知帧 → 点击设备通知回调 | 仅请求一次旧地址、一次正确持续聊天地址，草稿保留 |
| 延迟旧地址的 409 → 切换另一位 Bot → 释放响应 | 留在另一位 Bot，没有追加回退请求或旧红条 |
| 读取旧记录原消息 | messageId 及原文仍存在；浏览器网络记录没有发送消息的请求 |
| 页面身份／内容／控制台／遮罩 | URL 和标题正确，聊天内容可见，无框架错误遮罩，无应用控制台异常；预期 409 资源日志单独排除 |

证据：[浏览器结果与请求](evidence/chat-navigation-20261205/browser-results.json)、[汇总](evidence/chat-navigation-20261205/verification.json)、[收件箱返回](evidence/chat-navigation-20261205/inbox-return.png)、[通知返回](evidence/chat-navigation-20261205/notification-return.png)、[迟到响应留在新聊天](evidence/chat-navigation-20261205/late-navigation.png)。临时启动／种入／浏览器脚本留在 `.aibot-scratch/verify-tools/chat-navigation/`；原失败截图保留在临时证据区，不作为通过证据。

## 未覆盖范围

未执行冻结候选完整 Windows、真实安装、原生系统通知、手机尺寸实窗及真实模型账号验收，未发布。现有后台执行、历史写入和授权保护保持原实现；定向后端测试验证持续聊天之外的普通历史切换仍为 409。
