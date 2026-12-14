# WorkBuddy 原会话控制验收 · 2026-12-14

2026-12-15 发行补记：WorkBuddy、Qoder CN、TRAE CN 已实现的桌面连接和会话控制已发布；完整候选、安装和升级通过。真实账号、原窗口及不受支持版本继续单独核验，厂商分析中的未实现能力不算交付。 [v0.2.4-rc.4 发行与认证证据](../rel002-release-and-issue-workflow/release-v0.2.4-rc.4-20261215.md#rc-发行结果)。下文带日期的开发状态和原始边界保留。

2026-12-15 RC4 整合补验：RC4 整合预检补齐只读／写入权限契约：禁写后状态查询成功、改名被拒；撤销连接后读取被拒。原生审批、目标换代与私密信息断言保持。 三文件十项、全库类型与范围 Lint 通过；新准确候选 Windows 与安装／发行仍待验。见 [原始证据](../rel002-release-and-issue-workflow/evidence/release-v0.2.4-rc.4-repair-20261215/manifest.json)。

本项完成开发接入和隔离验证，不代表已更新安装版或完成厂商账号验收。用户同时要求的 [Qoder CN／TRAE CN 分析](qoder-trae-connection-analysis-20261214.md)已完成；两家没有在本轮启用连接。

两版真实程序的主页面、版本、preload 哈希与固定通道见 [WorkBuddy 程序证据](evidence/workbuddy-control-20261214/workbuddy-program-protocol.json)。方法存在和隔离调用通过分别记录，不等同于厂商账号联调通过。

## 实现及兼容

- 原 WorkBuddy 详情增加桌面控制状态与连接／取消／断开。列表入口、签到登录、本地只读权限和主 CSV 保留。
- 原页面固定调用 `session:create/get/load/sendMessage/cancel/rename/delete`，账号返回只取 UID，Bot 不获得任意 IPC、脚本或调试地址。
- `coding_threads` 处理列表、绑定、读取、状态、改名、删除、停止；`run_cli` 新建或继续明确的原会话。沿用原项目与配置，禁止繁忙原任务的并发发送，不新建回退聊天。
- Native 写操作、原生一次性审批与结构化问题沿用现有权限卡。Full 不能绕过改名、删除、停止或原生显式审批。撤权、账号变化、项目／绑定变化、启动取消和旧进程退出均拒绝旧访问。
- 每次发送生成独立 job ID，只以该次原生 Promise 的已知完成回执确认成功。本轮结束立即停止监听并清除旧审批，后续任务事件不进入本轮。未知结果不重发，新建回读不明保留返回的原生 ID。
- 停止目标使用原生用户消息 ID，并与原账号、会话和项目绑定；正常输出更新活动时间不使授权失效，确认期间更换原生回合则拒绝。两版真实程序的字段约定见 [回合标识](evidence/workbuddy-control-20261214/workbuddy-turn-identity.json)。缺少稳定标识时不宣称可停止未知原任务。
- 独立辅助进程维持应用侧私有管道，没有监听 TCP 调试端口。连接释放后桌面继续运行；应用退出后辅助进程回收，显式重连新进程，不重放旧请求。同一桥接串行交办任务；未发送任务的清理是幂等的，竞争请求不替换正在跟踪的任务。

## 实际验证

| 检查 | 已取得的结果与证据 |
| --- | --- |
| 原生接入与既有只读专项 | 初轮 8 文件 45 项通过，覆盖原生创建、加载、发送、繁忙、审批、取消、身份与保存历史。后续补入新进程重连和结束后迟到事件，最终以源码交接重跑为准。[初轮原件](evidence/workbuddy-control-20261214/targeted.json) |
| 迟到事件缺陷复现及修复 | 新断言先复现「已完成后仍累积后续回复并收进后续审批」，加运行阶段校验及结束清理后，14 项 renderer/chat 检查通过。[结果](evidence/workbuddy-control-20261214/late-events.json) |
| 实际 Pi SDK | 独立临时 HOME／数据库，Bot 通过真实工具完成列表、绑定、续聊及 native allow_once、改名拒绝／同意、旧确认键拒绝、新建、读取、停止原任务、删除、撤权和断开。没有向厂商或用户账号发送任务 |
| 既有功能兼容 | 开发交接首轮额外 8 文件 97 项通过，覆盖原只读 Pi、共用 CLI 控制、WorkBuddy 连接、CSV、例行与应用列表。前置 6 文件 81 项结果另存，集合有重叠，不合并计算。[额外检查](evidence/workbuddy-control-20261214/handoff-code/check-4.log)、[前置结果](evidence/workbuddy-control-20261214/compatibility.json) |
| 共用契约 | 4 文件 61 项通过：文件长度、原生下拉框、工具目录及 CLI 控制集成。[结果](evidence/workbuddy-control-20261214/guards-and-cli.json) |
| 原生管道生命周期 | 自建真实 Electron 主页面，私有管道鉴别原账号和页面；断开后禁止写入；重连可用；释放后持续观测应用心跳。仅使用自建 profile，结束清理自有进程 |
| 实际打包 | `pnpm test:packaged-server` 的新产物在无 node_modules 目录启动；14 个辅助入口解析成功。实际执行打包后的管道进程，验证字节转发、断开后应用心跳仍更新、应用正常结束后辅助进程退出。未配置连接拒绝启动，非 owner/control 私有路由受信任边界拒绝 |
| 静态与构建 | 本项 Lint、完整类型、`pnpm build`、`pnpm i18n:check` 通过；两语言字典 12,523 条。生产构建沿用已有 CSS highlight、依赖注释和 chunk 提示，没有为本项修改这些独立问题 |

## 真实界面

Browser plugin not available，使用项目既有隔离预览、自有 Playwright／Chrome。挂载实际 `DesktopAppCard → WorkBuddyCard` 和 StoreProvider，API 只由合成夹具响应。四组：中文 Daylight 1440／390、英文 Midnight 1440／430，均验证未连接、启动、按同一请求编号取消、连接、断开保留读取、重连和关闭尚未完成的连接。无页面异常或横向溢出，没有调用签到登录。

[最终交互记录](evidence/workbuddy-control-20261214/ui-final/report.json)、[中文窄屏](evidence/workbuddy-control-20261214/ui-final/zh-daylight-390-connected.png)、[英文窄屏](evidence/workbuddy-control-20261214/ui-final/en-midnight-430-connected.png)。检查到旧 usage 仍声称原会话待接入，已改为原项目、配置和 CSV 的简短说明后重新渲染留证。

## 失败保留与交接

首次隔离服务漏发 `Target.attachedToTarget`，真实 Electron 握手已通过但模拟服务无法完成附着；修正夹具后跑通 Pi。首次生命周期检查证明直接关闭调试管道会退出 Electron，随后增加独立保活进程并验证。打包辅助进程首次检查在心跳初始化前读取，补齐夹具初始心跳后通过。失败原件保留于 `.aibot-scratch/verify-evidence/workbuddy-control-20261214/` 和当前聊天工具记录，没有把它们归为厂商故障。

源码交接首轮 [回执](evidence/workbuddy-control-20261214/handoff-code/receipt.json)在检查期间新增了迟到事件修复，其快照不能作为最终源码就绪证明；新目录重跑结果将在下方登记。schema 3 仍先执行新增／修改用例及关键契约，仅把未修改消费者交给未来准确冻结候选的完整 Windows 八片。本机交接不代替该矩阵。

停止目标补修前的 [源码快照](evidence/workbuddy-control-20261214/handoff-code-final/receipt.json)曾通过：32 个文件的原始 SHA256／Git 对象在检查前后一致，11 项实际检查全部通过，包含 1,039 项核心回归。第一次 11 项也均通过，但快照漂移，明确保留为失败。两份记录均保留，不作为本轮停止补修后的就绪依据。

停止补修后，16 项重点检查通过；最新 [9 文件 49 项定向检查](evidence/workbuddy-control-20261214/final-scoped.json)全部通过，包含完整原会话 Pi 工具、进度中停止、换回合后拒绝、既有只读历史和 CSV。[补测](evidence/workbuddy-control-20261214/stop-turn.json)、[实际 Pi 回执](evidence/workbuddy-control-20261214/pi-turn-id/result.json)分别保留。

**最新准确范围交接未就绪。** [补修后的标准回执](evidence/workbuddy-control-20261214/handoff-code-turn-id/receipt.json)先通过类型、语言、实际打包、范围 Lint 和 CI 契约，随后被全局文件长度守卫阻断：并行 Pi CLI 开发将 `server/drivers/pi.ts` 增至 1,011 行，超过未登记新文件 1,000 行规则。本项未编辑该文件或调整守卫。检查期间同一作者的 CLI 工作还修改了共享 `server/native-cli-apps.ts`；该整合文件需在并行工作收口后重新核验。没有把旧快照或独立通过结果拼成新的 passed 交接，也没有为了通过改掉其他作者工作。

这项失败不来自 WorkBuddy 行为用例；依 [交付规则](../../../standards/README.md#交付范围与阻塞判断)记录独立维护范围，同时保持全局就绪状态为未通过。停止补修的实现、49 项定向及产物检查已经完成，准确整合候选仍须重新交接与完整 Windows。

文档首轮交接通过后，共享需求总表出现了其他作者的更新，已原样保留。文档、分析与当前证据的收尾由 [本次文档回执](evidence/workbuddy-control-20261214/handoff-docs-stop-turn/receipt.json)记录，以实际 `status` 和检查结果为准；此前 [文档快照](evidence/workbuddy-control-20261214/handoff-docs-final/receipt.json)保留为历史。未将源码检查解释为真实厂商窗口、完整候选 Windows 或安装发行通过。

## 未验收范围

- WorkBuddy 5.12.2／5.13.1 的真实登录、运行中的原窗口可见性、审批、配置恢复和厂商升级后的协议。本轮只读取程序协议，不重启或操作用户正在运行的应用和个人聊天。
- 其他版本明确拒绝；尚未实现无需重开既有外部进程的即时接管，也没有跨 PC 控制或第三方本地助理 OAuth。
- 准确整合候选的完整 Windows 八片、真实安装／升级与发行未执行。本轮共享文件还含其他作者增量，其他功能仍须各自的交接证据。
- Qoder CN、TRAE CN 只完成分析，旧工作台签到逻辑未在这两家的当前账号和活动上验证。
