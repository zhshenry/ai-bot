# REL026 验收记录

[v0.4.0-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.4.0-rc.1) 已发布 Windows 预发布版，通过[完整回归](https://github.com/zhshenry/ai-bot/actions/runs/52040900992)、[公开安装](https://github.com/zhshenry/ai-bot/actions/runs/52047826701)和两条升级验收。企业部署、连接器分发与厂商账号联调单独验收。

## 开发版隔离验收

2026-12-23，Windows 11，Node 24.16.0，`dev` 的 `c6f38738e` 加本项未提交改动。未发布。

### 环境

按 [验证入口](../../../verification/README.md)的 `node --experimental-strip-types scripts/control-ai-bot.ts ui launch` 启动：假引擎 fixture、真实渲染进程的预览、无头 Chrome for Testing 158，由 agent-browser 0.45.1 驱动。数据目录是临时的 `.aibot-scratch/tmp/aibot-verify-data-*`，不涉及用户的应用和数据。界面语言中文，另跑一轮英文；皮肤 Daylight 和 Midnight；窗口 1000 × 1500，窄窗 460 × 1400。

fixture 所在机器没有安装 WorkBuddy、TRAE CN 等桌面应用，这些应用的已连接状态没有在真实渲染里出现，由组件测试和原型覆盖。

### 操作与结果

| 操作 | 结果 | 证据 |
| --- | --- | --- |
| 打开 WorkBuddy | 应用名下「2 种连接方式 · 未连接」；「桌面客户端」「命令行工具」两个块默认展开；第一个带实心「连接」，第二个是描边 | [01](evidence/01-workbuddy.png) |
| 点第一个块头，再点第二个 | 各自收起和展开，另一个不动：`workbuddy:false, cli:true`，随后 `workbuddy:true, cli:false` | [03](evidence/03-workbuddy-fold.png) |
| 悬停块头、悬停功能行头 | 底色宽度等于块宽和卡片内宽（都是 712px），不再只从左侧一段开始 | [04](evidence/04-workbuddy-row-open.png) |
| 展开「每日签到」 | 行头下方出现说明和「连接签到」；引导线穿过展开的行 | [04](evidence/04-workbuddy-row-open.png) |
| 打开 TRAE CN、Claude Code、Grok Build | 没有「连接范围」和「登录与配置」；多个命令行方式的「能做什么」合成一行；多来源的选择是「来源」行 | [05](evidence/05-trae-cn.png) · [06](evidence/06-claude-code.png) · [07](evidence/07-grok-build.png) |
| 微信点「显示登录二维码」 | 出现二维码和说明，操作变成「取消登录」，胶囊显示「等待扫码」 | [09](evidence/09-weixin-qr.png) |
| 飞书切到「手动配置」 | App ID、App Secret 成行，「开发者后台」在 App ID 行 | [12](evidence/12-feishu-manual.png) |
| 打开 WeLink、CodeHub | 命令行工具和应用版本成行，「一键安装」「检查更新」「重新扫描」「手动填写路径」是行内操作 | [13](evidence/13-welink.png) · [14](evidence/14-codehub.png) |
| 打开 QQ、邮件、GitHub、OfficeAce、CodeAI | 都是一张状态卡，块头带胶囊和行尾操作 | [10](evidence/10-qq.png) · [15](evidence/15-email.png) · [16](evidence/16-github.png) · [17](evidence/17-officeace.png) · [18](evidence/18-codeai.png) |
| 点块头的「更新」 | 弹出更新确认；两个块都保持展开 | [50](evidence/50-update-confirm.png) |
| 取消后点「⋯」 | 打开管理菜单，两个块都保持展开 | [51](evidence/51-connector-menu.png) |
| 窗口缩到 460px | 块头分两行，行内操作落到值下方，「App Secret」一行放得下 | [20](evidence/20-workbuddy-narrow.png)–[23](evidence/23-weixin-qr-narrow.png) |
| 切到 Midnight | 胶囊、引导线、实心和描边按钮都可辨 | [30](evidence/30-workbuddy-midnight.png)–[32](evidence/32-weixin-midnight.png) |
| 切到英文 | 标签列加宽，`Status`、`Path`、`Sign-in` 完整显示 | [40](evidence/40-workbuddy-en.png) |

「更新」「⋯」和连接器状态行的三张图用了只在渲染进程里替换的目录接口，原因和范围见[证据说明](evidence/README.md)。测量值也列在那里。

### 本地检查

- `pnpm typecheck`、`pnpm lint`、`pnpm i18n:check`（中文 13882 / 13882）、`pnpm check:contrast` 通过。
- 直接相关的组件测试按新交互更新后通过；全量结果见下方「完整测试」。

### 未覆盖

- 真实连接器源下的更新、安装和卸载。隔离 fixture 没有连接器源，只核对了入口位置、弹窗和菜单的打开。
- Electron 文件选择桥（`window.ogb.pickWelinkCli`、`pickCodeHubCli`）在浏览器预览里不存在，「选择工具」「重新选择工具」按钮没有在真实渲染里出现，只有组件测试覆盖。
- 真实账号的扫码、登录和签到；WorkBuddy、TRAE CN、Qoder CN 的已连接状态。
- 安装包、完整 Windows 回归和升级，随候选版本另验。

## 完整测试

2026-12-23，本机 Windows 11、Node 24.16.0，`dev` 的 `c6f38738e` 加本项未提交改动。

| 检查 | 结果 |
| --- | --- |
| `pnpm exec vitest run src` | 1090 个文件通过、1 个跳过；11936 项通过、1 项跳过、3 项 todo |
| `pnpm test:electron` | 1902 项：1865 通过、4 失败、33 跳过 |
| `pnpm test:packaged-server` | 通过 |
| 全量 `pnpm test` | 中途手动终止，不作为通过依据；已出现的失败见下 |

失败都不在本项范围：

- **建符号链接的测试。** 本机普通进程不能创建符号链接：`fs.symlinkSync` 对 `file` 和 `dir` 都返回 `EPERM`，只有 junction 可以。vitest 里 12 个 server 文件、Electron 里 4 项都败在 `EPERM: operation not permitted, symlink`。把 `c6f38738e` 检出到不带任何改动的临时工作树重跑：vitest 里先出现的 11 个文件同样全部失败（59 项失败、576 通过、6 跳过），本项工作区里这些文件是 58 项失败；`picture-file` 是之后出现的，单独重跑确认是同一报错。Electron 同样是 1865 通过、4 失败、33 跳过，失败的是同 4 项。
- **`scripts/testing/` 里驱动真实渲染进程的 e2e。** 这些文件只在 agent-browser 二进制存在时启用，本机这个二进制是本次截图时装上的。CI 的必过矩阵不准备它，这些文件在 CI 里跳过；advisory 的 `ui-smoke` 只跑其中 11 个。全量里失败的 9 个都不在这 11 个里，也没有一个打开「应用连接」面板。单独重跑了两个：`team-map-computers-ui` 败在收尾断言，它用 `child.kill("SIGINT")` 停 fixture，在 Windows 上是强杀，fixture 来不及删掉自己的数据目录；`team-lifecycle-ui` 败在点「Add department」，而 `c6f38738e` 里这个菜单项的文案已经是「Add team」（`sidebar.addDepartment`）。其余 7 个没有逐个定位。
- **全量没有跑完。** e2e 逐个启动真实渲染进程，中途机器休眠，醒来后同一个文件又跑了很久，于是手动终止。

这些结果不代替候选版本的完整 Windows 回归。

## 交接回执

回执和日志在 `.aibot-scratch/verify-evidence/rel026-app-detail-20261223-clean/`：`batch.json` 是索引，两份回执在 `batch.json.parts/`。清单是 `.aibot-scratch/rel026/handoff.json`，共 99 个文件；`--split-shared` 把语言资源和需求总表分到单独一份共享清单，其余是本项清单。

回执在干净的 `c6f38738e` 检出里生成：把本项 99 个文件原样拷入，再运行 `pnpm release:handoff --snapshot --split-shared`，用的是已提交的选测规则。在共享工作区里的第一次运行停在选测（`rel026-app-detail-20261223/`，失败回执保留）：另一会话尚未提交的 `scripts/release/preflight.mjs` 把 `server/connector-packages/openx.test.ts` 列为必查，这个文件在 `c6f38738e` 里不存在。

需求总表同时带着另一会话尚未交接的 REL025、REL006 行，共享回执按快照时的整份文件记录；这些行不属于本项。
