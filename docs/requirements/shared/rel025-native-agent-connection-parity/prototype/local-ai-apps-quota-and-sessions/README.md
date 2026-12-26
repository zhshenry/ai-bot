# 本机 AI 应用连接、额度与原生会话高保真原型（REL025 · v2 对齐新版应用/连接器 UI）

纯本地离线可交互原型，零外部依赖（无 CDN、无外链脚本或字体），严格复用主程序新版 `src/styles.css` 与 `DESIGN.md` 中的：
- **Daylight 浅色 / Midnight 深色** 精确颜色 Token；
- **`[data-connection-card]` + `ConnectionBlock` + 左侧 25px 竖向连接导轨线** 与 **`ConnectionValue` 三列键值行 / `ConnectionRow` 子折叠行**；
- **`DESIGN.md` 新增 `.ui-button-xs`（22px 行内紧凑按钮）** 与 `@container connection (max-width: 440px)` 窄窗响应式折叠布局；
- **单来源 36px `HeroAction` vs 多来源行内主按钮** 规范。

## 打开方式

直接在浏览器打开 [index.html](index.html) 即可交互体验（支持切换 `Daylight / Midnight` 皮肤与 `780px 宽窗 / 410px 窄窗`）。

## 覆盖的 9 个完整场景

1. **应用目录 + 顶栏「订阅额度」快览 Popover**：保持 `DESIGN.md` 紧凑单行列表（不放进度条），呈现 `WorkBuddy`（办公桌面端）与 `WorkBuddy Code`（编程 CLI，兼容搜 `CodeBuddy`/`cbc`）官方双线拆分。
2. **Codex（双来源合并 + 订阅额度）**：`桌面客户端` + `命令行工具` 同卡堆叠 + 下方独立同风格 `订阅额度` 卡（可切换正常 / 预警 84% / 已触顶 / API Key 按量 / 登录过期 / 429 冷却 6 态）+ `原生会话` 轻调度台（含真实可提交的「新建原生会话」弹窗与分叉/重命名/压缩/停止菜单）。
3. **Claude Code（免 Node SHA-256 官方托管安装）**：命令行行内一键点击「安装官方版」模拟校验下载与状态切换。
4. **DeepSeek Harness (DSH)（预付费余额卡）**：展示 CNY/USD 余额与充值/赠送明细，可切换「0.3 账号登录态（无独立 Key 不误报失效）」。
5. **WorkBuddy（拆分后单来源办公桌面端）**：右上角 36px `HeroAction`、`每日签到 / 读取会话 / 控制会话` 三态子行、顶部签到积分卡与原生会话调度台。
6. **WorkBuddy Code（独立编程 CLI）**：呈现不注入默认 `CODEBUDDY_CONFIG_DIR` 保住 `~/.codebuddy.json` MCP 的运行态摘要与原生会话分叉。
7. **CodeAI Desktop（运行态摘要，不造假额度条）**：展示升级保绑版本、当前引擎/供应商摘要、原窗口联动与「在 CodeAI 中打开」。
8. **果办 OfficeAce（去 `1.11.0` 死锁 + `onDemand` 待机 + 本地/云端双栖会话）**：展示待机按需启动、云端服务状态及带「本地」「云端」「等待确认」角标的原生会话调度台。
9. **聊天框内联交互卡片（0A 骨架预览）**：严格复用现有两套聊天卡片壳——「发起应用对话」卡片（`ApplicationTaskCard`，承载运行中 `item.updated` 流式进度与桌面端 `waiting-user` 等待态一键打开）以及 `PendingApproval` / `QuestionCard` / `AskCard`（承载人话命令审批 + 本会话记住、带 `A/B/C` 字母标识的统一提问/表单、`ExitPlanMode` 计划审批及处理后折叠的 `AskSettledLine`）。
