# 设置精简完成度复核（2026-11-28）

本表以原 58 条批注逐条计数，包含针对同一改动的重复批注，不能把批注数当成独立功能数。已纳入随后两张导览截图的选择，以及本次上游残留修复。核对对象是当前工作区源码，不是已发布安装包。所有改动仍在本地，未提交、推送、发布或重启用户应用。

## 数量

| 状态 | 批注数 | 含义 |
|---|---:|---|
| 代码完成 | 34 | 对应改造或删除已在源码落地；真实外部服务、硬件及完整安装包不因此自动视为验收 |
| 说明／保留 | 21 | 原批注主要问用途、区别、可用条件，或明确保留；不是 21 项待开发功能 |
| 部分完成 | 2 | 自有反馈接入、全软件统一验收仍有余项 |
| 按安排后续 | 1 | 自有 GitHub Releases 在线更新链路 |

共 37 条涉及改造，34 条完成、2 条部分完成、1 条后续。逐条状态以本表为准；旧回复中的“完成”不能扩展为全仓零残留、全功能实测或已经发布。

## 逐条对照

| 原批注 | 当前状态 | 已做的内容或剩余边界 | 当前代码依据 |
|---:|---|---|---|
| 1 | 代码完成 | 删除新增设备和旧配对入口 | [electron/settings-retirement.node-test.mjs](../../electron/settings-retirement.node-test.mjs) |
| 2 | 代码完成 | 删除已有远程设备管理；旧原生入口拒绝操作 | [electron/main.mjs](../../electron/main.mjs) |
| 3 | 说明／保留 | 本机后台运行仍供长任务、例行任务使用；不再关联配对 | [src/components/settings/BackgroundRunRow.tsx](../../src/components/settings/BackgroundRunRow.tsx) |
| 4 | 代码完成 | 合并运行环境；CLI 分母七种，不计 Pi | [src/components/settings/PlaceStatusRows.tsx](../../src/components/settings/PlaceStatusRows.tsx) |
| 5 | 代码完成 | 删除工具排列、圆形置顶、全局置顶设置与偏好 | [src/components/settings/pages/AppPages.tsx](../../src/components/settings/pages/AppPages.tsx) |
| 6 | 说明／保留 | 固定网页作为个人快捷面板保留 | ~~src/components/PinnedPanelsSettings.tsx~~（文件已移除，仅保留历史路径；原路径：~~`../../src/components/PinnedPanelsSettings.tsx`~~） |
| 7 | 代码完成 | 外观保留主题、材质、显示、字体宽度；布局折叠 | [src/components/settings/pages/AppPages.tsx](../../src/components/settings/pages/AppPages.tsx) |
| 8 | 说明／保留 | 离开邮件是团队管理服务能力；个人本机不承诺可用 | [src/components/AwayEmailsSetting.tsx](../../src/components/AwayEmailsSetting.tsx) |
| 9 | 代码完成 | 个性化和设备通知并入通用；作用范围区分 | [src/components/settings/pages/AppPages.tsx](../../src/components/settings/pages/AppPages.tsx) |
| 10 | 代码完成 | AI 模型与 CLI 应用分开；非聊天能力折叠 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 11 | 代码完成 | 删除 Bot 页重复个人资料卡 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 12 | 代码完成 | 删除新 Bot 的全局推理默认控制及写入 | [server/settings-retirement.test.ts](../../server/settings-retirement.test.ts) |
| 13 | 代码完成 | 删除缓存保活 UI、控制器和服务；旧写入口退役 | [server/settings-retirement.test.ts](../../server/settings-retirement.test.ts) |
| 14 | 说明／保留 | 本机技能共享与组织技能库按各自条件保留 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 15 | 说明／保留 | USB Android 能力保留；ADB／scrcpy／手机授权，未接真机 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 16 | 说明／保留 | 暂停 Bot 是旧活跃名额管理；仅同时有 pausedBots 和 awakeLimit 才显示 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 17 | 代码完成 | 两处保活一起处理；Bot 默认与规则及高级区 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 18 | 说明／保留 | SOCKS5 为内置浏览器公共网站出口；不是全系统 VPN | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 19 | 说明／保留 | Chrome 控制引擎选择保留在高级区；不是新浏览器账号 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 20 | 说明／保留 | 云桌面 boat.dev 保留；无强制 VPN 条件，未验证当前网络及真实账号 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 21 | 说明／保留 | 私有桌面仍需要容器运行时、桌面镜像及驱动 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 22 | 说明／保留 | 桌面详情保留为维护折叠区 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 23 | 说明／保留 | 已保存步骤保留在高级区；适用场景的动作复用 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 24 | 代码完成 | 运行环境统一配置；右侧只操作当前 Bot | [src/components/bot-panel/page-registry.ts](../../src/components/bot-panel/page-registry.ts) |
| 25 | 说明／保留 | 技能、技能流程、例行任务分别表示能力、复用步骤、时间安排 | [src/components/settings/pages/PlacePages.tsx](../../src/components/settings/pages/PlacePages.tsx) |
| 26 | 说明／保留 | 团队看板条件功能保留，显示开关归外观 | [src/components/settings/pages/AppPages.tsx](../../src/components/settings/pages/AppPages.tsx) |
| 27 | 代码完成 | 取消顶级功能 Tab；相关内容归 Bot 规则／外观 | [src/components/settings/settings-index.ts](../../src/components/settings/settings-index.ts) |
| 28 | 代码完成 | 移除 1Password 供应方、SDK 和界面；保留本地保险库 | [src/components/VaultSettings.tsx](../../src/components/VaultSettings.tsx) |
| 29 | 代码完成 | 保险库 AI 密钥跳转真实模型连接页 | [src/components/VaultSettings.tsx](../../src/components/VaultSettings.tsx) |
| 30 | 代码完成 | 合并数据和备份 | [src/components/settings/pages/DataPages.tsx](../../src/components/settings/pages/DataPages.tsx) |
| 31 | 说明／保留 | 源应用迁移、CLI 配置导入、加密备份恢复按来源分组保留 | [src/components/settings/pages/DataPages.tsx](../../src/components/settings/pages/DataPages.tsx) |
| 32 | 代码完成 | 删除公司计划备份、调度传输和工作区云迁移入口 | [electron/main.mjs](../../electron/main.mjs) |
| 33 | 代码完成 | 区分日常备份和一次性迁移 | [src/components/settings/pages/DataPages.tsx](../../src/components/settings/pages/DataPages.tsx) |
| 34 | 代码完成 | 个人资料归通用，组织连接依能力显示 | [src/components/settings/pages/AccountPages.tsx](../../src/components/settings/pages/AccountPages.tsx) |
| 35 | 按安排后续 | 自有 GitHub Releases 实际在线检查、下载安装、升级验证尚未接入 | [server/routes/update-check.ts](../../server/routes/update-check.ts) |
| 36 | 部分完成 | 帮助中心及上游反馈已删除；自有反馈收件服务尚未接入 | [src/components/settings/pages/AppPages.tsx](../../src/components/settings/pages/AppPages.tsx) |
| 37 | 代码完成 | 按后续两张截图移除九步应用导览，保留完整欢迎及重播 | [src/components/AppSettingsRows.tsx](../../src/components/AppSettingsRows.tsx) |
| 38 | 代码完成 | 关于弹窗内容与链接改为本产品 | ~~src/components/AboutDialog.tsx~~（文件已移除，仅保留历史路径；原路径：~~`../../src/components/AboutDialog.tsx`~~） |
| 39 | 代码完成 | 删除旧远程客户端入口；历史数据不擦除 | [electron/main.mjs](../../electron/main.mjs) |
| 40 | 代码完成 | 七个顶级设置栏目及安全别名 | [src/components/settings/settings-index.ts](../../src/components/settings/settings-index.ts) |
| 41 | 说明／保留 | 保留不同能力和全局／设备／Bot／对话作用范围 | [UX-CONTRACT.md](../../UX-CONTRACT.md) |
| 42 | 说明／保留 | 详情供查看和上下文入口，齿轮负责行为编辑 | [src/components/bot-panel/DetailsTab.tsx](../../src/components/bot-panel/DetailsTab.tsx) |
| 43 | 说明／保留 | 职务在 Bot 设置编辑；非空时显示在名称下 | [src/components/bot-panel/PanelShell.tsx](../../src/components/bot-panel/PanelShell.tsx) |
| 44 | 代码完成 | 执行记录仅留详情入口 | [src/components/bot-panel/DetailsTab.tsx](../../src/components/bot-panel/DetailsTab.tsx) |
| 45 | 说明／保留 | 共享会话的条件成员访问能力保留；不是公开发布 | [src/components/bot-panel/DetailsTab.tsx](../../src/components/bot-panel/DetailsTab.tsx) |
| 46 | 代码完成 | 执行记录明确为整个 Bot，避免误称当前对话 | [src/components/bot-panel/DetailsTab.tsx](../../src/components/bot-panel/DetailsTab.tsx) |
| 47 | 代码完成 | 删除资料库执行记录入口 | [src/components/bot-panel/LibraryTab.tsx](../../src/components/bot-panel/LibraryTab.tsx) |
| 48 | 代码完成 | 记忆、技能、文件夹归详情；资料库聚焦产物 | [src/components/bot-panel/LibraryTab.tsx](../../src/components/bot-panel/LibraryTab.tsx) |
| 49 | 代码完成 | 电脑页选当前环境；全局配置跳运行环境 | [src/components/bot-panel/page-registry.ts](../../src/components/bot-panel/page-registry.ts) |
| 50 | 代码完成 | 唯一 Bot 设置和同页更多设置；设备通话模式归通用 | [src/components/bot-panel/MoreBotSettings.tsx](../../src/components/bot-panel/MoreBotSettings.tsx) |
| 51 | 代码完成 | 清理已核实未挂载候选 UI；不代表全仓所有孤立代码都已查尽 | [src/components/settings/pages/SettingsPageBody.tsx](../../src/components/settings/pages/SettingsPageBody.tsx) |
| 52 | 说明／保留 | Pi 主 Bot 调用 Claude／Codex／Cursor 等 CLI 的方向保留 | [server/native-cli-apps.ts](../../server/native-cli-apps.ts) |
| 53 | 代码完成 | 删除休眠提取和旧辅助提供方；Jev 和图片目录独立保留 | [server/extractor/index.ts](../../server/extractor/index.ts) |
| 54 | 说明／保留 | 不恢复计费页；保留底层用量和额度规则。当前无独立预算额度编辑页 | [server/routes/usage.ts](../../server/routes/usage.ts) |
| 55 | 代码完成 | 清理全局简洁／高级模式；局部高级折叠保留 | [src/components/settings/AdvancedSection.tsx](../../src/components/settings/AdvancedSection.tsx) |
| 56 | 代码完成 | 同步设置搜索、真实索引和 Bot 设置地图 | [shared/settings-places.ts](../../shared/settings-places.ts) |
| 57 | 代码完成 | 独立 control-plane／relay／sidecar、旧手机与企业授权加载已退役；共用实现迁入 shared，原生授权／CUA 与产物验证通过。许可与存量兼容保留 | [兼容清理完成记录](compat-cleanup-20261128.md) |
| 58 | 部分完成 | 设置与 Bot 面板落实统一规则；未完成全软件所有页面、主题、硬件和厂商流程的统一验收 | [UX-CONTRACT.md](../../UX-CONTRACT.md) |

