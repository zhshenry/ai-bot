# REL002 · v0.2.3-rc.1 发布与验收

[需求正文](proposal.md) · [发布规范](../../../operations/release.md)

日期：2026-12-05，Asia/Shanghai。状态：v0.2.3-rc.1 已公开为 GitHub Pre-release；完整 Windows、真实安装、公开下载及稳定版／RC 自动升级通过，临时工作树已清理。

## 授权与目标

用户在当前「版本发布」会话要求：等「coding agent优化」完成后发布新的 RC。版本按最新已发布正式版 v0.2.2 准备为 v0.2.3-rc.1，通道为 GitHub Pre-release。源码从开发分支整合到 main，版本标签绑定准确候选；既有版本资产保留。

候选范围是在该会话完成后核对并冻结的已完成开发内容：自动更新开关及 NSIS 默认进度、Bot 往来、固定提示词与历史压缩、模型图片输入声明、私有／共享记忆，以及 Grok Build／旧 Cursor 兼容。尚在写入的状态不作为发布候选；各项真实账号或模型质量验证边界沿用原需求，不能写成已通过。

## 任务与完成条件

- [x] 确认 coding agent 会话完成、活动写入结束，保存本地已完成内容及准确来源。
- [x] 在原发布基线上验证 N-1 数据格式兼容，再准备 RC 版本、更新记录及发布基线。
- [x] 保存首轮完整回归的 41 项失败，完成必要实现及契约修正，并取得相关用例的定向通过。
- [x] 将候选整合到 main，并取得准确提交的完整 Windows CI、renderer 及原生／打包检查。
- [x] 构建 RC 安装器，核对四项资产与本地发布预检；保存单一构建的哈希。
- [x] 上传草稿，从草稿下载原始资产，在一次性 Windows runner 验证真实安装、启动及数据保留。
- [x] 验证本轮 NSIS 可见进度与自动启动，保留源客户端决定首次更新模式的边界。
- [x] 公开发布 RC，完整下载并验证 SHA256／SHA512。
- [x] 从已发布旧稳定版及 RC 使用真实内置 updater 验证下载、替换、自动启动和原数据 ID。
- [x] 回读发行状态、标签及资产，更新需求记录，清理临时工作树和准备分支，本地回到 dev。

## 验证与已知基线

「coding agent优化」会话已完成，报告 426 项通过、24 项条件跳过；同项目其他会话均为 idle。完整开发内容保存在 `060508de1fcbb3f067e422590e5a5a483b8c7d25`，父提交为 `25c65eb84925bab7ae237c3cb4f9b53200c8ed60`。原始专项日志与截图按原内容保留；日志内的空白字符未因源码格式检查改写。

改版本前的 N-1 与基线定位集合共 51 项通过、2 项平台跳过，0 失败。本机没有重现 runner 的两个时序故障；针对原日志，DataGrid 选择前等待实际单元格，surface-pins 复用已有 IPC 正常关闭入口，避免 Windows 强制终止绕过 lease 释放。生产 lease 与权限断言保持原有检查。RC 升级验收读取保留 RC 后缀的 Windows FileVersion，避免 ProductVersion 的数字格式丢失后缀。

真实安装验收改用同一下载包的可见 NSIS 一键安装，观察进度控件和自动启动健康应用，保留窗口截图；随后继续原有隔离数据创建和重启保留检查。该验收入口仅允许运行于一次性 Windows Actions runner。旧客户端发起首次升级的安装模式不能据此写成新客户端已经执行过一次向后续版本的真实更新。

候选前本机检查：相关 Vitest 集合 218 通过／2 平台跳过，更新与源码契约 54 通过，组织资料库真实页面 1 通过；更新协调器和发布工作流 Node 52 通过。类型、Lint、12223 条中英文、对比度及 Win32 探针纯编译通过。迁移命令 62 通过／1 失败，失败为本机文件符号链接创建 EPERM，保留完整输出，仍须在 Windows runner 完整验收，未跳过或放宽该权限断言。

