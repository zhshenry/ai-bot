# REL002 · 自动更新开关

日期：2026-12-04。用户要求在截图的「关于 → 更新」新增是否开启自动更新的按钮。本项从干净的 v0.2.2 代码及发行记录提交 `7f40fccb24402823b596de84928cf1b8de778f64` 开始，使用 `codex/auto-update-toggle`，不修改已发布资产。

## 目标与兼容行为

在现有更新分组新增「自动更新」开关，使用共享 SettingRow／Switch，即时保存到本机 Electron userData 的 update-preferences.json。默认开启，缺少新字段的旧偏好保持原自动检查／下载行为。安装始终由用户确认。

| 原行为 | 新行为 | 必须保留 |
| --- | --- | --- |
| 启动 30 秒后及每 4 小时自动检查、下载 | 开启时沿用；关闭时停止后台检查和下载 | 关闭后手动检查仍可下载、明确确认安装 |
| 更新请求可在后台进行 | 关闭时取消当前下载，等待旧请求结束并撤销待安装包 | 迟到事件不能恢复旧更新；安装交接后不可修改开关 |
| 仅保存预发布订阅偏好 | 独立保存自动更新与预发布订阅 | 修改任一项不重置另一项；关闭自动更新时改通道不触发网络 |
| 老桌面桥接没有新方法 | 没有能力时不显示新开关 | 原手动更新及预发布开关继续工作 |

## 任务与验证

- [x] 核对原更新、权限、偏好和设置布局；受影响基线为 Node 60 项、Vitest 27 项通过，0 失败／跳过。
- [x] 增加偏好、原生 IPC、后台请求控制及相应回归。
- [x] 在关于页新增开关、保存反馈、中英文和设置搜索词。
- [x] 定向验证保存／重启、旧偏好、手动更新、取消与迟到事件、权限、通道和安装锁定。
- [x] 在隔离环境实际验证设置交互、中英文、深浅色和窄窗，记录截图与未覆盖范围。
- [x] 同步 proposal、需求总表及实际验收结果。

本项只实现与验证功能，不提升版本、不发布新版本。原始输出放在 `.aibot-scratch/verify-evidence/auto-update-toggle-20261204/`。完整 Windows CI、实际新安装器与升级属于后续发行候选阶段，不以旧 v0.2.2 报告冒充本项验证。

## 实现与实际结果

本机源码和隔离验收已完成；2026-12-05 随 v0.2.3-rc.1 整合到 main 并发布为 RC，完整候选、真实安装／升级及公开下载见[发行验收](release-v0.2.3-rc.1-20261205.md#最终发行结果)。偏好存储新增 autoUpdate，旧文件缺失该字段时为 true；两个 IPC setter 原子保存两项选择，沿用原窗口／frame 权限校验与安装锁定。后台计时仍为启动 30 秒及每 4 小时，由协调器阻止关闭后的后台请求。关闭时取消下载、忽略旧检查结果并等待请求结束，撤销待安装包；手动检查仍可下载并由用户确认安装。开启时立即恢复后台检查，不清除由手动操作准备好的同版本更新。

修改的原生运行文件已在现有打包路径中，无新增运行时模块、依赖或构建清单项；新测试只通过既有 Node／Vitest 入口选择。本项没有修改 CI 平台、范围选择或已发布资产。

下表是独立命令结果，不累计重跑项；源码、基线及输出索引见[验证上下文](evidence/auto-update-toggle-20261204/context.json)。

| 检查 | 结果 |
| --- | --- |
| 原受影响基线 | Node 60 项、Vitest 4 文件 27 项通过 |
| 自动更新新增行为的实现前复现 | 6 项失败；保留[原始输出](evidence/auto-update-toggle-20261204/node-automatic-before.log) |
| 偏好、自动更新、原协调器、RC 通道、安装和真实 bundled SDK 回环 | [96 项通过](evidence/auto-update-toggle-20261204/node-after.log)，0 失败／跳过 |
| 原生权限／IPC、开关 DOM、设置页面／搜索、更新文案及本地化 | [7 文件 91 项通过](evidence/auto-update-toggle-20261204/vitest-after.json)，0 失败／跳过 |
| 停止过程文案状态调整后的原生／开关复核 | [3 文件 31 项通过](evidence/auto-update-toggle-20261204/vitest-preference-final.json)，为前述集合子集，不重复计数 |
| 新增中英文搜索用例与文档引用 | [2 文件 54 项通过](evidence/auto-update-toggle-20261204/search-docs-final.json)，含设置索引 46 项及文档 8 项 |
| 类型、Lint、本地化、renderer 构建 | 通过；中英文均 12208 项。构建沿用已有大 chunk 提示，未扩大到拆包优化 |

## 隔离实窗验收

Browser plugin not available；复用项目既有 Electron／DevTools 夹具，运行源码原生主进程和本次独立构建的 renderer，使用回环模型夹具。地址 `http://127.0.0.1:22083/`，标题 AI Bot，工作区、HOME 与 Electron profile 均为本轮独立目录；结束后关闭所启动的两个 Electron 进程和服务。开发模式不启动真实下载，手动／后台更新控制由上述原生及 SDK 回环集合验证，不将开发截图称为新安装器验收。

实际路径：账号菜单 → 设置 → 关于 → 关闭自动更新 → 打开预发布 → 完整退出本轮 Electron → 同 profile 重启 → 读取两项偏好 → 外观切换深浅色 → 通用切换英文 → 390px 窄窗 → 空格键开启自动更新。两项值通过真实 preload／IPC 保存，文件与界面一致；默认自动更新为 true，关闭值在完整重启后仍为 false，另一项不被覆盖。

| 实窗检查 | 结果 |
| --- | --- |
| 页面身份、正文非空、无框架错误覆盖层 | 通过 |
| 目标交互期间 error／unhandled rejection／console warn 与 error | 无记录 |
| 1320×1000 中文浅色、深色 | 两开关和说明正常，保存／重启通过 |
| 390×844 英文窄窗 | 说明自然换行，两个开关均未越界 |
| 键盘空格 | 实际开启自动更新并保存，预发布值保持 true |

[原始结果](evidence/auto-update-toggle-20261204/ui.json) · [更新分组](evidence/auto-update-toggle-20261204/automatic-update-controls-zh.png) · [中文浅色](evidence/auto-update-toggle-20261204/automatic-update-light-zh.png) · [中文深色](evidence/auto-update-toggle-20261204/automatic-update-dark-zh.png) · [英文窄窗](evidence/auto-update-toggle-20261204/automatic-update-narrow-en.png)。

前两次实窗脚本分别因换文档后丢失窗口级监测变量、重启时在页面就绪前读取 sessionStorage 而失败；[首轮报告](evidence/auto-update-toggle-20261204/ui-first.json)与[次轮报告](evidence/auto-update-toggle-20261204/ui-second.json)保留。一次性脚本补充新文档监听并等待实际工作区就绪后，最终流程通过；没有修改共用浏览器工具、增加重试或放宽断言。