## 当前仍未完成的四条

- 35：按 OnoSan 方案接通自有 Releases，包括更新清单、下载、安装、签名与回滚／升级验证。本轮没有实施此链路。
- 36：帮助和上游反馈已下线；自有反馈接收、上传、结果回执尚未接入。
- 57：本轮完成剩余独立服务、旧协议包、企业授权加载和原生标识清理，旧凭据无法恢复退役通道。许可署名及历史数据／资源兼容按边界保留，不要求破坏性改写为字符串零命中。详见[兼容清理完成记录](compat-cleanup-20261128.md)。
- 58：设置和 Bot 相关编辑入口、作用范围、即时保存／复杂保存取消、删除确认及高级区规则已落实；没有完成全软件逐页逐主题逐厂商验收。

## 本次上游依赖修复

Windows 下载和打包清单改为 Vercel 官方 agent-browser 0.45.0；文件大小 22651904，SHA-256 为 191a4a04bed6fbecc0260eb0fe73f1ab3779a9595bb74e414606b4f57a0ff120，与官方 GitHub 资产元数据及下载字节一致。Linux 原固定版本保留。固定 Chromium 资源和所有许可说明保留。

来源：[官方版本](https://github.com/vercel-labs/agent-browser/releases/tag/v0.45.0)、[Windows 输出管道修复](https://github.com/vercel-labs/agent-browser/pull/2160)。原定制 Windows 构建脚本、补丁和 CI 已移除。项目自带的原生隔离 smoke 测试已通过：新 HOME 自动发现、MCP 冷启动、本地页面输入点击、网关读取／截图、同 MCP 关闭重开、PNG、两个 Bot cookie 和 localStorage 隔离。测试自动清理其浏览器、HTTP 服务和临时 HOME。

旧更新工厂和 npm 更新建议、云套餐推广模块、上游社区上传入口／发送逻辑已移除。社区不可用时仍能保存模板，用户自己的 GitHub 仓库导出链路保留；不虚构新的公共社区仓库。产品下载入口指向本产品 Releases 页面；公告图片只接受本产品目录，默认远程公告源仍为空。

旧服务器下载安装／更新脚本现在在运行外部命令之前明确拒绝执行。旧上游发布、稳定晋级、npm 发布、连接器发布、镜像同步、上游 CLA 工作流已撤下；未建立新的自动发布服务。Docker 默认为本地镜像并禁止隐式拉取；仍可从当前源码构建。npm 本地装配保留，输出本产品私有包，保留 LICENSE／NOTICE，不再带 1Password 依赖。旧原生托管主机白名单为空，不会向这些主机发送新配对请求。

这不是对旧服务功能的“迁移成功”声明：旧发布和安装服务已退役，自有接入仍待实现。没有修改用户的真实 Bot、会话、凭据、远程记录或浏览器状态。

## 复核方式与证据

结构复核读取当前索引、原生 CLI 统计、欢迎引导挂载、依赖表、图库、更新模块和浏览器发布清单；逐行路径已检查存在。这类静态检查不能证明真实厂商授权或硬件操作。定向测试、原生 smoke、构建和类型检查结果见后续验证段。证据目录为 .aibot-scratch/archive/legacy-experiments/upstream-remediation-20261128/，包含本轮修改前备份、官方元数据、固定资源缓存、输出日志。

## 本次最终验证

- 16 个定向 Vitest 文件：215 项通过、19 项因平台或运行条件跳过。覆盖浏览器固定版本与安装校验、更新入口、公告校验、模板导出／社区退役、原生配对拒绝、旧部署脚本拒绝、私有 npm 装配、当前 CI 工作流及 Linux 测试通道。
- UI、服务端、phone-protocol 三个 TypeScript 检查通过；仓库完整 oxlint 通过；Vite 生产构建通过，保留现有大 chunk 提示。
- 中英文校验通过，11953 条，完整率 100%。
- 设置、Bot 面板、Bot 编辑器三个目录的严格静态 UI 审计：0 项发现。模板卡片移除社区上传后的表现由组件渲染测试检查；没有把限定目录的审计扩展为全软件 UI 验收。
- 官方 Windows 0.45.0 下载字节匹配 GitHub 发布元数据的大小与散列。三个随包许可文件与该官方源代码标签逐一比对，字节一致。
- Windows 原生浏览器 smoke 在临时 HOME、临时应用数据及本地网页运行，覆盖自动发现、真实 MCP 冷启动、标题、输入点击、网关读取／元素位置／截图、关闭重开、PNG、两 Bot cookie 和 localStorage 隔离；测试结束清理自有浏览器、HTTP 服务与临时 HOME。

本次没有运行全库全部测试，没有测试真实厂商账户、USB 硬件、全主题、完整安装包或真实升级／回滚。没有声称当前用户运行的安装版已经更新。旧发布流程退役不等于自有发布服务完成；自有反馈接入和全软件一致性验收仍列为部分完成；兼容清理已在后续追加完成。

## 后续本机兼容清理

同日追加完成兼容清理：最终 76 个 Vitest 文件 1628 项通过、82 项跳过，12 个原生文件 120 项通过；类型、lint、构建、真实 CUA 与独立打包启动验收通过。旧企业预期改为明确退役的隔离验证，未恢复旧企业或计费层。原批注 57 更新为代码完成，具体保留边界和验证证据见[完成记录](compat-cleanup-20261128.md)。
