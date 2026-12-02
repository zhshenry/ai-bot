# Antigravity 与 Linux 主机退役验收 · 2026-12-02

2026-12-01，用户确认退役 Antigravity，并停止 Linux 产品支持。本次只修改当前主目录，未同步另一会话的旧回归副本，未提交、推送、安装或发布。需求入口为 [REL005](proposal.md)。

## 交付范围

- Antigravity：移除专用登录、账户管理、运行驱动、安装／更新、模型目录及界面控件；专用旧测试和假 CLI 同步退役。旧账户与清理接口返回 HTTP 410、engine_retired。
- 旧数据：运行配置按驱动类型过滤全部 Antigravity 别名；写回配置时保留原条目及字段。没有卸载运行时或清除账户文件、凭据、Bot、聊天记录。隔离服务确认旧接口不会改写合成配置或凭据。
- Linux 主机：移除专用安装钩子、CUA／Hyprland 控制、软件渲染界面、打包、部署及 CI。应用、服务、开发和旧容器主机入口在加载用户数据前拒绝 Linux。Electron 的打包文件清单包含同一平台守卫。旧原生 Linux 控制通道只返回不可用。
- Windows：保留现有 Bot、普通技能、Docker／WSL 私有桌面、SSH 工作环境和共享工具。Windows 运行 Bot 的 Linux 工作环境与 Linux 版 AI Bot 主机分别处理。
- CI：八个 Windows 分片包含通用端到端测试；去掉 Linux 补充分片和打包任务。通用 E2E 在新 Windows 全量上的通过率与耗时尚待完整 runner 验证。

## 共用安装器的含义

此前提到的 60 项独立安装器测试检查共用的下载、哈希校验、路径、权限和安全解压。GitHub CLI 与其他 CLI／更新流程仍依赖这些能力，因此保留共用机制和保护测试；只移除已退役功能的专用场景。Windows 上依赖特定系统夹具的跳过仍按跳过记录，不计作通过。

## 实际验证

| 检查 | 结果 |
| --- | --- |
| 退役核心专项 | 196 通过，0 失败 |
| 共享安装／配置／模型与权限回归 | 421 通过，1 项既有断言失败，74 跳过 |
| Windows 桌面与共享 ACP 回归 | 346 通过，2 项既有断言失败，13 跳过 |
| 验证文档与引擎预览引用 | 13 通过 |
| 最终平台守卫与打包清单复验 | 8 通过，包含于核心专项，未重复累计 |
| 前端类型、生产服务类型、前端构建、服务打包 | 通过 |
| Electron 394 模块语法、修改文件 Lint、两种语言 | 通过 |
| 已删除模块的源码导入检查 | 0 个残留 |
| 独立打包服务器 | 脱离 node_modules 启动、13 个代理路径、MCP 标准输入输出、doctor／bots、加密备份、回环信任与编译缓存重启通过 |
| 独立 Windows Chrome 界面及 Pi SDK | 6 项检查通过，无 pageerror；1150px／430px，无页面横向溢出 |

隔离界面在独立临时 home／profile 和自有 loopback 模型服务上验证，没有访问真实账号、用户数据或付费模型。Browser 插件不可用，使用已有本地 Playwright 和无头 Windows Chrome。

生产服务检查中观察到并行微信模块的版本引用错误，随后由并行修改修正；本次没有编辑微信模块。修正后重新完成生产类型、服务打包、独立打包运行和界面验收。

## 保留的问题与未执行项

全局服务类型检查仍有两项既有测试类型错误：MCP 代理测试的可选参数和触发工具测试的联合类型字段。扩展回归保留三项既有界面断言失败：团队菜单旧文案、主题数量和应用窗口样式。此次没有恢复旧主题、旧文案或旧页面来满足它们。具体测试名见[结构化结果](evidence/platform-retirement-20261202/results.json)。

本记录不代表新的全量 Windows runner 已通过。真实 NSIS 安装、外部服务、真实账号以及发布尚未执行。旧回归候选仍不包含本次退役，必须先将本次变更纳入统一候选，才能以该候选重新做全量与安装验收。

## 证据

- [模型设置宽窗](evidence/platform-retirement-20261202/settings-ai-wide.png)
- [运行环境宽窗](evidence/platform-retirement-20261202/settings-runtime-wide.png)
- [运行环境窄窗](evidence/platform-retirement-20261202/settings-runtime-narrow.png)
- [实际结果摘要](evidence/platform-retirement-20261202/results.json)

原始日志和逐文件修改／删除清单保存在 .aibot-scratch/verify-evidence/platform-retirement-20261201/；修改前快照及后续补充备份位于 .aibot-scratch/archive/platform-retirement-20261201/。当前 CI 和 Linux 说明已更新，旧说明原样留在 docs/archive/platform-retirement-20261202/。
