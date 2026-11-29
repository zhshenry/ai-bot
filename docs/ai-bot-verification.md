# AI Bot 验证记录

日期：2026-11-25。

## 设置右侧布局统一

- 参照本轮 GROK Bot 截图，18 个设置页共用居中的内容列：最大宽度 720px，桌面左右各 32px、窄窗各 16px；标题顶部 32px、下方 16px。分组间距为桌面 32px／窄窗 24px，分组标题改为常规灰字。卡片圆角 14px、行至少高 48px、按钮及下拉框高 32px、输入框高 36px。下拉框在 96–240px 内按文案取宽度，显式设置卡片统一宽度及窄窗整行规则继续有效。
- AI 展开区、CLI 路径输入框、花费页、保险库、设备地图和添加电脑步骤接入共用尺寸。人员与安装列表共用表头和数据列宽，窄窗改为分行记录；新建安装表单按卡片可用宽度切换单双列。收紧人员表单叠加的旧间距，移除安装表单的内层卡片边框。设置导航、保存接口、页面可见性、已下线手机入口及模型读取行为保持原有规则。
- 本地 14 页使用真实隔离 Electron；存储、人员、安装、套餐 4 页使用同一 Electron 中无桌面桥的合成服务端／Cloud 上下文，不代表真实 Cloud 账号或业务接口验收。实窗覆盖普通／高级模式、Daylight／Midnight／雾珀、1280／900／600／400px、折叠展开、全部主题、7 个 CLI 设置区、路径表单和添加电脑子页面。
- 最终构建的本地实窗 641 项、条件页面 41 项共 682 项检查通过，无横向溢出及渲染异常。`npm run build`、`npm run lint`、父仓库 `npm run check:typography` 和本轮文件的 `git diff --check` 通过；构建保留已有大体积 chunk 提示。
- 已有测试共 352 项通过、62 项失败；其中 13 个完整通过的文件共 281 项，含共享控件、导航、标题、页面索引、存储、CLI、人员与安装。人员／安装 12 项与下拉框 3 项在最终修改后复核通过。失败集中在 `SettingsWindow.test.ts` 的 7 个旧导航／手机预期和 `DevicesPage.dom.test.ts` 的 55 个旧手机配对相关预期，未因本轮排版恢复已下线功能。完整批次还输出旧设备测试请求本机 3000 端口的拒绝连接信息。
- 上述 62 项旧预期及侧栏的 7 项旧头像／品牌断言已在 2026-11-26 收尾；当前结果见末尾「剩余回归收尾」。
- 严格静态审查保留 5 个 HEAD 中同样存在的提示，无新增：通用 Switch 通过 props 传递操作的检测误报、3 个现有原生验证表单、玻璃滚动容器的既有 WebKit 轨道规则。本轮保持验证和滚动行为。依据为 `settings-layout-audit.json`、`settings-layout-audit-baseline.json`、`settings-layout-audit-delta.json`；未将严格审查写成全通过。
- 证据保存在本次独立验证目录：`settings-layout-before-result.json`、`settings-layout-after-result.json`、`settings-layout-conditional-result.json`、`settings-layout-*.png`、`settings-layout-tests.json`、`settings-layout-forms-tests.json`、`settings-layout-select-tests.json` 及两个 `verify-settings-*.mjs` 脚本。全部使用隔离数据，未读取用户现有聊天或真实凭据。

## ModelGo 赞助推广移除

- 删除推广卡组件与赞助辅助模块，移除自动提示队列、首次引导推广行、桌面通知登记和设置中的赞助事件。删除专用翻译、预览和基准脚本里的推广关闭标记；普通模型配置链接改为无推广参数的官网地址。已有模型配置、密钥及通用保存行为保留。
- 5 个相关测试文件 138 项、桌面偏好测试 24 项通过。覆盖原先符合推广条件的桌面、浏览器、Cloud 与 Team 场景、旧通知记录忽略、普通模型配置以及其他通知的顺序。构建、lint、字阶和严格静态 UI 审查通过。
- 隔离 Electron 实窗 22 项通过：全新配置未写入推广关闭标记，等待后无推广；旧会话通知、旧预览参数、深色窄窗及写入旧桌面通知后重启均不恢复推广；七种 CLI 设置正常显示。推广事件与带推广参数的请求均为 0，无渲染异常。控制台仅有既有 Electron 开发提示、手机接口 410、本机导入接口 403 和隔离实例不提供启动诊断接口的 404。
- 证据为本次独立验证目录的 `modelgo-removal-tests.json`、`modelgo-removal-result.json`、`modelgo-removal-*.png` 与 `verify-modelgo-removal.mjs`。未访问用户现有聊天或真实模型凭据。

## 侧栏底部垂直间距

- 简洁侧栏底部容器上内边距由 8px 改为 0，底部由 16px 改为 8px。无状态卡时，收件箱与账号行之间留白由 12px 收至 4px；原有 48px 收件箱行、44px 账号行及 36px 头像和应用按钮保持原尺寸。
- 隔离 Electron 实窗 26 项通过，覆盖 Daylight、Midnight、雾珀和 900px 窗口：实际测得行间距 4px、底部 8px，无横向溢出，收件箱、账号菜单和应用弹窗均可打开及退出，无渲染异常。构建、lint、字阶和严格静态 UI 审查通过。
- 控制台保留开发 Electron 的 CSP 提示，以及 `/api/phones` 已下线的 410 和隔离服务不允许本机配置导入的 `/api/setup-import` 403，未将这些既有接口状态归为间距回归。未改动对应功能。
- 证据为本次独立验证目录中的 `sidebar-spacing-result.json`、`sidebar-spacing-*.png` 和 `verify-sidebar-spacing.mjs`；仅使用隔离数据。

## 资料栏与设置首次打开性能

- 复现本地 DEV 首次点击才加载页面代码的等待：Bot 资料栏 112 个模块，约 1419ms；设置页 225 个模块，约 2478ms。再次打开均为几十毫秒，等待主要发生在页面模块加载阶段。
- 工作区连接且初始数据到齐后，复用 `lazyScreen.preload`，在空闲时依次准备 Bot 资料栏与设置页代码。保持启动包拆分，其余本地页面仍按需加载；未执行的空闲任务随工作区卸载或断线取消。Cloud 原有延后、逐页预加载策略保留。
- Windows 隔离 Electron、1280×850 CSS 像素：最终 DEV 在工作区显示 6 秒后首次打开资料栏 51ms、设置 68ms；构建版在工作区出现后立即打开，两者均为 28ms。DEV 刷新后立即点击的补充测量为 233ms／409ms。时间从捕获点击事件，到面板挂载后的第二次动画帧；为该测试机样本，不是所有机器的耗时保证。
- 两个入口在 DEV 与构建版各开关 3 次，Esc 退出和重复打开正常；未提前挂载隐藏面板，预加载阶段无 Bot 资料读取，无渲染异常和 Vite 错误覆盖层。额外以测试服务器恢复旧加载策略做冷启动对照，设置首次 1934ms，对应新策略样本为 64ms。
- 4 个相关测试文件合计 157 项通过，覆盖加载、缓存、失败、空闲调度、取消、Cloud 策略、设置链接及现有资料栏和导航。修正了设置链接测试中仍期待已下线手机配对入口的旧断言，实际行为仍是打开设备页且不触发配对。构建、TypeScript、lint、字阶及严格静态 UI 审查通过。
- 使用独立服务数据与 Electron 配置目录，未访问用户现有聊天或模型凭据。运行证据为本次验证目录的 `baseline-dev-panel-timings.json`、`final-dev-panel-timings.json`、`final-built-panel-timings.json` 与 `final-built-*.png`；测量脚本为 `measure-panel-open.mjs`。

## 设置导航顺序与尺寸

- 导航按常用程度排列为：这台电脑、外观、AI、设备、功能、保险库、花费、导入与导出、你的账号、这个应用。高级模式与其他宿主的额外页面仍按原条件显示，插在对应功能附近；页面归属和权限不变。
- 统一使用单行导航：桌面 32px 行高、13px 字号、16px 线性图标、2px 行间距；窄窗使用 44px 点击区与 14px 字号。三个旧大号入口使用同一行组件，机器人数、账号状态和版本保留在悬浮说明和无障碍描述中。
- 5 个相关测试文件 230 项通过；131 项隔离 Electron 实窗检查通过，覆盖简洁／高级模式、Daylight／Midnight／玻璃、900px 桌面及 600px 窄窗，检查行高、字号、图标、文字起点、间距、溢出、每个页面跳转、当前页、搜索和键盘导航。无渲染异常。构建、lint、字阶与严格静态 UI 审查通过。
- 实窗证据保存为本次验证目录中的 `settings-nav-result.json` 与 `settings-nav-*.png`；测试使用独立服务数据及 Electron 配置目录。

## 本机 CLI 排版与模型目录

- 每个 CLI 的常驻操作精简为重新检测、展开／收起。展开后按「模型」「本机配置」分区，打开配置目录仅一处，移除重复公共说明与常驻命令块，指定程序路径按需展开。
- 目录存在与 CLI 检测分别显示。未检测到 CLI 或程序类型不正确时，不允许读取模型或打开配置终端；本机已有的配置目录仍可查看。远端宿主不能打开浏览者本机的文件夹或终端。
- 模型目录显示名称、ID、CLI 配置默认项和已有的禁用／更新提示，数量不包含「跟随 CLI」。读取复用共享 `refreshModels`，直接使用接口返回的实例状态更新；等待时保留原列表，失败显示实际错误，空结果不补造模型。长列表最多 160px 并保留内部滚动槽。
- 构建、lint、字阶检查、严格 UI 静态审查通过。4 个文件 49 项单测通过；62 项隔离 Electron 实窗检查通过，覆盖 Daylight、Midnight、玻璃主题、900px 窄窗、18 项长模型目录、缺失 CLI、目录说明、路径键盘访问、模型刷新／失败／空列表和横向位置稳定。无渲染异常。
- 实窗模型数据为隔离 fixture 中合成的安全目录，用于验证列表与刷新交互；未发送真实模型请求、读取真实密钥或打开文件管理器。模型列表汇总 CLI、本机配置和内置目录，不等于逐项调用验证。
- 自定义 API 管理按用户选择仅分析：现有 Claude／Codex 端点代码与独立配置仍在，当前 AI 页面未挂载入口；其他五种 CLI 没有统一的 AI Bot API 绑定界面。本轮不增加 API 地址、密钥或绑定设置。

## 手机／平板配对下线

- 设置、添加设备、侧栏、引导、搜索及旧链接均不再打开手机配对。桌面桥接层拒绝配对和续码；手机专用 API 返回 `410 phone_pairing_retired`，原生手机代理与 WebSocket 停用。手机推送、手机专用 relay 和 Bot 调用已保存手机应用同时停用。保留原配对记录。
- 保留电脑／服务器的 `/api/auth/pairing` 与 `/api/auth/pair`、共用会话传输、私有网络设置及桌面屏幕控制。
- 隔离 Electron 实窗 41 项通过：简洁／高级模式、Daylight／Midnight／玻璃主题、900px 窄窗、电脑与服务器添加、旧链接、原生配对／续码拒绝、电脑连接码创建和兑换、配对记录原字节保留、CUA embedded 启动。无渲染异常。运行证据为 `phone-retired-result.json` 和 `phone-retired-*.png`，保存在本次独立验证目录。
- 相关单测分组通过：7 个文件 315 项；Widget 45 项；手机宿主与补充 WebSocket 2 个文件 11 项（与前组有重合）。前端／服务端／companion 构建、lint、字阶检查通过；15 个改动 UI 文件的严格静态审查通过。
- 另一次范围较广的菜单测试发现两条既有品牌文案断言仍期待 MausBot，实际为 AI Bot。本次未修改更新文案，未将这两条计入通过项。

## 验证范围

首次本地空白启动 → 直接显示工作区 → 打开原版设置 → 后续配置模型。覆盖刷新、深浅主题、常规和窄窗口。所有运行使用隔离数据，不访问旧项目数据。