冻结前刷新 origin 时发现新草稿 [PR #1](https://github.com/zhshenry/ai-bot/pull/1)，分支 `cursor/hide-mid-turn-caption-1a9f`、提交 `e5b981cd987328ec2778d73cb20df407f9153c31`。它不在此前已完成开发交接范围，保持草稿及分支原状，不纳入本轮候选，也不删除其独有提交。

本次使用隔离数据及一次性 Windows runner；不对个人运行应用或数据做安装、聊天、配置修改或清理。

原 dev 提交 `2808e5ef1e84d293590a308e3d48addc18eaa927` 的 CI [47316050686](https://github.com/zhshenry/ai-bot/actions/runs/47316050686) 未通过：DataGrid 选择行时 DOM 尚未出现、surface-pins 重启时旧数据目录 lease 仍被判定占用、organization-library 预览停留 about:blank。原日志已读取并作为本轮定位线索；不能直接将其归为无关历史失败，也不能代替新候选验证。

初始候选 `e2151319e5975da9627c22a8bb481da2290a8ed9` 的 [CI 47398477026](https://github.com/zhshenry/ai-bot/actions/runs/47398477026) 在 preflight 被生成设置索引检查阻止：共享记忆名称已改为 Memory，`shared/settings-places.ts` 仍保留旧文字。使用现有 `scripts/gen-settings-places.ts` 同步一行，未改断言；八片完整回归尚未启动，修正提交重新取得完整门禁。同提交 dev 重复运行 47398473564 已取消，保留 main 为权威来源。

### 首轮完整 Windows 与修正

提交 `f34aef61ef201cf05b028680b6d535e0214aac82` 的 [CI 47399412945](https://github.com/zhshenry/ai-bot/actions/runs/47399412945) 完成八片：38829 通过、41 失败、1062 条件跳过、3 todo。三片 renderer 共 18 项全部通过，类型构建、行为评估、打包服务和迁移门禁通过；不能据此将完整门禁记为通过。原始八份报告保存在临时材料的 `ci-first-full-complete/`。

| 影响 | 必要修正与保留的验收 |
| --- | --- |
| Grok Build 更名 | 同步 ACP 错误／额度／空回复、委派错误捕捉、账号提示及搜索别名；保持原连接 ID、错误类别、脱敏、回复失败及 Pi 连接断言。 |
| 图片输入声明 | 旧连接未声明时明确验证 unknown；需截图的 Boat 夹具声明 supported；选模分别验证模型名称与能力标记，保留权限、保存范围及键盘操作断言。 |
| 记忆与历史 | 移除测试请求中的退役 scope；旧笔记端点验证 404，改用真实历史正文检索；私有偏好不进入个人资料，保留个人事实学习、遗忘、越权写入和陈旧覆盖拒绝。 |
| 工具桥 | 用既有生成器同步 bridged 两份快照；逐工具对照仅 memory_update 改变，工具名称集合及字节预算断言保留。 |
| Bot 往来 | 结果行验证实际正文；问题回答保留为 Bot 活动记录，避免被误判为另一位用户的输入；不放宽借用权限判断，原正反向借用断言通过。 |
| 提示词预算 | 精简重复措辞，保留私有默认、明确共享、来源与遗忘要求；2048 字节基线及 2% 容差不提高。 |
| 压缩夹具 | 闲置摘要的模拟服务返回带有效来源 ID 的结构化摘要；空摘要、取消、尾部原文及原始消息 ID 保留断言不变。 |

39 项为本轮行为变更后遗漏的跨模块预期或夹具，2 项由借用记录和提示词长度实现修复。历史正文夹具进一步暴露短数字会命中时间或较长编号，新增复现并修正完整数字匹配，保留单字姓氏检索。未将这些失败归为无关历史问题，也未增加重试、跳过或放宽权限与功能断言。

本机定向结果分别保存：首组 128 通过／2 失败；其中历史搜索已修正，房间夹具启动故障单独复跑通过。补充组 294 通过／3 失败，残余名称字段已修正，主聊天夹具单独 7 项通过。最终名称小集合 9 项通过，其余 247 为按名称过滤未执行；历史与房间集合 36 项全部通过；最终关键契约 132 通过、1 原有条件跳过。类型、Lint、中英文检查通过。上述分组不相加充当新的完整 Windows 结果。

候选与测试已改变，须在修正后的准确提交重跑八片及 renderer；这属于新候选验证，不复用首轮失败结果。安装器构建与上传仍未开始。

### 第二轮完整 Windows 与最终收敛

修正提交 `77604c14748b65ac11d5ebbabf45ae92ad4bfdee` 的 [CI 47408562038](https://github.com/zhshenry/ai-bot/actions/runs/47408562038) 为 38870 通过、1 失败、1062 条件跳过、3 todo；三片 renderer 和其他非分片门禁通过。剩余 Vitest 失败为历史查询的随机 ID：数字片段匹配仍会把 Trigger id 中的 `0e9a0000` 当成编号 9。加入固定 ID 的确定性复现后，改为完整字母数字词匹配，保留中文单字与编号检索；相关 9 项通过。

分片 1 的 Vitest 已通过，随后执行的 Electron Node 集合另有 1793 通过、1 失败、31 条件跳过：遗留 quiet-install 夹具仍断言静默 `[true, true]`，与本轮明确的非静默重启安装不符。同步为 `[false, true]`，保持安装锁定和避免重复安装断言；该文件 18 项通过。

本机已补跑完整 Electron Node 集合：1788 通过、4 环境失败、33 条件跳过。四项失败均为创建文件符号链接时 EPERM，原安全／校验断言保留，未添加跳过；完整运行输出在 `full-electron-after.log`。最终候选仍须由 Windows runner 执行完整集合。首轮与后置 Node 合计发现 40 项过时预期／夹具，另行保留实现与环境问题的分类。

后续独立维护事项：评估将 Electron 快检前移到完整分片之前；本轮继续使用现有门禁结构，按准确修正提交取得完整结果。

### 冻结候选与草稿安装验证

`v0.2.3-rc.1` 冻结在 main 提交 `daf246c14a645becb3b37dcd7a47328ccdb1ff55`。[完整 CI 47413976995 / attempt 1](https://github.com/zhshenry/ai-bot/actions/runs/47413976995) 全部通过：八片共 38871 通过、0 失败、1062 条件跳过、3 todo；Electron 1794 通过、0 失败、31 条件跳过，renderer 18 通过。八份原始报告来自同一 run/attempt、Windows 镜像 `win22-20261129.381.1`、X64、Node `24.22.3`，已回下载核对；类型构建、行为评估、迁移及打包服务门禁通过。该源码重新准备打包资源后，18 组隔离原生 UI 全部通过。

本轮只执行一次 NSIS 构建。安装器 SHA256 为 `98eb36ea6d8802ff14acbf78fbfc1f107f91afb2d752c1febd160e8ba1bbd759`，app.asar 为 `21ac263ca8cf64a336d751f4a8064bb07d8f895ff52a5b2f3061f60907e506d3`。草稿 Release ID `469675988` 的四项资产已完整回下载并通过 SHA256／SHA512 校验。

首次[草稿实装 47419049094 / attempt 1](https://github.com/zhshenry/ai-bot/actions/runs/47419049094) 观察到真实 NSIS 可见进度，但自动启动识别未通过，阻止公开发布。失败目录使用 `RUNNER~1`，验证器提交 `db11618d903bfe1d3a7042dc17683b5a858312f4` 沿用既有升级验证器的 `realpathSync.native` 规范化路径；[第二次实装 47420649410](https://github.com/zhshenry/ai-bot/actions/runs/47420649410) 仍失败，证明短路径不足以解释该故障。

提交 `b01c3601c997f3b983a83d9f9e1197b8421f4b4a` 补齐失败取证。[第三次实装 47421566459](https://github.com/zhshenry/ai-bot/actions/runs/47421566459) 的进程与截图确认应用已自动打开，renderer 使用 `http://127.0.0.1:8799` 和 runner 默认 profile，探针却检查临时端口 `31876`。electron-builder 26.15.3 的 NSIS 经 Explorer 启动应用，不继承探针覆盖的临时 profile／端口。最终验证器 `cd30f2c0b0c086d15de10a4b90844f2e532874db` 按一次性 runner 的真实启动环境检查，并先断言该 runner 没有已有 AI Bot profile／数据；后续便利贴和重启验收继续使用独立目录。可见进度、自动启动、健康服务及数据保留断言均保留。

上述修正仅涉及验证器，不移动冻结应用标签或重建产物。三次失败的原始报告及窗口、进程取证保存在本页 `evidence/release-v0.2.3-rc.1-20261205/install-<run>/`。验证器 Node 守卫 5 项、范围选择检查 110 项、收尾文档与 CI 契约检查 64 项、语法及受影响 Lint 通过。三个验证器 push 自动启动的额外完整 CI（47420648142、47421564906、47422632698）已取消，不充当通过结果；准确应用候选继续使用 47413976995 的八份完整报告。

发布阶段发现 40 项过时预期／夹具；同一候选、同一环境的重复完整回归为 0。三轮完整回归分别对应三个不同修正提交，安装验证使用最后一轮准确来源。

## 最终发行结果

[AI Bot v0.2.3-rc.1](https://github.com/zhshenry/ai-bot/releases/tag/v0.2.3-rc.1) 于 2026-12-05 04:54:53（Asia/Shanghai）公开，Release ID `469675988`，`draft=false`、`prerelease=true`。标签与应用源码为 `daf246c14a645becb3b37dcd7a47328ccdb1ff55`；安装及升级验证器为 `cd30f2c0b0c086d15de10a4b90844f2e532874db`。正式 latest 仍为 v0.2.2；原稳定版及 RC 的标签、四项资产保持原字节。

| 验收 | 实际结果与原始证据 |
| --- | --- |
| 完整 Windows | [CI 47413976995 / 1](https://github.com/zhshenry/ai-bot/actions/runs/47413976995)，[八片及 Node／renderer 汇总](evidence/release-v0.2.3-rc.1-20261205/windows-ci-summary.json)；38871 / 0 / 1062 条件跳过 / 3 todo，Electron 1794 / 0 / 31 条件跳过，renderer 18 / 0。 |
| 冻结源码原生 UI | [18 组原始报告](evidence/release-v0.2.3-rc.1-20261205/native-ui.json)，隔离数据与打包资源，无真实厂商账号请求。 |
| 草稿真实安装 | [47422644065 / 1](https://github.com/zhshenry/ai-bot/actions/runs/47422644065)，[原始报告](evidence/release-v0.2.3-rc.1-20261205/install-47422644065/installed-acceptance.json)：真实 NSIS、可见进度、自动健康启动、便利贴创建／读取及同版本重启保留全部通过；[进度窗口](evidence/release-v0.2.3-rc.1-20261205/install-47422644065/nsis-progress.png)与[自动启动窗口](evidence/release-v0.2.3-rc.1-20261205/install-47422644065/nsis-auto-start.png)已查看。 |
| 公开下载 | [四项完整下载日志](evidence/release-v0.2.3-rc.1-20261205/public-verify.log)，逐项 SHA256、GitHub digest 与 latest SHA512 均匹配单次构建。 |
| v0.2.2 → 新 RC | [47423494335 / 1](https://github.com/zhshenry/ai-bot/actions/runs/47423494335)，[原始报告](evidence/release-v0.2.3-rc.1-20261205/upgrade-from-stable.json)：旧安装版原生订阅开关、内置 updater 下载、替换、自动重启至 0.2.3-rc.1、原便利贴及 ID 保留全部通过。 |
| v0.2.2-rc.1 → 新 RC | [47423501932 / 1](https://github.com/zhshenry/ai-bot/actions/runs/47423501932)，[原始报告](evidence/release-v0.2.3-rc.1-20261205/upgrade-from-rc.json)：真实 RC 到下一已发布 RC 的相同升级与数据保留验收通过。 |

四项公开资产见[原始构建清单](evidence/release-v0.2.3-rc.1-20261205/built-assets.json)：

| 文件 | 字节 | SHA256 |
| --- | ---: | --- |
| AI-Bot-0.2.3-rc.1-setup.exe | 257642858 | `98eb36ea6d8802ff14acbf78fbfc1f107f91afb2d752c1febd160e8ba1bbd759` |
| AI-Bot-0.2.3-rc.1-setup.exe.blockmap | 260447 | `2967ccadcb2416237b2ba8fe028010700c0f26da5f38c8bb1fa33f865f86a66b` |
| latest.yml | 356 | `c1afdf73c5f9333f83901508a2601c799a61b7078e2c97fa28e092d444e51b59` |
| SHA256SUMS.txt | 274 | `2e75ba8788cc2bb67d6ddff25b7768bf2e11ba8fc67b8ee33c98212e446948d1` |

两条升级均核对 app.asar 为 `21ac263ca8cf64a336d751f4a8064bb07d8f895ff52a5b2f3061f60907e506d3`。源客户端决定首次更新的安装模式：旧客户端到本 RC 的升级仍使用旧静默行为；本 RC 的非静默调用由真实 bundled SDK 契约、可见 NSIS 安装及自动启动验证，不宣称已从本 RC 升到尚不存在的后续版本。

安装器、metadata、app.asar 及临时工作树原始验证材料已按哈希归档到 `.aibot-scratch/archive/release-v0.2.3-rc.1-20261205/`，随后删除临时 main 工作树和本地 main 分支；本地只保留根目录 dev。独立草稿 PR #1 的 `cursor/hide-mid-turn-caption-1a9f`（回读 head `9c7c69b136afff832ff9738ea5d9793047dd10ea`）保留，不纳入或删除其独有提交。

后续独立维护事项：Electron 快检前移、push 对验证器文件的范围选择；本轮没有修改全量选择或减少功能／权限断言。真实新版 Desktop／厂商账号任务、模型分词和摘要语义质量、UAC／SmartScreen 与非 Windows 平台未覆盖，继续按原需求跟踪。

临时材料在 `.aibot-scratch/verify-evidence/release-v0.2.3-rc.1-20261205/`。该目录已保存开始时的工作状态、Git 引用、已有发行清单及授权范围，以及逐轮原始报告和资产哈希。

真实模型摘要质量及真实厂商账号任务尚有原需求列明的未覆盖范围，RC 发行不自动产生这些外部验收结果。上述结果分别记录源码实现、本机定向验证、完整 Windows 门禁、真实安装／升级和公开发行。
