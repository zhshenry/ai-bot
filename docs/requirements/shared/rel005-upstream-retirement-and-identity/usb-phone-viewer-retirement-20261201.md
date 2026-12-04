# USB 手机观看与接管退役验收

日期：2026-12-01。归属 [REL005](proposal.md#usb-手机观看与接管退役)。

2026-12-04 更新：本页当时保留的 Bot USB 控制工具，已在 [REL015](../rel015-prompt-and-tool-context-budget/qa.md#android-控制退役) 退役。下文继续记录本次观看与接管退役的历史范围。

## 当前范围

- 移除「观看并接管 USB 手机」设置、手机自动发现与电脑侧栏手机页签。
- 移除 USB 手机列表／投屏 WebSocket 路由、scrcpy 观看与人工输入实现、原生手机输入 IPC。
- 旧 `features.usbPhoneTakeover` 在读取及保存时清理；旧 Android 页签记录打开屏幕。
- 为旧页面保留 `androidDevice` 桥接方法名：状态固定不可用，截图及输入拒绝，不调用 IPC 或 ADB。
- Bot 手机 MCP、原审批及手机的执行轮次占用规则保留。测试工具的能力夹具增加 phone 类型，仍需显式测试密钥，正常应用不开放该测试路由。

技能编写、自动学习、技能流程的开关和运行逻辑未更改：自动学习依赖技能编写权限，技能流程独立保存和运行。

## 实际检查

| 检查 | 结果 |
| --- | --- |
| 8 文件定向回归 | 309 通过、18 条平台条件跳过、0 失败；包含页签、旧记录、旧开关、Bot 手机工具及能力夹具。 |
| 原生桥接 | 18/18 通过；旧方法仍在契约中，但无法发现、截图或控制手机。 |
| 语言目录与范围 Lint | 通过。 |
| 独立 UI 构建 | 通过；产物位于 `.aibot-scratch/build/ui/usb-viewer-retirement-20261201`。 |
| 当前源码隔离服务 | 旧开关无法恢复或持久化；手机列表和投屏路径均为 404。 |
| 当前源码隔离 Electron | 中文 1440px 与 600px 设置页通过，两个技能选项保留，无 USB 项及横向溢出；旧 Android 记录回到屏幕，固定四个电脑页签，键盘切换通过。 |
| Bot 手机占用 | 当前服务加测试凭据验证首个 Bot 和重复占用成功、并发 Bot 返回 409、无效凭据返回 401；不连接真实手机，不代表真实任务完成后的释放验收。 |

## 未通过与未覆盖

- 扩展 `ComputerPanel.simple.test.ts` 的四条文件页／默认目录断言失败；对应文件页实现不在本次修改范围。
- 扩展 ~~`phone-claim.e2e.test.ts`~~（已随 REL015 控制工具退役删除） 的四条旧原生 CLI 夹具超时：夹具只配置 Claude，未配置当前 Pi 主运行时，因此没有等到原生启动记录。该文件新增的退役开关检查通过；未将整个文件记为通过。
- 前后端全局类型检查未通过。最终检查在 `server/drivers/agents-call-triggers.ts:357` 报告 `run_now` 与当前动作类型不重叠；检查期间还观察到其他正在变更的例行任务类型／语言错误。未修改这些业务逻辑，不宣称全局类型检查通过。
- 未操作真实 USB 手机、用户数据或用户运行中的应用；未提交、推送、打包安装或发布。

## 证据

临时证据保留在 `.aibot-scratch/verify-evidence/usb-viewer-retirement-20261201/`：`rendered.json`、`claims.json`、`settings-zh.png`、`settings-narrow-zh.png`、`computer-zh.png`、`desktop.log`。每次验收使用独立数据、HOME 和 Electron profile；服务及桌面进程已退出。

测试与检查日志位于 `.aibot-scratch/verify-evidence/`：`usb-viewer-focused.log`、`usb-viewer-tests.log`、`usb-viewer-tests-final.log`、`usb-viewer-build.log`、`usb-viewer-frontend-types-final.log`、`usb-viewer-server-types-final.log`。

已退役源文件与测试原件保存在 `.aibot-scratch/archive/usb-viewer-retirement-20261201/`，不涉及用户手机或工作文件。