Browser plugin not available；使用本地 Playwright 验证隔离实例。上游任务执行验证使用原版临时 fixture 与假引擎，不把假引擎结果当作真实模型服务验收。

## 当前状态

- 已导入固定的开源版源码，保留原版运行时、Bot、通信和记忆。
- 已修改产品身份、独立数据目录及本地首次入口。
- AI 页与默认驱动已收敛为七种本机 CLI，连接继承、按需启动和 Bot 单独选模已通过隔离验收。
- 已安装依赖，完成构建、相关回归、真实浏览器和桌面运行验收。
- 未发布安装包；真实模型、外部工具及真实跨 Bot 业务执行尚未验收。

## 已执行检查

| 检查 | 实际结果 |
| --- | --- |
| 前端与服务端类型检查、Vite 生产构建 | 通过；使用锁文件工具的本地入口，避免包管理器联网检查自身版本影响验证 |
| 15 个相关测试文件 | 355 通过、5 跳过，共 360 项；运行时、队列恢复、记忆、品牌、入口状态和更新隔离均有覆盖 |
| 浏览器入口 | 15/15 通过；未连接任何可用 AI、跳过状态持久化、刷新、设置、AI 配置入口、深浅主题、键盘、960×720 窄窗和 125% DPI |
| Windows 桌面 | 10/10 通过；真实 Electron 43.7.9 与锁文件一致，产品名称与版本正确，桌面用户目录隔离，无自动设置弹窗、无启动更新失败误报，刷新可恢复 |
| 独立启动器 | 5/5 通过；真实服务、构建页面、AI Bot 品牌、指定临时数据内唯一 Bot ID 和就绪提示 |
| `npm run dev` | 15/15 通过；移走 `dist` 后实际运行 npm，后端、Vite、Electron 一起启动，代理指向临时数据，前端源码改动自动更新；从桌面退出后 npm、后端和 Vite 均停止 |
| Grok Bot 自动迁移弹窗移除 | `AppNotices` 和手动导入入口 125/125 通过；迁移对话、通知队列及首次入口另 71 项通过。移除自动触发、延迟与弹窗渲染，不伪造已关闭记录 |
| Boat $50 额度推广提醒移除 | 134 项相关测试及 10 项隔离桌面验收通过；首次显示、刷新、旧会话记录和重启均不再触发，输入框与窄窗可用，不写入虚假的已关闭记录。类型检查、构建及修改组件的严格静态审计通过 |
| Boat 额度推广遗留整体清理 | 删除设置推广面板、通知历史条目、申请邮件模块、活动标识与埋点，以及 16 种语言的文案和翻译哈希。289 项页面与通知测试、59 项桌面配置及链接权限测试通过；类型检查、构建、多语言及修改组件静态审计通过。深浅主题、刷新、760px 窄窗均无推广，Boat 密钥输入仍可用；生产源码与构建产物无该推广引用 |
| AI Bot 更新历史与发布格式 | 清空 20 条上游发布记录和 6 条内置公告，移除其专用重放、图标映射和孤立文案；停用上游公告源并忽略旧远程缓存。日期、版本标题、摘要、展开详情和当前版本标记保留，规则记入公告发布规范、DESIGN 与 UX-CONTRACT。230 项相关测试、完整类型检查、构建、多语言校验、修改文件 Oxlint 和公告组件严格审计通过；隔离 Chrome 的深浅主题、刷新、480px 窄窗、键盘展开收起及当前版本标记检查通过，控制台与页面均无错误。临时格式样例未写入产品发布历史 |
| 用量上限语言一致性（2026-11-26） | 补齐 13 种语言缺少的 24 条 usage.caps 文案及对应源哈希，共 312 条，16 种支持语言均有完整文案。22 项用量上限、预算、词汇及语言切换回归测试、完整类型检查、构建、多语言校验通过。隔离 Chrome 验证 16 种语言实际显示、中英切换保留草稿、中文下拉展开、深浅主题、480px 窄窗、无效输入提示、单 Bot 限额、达到上限及环境锁定状态；保存请求中的美元与 Token 数值保持原格式，无页面或控制台错误。原 UsageCaps 组件的静态审计另有既存的原生 Select 归属登记与 noValidate 结构提示，本次仅修改语言数据，不改表单结构 |
| 移除弹窗后的 Windows 桌面 | 10/10 通过；使用临时数据和假引擎，等待原延迟、刷新、重启后均无迁移弹窗，输入框可用，960×720 窄窗无横向溢出，渲染异常为零 |
| 取消启动小窗与统一产品图标 | 60 项启动、托盘、窗口生命周期测试及 40 项品牌、首次入口测试通过；重建通过，原生托盘独立 smoke 通过 |
| 无启动小窗的真实桌面 | 15/15 通过；从启动前记录原生窗口，首次启动和重启均仅创建主窗口；主窗口可见、刷新与输入正常、设置页图标加载、960×720 可用、渲染异常为零 |
| ONOSAN 图标一致性 | 桌面 PNG 与 ONOSAN 源图 SHA-256 同为 `f6d386ce78023523091cd810437c7994531c4b739712841e69572487f36fb43b`；Windows ICO 字节一致，网页 SVG 内嵌同一 PNG；网页各尺寸资源可访问 |
| 默认 Bot 改名 AI Bot | 59 项默认 Bot、改名保留和欢迎内容测试通过；构建通过。真实启动与桌面 9/9 通过，原 ID、主对话和消息保持，侧栏、标题、输入目标与欢迎内容同步，刷新后保留 |
| 顶栏去设置及加高 | 136 项相关回归通过；构建通过。Windows 实窗 13/13 通过，标题栏及三个窗口按钮均高 36px，按钮宽 44px；最小化、最大化、还原及关闭到托盘正常；账号菜单仍可打开设置，960×720 无横向溢出 |
| 聊天区左上角弧度 | 采用旧 Workbench 面板的 18px 圆角。构建及 101 项现有字阶、拖动和窗口释放检查通过；桌面 10/10 通过，深浅主题下真实裁切正确、圆角处露出侧栏底色，960×720 无横向溢出，标题栏保持 36px，输入框可用 |
| 修改代码的 Oxlint 与 Git diff 空白检查 | 通过 |

最终命令使用本地锁定工具：`node node_modules/typescript/bin/tsc -b`、`node node_modules/typescript/bin/tsc -p tsconfig.server.json`、`node node_modules/vite/bin/vite.js build`、`node node_modules/vitest/vitest.mjs run ...`。完整测试选择和输出在本次会话的 `onobot/all-final-tests.log`。

桌面运行时经 Electron 官方发布 SHA-256 校验：`92171b4a51c8547e48c8cfeca63c655841994031aabf79db80658319d95fafe5`。最初临时下载的 43.5.0 不作为最终验证依据；已替换为锁文件解析的 43.7.9 并重新验收。

## 已知限制与审计说明

- 5 项跳过中，2 项为上游已有跳过项，3 项是当前 Windows 账号缺少符号链接创建权限。原始运行确实遇到 `EPERM`，未通过修改安全逻辑或删除测试来消除失败；最终命令仅排除这三例。
- 浏览器 fixture 的管理员更新状态接口 `/api/updates/server` 返回一项预期的 403。原版权限检查保留，React 未出现异常；其余渲染错误为零。
- 入口目录的静态审计仍报告两个透传按钮无动作，位置在未修改的 `beats/shared.tsx`。人工检查确认 `PrimaryButton` 和 `QuietButton` 用 `...rest` 转交调用方事件，这是静态检测的误报。可选登录表单的原生校验标记缺失已补齐；不宣称全仓静态审计通过。
- 构建保留上游的大包提示，未擅自重做原版分包、视觉或核心架构。
- 弹窗移除后的组件目录严格静态审计记录 184 项报告，修改的 `AppNotices.tsx` 无报告；目录其他组件与配置的报告未在本次范围内整治，不宣称目录严格审计通过。详见 `premium-notices-audit.json`。
- 本地开发启动和假引擎验证不证明真实模型、真实浏览器电脑操作、第三方连接、安装包、更新发布或协议链接已验收。

本次截图和机器可读结果位于 `C:/Users/henry/.codex/visualizations/2026/11/20/01a1f7f1-b340-7eb1-948a-b02bc2d2567a/onobot/`，包括 `entry-result.json`、`desktop-result.json`、`launcher-result.json`、`desktop-workspace.png` 与 `ai-settings.png`。测试使用临时资料和未登录的假引擎，测试窗口和服务已关闭。

开发入口的追加验收见同目录的 `dev-result.json`、`dev.log` 与 `dev-workspace.png`。测试临时改动的源码和移走的构建目录均已恢复；没有把调试端口或测试钩子加入产品。

自动迁移弹窗的追加验收见 `no-grok-tests.log`、`no-grok-result.json`、`no-grok-desktop.png` 和 `no-grok-narrow.png`。实际渲染使用重建后的产物与真实 Electron；测试实例与服务均已关闭。

启动小窗和产品图标的追加验收见 `no-splash-node-tests.log`、`no-splash-brand-tests.log`、`no-splash-build.log`、`no-splash-logo-result.json`、`onobot-onosan-logo.png` 和 `no-splash-workspace.png`。Windows 主窗口在首次绘制时显示，避免进入原先只等 5 秒兜底的路径；对应兜底及托盘隐藏条件仍保留。仅检查本地开发桌面，未发布或验证安装包及 macOS/Linux 实窗。

取消启动小窗后，实际 `npm run dev` 的 15 项验收再次通过，包含无 `dist` 启动、源码热更新和桌面退出后停止服务；临时源码修改和构建目录已恢复。

默认 Bot 改名的追加证据见 `default-name-tests.log`、`default-name-build.log`、`default-name-result.json` 与 `default-bot-onobot.png`。临时实例中的旧默认名称通过实际服务重启更新；没有直接操作用户的工作区数据。

标题栏的追加证据见 `titlebar-tests.log`、`titlebar-pinned-tests.log`、`titlebar-build.log`、`titlebar-result.json` 与 `titlebar-after.png`。原测试中一条仍期待设置按钮，已按本次要求更新后单独复跑对应文件，6/6 通过；其余 130 项通过。macOS 交通灯位置按 36px 高度同步为 y=11，通过单元检查，未做 macOS 实窗验收。

本轮组件目录静态审计仍报告 184 项，见 `titlebar-audit.json`。`WindowFrameBar` 与 `WindowCaptionButtons` 无报告；`PlacesRail` 原有表单缺少 `noValidate` 的报告与上一轮一致，本轮只调整其顶部占位高度，未修改表单行为。

聊天区圆弧追加证据见 `chat-curve-build.log`、`chat-curve-tests.log`、`chat-curve-result.json`、`chat-curve-daylight.png`、`chat-curve-midnight.png` 和 `chat-curve-narrow.png`。仅在桌面窗口卡片内设置聊天表面的圆角和底色，未新增布局容器或改变滚动归属；实际命中检查确认圆角裁切生效。

## ONOSAN Bot 形象与头像定制（2026-11-25）

- 复用 ONOSAN 原始 SVG 几何、10 色渐变与分层动效，提供 12 个角色和 12 个无眼图形。弹层、资料卡和欢迎编辑共用选择器；普通旧形状在展示层对应到 ONOSAN 形象，未迁移用户对话或记忆。
- `mascot-build.log` 的最终构建通过，修改文件 oxlint 与 `git diff --check` 通过。7 个头像、资料及字阶测试文件共 134 项通过，另 5 个欢迎、资料退出与保存测试文件共 143 项通过；见 `mascot-tests.log` 和 `mascot-entry-tests.log`。
- 使用重建产物、临时工作区与假引擎的 Electron 实窗验收 25/25 通过，见 `mascot-result.json`。覆盖形状／配色保存、即时预览、刷新恢复、角色／图形分类、重置、Escape 焦点恢复、生成入口、实际图片上传和裁切、执行到结束的动效、减少动态效果、深浅主题及窄窗。
- 960×720 窗口在 125% 缩放下，网页可用区域为 768×576；头像弹层为 289.2×386，位于 (459.8, 180)，完整留在窗口内。底部选项由弹层内部滚动到达，横向无溢出。
- 截图包括 `mascot-daylight-picker.png`、`mascot-midnight-picker.png`、`mascot-graphics-picker.png`、`mascot-daylight-full.png` 和 `mascot-125-narrow.png`。实窗显示检查已完成，临时窗口和服务已关闭；没有调用真实模型或付费图像生成。
- 组件目录静态审计仍为既有 184 项，见 `mascot-audit.json`；本次修改组件及新增 ONOSAN 组件没有报告。不宣称全仓严格审计通过。

