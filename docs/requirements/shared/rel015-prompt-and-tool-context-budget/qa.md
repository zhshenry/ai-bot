# REL015 · 本地实现与隔离验收

2026-12-07 发行复核：本轮改动已随 [v0.2.3-rc.3](../rel002-release-and-issue-workflow/release-v0.2.3-rc.3-20261206.md#最终发行结果) 在 main 发布。准确候选完整 Windows 门禁、草稿与公开原件下载、真实 NSIS，以及 RC2／v0.2.2 内置 updater 自动重启与原便利贴 ID 保留通过。 RC3 默认样本增加 coding_threads，为 26 个工具；每来源技能索引摘要上限收紧为 2500 字节，完整列表和正文读取保留。本机最大技能请求 47244 字节／约 11811 tokens，Windows 的 12K 门禁通过；真实分词与模型质量仍待验证。

[需求正文](proposal.md) · [需求总表](../../README.md)

日期：2026-12-04。分支：`codex/rel015-context-budget`；开发基线：`7f40fccb24402823b596de84928cf1b8de778f64`。v0.2.2 发行聊天确认发布、公开安装和两条升级路径完成后才开始本次开发。本轮未发布。

## 交付范围

已实现 Android 控制退役、Pi 默认工具发现、公共规则精简、登录说明去重、冲突规则修正和实际请求预算检查。每个 Bot 的自定义角色、用户记忆和权限数据不作裁剪。

必要检查为默认主助手、普通 Bot、技能索引上限的真实 Pi SDK 请求，工具发现与执行，工具选择拒绝，创建／配置／自动化／记忆／协作权限，以及打包后服务和应用启动。辅助检查为类型、Lint、文档引用与打包资源清单。完整 Windows 候选回归、NSIS 安装／升级、真实模型任务质量和供应商分词分别保留待验证状态，不以本机专项代替。

## 请求预算

所有请求来自临时数据和回环假模型，记录的是 Pi SDK 实际发送的请求。优化前在独立只读源码基线工作树运行相同脚本；没有调用个人应用或真实设备。

统计用 `JSON.stringify(messages)` 与 `JSON.stringify(tools)` 的 UTF-8 字节数之和除以 4，向上取整。system、developer、user、assistant 消息均计入，包含固定当轮说明、文件路径、时钟、简短问候和 JSON 包装。普通新 Bot 自带一条产品欢迎语，也计入。假模型 usage 不作真实 token 读数。

| 样本 | 系统消息正文／字节 | 全部消息／字节 | 工具定义／字节 | 工具数 | 合计粗估 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 基线主助手 | 21,262 | 24,284 | 67,513 | 66 | 22,950 tokens |
| 基线普通 Bot | 18,250 | 21,402 | 65,793 | 63 | 21,799 tokens |
| 优化后主助手 | 13,995 | 17,250 | 26,269 | 25 | **10,880 tokens** |
| 优化后普通 Bot | 12,195 | 15,584 | 26,203 | 25 | **10,447 tokens** |
| 主助手＋30 个已启用技能 | 17,758 | 21,217 | 26,269 | 25 | **11,872 tokens** |

默认样本固定开销降低约 52%。技能压力样本实际索引 3,763 字节，已触发现有 4,000 字节上限和明确的遗漏通知；技能正文没有进入问候请求。索引与正文继续按现有机制分开读取，不通过截断工作步骤降低预算。

12K 上限检查对应 48,000 字节；新增端到端回归对上述三种优化后样本执行检查。默认主助手稳定 system 约 3.5K；若连同固定当轮说明一起计入，指令开销仍约 4.3K，高于原先 2.5–3.5K 的分项期望。本轮按完整请求验证总体上限，没有将移到 user 的内容扣除。

这里的默认样本不包含个人资料、额外聊天历史、专项电脑／浏览器工具、外部 MCP 或已经触发的技能正文。这些内容会增加完整请求。显式关闭工具桥或设置自定义工具选择时保留原有安全拒绝条件，不能用默认 25 工具的体量代表这些配置，也不承诺这些配置都低于 12K。

复现命令均自动创建和关闭隔离服务：

```sh
node --experimental-strip-types scripts/verify-context-budget.ts
node --experimental-strip-types scripts/verify-context-budget.ts --ordinary
node --experimental-strip-types scripts/verify-context-budget.ts --max-skills
```

[验证脚本](../../../../scripts/verify-context-budget.ts)另支持 `--output` 指定证据目录；`--baseline` 只用于采集旧版本，不跳过工具或修改权限。预览按当前设置生成，可能列出尚未挂载的能力；报告将实际请求与预览匹配状态分别保存。

## 行为及验证契约

| 旧预期 | 新预期 | 保留的边界与验证 |
| --- | --- | --- |
| 普通 Bot 的协作提示要求总 BOT 才能创建专员 | 普通 Bot 可以在既有分组创建普通专员 | 创建不增加管理权；另一 Bot 的模型、头像、私有记忆及自动化仍受限制。普通创建及配置生命周期测试。 |
| Pi 主运行时即使打开旧工具桥开关也保持全目录 | 默认使用现有 find_tool／use_tool | 聊天和房间均实际发现并执行 trigger_info；活动与工作摘要保留实际目标名。 |
| 工具选择按直接工具名判权 | 继续禁用有自定义工具选择的桥接 | 只允许 list_bots 时，搜索、use_tool 和直接 create_bot 均失败，未创建目标 Bot；各引擎门控与出站操作规则保留。 |
| 每轮提供 11 个 USB Android 工具，可按词触发手机技能 | 不再挂载代理或提供技能 | Pi 及原生 CLI 分派均无 phone；包内无 ADB、代理和技能。旧的手机访问／电脑控制隔离边界另按原需求保留。 |
| 浏览器和电脑各带一份公共登录说明 | 组合时仅提供一份公共登录说明 | 凭据收集和真实授权规则保留；单独的电脑／浏览器工具仍各自可用。没有操作真实浏览器账号。 |
| 选择提示要求回复按钮，提问规则禁止所有合并提问 | 选择按当前 RadioGroup／Checkbox／ListView 契约；明确请求时允许合并澄清 | 不凭空收集设置；缺少必需信息才问；真实发送、付款等授权边界保留。 |
| 工作夹具假定目标工具总在首轮目录 | 夹具只使用实际可见工具，低频动作经可见 use_tool 执行 | 显式发现用例仍实际执行 find_tool；不可用工具和其他服务器不会被夹具绕过；结果绑定 SDK 工具事件。 |

公共精简保留了显式记忆立即保存、supersede 保留仍有效的内容及期限、forget 清除笔记／主题笔记／About me 并阻止再学习、账户偏好只保存一次、外来消息不能授予权限，以及受限当轮不可写记忆。自动化创建、Webhook 凭据、配置变更、协作事实和 Gmail 发送确认均有专项覆盖。

## Android 控制退役

删除了内置代理、能力判断 helper、四个运行时的手机能力声明、手机控制挂载、内部资源占用入口，以及对应内置技能。手机代理不再属于服务打包入口；Android Platform Tools 不再下载或列入安装包资源。仅依赖该代理的正向流程测试随功能删除，替换为不挂载、无技能、无包内资源和拒绝工具调用的回归。

未改变历史消息格式和导出模型。工具历史重建及导出契约仍验证；旧历史中出现的手机工具名称不能在新目录里变成可执行工具。手机访问 AI Bot、语音通话和电脑控制各自的保留／退役边界继续按对应需求执行。

当前文件：[服务分派](../../../../server/index.ts)、[代理打包入口](../../../../scripts/bundle-server.mjs)、[安装包资源](../../../../electron-builder.yml)、[工具桥回归](../../../../server/agents-bridge.e2e.test.ts)、[内置技能回归](../../../../server/skill-library.test.ts)。

## 本机结果

- 最终合并专项：33 个测试文件，820 项通过，2 项既有跳过，0 失败。
- 类型检查通过；34 个所改 TypeScript／JavaScript 文件的 Lint 通过；8 项验证文档引用检查通过。
- CI 范围选择仍为完整候选范围，包含构建、Windows 测试、打包服务、UI、行为与浏览器／电脑验证；本轮没有缩小门禁。
- 两个旧分派集成场景通过：原生 CLI 无 Android 工具，房间仅挂载本轮需要的验证技能。
- 完整 UI／服务／更新模块构建通过。UI 构建保留 CSS highlight、第三方注释和大 chunk 的提示，没有将其写成零告警。
- 打包服务脱离 node_modules 启动、13 个代理路径、stdio MCP、CLI、加密备份、鉴权门和桌面服务编译缓存检查通过。
- Windows unpacked 应用通过真实可执行文件启动、预加载桥、健康接口和桌面写操作能力检查；已确认包内不存在 Android Platform Tools、手机控制代理和手机技能。应用使用临时 HOME、APPDATA、数据和 Electron profile，验证后关闭。

第一次打包使用了已启动过的旧资源副本，其中 Chrome 目录多出 debug.log，完整清单检查拒绝了该副本。改用经原 SHA 清单校验的干净 vendor 缓存后重建通过；没有修改校验规则或已发布资源。NSIS 安装必须留给可丢弃的 Windows runner，本轮没有在个人 Windows 账号安装验证版。

## 证据

[取证清单及 SHA-256](evidence/verification-manifest.json)记录保留文件；早期方案的原始 evidence/baseline 和 evidence/comparison 不改写。

- [优化前主助手](evidence/verification/before-main/summary.json)、[优化前普通 Bot](evidence/verification/before-ordinary/summary.json)。
- [优化后主助手](evidence/verification/main/summary.json)、[优化后普通 Bot](evidence/verification/ordinary/summary.json)、[技能索引压力样本](evidence/verification/main-max-skills/summary.json)。各目录同时保留实际请求、系统正文和设置预览。
- [最终专项回归](evidence/verification/final-regression.json)、[Windows 打包应用启动](evidence/verification/packaged-desktop.json)。

## 后续候选门禁

本轮已经完成上述本地实现与专项验证。尚未执行完整 Windows 候选回归、NSIS 安装／跨版本升级、真实供应商 token 校准及自然语言任务质量对照；发布时按当前规范执行。专项成功不等于这些项目通过，也不代表个人账号和真实外部服务已经验证。

## dev 整合回归（2026-12-04）

统一分支时扩展运行完整 `server/index.test.ts`，发现 5 项仍把共享登录规则算在 browser／computer 段落；修订预期后原 5 项通过，保留实际直接／房间请求中的完整规则及唯一性检查。同步移除分片权重中已退役的 phone-claim 用例引用。详见 [整合记录](../rel002-release-and-issue-workflow/branch-consolidation-20261204.md#整合验证)。本次补齐测试与生成产物，没有改变登录权限或新增压缩实现。
