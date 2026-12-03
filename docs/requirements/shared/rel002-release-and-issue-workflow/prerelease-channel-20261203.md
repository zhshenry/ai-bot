# REL002 · 预发布更新通道验收

本记录保留 2026-12-03 的实现和实测范围。2026-12-04 用户已确定改用 RC；下文「无后缀数字预发布、原资产直接转正式、手动 prerelease 参数」已由 [RC 规则与新验收](rc-release-policy-20261204.md)替代。原始测试、界面证据保持原样，不代表新 RC 的线上发行验收。

日期：2026-12-03。入口：[proposal.md](proposal.md#预发布更新通道2026-12-03)。本地分支 codex/prerelease-update-channel 基于 main 042de0af1c01a19ca31ceba11110801ebf9c0a3c；尚未提交、合入、发版或修改真实 GitHub Release。

## 行为与兼容

- 关于 → 更新提供默认关闭的「接收预发布更新」，标题右侧复用共享设置标签显示 BETA，保存到本机 userData/update-preferences.json。开启接收预发布和正式版，关闭不降级；旧桥接不展示空开关，BETA 页不重复放置开关。
- 切换撤销原待安装更新，使用 bundled SDK 原有 CancellationToken 取消下载，等待旧请求结束后检查。晚到事件不能恢复原包；保存失败保留原值，重复保存和安装中更改被阻止。
- 原检查、下载、校验、显式安装、错误反馈及 IPC 权限继续回归。补齐开发、无更新源及历史便携构建的缺失状态文案，不恢复便携发行。
- 数字版本加 GitHub Pre-release 标记及原 latest.yml，不引入 -beta／-rc。发布参数与下载验收贯通；release:promote 绑定冻结 tag、批准 SHA、原安装验收及四项原始资产，仅修改 Release 元数据，拒绝向较旧正式版本切换。
- 工作流 prerelease 默认 false；跨版本预发布验证通过旧安装版真实偏好接口开启。v0.2.1 没有此接口，首次需正式更新或手动安装具备该能力的新版本。

## 实测结果

Windows，Node v24.16.0，当前依赖锁。按各文件最新结果汇总，未执行全仓 Windows 回归。

| 检查 | 结果 |
| --- | --- |
| Node：设备偏好、通道竞态、原更新器、待安装替换、原空闲规则、真实 bundled NSIS SDK、发行文件、转正式及工作流 | 95 通过，0 失败，0 跳过 |
| Vitest：github-updater、updater、开关 DOM、设置索引、设置窗口、更新文案、原生文案键 | 7 文件 84 通过，0 失败；含重复请求及真实文件写失败 |
| pnpm typecheck、pnpm lint | 通过 |
| node scripts/generate-locale.mjs --check | 通过；中英文 12205 项 |
| pnpm exec vite build | 通过；保留已有 ::highlight、依赖注释及大块提示 |
| Windows 工作流 | 全部 run 步骤通过 PowerShell 语法解析；实际执行四种 stage／prerelease 下载参数组合，无 GitHub 写入 |
| 独立 Electron、当前构建 UI、回环模型 | 关于页默认关闭、真实 preload／IPC 保存、完整进程重启保留、关闭订阅通过 |

SDK 使用真实 bundled NsisUpdater 和回环 HTTP，覆盖正式客户端跳过预发布、订阅预发布、继续接收正式版、不降级、安装交接及篡改字节拒绝。转正式使用合成资产和命令替身，覆盖 main 前进、缺少批准、tag 不符、安装哈希不符、失败验收、草稿／正式版拒绝；不是线上发布。

主要命令：

```sh
node --test electron/update-preferences.node-test.mjs electron/updater-channel.node-test.mjs electron/updater-coordinator.node-test.mjs electron/updater-staged-recheck.node-test.mjs electron/update-when-quiet.node-test.mjs scripts/release/github-update.node-test.mjs scripts/release/promote-release.node-test.mjs scripts/release/prerelease-workflow.node-test.mjs scripts/release/release.node-test.mjs
pnpm exec vitest run electron/github-updater.test.mjs electron/updater.test.mjs src/components/AppSettingsRows.updates.dom.test.ts src/components/settings/settings-index.test.ts src/components/settings/SettingsWindow.test.ts src/lib/updater.test.ts src/locales/native-keys.test.ts
```

## 界面验收与证据

Browser plugin not available；使用项目既有 Electron／DevTools 夹具。最终服务器 http://127.0.0.1:20632/，页面标题 AI Bot；HOME、工作区和 profile 全部隔离，结束后关闭所启动进程。

实际操作：账号菜单 → 设置 → 关于 → 开启 → 完整退出本轮 Electron → 同 profile 重启 → 读取为开启 → 外观页切换主题 → 通用页切换语言 → 关闭并读取偏好文件为 false。初次验证器的整页重载等待不能可靠完成，最终使用界面现有主题和语言按钮完成走查。

| 检查 | 结果 |
| --- | --- |
| 页面身份、正文非空、无错误覆盖层 | 通过 |
| 目标交互期间 runtime error／unhandled rejection 监听 | 无记录 |
| 1320×900 中文浅色及深色 | 开关、说明正常 |
| 390×844 英文窄窗 | 开关不越界，说明换行，退订可保存 |
| 原生偏好文件与完整重启 | 与界面一致，恢复 true，关闭保存 false |

[原始结果](evidence/prerelease-channel-20261203/ui.json) · [中文浅色](evidence/prerelease-channel-20261203/about-prerelease-light-zh.png) · [中文深色](evidence/prerelease-channel-20261203/about-prerelease-dark-zh.png) · [英文窄窗](evidence/prerelease-channel-20261203/about-prerelease-narrow-en.png)

## BETA 标识补充（2026-12-04）

用户要求在「接收预发布更新」旁增加 BETA。设置行复用原有 SettingsTag，在标题右侧显示，不增加行为或偏好。原开关 DOM 三项测试及 Vite 构建通过；独立 Electron 重走保存与重启流程，并核对中英文、深浅主题和 390px 窄窗均实际显示 BETA。目标交互期间没有记录运行错误，开关未越界。本次仍未提交或发布。

[原始结果](evidence/prerelease-beta-20261204/ui.json) · [设置行截图](evidence/prerelease-beta-20261204/prerelease-beta-row-zh.png) · [浅色](evidence/prerelease-beta-20261204/about-prerelease-light-zh.png) · [深色](evidence/prerelease-beta-20261204/about-prerelease-dark-zh.png) · [英文窄窗](evidence/prerelease-beta-20261204/about-prerelease-narrow-en.png)。本轮隔离地址为 http://127.0.0.1:20152/，旧证据保持原样。

## 待验收

真实 GitHub 预发布、转正式、下载后 NSIS 安装及通道跨版本升级留待新候选；没有创建 Release 或调用线上发布工作流。主分支已有模型清单预检及另外两项回归失败未在本次修复，定向通过不代表全仓全绿。CI 测试分层、消除重复全量和统一构建产物留待后续。
