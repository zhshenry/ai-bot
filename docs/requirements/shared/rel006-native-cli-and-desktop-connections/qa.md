# REL006 验收 · 2026-11-29

[2026-11-30 收尾复核](../rel005-upstream-retirement-and-identity/closure-20261130.md)：以本轮记录区分源码、隔离验收、真实账号、平台、交接和发布。

[业务目标与任务](proposal.md) · [结构化结果](evidence/verification.json)

## 交付范围

「连接应用 → 本机 AI 应用」分为 CLI 工具七项和桌面端内置引擎四项。每项有自己的连接按钮、状态、程序路径和模型刷新目标，沿用现有卡片与共享设置控件。

| 应用 | CLI 实例 ID | Desktop 实例 ID |
| --- | --- | --- |
| Claude Code | `claude` | `claude-desktop` |
| Codex | `codex` | `codex-desktop` |
| Cursor Agent | `cursor` | `cursor-desktop` |
| DSH | `deepseek` | `deepseek-desktop` |
| Grok / pi / Hermes | `grok` / `pi` / `hermes` | 无 |

自动检测和手动路径限定对应来源。缺少某个来源时，不能借用另一来源执行或读取模型。状态缓存绑定实际运行程序；固定程序失效时保留路径供修复，不自动替换。状态区按十一项本机连接统计，不把相同驱动的 API 连接算入。

可识别的旧桌面来源保留程序路径、环境和连接状态，迁移通过现有配置保存及备份机制落盘。迁移后的来源记录阻止后续自动换源；已断开状态不会重新连接。已有自定义实例 ID 冲突及未知配置格式保持原样，不覆盖或改写，需要所有者先处理冲突或配置。

两种连接复用厂商驱动，本机配置和登录可能共享。这里调用桌面应用附带的任务引擎，不接管已有桌面窗口或聊天。

## 检查结果

- 前后端 TypeScript、独立前端构建、变更模块 Oxlint 和中英文目录检查通过。构建输出未覆盖当前应用产物。
- 按文件取最后一次结果去重：426 项通过、2 项未通过、11 项按平台或既有条件跳过。最初六个相关文件的基线为 74 通过、0 失败；新增检查覆盖来源隔离、幂等迁移、独立连接、路径保存后断开、模型读取、Pi 委派、缓存程序身份、固定路径保护和配置保留。
- 保留的两项未通过断言：`place-status.test.ts` 中屏幕控制帮助文案仍指向「设置 → 这个应用 → 帮助」；`PluginsPanel.i18n.test.ts` 把所有 `data-app-tile` 都视为已退役应用。它们不属于本次来源逻辑；翻译文件在修改前组件快照下复跑仍为 4 通过、1 失败。未把本轮称为全仓回归全通过。
- 本机只读发现检查中，四家的 Desktop 程序均有候选；每项候选都符合所属来源。该检查不运行厂商任务，不读取账号凭据，也不证明账号可调用。

## 隔离界面与接口

使用临时数据、临时 HOME、假 Pi 模型及本仓真实界面。精确匹配的临时 Codex 程序路径被映射至仓库假 app-server，真实厂商账号未参与。Browser 插件及 Playwright 不可用，复用本仓隐藏 Electron/CDP 验证工具。

十项流程检查通过：启动时迁移并保存旧桌面来源；两组分别显示 7/4 项；各自连接及断开；来源候选过滤、Esc 取消及路径保存；跨来源路径拒绝；分别读取模型；搜索及空结果恢复；缺少引擎的错误反馈；430px 窄窗及展开长路径无横向溢出；将已保存本机连接配置载入新的临时服务后，断开状态及路径保持。

中文浅色、英文深色及窄窗截图均已人工查看：

- [中文分组](evidence/groups-zh.png)
- [英文深色](evidence/groups-en-dark.png)
- [中文窄窗](evidence/groups-narrow-zh.png)
- [窄窗展开桌面来源与长路径](evidence/desktop-narrow-zh.png)

原生系统选择器的方向键选择无法在隐藏 Electron 窗口中完成；选项过滤、选择变更及 Esc 取消分别验证，未把它记录为系统弹层键盘验收通过。Premium 的 Python 静态审计未运行，本机没有可用 Python；项目自身类型、静态、构建及运行检查按上文记录。

原始工具及日志保留在 `.aibot-scratch/verify-tools/native-app-split-20261129/` 与 `.aibot-scratch/verify-evidence/native-app-split-20261129/`。临时进程和数据已关闭清理，独立 UI 构建清理后保留截图与报告。当前开发依赖、现有构建、用户数据及其他工作区改动保留。本次未提交、推送、打包或更新已安装应用；后端实例定义需重启开发应用后加载。

本机重新运行界面核对前，先恢复独立构建：

```powershell
node node_modules/vite/bin/vite.js build --outDir .aibot-scratch/verify-evidence/native-app-split-20261129/ui-build
node .aibot-scratch/verify-tools/native-app-split-20261129/check-ui.mjs
```
