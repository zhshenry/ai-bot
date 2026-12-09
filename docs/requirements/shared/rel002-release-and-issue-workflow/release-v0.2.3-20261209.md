# REL002 · v0.2.3 正式发行与 RC7

2026-12-09。用户明确选择先 RC、再正式，并将 v0.2.4 更正为 v0.2.3。既有最新 RC 为 v0.2.3-rc.6，正式版为 v0.2.2。本轮先发布 RC7；正式候选严格从其冻结 tag／SHA／Release ID 准备，重新构建及验收。既有 RC 不覆盖。

## 范围与来源

四个指定聊天已完成并交接：图片反馈、应用连接、UI 设计及 Bot 对话。包括图片预览／补传／ZIP、CodeAI 原会话与审批／停止、WorkBuddy 本地只读历史、任务回执卡、应用操作对齐与滚动稳定、模型预算用量刷新；同时纳入已授权的发布守卫、测试阶段去重及交接分工。WorkBuddy 续聊／停止、后续提议的新类型业务卡和全部测试价值审查不作为已完成能力。

旧主交接的符号链接、时序失败、休眠故障、共享文档漂移和中断均保留原件，不改写成通过。图片交接见 [REL003](../rel003-private-feedback-and-welink-handoff/handoff-20261209.md)。原始 803 个改动文件已在本地 scratch 逐字节归档；数据格式旧基线在改版本前为 17 通过、2 项跳过，reads／writes 均保留 2。

## 任务与验收

- [x] 四个聊天全部完成、逐文件来源／遗留核对、旧证据保留及版本基线验证。
- [x] 线上反馈端最小兼容补丁：保留其他产品和旧图片布局，补 ai_bot、安全匿名图片名称和同编号失败重排。已备份源码／队列，配置及其他模块未变；真实服务用户隔离 7 场景通过。
- [x] 冻结 RC7 到 main，统一 checked handoff、预检和完整 Windows 八片。
- [x] RC7 构建一次、草稿／公开下载与真实安装、RC6／v0.2.2 内置升级。
- [x] 从已发布 RC7 准备正式新候选，仅三个版本文件差异；完整 Windows、新构建与真实安装／RC7／v0.2.2 升级通过。
- [x] RC 与正式原始证据和文档已集中准备；同一收尾提交后核验其自身文档 CI、dev／main 与临时工作树清理，不预写自身检查结果。

## 已知边界

CodeAI 跟随当前默认模型，不保证原会话旧模型不变。WorkBuddy 账号、活动、设备及未实现控制能力保持各专项状态。真实 WeLink／人工转交与真实私有 GitHub 图片访问不由合成反馈代替。后台补丁使用线上源码的最小改动，未整包替换迁移副本；没有在用户 Windows 账号安装测试。旧草稿目录 v0.2.4 是准备记录，并无该版本发布。

本轮准确 SHA、run／attempt、安装器／应用包哈希、实际耗时和公开版本在验收后补齐，不预写成功。

## RC7 发行结果

[v0.2.3-rc.7](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.3-rc.7) 已公开为 Pre-release，Release ID 为 474622481，准确源码为 `0357047db676cec0438c57e84d4627f7464df1c5`。四项资产及原始回执见[认证清单](evidence/release-v0.2.3-rc.7-20261209/manifest.json)。

