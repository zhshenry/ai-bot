# REL020 首批实施与协议核验

2026-12-08，Asia/Shanghai。入口：[方案](proposal.md)；进度：[任务](tasks.md)；后续验收：[QA](qa.md)。

发行补记：首批只读安装识别与待接入入口已随 v0.2.3-rc.5 发布；准确候选、完整 Windows 和发行安装／升级见 [RC5 记录](../rel002-release-and-issue-workflow/release-v0.2.3-rc.5-20261208.md)。下文保留开发期原始核验及当时状态，未扩大厂商账号或业务能力结论。

## 当前交付

本批完成 P0 的安装识别与部分协议核查、P1 的待接入入口，**不是三家应用完整接入**。账号授权、Bot 工具、单次签到、防重账本、确定性例行和 Desktop 原会话操作仍未实现或启用；未发布。

- 「应用 → 本机 AI 应用 → 桌面应用」添加 WorkBuddy、TRAE CN、Qoder CN 三张精简卡片。打开同一模态层的详情，返回保留筛选、搜索、滚动与焦点。
- 列表显示「待接入」，详情展示固定功能词的待接入状态、重新检测和默认收起的安装来源。安装不等于登录、授权、连接或可管理原聊天；不增加连接数、不提供 Bot 授权开关、不进入模型选择器。
- 只读安装识别要求 Desktop 可执行文件及完整应用包；不把 CLI、TRAE SOLO、QoderWork 或国际版当作这三家。多安装全部列举，不把第一项伪称为正在使用的进程。
- `GET /api/desktop-apps/:id` 只向 owner/admin 返回安装证据并禁缓存；已知路径的其它方法返回 405。检测不写配置、不执行厂商程序或发网络请求，不读取登录库、聊天、Cookie 或 Token。
- 旧 OnOSan 代码仅作对照，没有搬运其凭据、IPC、UI 或定时器；普通 Coding Agent、MCP 和 AI Routine 的运行契约未改。

代码：[共享契约](../../../../shared/desktop-apps.ts)、[安装发现](../../../../server/desktop-apps/discovery.ts)、[路由](../../../../server/routes/desktop-apps.ts)、[卡片](../../../../src/components/DesktopAppCard.tsx)、[独立只读探测命令](../../../../scripts/desktop-apps/probe.ts)。

## 本机与协议证据

| 应用 | 本次实际观察 | 可得出的结论与剩余条件 |
| --- | --- | --- |
| WorkBuddy | Desktop 5.12.2、内置 CLI 包 2.181.0；当前包有签到状态／领取路径及分步短信认证代码 | 旧单步短信登录不能未经验证照搬。包内新实现不证明旧接口已失效，也不证明其 Token 可用于官方本地助理。用户已确认没有开放平台应用，助理 OAuth 的应用资格、scope、回调与密钥归属待准备 |
| TRAE CN | `product.json.appVersion=3.4.25`；VS Code 基础版本 1.107.1 不用作产品版本；旧适配写死 3.4.17 | 当前设备、授权与活动周期未完成有效账号核验；Desktop 列表、历史、原 ID 写回及取消仍未证明，IDE launcher 不代替该证明 |
| Qoder CN | 当前进程来自 `.qoder-versions/0.6.1`；0.6.2 只有 `app.asar.qoder-pending`，不能计为完整来源；原工作台授权使用 `qoder-work-cn://`，当前包采用 Qoder 产品授权参数 | 已加入 pending／不完整包回归。Qoder CN 不直接套用 QoderWork 的 client ID／回调；签到活动是否覆盖当前产品、账号和设备仍待验收 |

官方文档核对：

