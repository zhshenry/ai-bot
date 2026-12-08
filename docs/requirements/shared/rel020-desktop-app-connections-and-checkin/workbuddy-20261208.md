# WorkBuddy 个人账号连接与单次签到

2026-12-08 发行补记：本文当前已实现范围已随 [v0.2.3-rc.6](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.3-rc.6) 在 main 发布；准确候选、完整 Windows、草稿／公开真实安装及 RC5／v0.2.2 内置升级见 [RC6 发行验收](../rel002-release-and-issue-workflow/release-v0.2.3-rc.6-20261208.md). 真实账号／厂商／模型质量及尚未实现部分保持各专项边界；下文保留开发阶段原始状态与证据。

RC6 候选准备中发现连接 ID 在非安全上下文直接调用 crypto.randomUUID 的兼容性缺口，已改用项目既有 randomUuid；实际修复前后守卫及精确发行结果见 [RC6 记录](../rel002-release-and-issue-workflow/release-v0.2.3-rc.6-20261208.md#冻结前必要修复)。不涉及真实账号或厂商验收。

2026-12-08，Asia/Shanghai。入口：[方案](proposal.md)、[规格](spec.md)、[任务](tasks.md)、[QA](qa.md)。**源码与隔离验证已完成，未发版；真实账号、活动资格及设备验证尚未联调。**

## 本轮行为

「应用 → 本机 AI 应用 → WorkBuddy」点击连接，在原生浏览器登录页授权。后台核对个人账号后保存，详情显示账号、今日签到状态、重新授权、刷新、断开与原 Bot 应用权限。列表保留精简样式，连接数只增加一次。

给自建 Bot 开放应用后，可要求它查询或单次签到，结果回到原聊天，无须主 Bot。工具为 `APP_CHECKIN_STATUS` 和 `APP_CHECKIN_CLAIM`；领取只接受查询得到的 `expectedPeriod`，不接收任意账号、URL 或请求体。普通审批设置继续适用。

没有持续授权的例行、外部或无法证明用户来源的执行不能发现或调用领取工具。每日确定性签到、WorkBuddy 助理和 Desktop 原会话未开放；TRAE、Qoder 保持待接入。没有创建定时任务或模型实例。

## 协议与身份

静态核对 WorkBuddy Desktop 5.12.2 程序与 `cli/product.json`：原生类型 `account-scoped-external-link`、`platform=workbuddy`、站点 `www.workbuddy.cn`。没有读取登录数据库、聊天、Cookie 或已有 Token，没有复制旧工作台凭据。此客户端兼容协议不是厂商承诺的长期开放 API。

| 动作 | 原生路径／字段 | 实现边界 |
| --- | --- | --- |
| 创建登录 | `POST /v2/plugin/auth/state?platform=workbuddy` → `state, authUrl` | URL 限核验的 HTTPS 厂商站点；登录五分钟有效；取消后不提交迟到结果 |
| 等待登录 | `GET /v2/plugin/auth/token?state=…`，等待码 `11217` | 登录状态只在内存；令牌不发给浏览器 |
| 核验账号 | `GET /v2/plugin/account` → `uid, nickname, type` | 只接受个人账号；重新授权必须是原账号，换号先断开 |
| 续期 | `POST /v2/plugin/auth/token/refresh` | 使用原生刷新头，并发共享一次恢复，复核账号后保存；只读失败最多恢复重试一次 |
| 今日状态 | `POST /v2/billing/meter/checkin-activity-status` | 严格检查业务码和状态；HTTP Date 的中国日期作为周期 |
| 单次领取 | `POST /v2/billing/meter/daily-checkin` | 识别已观察到的顶层／data.credit；未知奖励为 null，不伪造零或本次归属 |

这条原生浏览器登录链不要求注册开发者应用；与 [官方 Open API 本地助理](https://open.workbuddy.cn/docs/openapi)的 `clientId/clientSecret` 授权分开。不能据此宣称助理或原项目聊天已经接通。原生签到可附带设备验证，本实现不伪造设备信息或绕过资格；403、9095／11140 等拒绝保守处理，真实账号若要求验证须在原应用完成。

访问／刷新令牌进入现有加密保险库，专用目标不能作为通用 MCP 环境变量解引用。配置仅保存无凭据代理；`workbuddy.json` 保存主机摘要、账号、保险库引用和随机版本。每次重新授权更换版本，旧回合凭证、撤权、断开或换主机均不能继续领取。Electron 运行标志在启动时提供，不作为配置凭据保存。

模型进程仅持有当前回合的能力凭证。服务端按真实 Bot、活动回合、应用开关、工具范围和连接版本再次核验。无凭证直接启动代理只能看到工具结构，不能读账号或领取；健康探测不登录、不查账号、不领取。

`app-checkin/workbuddy.json` 在 POST 前原子记录尝试，按 WorkBuddy／账号／daily-checkin／周期防重，同一工作区多个 Bot 串行复核。断开重连和重启不清除记录。超时、断线与未知回执只回查，不自动重发；损坏账本拒绝提交。这不是跨机器或删除账本后的全局恰好一次保证。

## 验证

- [164 项受影响测试](evidence/workbuddy-20261208/targeted.json)（含下项 Pi 工作流）：授权取消、加密、续期、账号／周期变更、并发防重、重启、未知结果、撤权、例行拒绝、无身份代理，以及受影响的环境启动、MCP、目录与 UI 断言。
- [真实 Pi 工作流](evidence/workbuddy-20261208/e2e.json)：隔离 AI Bot 与模拟厂商 HTTP 服务，两个实际 Pi Bot、四次成功工具调用、一次领取 POST；结果正确回到聊天。模型请求和普通配置没有厂商凭据，无身份直调为 401。夹具后台摘要有 `could not identify its bot: undefined` 诊断，保留原结果；被核对的两个用户 Bot 均成功。
- [页面验证](evidence/workbuddy-20261208/ui.json)：中英文 × 深浅主题 × 1280／430px 八组，覆盖浏览器登录、今日状态、Bot 权限入口、只增加一个连接、已连接筛选与断开，无横向溢出。截图为隔离预览，手机 API 既有 410 单独记录。
- [检查记录](evidence/workbuddy-20261208/checks.json)：TypeScript、lint、中英文源哈希、UI／server 构建及编译后服务器。编译服务检查新状态 API 的初始未连接、no-store 与 service-trust 403，不依赖旧工作台运行目录。
- CI 选择仍为 `everything`；本轮只跑受影响检查，没有跑约四万项全量、准确 RC 完整 Windows 门禁或安装升级。未打安装包、未发布，未消耗用户真实领取机会。

下一项是受控真实账号的登录、活动／设备条件和一次领取验收，再进入 P3 每日例行及持续授权。Desktop 原会话仍需按原 ID、项目、模型和原窗口写回独立验收。
