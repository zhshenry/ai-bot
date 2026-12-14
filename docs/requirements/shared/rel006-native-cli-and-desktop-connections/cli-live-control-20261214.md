# Pi、DSH 原终端控制与 Hermes 实机核验

2026-12-15 发行补记：Coding Agent 已知会话查询、实时状态和权限说明，以及已实现的 Grok／Pi／DSH／Hermes 原会话接入已发布；完整候选、安装和升级通过。真实账号／原窗口、支持版本及 Hermes 实机网关仍单独待验；Pi 隔离环境补修、原失败、只读定位和新增占用保护回归另有原件。 [v0.2.4-rc.4 发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。下文带日期的开发状态和原始边界保留。

2026-12-14，用户同意按可行接法继续实施。在根目录 dev 保留其他作者修改，不发布；延续 [前一批会话接入](pi-hermes-dsh-sessions-20261214.md)。

## 目标和验收

| 项目 | 目标 | 必需验证 |
| --- | --- | --- |
| Pi | 原进程加载官方扩展，现有 Bot 经连接器查询状态、追加／排队指令、停止与改名 | 真正原生扩展接口；来源、会话和运行代次；拒绝授权；断线未知不重放；旧未桥接进程继续拦截 |
| DSH | 经原 Host 的认证 Session Controller 控制会话，保留原项目、模型和权限 | 已安装程序及官方协议；同一服务身份；运行快照、确认前后变化；未知回执；不启动替代进程接管原任务 |
| Hermes | 核对真实程序／网关与现有适配 | 有实机时仅使用独立 HOME 和测试项目；无兼容客户端则明确待现场验收，不能把模拟协议算作实机 |

复用 coding_threads、原连接和权限，不增加首轮工具。安装扩展和写入均经已有审批；不代答厂商权限，不杀共享进程。会话删除仅沿用 Hermes 已有原生契约，Pi／DSH 本次不猜测未核验删除语义。

## 任务

- [x] 保存当前共享原件与差异到 `.aibot-scratch/archive/cli-live-control-20261214-before/`。
- [x] 核验实际原生接口、版本与认证。
- [x] Pi 扩展、受限本机通道、工具与原会话状态校验。
- [x] DSH 原服务发现、认证及状态／追加／取消／改名适配。
- [x] Hermes 本机程序与已保存路径核查；本机无可调用 CLI，真实网关仍待现场验收。
- [x] 隔离协议、原生运行时、Bot 工具权限、输入预算及打包检查。最终冻结结果以交接回执为准。
- [x] 准备标准 checked handoff，第六轮失败状态见 [原回执](evidence/cli-live-control-20261214/handoff-v6/receipt.json)。首轮 [原回执](evidence/cli-live-control-20261214/handoff) 因并行 Qoder／TRAE 三项共享守卫失败而保留；第二轮发现共享语言文件漂移后[停止](evidence/cli-live-control-20261214/handoff-v2/interruption.json)；第三轮的[完整类型失败](evidence/cli-live-control-20261214/handoff-v3/check-1.log)由并行搜索功能补齐文案和类型后解决；第四轮[关键回归](evidence/cli-live-control-20261214/handoff-v4/check-13.log)通过 1,028 项、失败 1 项共享签到说明的旧断言，另检测到需求索引更新；第五轮因界面归档晚于快照更新需求索引而[停止](evidence/cli-live-control-20261214/handoff-v5/interruption.json)；第六轮因两项已协调任务之外的新团队菜单任务再次更新总表而[停止](evidence/cli-live-control-20261214/handoff-v6/interruption.json)；本次已重新协调并合入下述统一交接。旧日志保留，仅 `status: passed` 表示开发就绪。

## 行为与兼容

本项后续合并到 [会话查询一致性修复](session-query-consistency-20261214.md)的 [统一交接回执](evidence/session-query-consistency-20261214/handoff-v3/receipt.json)。上述旧失败／中断回执保留；当前开发就绪只以统一回执 `status: passed` 为准。

原生历史读取、新建、空闲续聊、Bot 自己派出任务的停止不变。新控制只面向核验通过的原进程／原 Host；无桥接／无认证的来源给出可操作诊断。主动断开、换连接来源、会话切换和程序重启会使旧控制快照失效。受理不等于完成，停止请求不等于已经停止。

实施、隔离验收、真实账号、完整 Windows、安装和发行分别记录。源码和隔离验证已完成，标准冻结结果以回执为准，未发版。

## 原生接法与使用

现有 Bot 使用同一个 `coding_threads`。列表／状态只需连接及会话读取权限；扩展安装、发送、停止与改名仍需 `run_cli`、`coding_session_control` 和写入确认。`enable_control` 经逐次审批安装扩展；`active_list` 列原进程，`status` 取准确会话和当前 `sessionKey`／`runtimeKey`，随后可 `queue`、`steer`、`interrupt` 和 `rename`。消息上限 4,000 字符，标题 200 字符；列表最多 20 条，不把原始事件流或完整消息带入此工具。

Pi 首次安装后在原终端 `/reload` 或重启一次。扩展在原进程调用官方 `sendUserMessage`、`abort`、`setSessionName`，原模型和原生工具权限不变。会话／树／模型切换使旧快照失效。新通道不解除旧的外部进程占用保护：未加载扩展的终端不能被误认为可安全派生续聊。

DSH 安装返回一个原生 `insert` patch。把它加载到原来的 Web／Remote Host，再重启原 Host 一次；不新启 ACP 副本接管任务。插件核对实际 DSH_HOME 和正在运行的原生 CLI entry，建立同一 Host 的本机控制通道；通过其原生 Typert Gateway 和本机 owner Peer 调用 Session Controller。它不读取、导出或复用 Desktop 私密 Cookie。兼容性已用本机 `0.3.0-rc.1` 核验，普通无相关服务的 ACP 配置不会显示控制就绪。

发现原 Host 已挂载目标时，原有 `run_cli` 也会拒绝另起 ACP 接续，提示使用原 Host 的 `queue`／`steer`。只读历史的 `notLoaded` 不再用来掩盖已确认的原进程占用；未启用桥接来源的旧行为保留，不把此检查宣称为跨进程原子锁。

`session.list` 的原生参数名是 `_request`；其他操作是 `request`。标题投影为 `values.title` 字符串，模型路由取 `modelSelection.next`／`lastUsed`。冷会话的完整标题经只读 `projections` 取得，不靠列表缓存猜测。只传原会话 ID，不重设模型。DSH 原生取消保留待处理收件箱，不能把停止当前执行解释为清空后续消息；原生 cancel 没有比较并交换的运行代次参数，因此本接法提供操作前复核而不宣称厂商级原子停止保证。

## 权限和结果

本机通道使用每次启动的新实例和随机凭据，限定 Windows 本机命名管道／Unix 私有 socket；凭据仅在原生目录中的私有控制记录与程序之间交换，不进入 Bot 回复或审批卡。已安装模块和运行时指纹、配置来源、CLI entry、PID 和实例代次均须匹配。存在两个同来源进程同时打开目标时拒绝写入。切换来源、连接失效或审批期间换代会阻止继续提交。

所有写入及安装在 Full 下仍逐次确认。原应用的工具审批留在原应用，不由控制通道代答。受理回执只说明进入原会话；停止先返回请求已提交，需状态回查。断线或提交后错误保留 requestId 和近期受理记录，不自动重放；近期记录不是任务最终完成证明。

## 验证与交接边界

- [Pi 官方 CLI 隔离实测](evidence/cli-live-control-20261214/pi-native.json)：官方 1.6.0、原生扩展、独立 HOME／项目、回环假模型，验证原会话／模型、改名、消息、运行中追加和仅停止当前执行；切换原会话后旧目标拒绝。
- [本机 DSH 隔离实测](evidence/cli-live-control-20261214/dsh-native-v2.json)：实际安装程序、JSONL v4、原 Host Gateway／Session Controller 和回环假模型，验证冷会话元数据、原模型、改名、追加和停止，Host 保持打开；已挂载会话的竞争 ACP 被拒绝。
- Bot 真实 Pi SDK 测试覆盖工具挂载、Full 审批、拒绝和权限撤销；共同协议测试覆盖来源冲突、换代、错误凭据、输出预算和未知回执不重放。最终命令、数量与摘要保留在交接日志。
- 实际服务包从无源码的产物路径加载 Pi／DSH 扩展并验证私有通道响应；这不代表安装包／升级验收。
- 实际产物扩展原字节再次交给 [Pi 原生加载器](evidence/cli-live-control-20261214/pi-packaged-native.json)和 [DSH 原 Host](evidence/cli-live-control-20261214/dsh-packaged-native.json)执行同一套控制闭环，不仅检查文件存在。源文件与资源指纹见 [产物记录](evidence/cli-live-control-20261214/packaged-native-resources.json)。
- Hermes 本机未找到可调用程序，现有网关源码与隔离回归保留，真实厂商程序／账号待验。没有将模拟网关计作实机完成。

完整 Windows 八片、真实账号、原终端现场、安装及发行仍单独验收。本轮不提交、推送或发布。共享文件包含先前及并行 Desktop 适配，交接仅证明声明的文件快照，发行整合还需收齐对应范围。
