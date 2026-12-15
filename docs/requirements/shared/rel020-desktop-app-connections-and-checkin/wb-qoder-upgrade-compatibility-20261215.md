# WorkBuddy／Qoder CN 升级兼容 · 2026-12-15

## 范围与完成条件

用户要求将 TRAE 已实施的升级兼容方式用于 WorkBuddy 和 Qoder CN。当前开发代码仅允许 WorkBuddy 5.12.2／5.13.1 和 Qoder CN 0.6.9；WorkBuddy 本地绑定还包含安装路径，版本目录更新会使已有读取与控制入口失效。两家的原生预加载接口已有命名入口，不需要沿用 TRAE 的模块编号发现方式。

本项改为核对原生接口、版本元数据及账号，保留同账号、同资料目录的读取绑定和 Bot 权限；不同账号或资料目录仍拒绝。显示接口不兼容、未登录、账号变化和需重启连接的具体原因。原应用页、项目／模型、精确任务、审批及未知写结果不重放边界保留。WorkBuddy 独立签到与两家既有 Bot／CSV 流程不改变；Qoder 独立签到仍未生产接入。

| 场景 | 原行为 | 验收目标 |
| --- | --- | --- |
| 新版本保留原生接口 | 因版本号不在名单中拒绝 | 通过只读接口与身份探测后连接；未来版本夹具不视为厂商认证 |
| 接口、身份或版本信息不匹配 | 笼统错误或异常等待 | 明确失败原因，不把已登录当作控制就绪 |
| WorkBuddy 升级到新目录 | 原本地绑定失效 | 同账号／资料目录保留读取授权，旧控制失效，显式连接新进程 |
| 同账号重新授权读取 | 读取连接换新 revision | 显式重连时复用同一安装的自有管道；旧调用不能沿用旧 revision |
| 取消后旧请求晚到 | 原取消保护保留 | 不覆盖或断开新的连接 |
| 签到、定时 Bot 与 CSV | 既有流程 | 定向回归继续通过，不增加真实领取 |

## 验证安排

1. 原生程序只读核对与隔离预加载验证，不读取真实凭据或运行真实会话。
2. 版本、接口、账号漂移、升级来源与取消竞态的专项测试；启动真实隔离 Electron 私有管道。
3. 中英文状态 DOM 与隔离浏览器、类型／语言／打包检查，最后按准确文件范围执行 checked handoff。未修改的发现消费者安排到下一准确候选的完整 Windows 八片；本次不发布。

## 当前进展

- [x] 只读确认本机 WorkBuddy 5.12.2／5.12.3／5.13.1、Qoder CN 0.6.9 的命名接口位置。
- [x] 完成源码、受影响测试和隔离原生验证；保留原回归的失败证据。
- [x] 16 组中英文宽窄窗真实隔离浏览器通过，原卡连接与 Bot 权限操作不变。
- [x] 类型、语言与打包冒烟通过一轮；最终准确快照由下方交接重新检查。
- [x] 核心 59 文件、11 组准确范围交接通过，记录原始失败及剩余事项；共用文档元数据单独认证。
- [ ] 厂商受控测试账号、原窗口和新安装版验收；完整 Windows 与发行分别记录。

## 实现与兼容

- `qoder-renderer.ts` 通过当前预加载的 `getPlatformInfo`、`getAuthState`、`applicationInvoke` 及只读 `system.describe` 验证版本、账号和本地端点；`peer-bridge.ts` 不再固定 0.6.9。预加载尚未出现时等待；已出现但方法缺失时拒绝。与发现版本不同的旧实例标为连接已变化。
- `workbuddy-renderer.ts` 核对原生版本元数据、`__wbInvoke`、`__wbEventBridge` 及只读账号结果，不再使用两个指定版本的名单。尚未执行的写操作不会被用作接口探测。
- 两家都区分明确登出与未知账号格式。Qoder 0.6.9 已知的 `signed-out`、`signing-in`、`expired`、`auth-error` 提示登录；未知状态或缺少必要字段是协议问题，不承诺反复登录即可解决。
- WorkBuddy 的绑定仍核验原 profile、auth 路径、账号及既有身份摘要，原安装路径用于兼容旧摘要；实际控制程序来自当前安装发现。仅改变可信安装目录时保持原文件和 revision；旧控制通道作废，显式重连新程序。同安装／同账号显式重新授权时允许复用 AI Bot 自有管道。不同账号、组织标识或资料来源仍失败，不自动接受。
- 已连接通道收到明确的全局身份／接口失败后保留配置与 Bot 授权，撤下当前控制连接并显示原因。Qoder／TRAE 仅在全局只读 probe 失败时撤下，不把普通业务操作失败误当作整个应用不兼容；写结果未知时仍禁止重发。
- WorkBuddy 签到仍走其独立 HTTP 授权连接；Qoder 签到仍依赖现有 Desktop 通道。没有新增账号凭据提取、设备身份替代、定时权限或 CSV 格式。

## 实际验证与原件