- [完整 Windows 48212981240／1](https://github.com/zhshenry/ai-bot/actions/runs/48212981240)：3145 个文件，39405 通过、0 失败、1062 pending、3 todo；实际环境 `win22-20261129.381.1-X64-24.22.3`。pending／todo 不计作验证通过。[逐分片汇总](evidence/release-v0.2.3-execution-20261209/rc7-regression-totals.json)。
- [开发交接 48213059747／1](https://github.com/zhshenry/ai-bot/actions/runs/48213059747)：schema 3、118 个范围文件、10 项实际检查通过；原始 artifact 按 GitHub SHA256 认证，消费端绑定上述准确候选的完整八片。[原件](evidence/release-v0.2.3-execution-20261209/development-handoff/receipt.json)。
- [草稿安装 48218445957](https://github.com/zhshenry/ai-bot/actions/runs/48218445957)、[公开安装 48219029486](https://github.com/zhshenry/ai-bot/actions/runs/48219029486)、[RC6 升级 48219031755](https://github.com/zhshenry/ai-bot/actions/runs/48219031755)、[v0.2.2 升级 48219030047](https://github.com/zhshenry/ai-bot/actions/runs/48219030047) 均通过。真实安装、原程序内置 updater 重启及原数据 ID 保留单独验证，没有在用户 Windows 账号安装测试。
- 安装器 SHA256：`485c366aa05ca568198db627400a6cc9eab63b1ce5e9be997ea3d8a2393cf4ba`；安装后的 app.asar：`a767aa806f0790b678e0467148e03f1935fb68adf7c61e3ee60b3d92d15381ff`。完整 Windows 1 轮、安装器构建 1 次；没有同一 SHA／环境的重复完整回归。

### 本机接续恢复

临时入口首次漏带 pnpm 环境，在子进程启动前拒绝；核对 release、UI 构建和构建日志均不存在后，保留原错误并启动首个真实构建。公开回执落盘遇到一次 Windows EPERM rename，原 progress／partial 和错误状态保留；重新认证同一批已通过的 run／attempt 并保存，没有重新派发安装／升级，也未重建包。[原始接续记录](evidence/release-v0.2.3-execution-20261209/rc7-manual-stages.json)及[写入失败原件](evidence/release-v0.2.3-execution-20261209/public-receipt-write-failure/manifest.json)。后续正式准备曾被 CRLF／LF 差异拦住，按标准提升器改为冻结 Git 原始文本，Git 对象与候选提交不变；来源守卫随后通过，仍只有允许的三个版本文件差异。

RC7 于北京时间 11:11:45 公开，公开／升级回执于 11:18:32 全部保存。main 候选于 10:25:36 推送；从此至公开约 46 分钟，至回执齐全约 53 分钟。此口径不含此前开发交接等待、电脑休眠和准备工作；正式版另有准确候选与独立验收，不把两个版本的父子阶段耗时相加。

## 正式候选首轮环境失败

正式 SHA `ac388ee1d3b881f6ed2bcbbad986cfb3f7fec419` 的 [48220411618／1](https://github.com/zhshenry/ai-bot/actions/runs/48220411618/attempts/1) 在 `server/comms.test.ts` 的 beforeAll 启动测试服务时遇到 `EADDRINUSE 127.0.0.1:25120`，未进入该组行为断言。两个相关测试文件的 Git 对象与 RC7 相同；RC7 相同文件 30 项通过。占用者没有现场记录，端口选择不探测可用性的机制仍待维护，未将环境重验称为修复。[原日志与分类](evidence/release-v0.2.3-execution-20261209/stable-ci-attempt-1/classification.json)。

首轮 run／jobs／artifact 元数据与完整失败 job 日志在重跑前已保留；下载旧 artifact 安排在重跑后，原 ID 此时返回 404，旧失败分片 JSON／ZIP 未取回。[缺项记录](evidence/release-v0.2.3-execution-20261209/stable-ci-attempt-1/artifact-unavailable.json)明确区分现存原件与缺失内容。后续必须先下载并验证失败 artifact，再请求重跑；新通过证据必须来自同一新 attempt 的完整八片，不混入旧七片。正式安装器尚未因这次失败而构建。

## 正式版发行结果

[v0.2.3](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.3) 已成为正式最新版，Release ID 为 474684054，源码为 `ac388ee1d3b881f6ed2bcbbad986cfb3f7fec419`，发布于北京时间 12:43:19。来源固定为已公开 RC7 的 `0357047db676cec0438c57e84d4627f7464df1c5`／Release 474622481；正式提交仅改变 `package.json`、`CHANGELOG.md` 与 `server/data-format-released.json` 的允许版本信息。[冻结来源](evidence/release-v0.2.3-execution-20261209/stable-source-rc.json)及[原 RC 不变性复核](evidence/release-v0.2.3-execution-20261209/original-rc-invariance.json)。

- [完整 Windows 48220411618／2](https://github.com/zhshenry/ai-bot/actions/runs/48220411618)：3145 个文件，39405 通过、0 失败、1062 pending、3 todo；环境 `win22-20261129.381.1-X64-24.22.3`。[逐分片原件汇总](evidence/release-v0.2.3-execution-20261209/stable-regression-totals.json)。这是一套正式 SHA 的新八片，没有复用 RC 的不同 SHA 完整结果。
- [草稿真实安装](https://github.com/zhshenry/ai-bot/actions/runs/48229966512)、[公开真实安装](https://github.com/zhshenry/ai-bot/actions/runs/48234527504)、[RC7 升级](https://github.com/zhshenry/ai-bot/actions/runs/48234525191)与[v0.2.2 升级](https://github.com/zhshenry/ai-bot/actions/runs/48234524800)全部通过。两条升级均由旧版内置 updater 下载、安装和重启，保留原数据及便利贴 ID。
- 新安装器及应用包与 RC 不同，四项公开资产按 GitHub digest、本地 SHA256／元数据 SHA512 校验，安装器只构建一次。[认证清单与全部原件](evidence/release-v0.2.3-20261209/manifest.json)。

RC7 完整 Windows 一轮，正式候选首轮在测试服务器启动阶段因 EADDRINUSE 失败，恢复干净 runner 后重新执行完整八片；同一正式 SHA／环境增加一轮失败恢复重验。两份候选各构建一次安装器。失败原件见 [首轮记录](evidence/release-v0.2.3-execution-20261209/stable-ci-attempt-1/classification.json)，首轮七份通过报告未混入新 attempt。端口选择不检查占用、占用者未捕获的问题仍为独立维护事项，没有把重验称为代码修复。正式版按已有源文件哈希及版本差异规则消费交接，但消费者由正式 SHA 的新八片认证。Windows 本机历史符号链接／时序失败和休眠现场仍按原日志保留，未降低断言或改写旧回执。

### 独立验收器恢复

原正式源码的升级工作流已完成自动更新和数据保留，但报告只记录 5 项；消费者要求至少 6 项，因此拒绝收录。未降低消费者门槛，也未重建安装器。独立验收器先把已实际断言的旧／新应用包不同记录为检查项；其 v0.2.2 路径随后因 Windows taskkill 非零退出被中断，原失败 artifact ZIP、JSON、job 日志及远端摘要已在重验前保留。

最终验收器 `78f088299982c2d6110610ef461fdef450d3f9bb`（tag `codex/verify-v0.2.3-upgrade-2`）在 taskkill 报错后仍必须于原 20 秒内观察到测试进程及工作区全部退出，并记录真实通过的退出检查；之后再次启动并验证原便利贴及 ID。没有增加超时、跳过断言或把失败报告改为通过。公开安装和两条升级均重新认证，candidate 仍为正式源码 `ac388ee1d3b881f6ed2bcbbad986cfb3f7fec419`，验收器 SHA 单独记录。源码门禁仍使用原正式提交的完整 Windows attempt 2。

[原始失败和恢复记录](evidence/release-v0.2.3-execution-20261209/verifier-recovery/runs.json)及[完整验收器差异](evidence/release-v0.2.3-execution-20261209/verifier-recovery/verifier.patch)保留。该工具修正保存在独立 tag，不宣称正式应用源码包含它。

### 功能范围与发行说明

已发布图片反馈与补传／ZIP、CodeAI 原会话及审批／停止、WorkBuddy 本地读取、任务回执卡、应用操作与滚动优化、模型预算读数刷新，以及已授权的验证去重和交接工具。正式说明将功能变化放在前面，安装和数据路径改为末尾说明；只编辑草稿元数据，未修改源码、包或原 RC。[实际发行说明](evidence/release-v0.2.3-execution-20261209/stable-functional-notes.md)。

共享反馈端的[最小线上补丁](evidence/release-v0.2.3-execution-20261209/backend-compat.patch)与[部署／服务用户隔离检查](evidence/release-v0.2.3-preparation-20261209/backend-compat.json)保留旧图片和其他产品，配置与其他模块不变。真实私有 GitHub 图片访问、WeLink／人工转交不由合成测试代替。WorkBuddy 续聊／停止、CodeAI 真实账号与原窗口联调、后续业务卡提议及全部用例价值审查继续列为未完成，不计作本次已验收功能。

### 收尾口径

两版本的认证证据和需求／任务／总表集中一次文档收尾。源码整合提交与冻结 tag 分开记录；自身文档 CI、原件归档、本次临时工作树、收尾目录及临时分支清理由提交后的 `.aibot-scratch/verify-evidence/release-v0.2.3-20261209/final-state.json` 和正式版 close.json 实时核对。该状态不通过新提交反复追写。真实安装均在一次性 Windows runner 验证；用户数据不作测试目标。
