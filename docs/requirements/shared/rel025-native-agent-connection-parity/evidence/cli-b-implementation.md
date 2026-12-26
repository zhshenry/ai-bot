# REL025 命令行连接器 B 组实施与隔离验收

本组覆盖 DSH、Pi、Hermes、Qoder CN、WorkBuddy Code CLI、TRAE CN。原生厂商应用、宿主连接器包与用户账号各自独立。以下测试使用隔离的用户目录、模拟协议服务和临时子进程，不接入生产账号。

## 宿主变更与权限

| 来源 | 可直接核对的路径（相对 server/） | 本次接线 |
| --- | --- | --- |
| 驱动分发 | `drivers/builtIn.ts`、`drivers/acp/{core,driver-hooks,native-launch,conversations,config-options,steer,background-text}.ts` | 移除占位的共享 product-cli 驱动，按产品处理方言和模型。一次性会话在每次复用时重新建立，不能把当前回合的临时权限带到下一回合。 |
| DSH | `drivers/acp/deepseek.ts`、`dsh-session-transcript.ts`、`dsh-history-worker.ts`、`deepseek-{credentials,usage}.ts`、`routes/status.ts`、`../src/lib/local-ai-apps.ts` | Cordis 临时补丁、独立会话目录、模型与权限、历史解码。余额复用本机凭据，限制为已连接可管理来源，固定端点、拒绝重定向、按身份缓存及限流，前端只取余额状态。 |
| Pi | `drivers/pi.ts`、`drivers/pi-{catalog,session,rpc,mcp-extension,transient}.ts` | 继承原配置，临时委派禁写会话，通过扩展审查原生写工具和命令。报告重试及工具进展，隔离探测，按明确身份复用临时进程。 |
| Hermes | `drivers/acp/{hermes,hermes-dialect}.ts`、`hermes-conversations.ts` | 解析活动 Profile、凭据存在性、退出清理，使用 `hermes acp --version` 核验 0.23.0 下限。恢复工具输入，提问和模型确认进入决策流。只读查询当前身份的状态库。 |
| Qoder CN | `drivers/acp/qoder-cn.ts`、`native-conversation-files.ts` | 优先 qoderclicn，兼容 qodercn，读取离线模型、原生 JSONL，独立指令文件，保留询问能力。 |
| WorkBuddy Code CLI | `drivers/acp/{codebuddy,codebuddy-dialect}.ts`、`native-conversation-files.ts` | 兼容别名、原配置和会话。按版本与真实会话能力协商权限、插话和推理档位，还原工具进度及计划卡。 |
| TRAE CN | `drivers/acp/trae-cn.ts` | 全局选项置于 acp serve 前，保留沙箱，按 Bot 档位映射审批并透传模型和推理深度。 |
| 多来源 | `env-path.ts`、`native-cli-{config,account,apps,warm-pool}.ts`、`native-apps.ts`、`native-history-actions.ts` | 同一用户目录内兼容已有命令与配置，按 Bot、配置及临时会话隔离进程。Pi 可分叉、重命名及压缩，Hermes、WorkBuddy Code 和 TRAE 按 ACP 能力分叉，前两者压缩需 CLI 已声明命令。只有受信的宿主管理操作可改变会话。 |

## 验证记录

每批使用 `node node_modules/vitest/vitest.mjs run --maxWorkers=1` 单独运行。以下批次含重复覆盖，不能直接累计。原始日志位于 `.aibot-scratch/verify-evidence/rel025-b-*.log`。本记录按实际验证范围列证，未替代 Windows 完整 CI、安装升级或远端发布。

| 日志批次 | 结果 | 覆盖 |
| --- | --- | --- |
| historyRestart | 8 通过，按来源筛选排除其他 3 项 | `native-conversations.e2e.test.ts` 六个来源在真实隔离主服务中通过模拟 CLI 建立会话、重启与续聊，以及历史操作测试。 |
| b2 | 14 通过 | DSH 本地历史、受限路径、压缩数据、真实临时桥接文件与权限行为。 |
| warm-1 | 8 通过 | 热池、逐实例替换、跨 Bot 隔离及资源释放。 |
| usage1 | 65 通过 | DSH 余额及既有额度与状态相关回归。 |
| hot2 | 153 通过 | Pi 临时进程重用、原生工具守护、CodeBuddy 版本权限和现有协议回归。 |
| hermes-gate | 75 通过，1 跳过 | Hermes 版本门槛与原协议回归、TRAE/Pi 真实子进程复用。 |

测试夹具 `server/testing/{dsh-history-fixture,fake-native-conversations}.ts` 只模拟产品数据和日志。新增专项套件包括 `drivers/acp/{native-products,native-bridges}.test.ts`、`deepseek-usage.test.ts`、`native-cli-warm-acp.test.ts` 和 `native-history-actions.test.ts`。

## 跨组复核

- 对 `public-catalog-JqhkHV` 预演目录通过真实 `PublicConnectorStore` 验签、安装、更新和复读。网络替身只允许指向本地夹具，断言禁止凭据和重定向。旧根 V1 的 27 项与 V2 的 30 项条目均与旧发行件一致。以 0.3.0-rc.6 读取时，涉及变更的 V1 15 项及 V2 18 项仍能安装、使用 1.0.0。以 0.4.0-rc.1 读取 `host-0.4` 时，18 项升级和全新安装 1.1.0 均通过，工具授权列表不变。18 个包均在适配器 Worker 中执行版本或桌面字段映射，模拟停用后拒绝发现。脱敏记录见 `rel025-b-host04.log`。
- Codex 原生压缩的启动应答先于实际压缩完成。补充 `server/codex-conversations.ts` 对匹配线程、轮次及压缩项完成事件的等待，以及 `server/testing/fake-codex-conversations.ts`、`server/codex-conversations.test.ts` 的延迟、失败、缺少回执、串入其他线程事件及取消后重新获取锁测试。4 个用例修复前均失败，修复后与真实隔离主服务 Claude 原会话重启一起通过 5 项，另 43 项按名称筛除，见 `rel025-b-compactFinal.log`。Claude SDK 审批及中断单测 2 项也通过。未将中止的整套 Codex 驱动长测算入。
- 临时目录下模拟账号切换，Codex OAuth 账号 A 推送用量 12%，改用 API Key 显示按量计费，再切换 OAuth 账号 B 得到独立的 70% 数据。Claude 相同凭据遇 400 后三轮后台轮询只发出 1 次请求。模拟 Codex 子进程先应答再延迟 1 秒发出压缩完成事件，实际收到 `compacted`。脱敏记录见 `rel025-b-runtime.log`。

## 剩余边界

- 业务处理在宿主中生效。对应签名连接器包需和宿主最低版本一起验收。旧宿主应继续使用兼容包。本组未直接签发或上传目录，未写入用户现有账号、信任目录或安装配置。
- 仅活动 Hermes Profile 可用于续聊。未跨 Profile 自动聚合或改绑账号。Qoder 的工作区信任沿用 CLI 自身，不在后台代为授信。
- Pi 目前只对不带动态工具上下文且身份明确的短时委派复用进程。尚未完成第三方扩展后台存活协议验证。CodeBuddy 后台唤醒和 DSH 外部审查插件实机联调也待验证。
- 各厂商实际账号的额度、原生应用安装器、历史版本在真实终端的兼容性仍需独立验收。模拟服务测试只证明宿主的命令、鉴权边界和协议行为。