| 检查 | 实际范围与结果 |
| --- | --- |
| 基线复现 | [原始失败](evidence/wb-qoder-upgrade-20261215/baseline-regressions.log)：13 项失败，覆盖新版白名单、接口和身份错误、升级来源；不是厂商故障统计 |
| 首批管道 | [首轮失败](evidence/wb-qoder-upgrade-20261215/pipe-and-ui-first.log)保留：两个 Qoder 初始化时序、一个新参数用例未同步版本预期；修复后[42 项通过](evidence/wb-qoder-upgrade-20261215/pipe-and-ui-second.log) |
| 定向集合 | [八文件 117 项通过](evidence/wb-qoder-upgrade-20261215/targeted-final.log)；后续同账号管道复用、实时失败提示及对应旧权限边界由[两文件 33 项](evidence/wb-qoder-upgrade-20261215/reconnect-followup.log)补验。集合有重合，不相加冒充唯一用例数 |
| 原生预加载 | [原型](prototype/wb-qoder-upgrade-20261215/verify.mjs)只读提取本机 WorkBuddy 5.12.2／5.12.3／5.13.1、Qoder 0.6.9 的实际预加载代码，在独立 VM 中执行；四版本各验证探测、只读操作、接口缺失与登出。IPC 为合成服务，网络和真实数据访问被阻止；不是完整厂商联调 |
| 隔离 Electron | 专项运行真实 Electron 私有管道；WorkBuddy 5.13.2 与 Qoder 0.6.10 等未来号是合成兼容夹具，验证接口未变时不因号码被拒绝，不代表认证未来厂商版本 |
| 界面 | [16 组结果](evidence/wb-qoder-upgrade-20261215/ui/result.json)：两家、中英文、1280／430 宽、接口／需重启提示均通过；无横向溢出、POST 为零。截图为独立静态构建与合成状态，非用户安装版 |
| 服务包 | [首轮打包冒烟](evidence/wb-qoder-upgrade-20261215/packaged-first.log)通过，包括实际 bundle、18 个代理路径、私有管道、隔离桌面路由与受信服务边界。最终快照由标准交接重建 |

源码交接首轮在复查同账号管道复用时主动中断，[原输入](evidence/wb-qoder-upgrade-20261215/core-checklist-attempt-1.json)、[原始回执](evidence/wb-qoder-upgrade-20261215/handoff-core)和[中断记录](evidence/wb-qoder-upgrade-20261215/handoff-core-interrupted.json)保留，不计为通过。第二次把报告文件路径误填为目录名，发生 `check-1.log` 重名拒绝写入，[失败回执](evidence/wb-qoder-upgrade-20261215/handoff-core-attempt-2)保留。修正为新目录内 `receipt.json` 后，准确范围见[第三次检查单](evidence/wb-qoder-upgrade-20261215/core-checklist-attempt-3.json)；标准交接及文档元数据按各自最终回执记录，前两次不冒充完成。

复现命令：

```powershell
pnpm exec vitest run server/desktop-apps/workbuddy-renderer.test.ts server/desktop-apps/workbuddy-control.test.ts server/desktop-apps/workbuddy-local.test.ts server/desktop-apps/workbuddy-bridge.test.ts server/desktop-apps/peer-renderer.test.ts server/desktop-apps/peer-bridge.test.ts server/desktop-apps/peer-connection.test.ts src/components/WorkBuddyCard.dom.test.ts --maxWorkers 1
node --experimental-strip-types docs/requirements/shared/rel020-desktop-app-connections-and-checkin/prototype/wb-qoder-upgrade-20261215/verify.mjs
```

## 标准交接

[核心回执](evidence/wb-qoder-upgrade-20261215/handoff-core-attempt-3/receipt.json)为 schema 3，59 份声明文件、11 组检查通过，其中共用关键组为 35 文件／1,148 项。最终快照的类型、Lint、原生预加载、服务包、CI／源码守卫、文件保护、委派预算、反馈与发行工具契约均有实际日志。报告生成后仍核对原始 SHA256 与每份日志；本段描述的是开发范围，不是已安装或已发行功能。

1,762 份未修改的自动发现消费者已明确安排到下一准确候选完整 Windows 八片，不能把本机交接当作该矩阵通过。先前 TRAE 交接及本轮前两次报告按各自快照保留；共享源码的本轮改动由本次核心回执覆盖，最终整合候选仍须统一认证。

共用文档元数据通过[独立检查单](evidence/wb-qoder-upgrade-20261215/metadata-checklist.json)和[独立回执](evidence/wb-qoder-upgrade-20261215/handoff-metadata/receipt.json)认证，避免改写核心已验源码或原始日志。文档与核心范围分开，不将外部账号、未来版本或真实安装标成通过。

## 用户操作与剩余边界

包含修复的新安装版发出后，保存当前工作、正常退出原应用，从 AI Bot 原卡显式重新连接；同账号的 Bot 权限保留。原应用私有管道不是登录凭据，已经登录的外部窗口仍需按现有流程正常退出后连接。以后版本号变化但接口相同时可继续探测；接口、数据或身份语义真正改变仍需适配。

本机尚未使用真实厂商账号执行会话、签到或定时任务；也未更改用户的登录、CSV、原聊天或运行中的应用。下一准确候选仍需完整 Windows 八片、真实安装／升级和受控厂商验收。本项没有发布，当前 RC4 不包含这些升级修复。