- [WorkBuddy Open API](https://open.workbuddy.cn/docs/openapi)提供本地助理在线、消息和历史，需要开发者应用 `clientId/clientSecret` 与对应 scope；未证明可按本需求明确选中这台 PC 或任意 Desktop 项目会话。
- [Qoder 插件宿主协议](https://docs.qoder.cn/developers/app-plugins/protocol-and-host)的消息目标为当前／新会话，要求明确用户操作；普通成功不返回原生 session ID，超时不能重发。这不足以启用后台选择任意原会话及读取／停止全部任务。包内 Agent SDK 的 `listSessions` 也不能单独证明 Desktop 归属及界面同步。
- [TRAE 对话文档](https://docs.trae.cn/ide_chat)描述客户端内交互；没有把其操作说明当成已接通外部会话 API。

仅对三家的已知**状态**端点各发出一次无凭据请求：WorkBuddy HTTP 401；TRAE HTTP 200／业务码 1001；Qoder HTTP 401／`TOKEN_INVALID`。没有 Cookie、Token、登录、领取、重试或真实活动结论。**HTTP 200 不等于认证或业务成功。**见 [状态探测](evidence/p0-discovery-20261208/public-status.json)。

额外用隔离 HOME 运行内置 WorkBuddy CLI 帮助，普通 Node 路径因缺少打包内的 `../dist/codebuddy` 未能启动。此结果仅证明该启动方式不完整，不据此断言 WorkBuddy 没有 CLI 或 Desktop 接口。记录不作为任何能力成功证据。

## 验证

- [定向结果](evidence/p0-discovery-20261208/verification.json)：10 个测试文件、114 项定向测试通过，覆盖完整安装、待更新包、产品隔离、版本、只读路由、配置不变、取消与过期响应、原列表／连接筛选及已有原生入口。仅这些测试通过，不等同 QA 中 33 项业务场景全部通过。
- [浏览器结果](evidence/p0-discovery-20261208/ui-results.json)：自有隔离服务器与独立无头 Chrome，Browser plugin not available，因此复用已有 bundled Playwright。中英文 × 深浅主题 × 1280／430px 共 8 组；三家各打开详情与重新检测，合计 48 个 Desktop 请求均为 GET。搜索、返回焦点、无横向溢出、无新增连接与模型、无页面异常通过。保留原 `/api/phones` 的 410；没有将其解释为本需求成功或失败。
- TypeScript、相关源文件 lint、中英文源哈希、UI／server 构建及打包检查分别记录。编译服务覆盖三家 GET、POST 405，以及 service-trust 无权读取安装路径（403）；不使用旧工作台成功、开发 UI 或 bundle 通过替代真实 Desktop／账号验收。
- CI 范围检查保留 `everything`：本批改了打包冒烟脚本，没有为减少数量而缩窄其门禁；当前没有触发远端 CI 或运行完整候选测试。
- 定向测试日志含 localhost:3000 连接拒绝提示，断言均通过；隔离实页没有该请求或相关错误。原样保留日志，不将警告擦成「所有日志无错误」。
- 未运行约四万项全量测试、未创建真实例行任务、未授权账号、未执行签到或 Desktop 消息、未打安装包或发版。

截图在 Codex 可视化目录，路径见浏览器结果；源数据与脚本见 [证据目录](evidence/p0-discovery-20261208/)。截图是隔离构建，不是用户当前安装版。

## 继续实施的条件

1. WorkBuddy 助理先准备官方第三方应用资格与可用配置；与签到授权分开。用户只需在未来本地授权界面输入密钥，不在聊天中发送。
2. 签到逐家确认当前合法授权链、账号与设备、活动及周期；用受控账号／隔离环境完成状态和一次领取验收，再开放该家的工具。状态端点可达、旧 Token 或桌面已登录均不抵扣这一项。
3. 当前没有启用任何厂商写工具；P2 可用后才接原 Routine 的确定性签到分支和持续授权。不得先开一个没有有效账号、结果回查与防重账本的每日任务。
4. Desktop 会话按原 ID、项目、模型／规则和原窗口可见性逐家验收；Qoder 插件的当前页面消息或另起一个 CLI 进程不代作任意原聊天管理。

这些是当前缺项的具体边界，不代表厂商永久不支持。后续按每项门禁推进，不必等待三家全部具备原会话 API。