外观页自定义主题区域移除后的构建、修改文件 oxlint 与差异空白检查通过。隔离 Electron 的 9 项检查通过，覆盖简洁／高级模式整块移除、主题浏览保留、聊天设置保留和 960×720 窄窗；见 `appearance-remove-build.log`、`appearance-remove-result.json`、`appearance-without-custom-themes.png` 与 `appearance-without-custom-themes-narrow.png`。测试窗口与服务均已关闭。

花费页“方案用量”区域在两种布局中移除后的构建、修改文件 oxlint 与差异空白检查通过。隔离 Electron 的 11 项检查通过，覆盖简洁／高级模式整块移除、运行记录、导出及周期控件、用量上限、960×720 窄窗，并确认打开页面未请求提供方方案额度；见 `usage-remove-build.log`、`usage-remove-result.json`、`usage-without-provider-quotas.png` 与 `usage-without-provider-quotas-narrow.png`。测试窗口与服务均已关闭。

应用窗口背景改为当前主题实色后的构建、修改文件 oxlint 与差异空白检查通过，5 个应用窗口回归文件的 65 项测试通过；见 `apps-background-build.log` 与 `apps-background-tests.log`。隔离 Electron 验收中，入场动画结束后浅色背景为 `rgb(252, 252, 252)`、深色为 `rgb(18, 18, 18)`，两者不透明度均为 1，背景模糊均为 none。搜索、分类、Escape 焦点恢复、关闭、125% 窄窗和系统强制色模式通过检查；见 `apps-background-result.json`、`apps-solid-daylight.png`、`apps-solid-midnight.png` 与 `apps-solid-125-narrow.png`。团队应用使用相同表面样式并通过现有团队应用测试；未进行真实第三方授权，临时窗口与服务已关闭。

聊天圆弧旁竖线修复后的构建与差异空白检查通过，隔离 Electron 15 项验收通过。深浅主题下侧栏右边框为透明色，原 0.5px 占位保留；对比恢复原边框颜色前后，侧栏与聊天区矩形位置完全一致。18px 圆弧、窄窗、125% 缩放、36px 标题栏与草稿输入均通过检查。证据见 `chat-divider-build.log`、`chat-divider-result.json`、`chat-divider-daylight.png`、`chat-divider-midnight.png` 与 `chat-divider-125.png`，临时窗口与服务均已关闭。

ONOSAN 外观融入后的构建、完整类型检查、修改文件 oxlint 和差异空白检查通过，6 个相关回归文件的 173 项测试通过。保留 13 套原主题及原默认映射，在原「浏览主题」中追加 8 套 ONOSAN 配色，材质单独保存。隔离 Electron 的最终 53 项检查通过：逐一切换八套配色后，36px 顶栏、侧栏、对话区和输入框的矩形坐标与原 Daylight 完全一致，输入草稿保留；三档材质不移动内容，刷新恢复所选主题和独立材质，原深浅主题仍可恢复。设置及应用弹窗均为不透明背景、无模糊；软件渲染和强制色降级、减少动态效果及 125% 窄窗通过检查，无渲染错误。

外观证据位于同一隔离验收目录：`onosan-appearance-tests.log`、`onosan-appearance-types.log`、`onosan-appearance-build.log`、`onosan-appearance-result.json`。实测截图包括 `onosan-mist.png`、`onosan-windowlight.png`、`onosan-spatial.png`、`onosan-solid.png`、`onosan-appearance-settings.png` 与 `onosan-settings-125.png`。临时窗口和服务已关闭；没有修改用户当前主题、对话或模型连接，也未发布安装包。背景为静态资源，窗影未带入原 Workbench 的自动时段变换。

顶栏与侧栏背景统一后的构建、24 项既有主题／窗口配色测试和 29 项隔离 Electron 检查通过。八套 ONOSAN 配色及三档材质中，两区均为透明背景，连续显示同一张环境背景；缩略图同步。移除原侧栏浅色层前后，顶栏、侧栏、对话及输入框矩形完全一致，草稿保留。软件渲染与 125% 窄窗背景连续、无横向溢出；原 Daylight 侧栏颜色保持。证据见 `unified-chrome-build.log`、`unified-chrome-tests.log`、`unified-chrome-result.json`、`unified-chrome-warm.png` 和 `unified-chrome-125.png`，临时窗口和服务已关闭。

右侧 Bot 资料栏滚动条占位修复后的构建、修改文件 oxlint、差异空白检查及 209 项既有导航／设置字阶回归通过。隔离 Electron 29 项实测通过：临时恢复旧的自动占位时，详情与资料库的内容宽度相差 8px、头像横移 4px；使用固定占位后，详情、资料库和电脑三页的头像、名称、页签与正文横坐标、宽度完全一致。覆盖 Daylight、Midnight、ONOSAN 暖砂的 125% 窄窗，以及高级模式真实内容展开／搜索空状态的有无溢出切换。滚轮阅读保留，无横向溢出或渲染错误。

本次证据见 `bot-panel-gutter-build.log`、`bot-panel-gutter-tests.log`、`bot-panel-gutter-result.json`、`bot-panel-gutter-details.png`、`bot-panel-gutter-library.png` 和 `bot-panel-gutter-125-details.png`／`bot-panel-gutter-125-library.png`。临时窗口和服务已关闭，没有修改用户资料或模型连接。

## 七种本机 CLI 接入（2026-11-25）

默认注册 Claude、Codex、Grok、Cursor、pi、DSH、Hermes。原生连接只读本机配置，
模型默认「跟随 CLI」；Bot 的显式模型覆盖、后台记忆调用和返回默认模型均走同一
连接边界。应用内模型登录与退出登录方法不再向原生接入暴露；启动及打开设置时
只有版本探测，不启动完整 Agent 或自动发现七套模型目录。

最终专项回归 419 项通过、2 项按原条件跳过，覆盖配置、只读安全元数据、驱动延迟
创建、模型选择、设置和字阶。八个真实协议 fixture 场景覆盖七种驱动及无本机模型
字段的 Cursor：在同一会话恢复过程中改选模型，再回到 CLI 默认；七套原配置文件
均保持不变。测试发现并关闭了 Grok 原生接入自动写入全局引导开关的路径，同时
保留原生 XAI 凭据。Claude 的连接白名单及私有设置文件、Codex 的公司 provider
与后台 provider 参数、pi 自有运行目录及 Hermes 原生环境均有对应检查。

隔离 Electron 最终 20 项检查通过：七行版本与配置状态、无应用登录／Key 表单、
配置目录和终端命令、无效路径不保存、有效路径保存、清除路径覆盖、仅指定 CLI
读取模型、刷新、深浅主题、ONOSAN 外观和 125% 窄窗。文件夹／终端 IPC 由测试
实例拦截并核对目标，没有打开用户目录或执行真实配置命令。无渲染错误或横向溢出。
构建、完整类型检查、修改文件 oxlint、差异空白检查和 i18n 目录检查通过。

较广驱动回归中仍有五项旧 Codex Windows 检查失败：四项涉及文件链接／独立 home，
一项涉及代理环境断言。用 Git HEAD 的未修改 Codex 驱动临时对照，同五项失败均
复现；没有修改这些上游路径或将它们计为通过。两个临时基线模块已删除。

证据在前述隔离验收目录：`native-cli-final-tests.json`、`native-cli-protocol-final.json`、
`native-cli-regression.json`、`native-cli-ui-unit-final.json`、`native-cli-codex-baseline.json`、
`native-cli-types.log`、`native-cli-build.log`、`native-cli-i18n.log` 与
`native-cli-result.json`。截图为 `native-cli-daylight.png`、`native-cli-midnight.png`、
`native-cli-onosan-warm.png` 和 `native-cli-125.png`。临时窗口及服务已关闭；
未调用真实模型账户、迁移历史数据、修改用户原配置或发布安装包。真实服务认证、
网络连通性、WSL 内配置及各 CLI 新版本行为不由假 CLI 验收证明。

## 侧栏底部默认与悬浮样式（2026-11-25）

底部应用按钮改用现有不透明 `menu` 表面；账号入口使用相同底色，头像占位底色
透明。只改两个入口的局部样式，保持尺寸、布局、应用图标和点击行为。构建、
修改文件 oxlint 与差异空白检查通过。隔离 Electron 35 项检查通过，覆盖 ONOSAN
暖砂、Daylight、Midnight、125% 窄窗下的默认／悬浮／移开恢复、账号悬浮、键盘
打开应用及 Escape 关闭，无横向位移、溢出或渲染异常。

六个既有测试文件中 234 项通过，7 项头像尺寸／旧产品名断言失败。用样式修改前
的两个组件建立临时基线，同七项失败复现；未修改这些测试或相关产品行为，临时
模块均已删除。证据为同一验收目录中的 `sidebar-footer-hover-tests.log`、
`sidebar-footer-hover-baseline.json`、`sidebar-footer-hover-build.log`、
`sidebar-footer-hover-result.json`，以及 `sidebar-footer-hover-idle.png` 与
`sidebar-footer-hover-active.png`。临时窗口和服务已关闭，未修改用户数据。

## 设置页标题区紧凑化（2026-11-25）

仅调整共用 `SettingsPageHeader` 的行间距与下方留白：4px／20px 改为 2px／8px。
普通桌面页标题区从 82px 减为 68px，带介绍文字的部分页面从 104px 减为 88px；
窄窗内层标题区从 42px 减为 30px。标题字号、顶部位置、横坐标、关闭按钮和原有
信息保持一致，正文对应上移。此项未实施此前仅讨论的深浅色设置行移除方案。

构建、修改文件 oxlint 和差异空白检查通过；标题、窗口、搜索定位与字阶的既有
回归中 128 项通过，1 项仍断言旧产品名 MausBot 而失败。用未修改标题组件对照，
同项失败复现，未修改相关测试；两个临时基线模块已删除。

隔离 Electron 61 项检查通过，逐一覆盖简洁设置导航各页、高级模式新增页、深浅
主题、ONOSAN、125% 桌面宽度及真正窄窗。临时恢复旧间距后对照矩形与字体，
各页标题和关闭按钮不移动，正文上移量等于标题区减少量；窄窗返回及 Escape 关闭
正常，无横向溢出或渲染错误。证据为 `settings-header-compact-build.log`、
`settings-header-compact-tests.log`、`settings-header-compact-baseline.json`、
`settings-header-compact-result.json`、`settings-header-compact-daylight.png` 与
`settings-header-compact-125.png`。临时窗口和服务已关闭，未修改用户数据。

## 外观页设备说明移除（2026-11-25）

外观页标题下不再渲染设备说明和图标，桌面标题区从 68px 变为 48px，正文上移
20px；账号、AI 和应用等其他页的原有范围提示保留。完整类型检查、前端 Vite
构建、修改文件 oxlint、差异空白检查及 129 项既有设置回归通过。更新了本次涉及
的范围提示断言，保留账号与设备页的提示检查。

隔离 Electron 20 项检查通过，覆盖 Daylight、Midnight、ONOSAN 暖砂、125% 与
真正窄窗，确认文字和图标均不渲染、没有残留的副标题行、其他页面提示保留、返回
与 Escape 关闭正常，无渲染错误。首次窄窗测试未等待布局更新，补上等待后通过；
没有为此修改产品代码。证据为 `appearance-scope-remove-types.log`、
`appearance-scope-remove-vite.log`、`appearance-scope-remove-tests.json`、
`appearance-scope-remove-result.json` 和 `appearance-scope-remove.png`。
临时窗口和服务均已关闭，未修改用户数据。

## 设置概览的运行状态（2026-11-25）

「这台电脑」概览的设备与 AI 两行换成「运行状态」卡片：本机 CLI、屏幕控制、私有
桌面、网络环境；高级模式在四行后保留「应用」。新增 `place-status.ts`（状态计算）
与 `PlaceStatusRows.tsx`（行组件），概览页只保留引用。约定见
[UX-CONTRACT.md](../UX-CONTRACT.md#设置概览的运行状态)。

前端类型检查、Vite 构建、修改文件 oxlint 和差异空白检查通过。新增状态计算与行组件
两个测试文件 15 项通过。

文案补全。首轮只给新文案加了英文、简中和葡语。复查发现仓库规定设置窗口渲染的每
条文案必须在全部 16 种语言里存在（`settings-words.test.ts` 扫描 `src/components/
settings` 下的 `t()` 调用），该测试为此失败 14 项。四行会显示的 48 条文案，其余
语言缺的已全部补上，共 282 条：

- 四行直接渲染的 18 条：5 条本次新增，8 条是随行进入设置窗口的既有文案
  （`nativeCli.*`、`computer.windows.*`），5 条是网络环境。
- 私有桌面行最常见的 3 条原因和 Windows 屏幕控制原因，共 31 条短句。
- macOS 版本过旧、Wayland 桌面两条长句，共 22 条。

补全后 `settings-words.test.ts` 16 项通过，语言包目录检查通过（16 种语言、12128
条英文），四行能显示的 48 条文案在 16 种语言里都有，不再有英文回退。译文逐条
撰写，术语参照各语言包里相邻的条目。没有用仓库的翻译脚本，因为它会连带改写同一
检出里另一会话正在做的文案。新增条目写在各语言包文件开头；其中
`computer.windows.*` 与 `computer.problem.*` 是上游的键，上游日后自行补译这几条
时要去掉重复键。

回归与归因。设置目录、语言包目录和 `local-computer.test.ts` 共 542 项，在同一份
冻结快照上跑了两遍：含本次改动 468 过、71 败；撤掉本次改动 453 过、71 败。没有
任何一项只在含本次改动时失败。那 71 项在纯上游上全部通过，来自本分支未提交的
其它改动：设备页 55 项、设置窗口导航 7 项等所在文件，正被同一检出里的另一会话
改写（下线手机配对）；另有 3 项是断言写死了旧产品名 MausBot。

请求计数测试里沿用自手机行的两条断言（手机列表、配置各请求一次）已随手机行一起
去掉。打开设置时会话仍只请求一次，浏览器标签页里不请求本机的任何状态。

隔离 Electron 实窗分三轮，均为真实 Electron 43.7.9、临时数据目录与临时桌面设置目录
（`AI_BOT_TEST_USER_DATA_DIR`）、独立端口，经调试协议操作真实窗口。

第一轮，中文，屏幕控制未运行（当时驱动尚未暂存），22 项通过，端口 19799：

- 简洁模式 1440×900：四行顺序与本机实际状态一致——本机 CLI「2 / 7 已检测到」、
  屏幕控制「未运行」并给出原因和「启动屏幕控制」、私有桌面「未设置 · 请先安装
  受支持的容器运行时」、网络环境「公有网络」。标题左缘均为 529，三行链接的状态
  右缘均为 1089，各行右端均为 1089，无横向溢出。
- 键盘：聚焦本机 CLI 行按 Enter 进入 AI 页；四行都是按钮。屏幕控制的状态带
  `aria-live`，圆点对辅助技术隐藏。
- 去向：私有桌面行进入「桌面和浏览器」，带「高级设置」标记且应用仍为简洁模式；
  网络环境行进入设备页的设备图。
- 「启动屏幕控制」：启动中按钮禁用，完成后读回真实状态；开启减少动效时加载图标
  走应用既有的 `reduced-loader-pulse`，不旋转。
- Midnight 与 ONOSAN 暖砂：同样的四行，无溢出，对齐一致。高级模式在四行后多出
  「应用」。
- 960×720 与 768×576（125%）：目录与内容并排，状态右缘分别为 845 和 653，无溢出。
  屏幕控制行的原因在 768 宽折成 6 行。
- 720×600：先显示目录列表，点「这台电脑」后四行占满整行，状态右缘 677，无溢出。

第二轮，德语、俄语、日语，屏幕控制运行中（驱动已暂存），36 项通过，端口 19829。
每种语言在 1440×900、960×720、768×576（125%）、720×600 下四行对齐、无横向溢出、
无文字截断，文案逐条与语言包一致，无英文回退。产物单独构建到临时目录，没有重建
共享的 `dist`。

第三轮，德语、俄语、日语、繁体中文，屏幕控制未运行（给隔离实例设 `CUA_DRIVER_PATH`
指向不存在的文件），51 项通过。带原因和「启动」按钮的那一行在同样四种尺寸下不
溢出、不截断，德语按钮「Bildschirmsteuerung starten」在 768 宽仍是完整的一行。
真实鼠标点击后，按钮依次经过「可点 → 启动中（禁用）→ 可点」。

三轮均无渲染异常和控制台错误。

证据在 `C:/Users/henry/AppData/Local/Temp/`：`onobot-overview-evidence-final/`
（中文，`result.json` 与 11 张截图：Daylight 简洁、由行进入的桌面页、Midnight、
ONOSAN 暖砂、Daylight 高级、960、768（125%）、720，以及各尺寸的目录列表）、
`onobot-overview-evidence-lang-running/`（12 张截图）和
`onobot-overview-evidence-lang-nodriver/`（20 张截图），后两个目录各带
`result.json`。隔离实例、服务、临时目录、对照用的副本和单独构建的产物均已清理；
未重启或操作正在运行的开发实例，未改动真实用户库。

限制：

- 只在这台 Windows 电脑上验证。本机没有容器运行时，所以「就绪」「内网」「网络
  未确认」以及 macOS、Linux 的原因文案只有单元测试覆盖。
- 本次新写的各语言译文（含简中、繁中）都没有经过母语者审校。
- 记录时语言包目录检查另报 `nativeCli.modelHint` 的简中译文待刷新：另一会话改了
  它的英文原文，与这四行无关。
- 屏幕控制未运行的原因沿用上游措辞：驱动文件缺失时也显示「可能是 Windows 安全
  中心将其拦截了」，第三轮里看到的就是这句。
- 截图里的「设置现在已分组」是上游给老用户看 30 天的说明，因验收脚本先写入了主题
  键而出现，新安装不显示。
- 构建与验收期间，同一检出里另有会话在修改侧栏、设备页与 `electron/`，产物和设置
  窗口的外框包含其当时的改动；本记录只对上述四行负责。

## 模型清单一致性（2026-11-25）

设置页、顶部选模菜单、机器人详情的选模入口共用服务端清单。本机连接只合并
CLI 返回与配置中的模型，不再把内置目录当作该连接的模型。Claude 别名解析后
去重展示，跟随 CLI 的调用仍保留原生默认值。配置变化使旧发现结果失效，旧 Bot
选择继续保存，并在两种选模菜单中提示当前连接未列出该模型。

补回显式配置的 OpenAI 兼容 API 驱动注册，默认仍只创建七种本机 CLI。
自定义地址未返回清单时不补入 OpenRouter 的候选模型。本轮未新增 API 管理界面。
发送验证另复现了原生适配器被外层替换后递归调用的问题，已捕获原始调用方法，
并保留外层的运行限制、事件与后台调用包装。

验证结果：

- 相关回归按测试文件和用例名称去重后共 738 项通过，另有 1 项既有跳过。
  最新一批为 16 个文件、406 项通过；覆盖 CLI 目录、别名、来源标记、缓存、
  连接变更、旧模型、API 端点、适配器包装及两种选模布局。
- 隔离 Electron 实窗 29 项通过：1280px 简洁、900px 深色高级、400px 设置与
  「更多 → 模型」入口；设置和菜单显示相同模型，布局无横向溢出。
- 夹具的 Claude 显示 GLM-5.3、GLM-5.3-Flash 两个模型，sonnet 不重复计数；
  Grok 显示假 CLI 返回的 company-one、company-two；自定义 API 保留自己的
  private-one、private-two，不混入其他连接的模型。
- 从界面选择 GLM-5.3-Flash 并发送，假 CLI 收到完全相同的模型 ID；CLI 的
  settings.json 与默认别名未被改写。没有对真实模型服务发起测试调用。
- `npm run build`、`npm run lint`、根目录 `npm run check:typography`、
  本轮文件的 `git diff --check` 通过。严格静态 UI 审计无新增问题；仍有一个
  HEAD 同样存在的按钮属性展开误报，实窗已验证其打开选模菜单的行为。

证据目录：
`C:/Users/henry/.codex/visualizations/2026/11/20/01a1f7f1-b340-7eb1-948a-b02bc2d2567a/onobot/`。
主要文件为 `model-final-tests.json`、`model-discovery-tests.json`、
`model-catalog-native-result.json`、`model-catalog-*-settings.png`、
`model-catalog-*-menu.png`、`verify-model-catalog.mjs`。夹具和桌面测试窗口已关闭，
没有操作正在运行的真实用户实例。

## 消息菜单精简（2026-11-25）

单聊与群聊消息菜单移除「编辑消息」「置顶消息」「复制消息 ID」「从此处分叉会话」。
用户消息保留回复和复制，机器人消息继续保留原始 Markdown、朗读、重新生成等其余操作。

- 7 个相关测试文件、69 项通过；发送键测试改用原有的输入框向上箭头入口，确认未圈出的键盘编辑行为仍正常。
- 隔离 Electron 30 项实窗检查通过，覆盖简洁、高级与深色窄窗：用户菜单仅两项，机器人菜单无四项已移除操作，复制内容、回复引用、Esc 关闭和简洁模式焦点返回均正常。
- 构建、lint、根目录字阶检查与本轮文件 diff 检查通过。静态 UI 审计与 HEAD 各有相同的两个既有表单提示，无新增问题。
- 证据沿用上述目录：`message-menu-tests.json`、`message-menu-native-result.json`、`message-menu-simple.png`、`message-menu-advanced.png`、`message-menu-dark-narrow.png` 和 `verify-message-menu.mjs`。复制写入由隔离页面截获，没有覆盖系统剪贴板；测试窗口和夹具均已关闭。

## 侧栏菜单移除标记未读（2026-11-25）

- 简洁和高级模式的机器人侧栏菜单均移除「标记为未读」。原有的标记已读流程与消息产生的未读状态保持原行为。
- 3 个相关测试文件、25 项通过；17 项隔离 Electron 检查通过，覆盖两种模式、深色窄窗、其余菜单操作与 Esc 关闭。
- 构建、lint、字阶与 diff 检查通过；本轮菜单源文件的严格静态 UI 审计无问题。
- 证据为上述目录内的 `mark-unread-tests.json`、`mark-unread-native-result.json`、`mark-unread-simple.png`、`mark-unread-advanced.png`、`mark-unread-dark-narrow.png`、`verify-mark-unread-removal.mjs`；隔离窗口与夹具已关闭。

## 详情栏移除重复对话入口（2026-11-25）

- 右侧 Bot「详情」移除「在对话中查找」和「Start fresh」两行；模型、新对话、用量、活动、检查器与例行任务保持原行为。输入框上下文菜单和聊天菜单的 Start fresh 保留。
- 4 个相关测试文件、158 项通过，覆盖详情行顺序及聊天菜单、输入框 Start fresh 的请求和禁用状态。
- 隔离 Electron 的 19 项检查通过：浅色桌面与深色 600px 窄窗无上述两行，其他详情入口、Esc 关闭和上下文菜单焦点返回正常；输入框 Start fresh 可用，并在临时数据中实际执行成功。无渲染异常。
- 构建、lint、字阶、差异空白检查通过；详情组件严格静态 UI 审计无问题。证据为上述目录内的 `details-actions-tests.json`、`details-actions-native-result.json`、`details-actions-light.png`、`details-actions-context-dark-narrow.png` 和 `verify-details-actions.mjs`；隔离窗口与夹具已关闭。

## 头像选择回归 ONOSAN 形象（2026-11-25）

- 头像弹层与资料／新建页共用的选择器移除自定义调色盘、白黑面部切换、静态表情、节日造型及「更多造型」。保留 12 个角色、12 个无眼图形和 10 种预设色，色块使用 ONOSAN 原始主色；生成、上传、裁切和重置沿用原流程。
- 对照本检出的 ONOSAN 原始源码，角色、图形、颜色表及两套绘图数据与底板完全一致。ONOSAN 眼睛固定使用原造型尺寸和预设配色，旧面部颜色／表情不再改写眼睛；原有活动动作和旧主体色数据兼容保留。
- 5 个相关测试文件的 179 项通过；类型检查发现并修正测试内失效的类型分支后，头像 20 项重跑通过，构建、lint、字阶及差异空白检查通过。5 个修改组件的严格静态 UI 审计无问题。
- 隔离 Electron 36 项检查通过，覆盖浅色桌面、深色 600px 窄窗、高级资料页、十套颜色的实际渐变与眼睛色值、图形无眼、选择保存与刷新恢复、重置、生成／上传入口及 Esc 焦点返回；无渲染异常。
- 证据为上述目录内的 `mascot-identity-tests.json`、`mascot-identity-native-result.json`、`mascot-identity-light.png`、`mascot-identity-dark-narrow.png`、`mascot-identity-advanced.png` 和 `verify-mascot-identity.mjs`。隔离窗口及夹具均已关闭，未改动用户资料。

## 剩余回归收尾（2026-11-26）

- 按用户要求暂缓 API 连接高保真，本轮收尾已实施功能的回归，未新增 API 管理界面或连接能力。
- 复现了 62 项设置旧预期失败。导航按已确认顺序更新；清理已下线手机功能的正向 UI 用例，替换为旧记录保留、无手机入口／地图节点、不调用手机接口、旧链接不触发配对及手机地址不自动恢复的检查。混合用例保留电脑／服务器的连接、重试、失败处理、移除与独立退出登录、键盘焦点、窄窗返回、权限和地图行为。
- 发现一处实际遗漏：有旧手机记录且专用地址处于暂停状态时，设备页仍会调用地址恢复。先以新预期复现一次调用，再给恢复条件加上手机配对下线开关；相同场景现在不调用，旧数据保留。
- 同步更新 5 项头像尺寸断言，按 ONOSAN 渲染器的尺寸变量检查；2 项更新提示断言使用当前 AI Bot 产品名。没有新增跳过项或恢复已下线功能。
- 7 个相关测试文件共 395 项通过、0 失败、0 跳过；构建、lint、字阶、差异空白及设备页严格静态 UI 审查通过。最终日志没有本机 3000 端口拒绝连接或未处理异常。
- 隔离 Electron 41 项通过：手机专用接口返回 410，电脑连接码及兑换正常；简洁／高级／玻璃／窄窗无手机入口，添加电脑和服务器可达；原生配对及续码不能恢复，旧手机记录逐字节保留，屏幕控制正常，旧链接只打开设备页，无渲染异常。隔离窗口与夹具已关闭。
- 证据为上述目录内的 `remaining-settings-before.json`、`remaining-regressions.json`、`remaining-build.log`、`remaining-settings-audit.json`、`remaining-phone-retired-result.json` 与 `verify-remaining-phone-retired.mjs`。本轮未修改真实用户数据或发布安装包。

## 已配置模型与参考目录分开展示（2026-11-26）

- 本机模型区显示「已配置模型」，别名不重复计数；「跟随 CLI → GLM-5.3-Flash」显示解析结果，调用继续沿用 CLI 的原生默认别名。
- Claude 其余内置候选通过独立的只读字段传给设置页，显示在默认收起的「参考目录」，注明尚未验证当前连接是否支持。已配置或 CLI 已返回的同 ID 模型从参考目录移除；参考项不进入选模菜单，不计入已配置数量。
- 4 个相关测试文件共 92 项通过；构建、lint、30 个 CSS 文件字阶检查、16 种语言目录校验、差异空白检查和本轮组件严格静态 UI 审查均通过。
- 隔离 Electron 42 项检查通过，覆盖浅色、深色 600px、高级模式和玻璃 400px：2 个配置项与 10 个参考项独立展示，键盘展开／收起、焦点、列表内部滚动、窄窗无横向溢出均正常；两种模式的选模菜单均只有配置模型，不包含参考候选。没有渲染异常，夹具配置未改写，隔离窗口及服务已关闭。
- 验证脚本采用原生重载后检查新页面就绪，避免 Playwright 重载事件在高级界面超时。证据为上述目录中的 `model-reference-tests.json`、`model-reference-native-result.json`、`model-reference-audit.json`、`model-reference-*.png` 与 `verify-model-references.mjs`。只使用假 CLI 和隔离配置，没有向真实模型发送验证请求；API 高保真仍暂缓。

## 移除 Composio 应用目录（2026-11-26）

- 应用窗口移除 Composio 目录、分类、推荐、项目密钥提示和账号展示；保留原生邮箱、X、Postiz、直接 MCP 应用及自定义 MCP 管理。已连接计数只包含保留的连接，侧栏使用中性应用图标。现有 Composio 数据与后台兼容能力保留。
- 13 个相关测试文件共 259 项通过；前端类型检查、修改文件 lint、Vite 前端打包和差异空白检查通过。完整构建停在并行开发中的 server/drivers/pi-agent.ts 两项类型错误（reasoning 事件类型、用量缺少 model），没有为此修改模型驱动。
- 隔离 Electron 30 项检查通过：深浅色、125% 窄窗、搜索／清空、已连接空态、MCP 管理、刷新、Esc 焦点返回、高对比度及关闭正常，无渲染异常。应用面板打开和刷新均没有请求 Composio 目录、账号或推荐接口。
- 证据为 C:/Users/henry/.codex/visualizations/2026/11/17/01a1e820-9814-7a80-bf7d-50074c8d037e/tmp/ 下 native-apps-tests.log、native-apps-build.log、native-apps-vite.log、native-apps-ui-result.json、native-apps-daylight.png、native-apps-midnight.png、native-apps-125-narrow.png 及 verify-native-apps.mjs。采用 Playwright Electron（本轮无 Browser 插件），只操作临时夹具和独立用户目录；窗口及服务已关闭，没有进行真实授权连接。

## 语言菜单只保留英文和简体中文（2026-11-26）

- 应用窗口只提供英文和简体中文。语言菜单变为三项：「跟随系统」、English、简体中文；简洁模式的「这个应用」页和高级模式的「常规」页相同。约定见 [UX-CONTRACT.md](../UX-CONTRACT.md#语言菜单)。
- 实现在四处：`src/locales/index.ts` 定义应用提供的语言和菜单列表；`language-preference.ts` 把不在范围内的已存选择和服务端默认值当作没有选择，并把系统语言归到这两种；`presence-client.ts` 上报的在线状态语言同样限定；`AppSettingsRows.tsx` 的语言行改用新的列表。保存过的其它语言选择原样留在存储里，只是不再生效。
- 保留的部分：14 种其它语言的文案文件没有删除，`loadLocale`／`setLocale` 没有改，上游按 16 种语言写的测试照常运行；带 `?lang=` 的设计预览页没有限制。
- 回归。改动前，涉及语言机制的 15 个测试文件共 205 项，202 项通过，3 项既有失败（`i18n.test.ts` 两项、`SettingsModal.updates.test.ts` 一项，测试里写死了 MausBot 名称）。改动后 16 个文件 209 项，206 项通过，失败的仍是那 3 项，没有一项只因这次改动失败。四个上游测试文件里用葡语等其它语言的用例改为在英文和简体中文之间切换；新增 `LanguageRow.dom.test.ts` 检查菜单选项和选中值。前端类型检查、修改文件 oxlint、差异空白检查和 16 种语言目录校验在当前工作区复查通过（09:16–09:18）。
- 并行改动带来的失败。09:10 在当前工作区重跑同一组测试，`settings-words.test.ts` 另有 14 项失败，都指向 `piAgent.connections`：这个键由另一个会话在 02:12–02:43 加入 `settings-index.ts` 的搜索项和 `PiModelSettings.tsx` 的分组标题，只写了英文和简体中文。这次改动没有碰这两个文件和这个键，也没有替它补文案。
- 实窗。用当前工作区的代码单独构建（09:13），三个隔离实例分别模拟简体中文系统（本机）、德文系统和繁体中文系统，23 项全部通过：菜单只有三项；没选过时德文系统显示英文，简体和繁体系统显示简体中文；选 English 或简体中文立即生效；键盘上箭头能从简体中文移到 English；预先保存的德文选择仍在存储里，但菜单停在「跟随系统」；高级模式的「常规」页列出同样三项；全程没有渲染异常和控制台错误。实例的临时目录已删除，端口已释放。
- 证据为 `C:/Users/henry/AppData/Local/Temp/onobot-language-evidence-current/` 下的 `result.json` 和 8 张截图；测试报告为 `C:/Users/henry/AppData/Local/Temp/onobot-overview-verify/` 下的 `lang-before.json`、`lang-after.json`、`lang-now.json`，实窗脚本为同目录的 `verify-language.mjs`。
- 限制。原生下拉菜单展开后的样子截不到图，选项是从页面里读出来的。非中文系统只实际跑了德文一种，其余走同一条分支。其它语言包仍会打进构建产物，词汇测试仍要求 16 种语言齐全，这两点没有改。简体中文文案目前覆盖 86%（10493／12143），其余回退英文。

## 删除未开放的语言包（2026-11-26）

- 在只开放英文和简体中文的语言菜单基础上，删除其余 14 个 JSON 语言包，并移除网页加载注册、旧语言别名和对应的翻译哈希。当前语言文件只有 `en.json`、`zh.json` 和 `source-hashes.json`，哈希只登记简体中文。
- 服务端简报、首小时引导、新建机器人问候和桌面活动记录的内置语言表也只保留中英文；例行任务的服务端日期文案不再选择已删除的语言。相应测试改用保留的语言，协议令牌、用户输入和业务行为保持原有校验。
- 菜单仍为「跟随系统」、English、简体中文。旧语言选择不再生效，原存储值保留；中文系统的地区／繁体写法显示简体中文，其它系统显示英文。通用翻译维护工具、旧公告协议的语言标签和外部网页的多语言安全识别词表保留，它们不构成可加载的界面语言包。
- 类型检查、120 个本轮相关代码文件的 lint、两种语言目录校验、网页构建和服务端打包通过。网页产物仅含简体中文的独立语言块，英文内置于主包；服务端打包测试确认保留英文／中文服务端文案，不带原德语文案或界面文案。
- 92 个相关测试文件共 1790 项：1777 项通过，13 项失败。使用本次修改前保存的测试源码隔离复查，同样复现这 13 项失败；分别涉及旧 MausBot 名称预期、`native.common.close` 的既有未使用键、旧侧栏菜单项和两项日期／时间格式预期。没有新增失败，也没有为本次清理修改这些无关断言。
- 另外 17 个语言目录／打包检查文件共 43 项，42 项通过，唯一失败是上述同一个 `native.common.close` 旧问题。15 个桌面测试文件共 188 项全部通过，活动窗口另有 4 项检查通过。
- 隔离开发预览使用真实语言行、用量上限组件及页面语言钩子，由 Playwright Chromium 驱动：三项菜单、中英文即时切换、草稿保留、旧日语／德语选择回退、繁体中文系统归到简体中文、420px 深色窄窗和不请求已删除语言文件均通过，没有页面异常。这是组件开发预览，不是已安装应用的升级验证。
- 证据保存在 `C:/Users/henry/AppData/Local/Temp/onobot-language-cleanup-ui-fNUwlD/`：`result.json`、三张截图、`tests-complete.json`、`baseline.json`、`locale-guards-final.json`、构建与检查日志、`final-source-check.json` 及 `verify-ui.mjs`。预览服务和浏览器均已关闭，工作区临时迁移备份已清理。本轮没有提交、推送、发版或操作真实用户数据。

## 移除 Windows 任务栏未读红点（2026-11-26）

- Windows 的未读更新及窗口初始化统一调用 `setOverlayIcon(null, "")`，清除任务栏叠加图标；应用内未读状态、计数与提示继续沿用现有逻辑。macOS／Linux 的计数行为保留，交互约定已登记到 `UX-CONTRACT.md`。
- 移除红点图片生成函数、缓存、导入及三个不再使用的原生徽标文案／哈希。菜单使用的机器人颜色圆点继续保留。
- 从实际主进程函数提取的 3 项隔离回归通过：零／正未读数均清空任务栏叠加图标，缺失／关闭窗口不调用原生接口，macOS／Linux 仍使用规范化计数。JavaScript 语法、修改代码 lint、两种语言目录校验及差异空白检查通过。
- 额外的原生语言检查中 2 项通过、1 项失败：窗口标题实际为 AI Bot，断言仍要求 OpenMausBot；本次没有修改这个标题预期。没有通过真实用户会话验证，也未重启用户正在运行的应用；主进程变更需启动修改后的版本才生效。
- 检查日志位于 `C:/Myself/vibe_coding/ai_bot/.aibot-scratch/archive/legacy-experiments/taskbar-dot-1795698343797/`，包括 `result.json`、`badge.log`、`native-language.log`、语法、lint 与语言目录日志。

## 常驻主机翻译与功能核对（2026-11-26）

- 将设备页的「常开的家」校正为「常驻主机」，补齐 43 个 `alwaysOn.*` 中英文对应文案，并校正迁移按钮、迁移说明和数据表格不随迁移的提示。仅修改语言内容及对应测试，没有更改常驻开关、远程访问或迁移逻辑。
- 英文同步澄清登录后启动、接电防闲置休眠、后台服务恢复及配对步骤，移除已下线的手机访问承诺。连接数量描述为连接记录：实际计数为保留的手机记录与最近 14 天使用过的登录会话，不代表在线设备数。
- 按当前实现核对：开启后保存常驻偏好、尝试添加登录启动项，接电时阻止系统闲置休眠、允许显示器关闭，使用电池时释放；关闭应用窗口仍后台运行，显式退出会停止。服务恢复先按 1／2／4 秒重试，预算耗尽后每 5 分钟再次尝试；不会为未结束的服务启动重复进程。
- 关闭常驻时只撤回该功能添加的启动项，并保留用户原有设置及借出电脑功能仍需的启动项。远程配对、迁移机器人及主机访问权限分别设置；Mac 的断电开机和自动登录提示不表示应用会修改这些系统设置。Mac 说明已对照 Apple 的能源设置与自动登录文档，加入机型／系统版本、文件保险箱及组织策略的适用条件。
- 当前 `electron/updater.mjs` 对 AI Bot 在配置更新器之前直接返回，因此实际更新状态为 `none`，不会自动下载安装；隔离预览明确使用此状态，没有把上游自动更新能力当作当前已启用功能。
- 组件测试 18／18 通过，中英文目录校验及修改代码 lint 通过。组件原有的两项手机按钮断言已按现行下线状态校正；手机入口继续隐藏。原生测试共 48 项，45 项通过；其余三项为未修改的本地环境移除／目录清理断言，与本次文案无关。完整类型检查被 `server/drivers/agents-proxy.test.ts:49` 中既有的未使用 `lastThreadBody` 变量阻挡，没有改动该文件。
- 使用真实设备页组件、虚拟 preload 桥及 API，在独立 Chrome／Playwright 预览中验证中文关闭／开启、中文深色 420px 窄窗、英文开启、中文连接与迁移说明，以及 Windows 中文开启六种状态。开关展开、Mac 系统说明折叠、Windows 不显示 Mac 专用说明、独立连接／迁移按钮、数据表格排除提示均符合预期，无页面错误、警告或区域横向溢出。Browser plugin not available，因此使用已安装的 Playwright 与 Chrome；未操作真实登录启动项、电源设置或迁移真实数据。
- 证据位于 `C:/Users/henry/AppData/Local/Temp/onobot-always-on-copy-1795699855071/`：`component-tests.json`、`runtime-native.log`、`i18n.log`、`lint.log`、`typecheck.log`、`ui-result.json`、`windows-ui-result.json`、两份验证脚本及六张截图。预览与浏览器已关闭，工作区临时指针已清理。本轮没有提交、推送、发版或升级已安装应用。

## MCP 纵向分组布局（2026-11-26）

- 按用户选定的 `exec-8119de1f-70f5-4f6f-a369-56ffe33bd87c.png` 调整真实 MCP 管理页：顶部保留刷新和添加，服务器列表／实线空状态优先；Claude Code 的两个开关合并为一个分组，短摘要常驻、详细说明分别展开，使用提示移到底部。
- 修改 `McpServersPanel.tsx`、`ClaudeCodeSwitches.tsx`，保留服务器增删改查、测试、登录、自动启用和原配置 PATCH 行为。开关保存中禁用、失败提示和已保存值继续沿用；详情展开不保存。更新 13 组中英文文案与定向源哈希；新文案均走 `t()`。
- 视觉约定已同步到 `DESIGN.md` 和 `UX-CONTRACT.md`。保留应用字体、字阶、主题及共享开关；修复分组外框依赖设置宿主、深色轨道与卡片底色融合的问题。同图比较及五类视觉面记录在[视觉验收文档](verification/design-qa.md)，最终视觉结果为 passed。
- 八个 MCP 测试文件修改前为 70 项中 63 项通过、7 项失败；修改后相同，没有新增失败。既有失败仍是已下线 Whop／Agentcard 等目录卡片的旧断言，本轮未清理它们。语言目录校验、修改代码 lint、完整类型检查、构建及差异空白检查通过。父项目的 `check:typography` 通过；该脚本不扫描嵌套 AI Bot，本组件的 20／17／14／13／12px 字阶另按 AI Bot 规范核对。
- 浏览器验证使用真实组件和内存中的虚拟接口，覆盖中文空状态、展开及启用、英文空状态、添加服务器后的状态、420px 深色窄窗、保存失败和已有服务器七种场景。键盘展开、独立保存、保存中禁用、添加后测试启用、刷新、编辑取消均通过，无页面／控制台异常、横向溢出或真实 API 请求逃逸。
- 内置浏览器初步交互已验证；其视口及截图裁剪返回尺寸异常，后续固定尺寸验收使用已安装的 Chrome／Playwright。开发预览保留在 `http://127.0.0.1:5185/mcp-layout-preview?lang=zh&skin=daylight`，不是已安装应用或真实数据环境。
- 证据目录为 `C:/Users/henry/AppData/Local/Temp/onobot-mcp-layout-SLfKyA/`，包含修改前快照、`baseline-tests.json`、`updated-tests.json`、`verification-summary.json`、`ui-result.json`、构建／检查日志、`comparison.png`、七张状态截图及隔离预览／验收脚本。本轮未操作真实 MCP 服务、未提交、推送、发版或升级安装包。


## 设备网络集成清理与配对占位（2026-11-27）

- 移除 Tailscale 的设置、检测、CLI 路径与参数、MagicDNS／网络接口识别、专用 HTTP／HTTPS 监听、IPC 与 preload 方法、配对端点类型、机器人设置引导及安装教程。保留通用内网／公网环境检测、HTTPS 和内网连接的安全校验。
- 保留设备列表、添加电脑、连接服务器、重新配对、常驻主机添加页及配对地址页面；中英文均显示“待开发／In development”。页面不再探测主机或生成配对码；服务端创建及交换接口返回 503 与 pairing_in_development。已有设备／会话记录、本机常驻运行及独立云购买流程保留。
- 旧配置中的已删除网络选项被忽略或回退到本机模式，不重写原始配置，不删除设备、工作区或凭据数据。没有卸载或操作系统网络软件。
- 最终定向 Vitest：217 项通过、1 项跳过；另有旧配置迁移、CLI 选项及通知断言复验通过。桌面端地址校验、桥接、配置迁移和休眠测试通过。完整类型检查、前端 Vite 构建、双语目录校验及修改代码 lint 通过。父项目字阶检查通过，但不扫描嵌套 AI Bot；本次组件沿用 AI Bot 的 17／14／13px 字阶。
- 隔离预览使用真实设备页、假 preload 与内存 API，检查中英文、深浅主题及 390px 窄窗共五种状态，无页面异常、横向溢出或配对输入／二维码。真实临时服务验证三种配对 POST 均被拒绝，读取会话和旧记录不受影响。
- 较大范围的首次检查仍出现旧手机下线／旧品牌断言；临时恢复修改前文件的八个测试文件中，112 项的 18 项原有失败可复现，没有把它们当成本次验收通过。最终只声称上述定向检查通过，未声称完整仓库测试全绿。
- 证据：C:/Users/henry/AppData/Local/Temp/onobot-remove-tailscale-jkKVZ4/，包含 before 快照、baseline-vitest.json、vitest-final.json、migration-tests.json、node-tests-pass.log、ui-results.json、五张截图和类型／构建／静态检查日志。本轮未提交、推送、发版或升级安装包。


## 设置入口与页面归并（2026-11-27）

- 按已确认的六项审查建议实施：概览“本机 CLI”及对应搜索结果直接打开“应用 → 本机 AI 应用”；团队离开邮件偏好在“个性化”直接设置，非团队、配对客户端及未授权会话不显示入口。
- 个人资料集中在“你的账号”，分组明确写出资料所属工作区；名字／照片／邮箱／关于我继续用原保存接口和权限，团队邮箱保持只读。“你和你的机器人”保留机器人通用规则、默认值与限额，个人资料位置改为账号页定位行。
- “通用”并入“这个应用”，保留输入、启动和隐私的高级显示与简洁模式搜索定位；旧 general 标识可用。“个性化”固定承载语言和通知，简洁／高级模式不再移动入口；同步设置搜索、机器人路径表、桌面固定设置动作及中英文说明。
- 已保存电脑和服务器由“设备”管理；“这个应用”只提供定位入口。常驻主机的保存列表改为展开同一设备详情，访问权限、机器人迁移和高级本机工作区管理保留；打开设置、定位或展开不会自动授权或迁移。服务器自己的借用开关仍在设备详情中。设备配对及常驻主机连接继续显示“待开发”，不启动配对或显示部署命令。
- 隔离 Vite 预览在 http://127.0.0.1:5193/devices-preview.html 使用真实设置组件／reducer、假 preload 和内存 API。Browser plugin not available，使用本机 Chrome／Playwright；1440×1000 与 390×844，中英文、深浅主题共十个场景通过。包括资料保存和账号定位、语言实时切换、模式切换、CLI 真实面板、团队邮件成功／失败回滚（授权拒绝另由组件测试覆盖）、设备定位与显式迁移、“待开发”的返回和焦点流程。未连接真实设备或邮件服务。
- 扩展 Vitest 507 项中 496 项通过、11 项失败。十项运行断言失败用修改前源文件覆写的临时 Vite 测试配置复现（旧手机能力、旧提示、旧 Features 开关断言）；另一个路径总检仍有 36 条原有 AI Providers 路径提示，修改前／后清单一致，无新增。未将这些旧断言计为本轮通过，也未修改相应业务功能。
- 完整类型检查、生产构建、全仓库 oxlint、双语目录校验通过。构建有现存 CSS／依赖注释警告。父仓库 check:typography 通过，但该脚本不扫描嵌套 AI Bot；此次 UI 继续使用共享组件及既有 17／14／13／12px 字阶。界面无页面异常、横向溢出或外部网络请求。
- 证据目录：C:/Users/henry/AppData/Local/Temp/onobot-settings-simplify-xdBhPw/，含 before 源快照、tests-final.json、baseline-tests.json、static-path-audit.json、ui-results.json、十张场景截图及构建／检查日志。预览检查结束后停止本次临时服务；本轮未提交、推送、发版或升级安装包。

## 麦当劳与瑞幸 Token 的 Vault 存储（2026-11-27）

- 两个官方 MCP 应用的 Bearer Token 存入现有 Vault 的后台凭证区，配置只保存引用；不进入普通 Bot 密钥列表。引用同时限制连接名称、官方地址、HTTP 传输与 Authorization 请求头，不能改成其他地址、命令环境或 OAuth 客户端密钥使用。沿用 Vault 的文本脱敏；断开删除该连接保存的各版本 Token。
- 启动时迁移当前配置及自动日期备份中的旧明文 Token，先写入加密存储再替换引用。各备份保留自己的 Token 版本和其他设置；重复启动不重写已迁移的数据。Vault 无法解密或写入失败时保留原配置，不以空 Vault 覆盖旧数据；不能读取的配置副本保持原样并提示。
- 九个定向测试文件共 148 项通过、4 项跳过。包含真实本地 HTTP 路由、真实配置与备份写入、Vault 加密与重载，以及后台连接测试前的凭证解析；官方 MCP 的外部探测模拟成功响应，没有登录真实账号或下单。连接卡片、官方平台弹窗入口、原 MCP/Vault 和本机应用回归一并通过。
- 修改文件 oxlint 与前端 Vite 构建通过，构建仍有原有 `::highlight` CSS 警告。全项目前端／服务端类型检查未通过，涉及其他正在修改的语音、Mac 和配对代码；服务端诊断未指向本次修改文件。完整 `launchVerificationServer` 实例在加载 `routes/move-freeze.ts` 时因缺失 `phoneMovedRefusal` 导出退出，未完成本轮整机 UI 验收。相关路由另用临时目录和回环 HTTP 服务完成定向验证。
- 证据位于 C:/Users/henry/AppData/Local/Temp/onobot-food-mcp-20261127/，包含类型诊断 `vault-server-types.txt`、临时前端产物 `vault-build/` 和隔离验证脚本 `verify-vault.mts`。失败的完整实例启动日志为 C:/Users/henry/AppData/Local/Temp/openmausbot-verification-evidence/server-1795768263185-66384.log。本轮不操作用户配置、不升级安装包。
- Vault 解密密钥仍是本机文件；完整同账号文件／终端权限不在此次隔离范围内，不能声称此类 Agent 绝对拿不到 Token。

## 模型、工作区 MCP 与 OAuth 统一凭据（2026-11-27）

- Pi Key、指定的模型凭据环境变量、工作区 MCP Header／环境变量／OAuth 客户端密钥接入共享凭据服务，使用现有 Vault 保存，配置和自动日期备份仅留 `credential:<id>`。引用按连接、目标地址或命令、字段及用途约束，不进入普通 Bot 密钥列表。保留旧点餐 `vault:<id>` 读取兼容，原专用保存入口由共享服务替代。
- 当前配置与日期备份按既有内容迁移，保留连接 ID、模型选择、启用状态、未知设置和各备份自己的 Key 版本。保存边界也加密旧配置副本，避免新的备份再留明文。加密失败、主密钥缺失或 Vault 损坏均保留原数据；不能解析的配置副本保留并提示。清除 Pi Key、删除连接及成员离开会清理对应凭据。
- OAuth 整体状态包含 Access／Refresh Token、注册密钥和已消费刷新令牌记录，共同加密。后续刷新原地更新同一引用，避免无限保留 Token 副本；不同 Store 实例能读到最新数据。保留原来的并发刷新和防重放逻辑。Vault 对数据与密钥文件变化刷新缓存，流式文本脱敏继续使用内存缓存。
- 桌面主密钥封存为系统加密的 `logins-key.bin`，验证解密后才移除旧明文文件，通过私有 utility-process 通道交给后台；部署密钥不进入 Bot 子进程环境，Windows 环境变量大小写变体也被剔除。无界面部署保留受限文件或显式 `AI_BOT_VAULT_KEY` 入口；系统加密工作区需桌面或匹配部署密钥解锁。邮箱／Webhook／旧桌面供应商／非 OAuth 团队连接及原生 CLI 的独立格式属于后续范围。
- 扩展 Vitest：624 项通过、6 项跳过、2 项失败。两项均为原有 Pi 默认实例断言（`does not expand a one-off shadow fleet`、`replaces instance membership and known settings while preserving retained extension fields`），使用临时 Vite 加载修改前 `config.ts` 可复现同样失败。本次不更改这些断言。覆盖模型运行时、实际 OAuth 网络模拟和刷新竞争、MCP 路由／挂载／团队、旧 Vault、浏览器密文、桌面存储和点餐卡片。另补验邮箱与团队路由 42 项全部通过。
- 桌面 Node 定向测试 13 项通过；独立 Electron 43.7.9 资料目录使用真实 Windows `safeStorage` 和真实私有子进程通信，通过旧 Vault 解密、模型／OAuth 解析、明文主密钥删除和环境变量隔离检查。完整临时服务另验证 Pi 保存及带鉴权的模型列表读取、MCP 保存／测试／启用／断开、配置和日期备份无原文、Pi 清除 Key 与 MCP 断开后的 Vault 清理。所有外部模型和 MCP 均为自建回环模拟，没有真实账号或下单。
- 前后端完整类型检查、服务端编译和前端生产构建通过；前端仍有既存 `::highlight` CSS 警告。构建产物放入临时目录，未升级安装包、提交或推送。工作区备份继续排除 Vault 和主密钥，也排除新主密钥文件及其临时文件；旧版本不能使用新引用，跨机恢复不能只复制配置。
- 证据目录：C:/Users/henry/AppData/Local/Temp/onobot-credentials-fc193879/。主要文件为 `tests-expanded.json`、`baseline-tests.json`、`desktop-os-report.json`、`server-smoke-report.json`，以及修改前源码 `before/`、`server-build/`、`ui-build/`。完整验证服务及模拟服务已关闭。系统加密并不隔离同账号任意代码执行权限，本轮未实现该隔离。
- 最终兼容复验 74 项全部通过，包含完整工作区换目录后的 OAuth 绑定、跨文件引用拒绝、损坏／缺少引用的 OAuth 标记不覆盖旧文件，以及刷新、成员退出、邮箱保存和部署密钥环境剔除。工作区内的 OAuth 文件按相对路径绑定，外部文件仍按绝对路径绑定。记录为 `tests-last.json`；较早定向复验为 `tests-final-focused.json`。真实 Windows 系统加密在新的隔离资料目录再次通过，最新 `desktop-os-report.json` 对应已退出的进程。
- 完整服务最终验收还通过了实际 stdio MCP 子进程读取已解析环境凭据、HTTP MCP 更换目标后在探测前被拒绝，以及两种 MCP 的配置／日期备份无明文和断开后的清理；最新 `server-smoke-report.json` 记录这七类检查。最终服务端类型、编译、修改文件 lint 与桌面 13 项 Node 测试通过。

### 2026-11-27 凭据统一第二阶段

- 旧供应商、语音／图片／实时语音、OpenCode 附加供应商 Key、非 Pi 实例显式 Key／凭据环境变量、团队成员 MCP Key／应用 Token 接入统一服务。邮箱与 Webhook 保留外层格式，在密文内部保存作用域引用；CLI 自存登录会话迁至 CLI 配置目录下的独立凭据库。第三方 CLI 原生认证文件与用户明确导出的脚本 Token 保留原用法。
- 桌面保存不再依赖配置空占位与进程环境单独承载 Key，后台落盘只留引用。系统加密文档保留为兼容后备，启动迁移跳过已有引用。Vault 的一次性供应商迁移状态区分旧版空占位与升级后的明确清除；明确清除、删除连接和成员退出撤销对应凭据，旧后备副本不会在重启时填回已清除的 Key。图片模型 ID 的 Key 误粘贴校验也解析加密引用后再比较。
- 新增 `credentials export / preview / import / rollback` CLI 与本机所有者接口。密码经 scrypt 派生密钥，AES-256-GCM 加密整个凭据包，包含连接元数据和所需凭据，不导出 Vault 主密钥。目标机用自己的主密钥重新加密；预览只返回连接名称和冲突文件，覆盖需显式 `--replace`。拒绝远程地址、托管／团队工作区、成员私有数据、普通 client、服务信任及伴侣设备入口；在读取密码、进入独占操作和返回导出包前复查授权。CLI 在发送密码或备份前也拒绝非本机地址。
- 导入在工作区空闲并暂停后台写入后进行，完整原状态保存在主密钥加密的恢复日志中。成功后锁定工作区等待重启，重启后可回退最近一次导入。中途失败恢复原文件；恢复本身因 I/O 权限失败时保持锁定，启动先恢复日志，避免继续使用部分导入的数据。普通工作区备份排除此恢复日志。版本回退仍需升级前完整数据与对应版本，不支持旧安装包直接读取新引用。
- 最终核心回归 352 项通过、10 项跳过，无失败，包含全服务隔离验收：真实配置保存、原文不落配置／公开响应、CLI 加密导出与预览、覆盖冲突、导入后请求阻断、两次真实服务重启及回退。定向还覆盖跨目录恢复 OAuth Refresh Token、邮箱密码与 Webhook Secret、错误密码／篡改、写入失败及回退失败锁定、迁移后的缓存防复活和引用撤销。所有 Token 均为测试值，没有读取或迁移用户正在使用的凭据。
- 配置全量复验保留第一阶段已确认的两项 Pi 默认实例旧断言失败；新增的引用存储断言与图片模型校验已适配并通过。较早的扩展工作区备份检查中，3 项符号链接测试受 Windows `EPERM` 限制，未修改无关测试。桌面定向 Node 测试 8 项通过；前后端类型、服务端编译／正式格式自包含打包、修改文件 lint 和前端生产构建通过。前端仍有既存 `::highlight` 警告。
- 证据目录：`C:/Users/henry/AppData/Local/Temp/onobot-credentials-phase2/`，包含 `final-focused.json`、`config-final.json`、`recovery-final.json`、`bundle.log`、`ui-build.log` 与临时编译产物。全部隔离验证服务已关闭。源码完成，安装包未更新，未提交或推送；同系统账号下任意文件／终端权限的严格隔离仍属下一阶段。

### 2026-11-27 凭据恢复入口、团队范围与应用文件保护

- 设置 → 密钥库新增密码加密导出、恢复预览及撤回上次恢复。沿用设置行、共享 Select 与 SettingsDialog，密码默认遮罩并可显式显示，导出确认密码，已有凭据必须勾选替换。请求期间阻止重复提交和关闭；预览带当前凭据修订值，过期确认要求重新验证。再次打开设置仍能看到待重启状态。
- 个人范围仅本机所有者可用。团队当前有效登录会话通过 HTTPS（或本机回环）操作，管理员可恢复共享或自己的成员凭据，其他成员仅限自己；脚本 Token、服务内部授权及伴侣设备不能借用入口。后台重复核对身份，忽略请求体中的他人成员标识。CLI 增加 `--scope personal|team|member`，个人默认行为保留。
- 团队包排除全部成员私有凭据，成员包绑定同一团队及成员。恢复、撤回仅合并所属范围，保留其他成员后续变更；校验引用及标识冲突。连接服务中的项目成员身份从团队和成员重新核对，不能恢复任意他人身份或不透明旧会话。恢复前释放本人成员 OAuth 管理器、连接缓存，已释放的刷新请求不得写回旧 Token。成员恢复立即刷新，个人和团队共享恢复需重启。
- 每个范围使用当前主密钥加密的独立恢复日志。补验中途写入失败还原原文件、进程在提交前中断后启动恢复，以及成员撤回保留他人的后续变更。普通工作区备份继续排除全部凭据恢复日志；不导出主密钥。
- 本机电脑文件工具拒绝内部凭据、配置、主密钥、恢复日志、成员连接、CLI 会话和原生认证目录；核对真实路径并拦截 Windows 目录联接及主密钥硬链接。电脑操作辅助进程剔除工作区及模型供应商密钥环境变量。普通工作区文档访问保留，未禁用终端或原生 Agent CLI。这是应用层保护，同账号任意代码执行和系统操作仍未实现严格隔离。
- 最终核心 33 项全部通过：`application-private-files`、`scoped-credential-backup`、`credential-backup-team-http`、`credential-backup-http`、`mcp-oauth-refresh-races`。兼容回归另有 117 项通过，凭据第二阶段 12 项在适配当前已停用的语音供应商测试样例后通过。隔离完整服务已通过 CLI 导出、预览、实际导入、请求阻断、两次服务重启和撤回；没有使用真实账号、密钥或外部交易。
- 真实隔离服务与 Edge 浏览器通过密码长度／确认、显示遮罩、实际加密下载、错误密码、预览替换同意、取消后焦点返回、375px 窄窗、Tab 焦点圈定和 Escape。另用实际组件及模拟角色响应验证中文浅色主题、管理员／成员范围、忙碌时关闭与重复提交阻止、过期预览、成员恢复撤回刷新、重新打开后的重启提示。后者是角色界面验证，不代替真实团队部署验收。
- 修改实现 lint、中英文目录校验（11890 项）、前端生产构建通过；本次 UI 文件的严格审查无发现，选项列表归共享原生 Select。整仓静态审查耗时过长已停止，未声称整仓通过。前端保留既有 `::highlight` 警告。设置搜索和旧工作区备份界面仍有 6 项原有断言差异（已移除的高级模式／旧品牌文案），本轮未改动它们。
- 过程中后端生产编译、前端类型检查曾通过；随后仓库并行移除其他服务，最终完整构建及最新全服务启动受相关改动阻塞：`postiz`、`postizKeyHeaders`、研究服务和图片供应商类型等未同步。未修改这批无关业务代码，不能把早先通过结果当作最终整仓可发布结论。安装包和升级验收尚未完成，未发版、提交或推送。
- 证据目录：`C:/Users/henry/AppData/Local/Temp/onobot-credentials-phase3/`。主要为 `final-core.json`、`integration-final.log`、`phase2-final.log`、`ui-report.json`、`ui-scopes-report.json`、`premium-audit-scoped.json`、截图及构建日志。界面验证脚本与密码包仅含测试数据，隔离服务已关闭。

### 2026-11-27 按 Bot 授权电脑文件夹

- 电脑文件工具默认仅可读写应用管理的当前 Bot 私有工作区和任务工作区。其他目录由 `request_folder_access` 发起后台卡片，展示真实路径、Bot、原因与权限，默认只读；只读升级到修改另行确认。路径未知时先选目录或输入核验，再点击允许。普通聊天、语音、自动执行和修改 cwd 均不能代替授权。已授权相同范围可直接继续，不重复弹卡。
- 权限保存到本机按 Bot 分隔的 `folder-access.json`，每次文件操作由当前电脑能力令牌向后台重新核验。真实路径与目录身份检查拒绝目录联接扩大范围、目录替换及跨 Bot 借用；损坏的权限配置或不可用的授权服务拒绝外部访问。内部凭据路径保持优先拒绝；权限文件不能由电脑文件工具读写，也不随普通工作区备份或凭据恢复迁移。终端、原生 CLI 和系统隔离不在本轮变更范围内。
- 卡片复用 AskCard；资料库 → 工作文件夹和详细工作文件夹设置共用权限列表及撤销操作。仅有效所有者／管理员交互可确认，普通脚本、服务和伴侣设备不能借用入口。重复提交、旧路径、旧目录身份、已结束卡片均被拦截；已撤销权限不会因重放旧卡片恢复。运行中仍可查看和撤销，下一次文件操作重新检查。
- 最终定向回归 81 项通过、3 项平台条件跳过、无失败，记录为 `core-final.json`。覆盖真实隔离服务、Pi 主运行时和回环模拟模型产生卡片、自动执行仍需点击、普通响应接口拒绝、批准后恢复任务，以及真实电脑令牌 HTTP 校验、错误能力类型／冒用身份拒绝、只读禁止写入和持续运行的文件中继在撤销后立即拒绝。文件系统用例覆盖目录联接、工作区父目录重定向、目录替换、重载后读取授权、损坏权限文件和凭据路径保护。没有使用真实账号、模型密钥或用户工作文件。
- 浏览器插件不可用，使用 Playwright 与 Edge 验证实际新增组件和实际目录授权服务，共 9 项检查通过、页面异常为 0，覆盖深浅主题、授权失败重试、键盘确认与防重复、设置加载失败恢复、实际撤销、中文 375px、选择后仍未授权、手动路径验证及错误聚焦、显式修改范围。桌面文件夹选择适配器使用测试返回值，未操作真实 Windows 文件夹对话框；这是隔离组件流程验证，不等于完整安装版实窗验收。
- 新增实现 lint、中英文目录校验（11918 项）、服务端生产编译、前端生产构建通过。新增两个 UI 文件的严格静态审查无发现，审查范围仅为新增界面与设计契约。构建保留已有两项 `::highlight` CSS 警告。前后端类型检查早先通过，最终复验因并行改动失败：`NewAutomation.tsx` 参数、`app-automations.test.ts` 已删除导出及 `live-call-controller.test.ts` 已删除导出；诊断没有指向本次新增文件。
- 扩展设置样式检查另有 72 项通过、6 项失败，原因是测试仍读取已删除的 `AccountMenu`、`CloudAccountSettings`、`CloudUsageMeter`、`ProIntroduction`、`settings/plan-parts`；未恢复这些无关页面。更早的工具分组检查有 `close_thread` 旧核心工具清单与 Pages 字数估计两项既存差异，未调整退役功能的断言。涉及文件的 Git 空白检查另报告 `server/index.ts` 其他修改处的尾随空白，本轮未清理它们。
- 证据目录：`C:/Users/henry/AppData/Local/Temp/onobot-folder-access-20261127/`。主要为 `core-final.json`、`final-tests.json`、`ui-report.json`、`premium-audit-scoped.json`、`server-types-final.log`、`ui-types-final.log`、构建日志、三个截图及隔离验证脚本。测试后台、模拟模型和浏览器均已关闭。源码完成，未更新安装包、提交、推送或发版；当前全仓检查尚不能作为发布通过结论。

### 2026-11-27 项目迁移与 AI Bot 产品身份

- 等待「继续完成 Bot 架构任务」（`01a1f7f1-b340-7eb1-948a-b02bc2d2567a`）的当前任务完成后执行。完整项目由 `C:\Myself\vibe_coding\onosan_workbench\OnOBot` 移到 `C:\Myself\vibe_coding\ai_bot`，旧项目目录已不存在。使用同卷目录移动保留 `.git`、已有历史、未提交和未跟踪内容及依赖；移动前后的 HEAD 与完整工作区状态一致。原版 `upstream` 保留，`origin` 和默认推送目标设置为 `https://github.com/zhshenry/ai-bot.git`。
- 产品显示名称为 **AI Bot**，包名及 Linux 可执行名称为 `ai-bot`，桌面应用 ID 为 `com.aibot.app`，Linux desktop ID 为 `com.aibot.app.desktop`。网页标题、清单、前后端品牌、托盘／桌面文案、中英文目录、默认 Bot、启动脚本及打包命名同步更新。入口为 `Start-AI-Bot.cmd`／`scripts/start-ai-bot.mjs`，使用指南为 `AI-BOT.md`。现有图标和主题沿用。
- 修复 2695 个指向旧目录的内部绝对联接，以及 417 个依赖命令垫片／元数据中的旧路径。Git 工作状态在移动与路径修复期间未变化。由新目录执行 `npm run build` 和 `npm run build:server` 均通过，包含前后端类型检查、生产 UI 与独立服务端打包；保留原有 CSS highlight 和大分包提示。
- 新安装使用 `.ai-bot` 和桌面 `AI Bot` 资料目录；新目录不存在时继续使用已有 `.onobot`／`OnOBot` 资料目录。先选择旧目录，再创建新目录，避免初始化查询产生空目录。显式数据目录、开发资料覆盖及 Electron `--user-data-dir` 保持优先。`AI_BOT_` 为当前环境前缀，原 `ONOBOT_` 入口继续兼容。新旧主密钥变量均会消费后清除并从子进程剔除；同时设置不同值时拒绝使用。
- 已知旧默认名称 OnOBot／MausBot 更新为 AI Bot，保留 Bot ID、会话、隐藏状态和自定义资料；自定义名称保留。现有凭据引用、备份格式及上游 CLI／协议标识继续可读。历史验收证据目录保留原名，不将用户运行数据或密钥复制进项目仓库。
- 完整启动验收修复了原清理遗留的两处阻塞：打包入口仍指向已删除的 `connector-proxy.ts`，以及主密钥解锁引用已移除的 `cloudEncryption`。桌面 Vault 直接使用现有系统加密接口；后台完成解锁并安装私有消息监听后重新同步所有者能力，修复源代码桌面首次连接自己的后台时的 401。可信桌面鉴权与目录权限校验继续生效。
- 改名、启动、数据目录、主密钥及目录授权的定向回归为 **71 项通过、2 项平台条件跳过**。默认 Bot 文件另有 23 项通过、5 项失败；加载改名前源码的只读副本复现同样 5 项失败，涉及旧隐藏入口及已退役 Cloud 导入断言。扩展文案／i18n 文件有 45 项通过、4 项失败，改名前副本复现同样 4 项；涉及已删原生文案键与分组／工作区旧用词。未修改这些无关业务断言。
- 桌面 Node 定向检查 **24 项通过、1 项跳过**。中英文目录校验 **11918 项**通过；仅对中英文都已完成同一品牌替换的 140 个条目更新源哈希，未重新生成其他翻译。修改实现 lint 通过。品牌／外观兼容模块和设计契约的严格静态审查无发现，审查范围为本次身份模块，未声称整仓静态审查通过。
- 使用真实 Electron 43.7.9、真实 Windows safeStorage、完整源码主进程和其自己的后台完成隔离实窗验收。先以旧 OnOBot 名称生成受系统保护的测试主密钥，正常退出后在另一个旧名称进程确认可读，再用新 AI Bot 名称启动。显式资料目录和自动沿用旧 OnOBot 资料目录两条路径均通过，密文主密钥字节保持一致、没有生成明文副本；界面标题、默认 Bot 与品牌接口均为 AI Bot，页面异常为 0。最新自动资料目录验收共 8 项检查，包括无可信桌面身份的本机客户端修改文件夹权限仍返回 403。
- 浏览器插件不可用，实窗使用宿主提供的 Playwright Electron 驱动；产品运行和构建均从新项目目录执行。没有调用真实模型、账号或电脑屏幕操作，也没有改动用户正在使用的数据。所有隔离 Electron、后台及测试进程均按验证脚本退出。系统加密 API 参考 [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage/)。
- 证据目录：`C:/Users/henry/AppData/Local/Temp/ai-bot-migration-20261127/`。主要文件为 `move-report.json`、`git-status-before-move.txt`、`rebrand-report.json`、`identity-tests.json`、`core-tests.json`、`new-root-tests.json`、`default-bot-before.json`、`copy-before.json`、`electron-tests.log`、`managed-app-report.json`、`managed-app-auto-profile-report.json`、两张成功实窗截图、`premium-audit-scoped.json`、类型检查与构建日志。较早失败的脚本记录保留用于追溯，以最终成功报告为准。
- 项目迁移、远程关联及源码改名已完成。版本仍为 `0.1.0`；没有提交、推送、发布 Release 或更新安装包。当前存在上述 9 项可复现的旧断言差异，不将它们计作通过。
