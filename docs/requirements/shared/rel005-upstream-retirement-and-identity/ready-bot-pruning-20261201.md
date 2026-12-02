# 内置 Bot 模板精简 · 2026-12-01

[REL005 需求正文](proposal.md#内置-bot-模板精简) · [任务清单](tasks.md#内置-bot-模板精简)

原 13 项通用模板当前名单：无。用户逐项复核后确认将最后的 Sigma、Lens 一起移除，详见文末续验。随后按用户资料单独新增的 dr eggbot 见 [REL011](../rel011-dr-eggbot-template/proposal.md)，不恢复本批已退役角色。

## 首轮：13 项精简至 6 项

用户首轮逐项确认后的范围：

- Assistant、Sage、Inbox、Watch、Ops 直接移除，不合并其角色规则或记忆种子。
- Echo 的自然化改写规则与 `memory/voice.md`、Minutes 的纪要结构和不编造内容的规则整合进 Quill，二者独立模板移除。
- 最终保留 Scout、Dev、Quill、Vera、Sigma、Lens。其他五个保留角色的配置不扩展，后续逐个评审。
- 同步模板库、默认值中的角色选择器、分类、搜索及中英文说明；清理空的「个人」分类。
- 已创建的 Bot、默认主 Bot、历史对话、实际记忆与定时任务不迁移；无真实数据清理或模型调用。

本地实现、定向回归与隔离桌面验收已完成；未提交、推送或发布。

## 实现

模板数据源及默认值角色选择器统一使用六个保留项，空的个人分类和七项退役模板的中英文文案同步移除。没有建立旧模板别名或跳转，不将 Assistant、Sage、Inbox、Watch、Ops 的说明转移到其他角色。

Quill 保留原写作定位，新增自然化改写、逐项解释改动原因、按样稿记录语气及会议纪要结构；编辑与总结只保留来源支持的事实，不编造引语、负责人或日期。语气记忆使用 Echo 原来的 `memory/voice.md` 种子，和原有默认记忆合并时保留用户内容。其余五个保留模板与改动前逐字核对一致。

没有迁移或删除已创建 Bot，也没有修改默认主 Bot、真实连接、模型选择、权限或既有任务。六个模板只影响之后的新建。

## 验证

| 检查 | 结果 |
| --- | --- |
| 改动前定向基线 | 4 文件、47 项通过 |
| 最终相关回归 | 7 文件、72 项通过，包含模板数据、角色选择、模板库、只读预览、创建草稿及创建流程 |
| TypeScript | 前端 `tsc -b` 通过 |
| Lint、语言与差异检查 | 相关改动文件通过；中文文案完整，Quill 新描述已同步翻译及来源指纹 |
| 前端正式构建 | 通过，保留既有大于 500 kB 的分块提示 |
| 模板内容对比 | 删除七项，保留六项；五个非 Quill 角色逐字不变，语气记忆种子完整保留 |
| 隔离桌面验收 | 5 组检查通过，renderer 页面异常为 0 |

桌面验收使用临时 HOME、profile 和数据目录，通过 `launchVerificationServer` 启动独立服务，并加载本次独立前端构建。Browser 插件不可用，使用本地已有 Playwright 连接本次 Electron CDP。Windows 沙盒无法创建启动租约所需硬链接，因此使用已批准的执行权限，仍限定为临时工作区与自有测试进程。

实测包括：

1. 中文桌面只有六张卡片，移除空的个人分类；七个旧名称都搜不到模板，「会议」「改写」均找到 Quill，工作与写作筛选正确。
2. 键盘 Enter 打开 Quill 只读预览，核对改写、事实约束、纪要结构和语气记忆；返回不创建 Bot。
3. 英文深色 430×840 窄窗的模板库及 Quill 记忆页可用，没有页面横向溢出。
4. 通过实际创建按钮保存一个 Quill；创建完成后重新读取服务端，角色设定与预览一致，语气记忆落盘，没有退役模板的预设定时任务。
5. 在临时工作区预先创建的 Echo、Sage，以及原有 Bot 的资料、角色设定、默认标记及实际记忆保持原样。

验证数据都是本次合成数据，不是用户已有 Bot。没有连接真实账号或调用付费模型；本次核验配置和创建链路，没有宣称实测真实模型的写作质量。最终构建及测试证据如下。

## 证据

- [最终 72 项回归](evidence/ready-bot-pruning-20261201/tests.json)
- [桌面与实际创建结果](evidence/ready-bot-pruning-20261201/desktop-results.json)
- [删除与保留角色对比](evidence/ready-bot-pruning-20261201/catalog-diff.json)
- [中文六项模板库](evidence/ready-bot-pruning-20261201/gallery-zh.png)
- [Quill 语气记忆](evidence/ready-bot-pruning-20261201/quill-memory-zh.png)
- [英文深色窄窗](evidence/ready-bot-pruning-20261201/gallery-en-dark-narrow.png)、[Quill 窄窗预览](evidence/ready-bot-pruning-20261201/quill-en-dark-narrow.png)

原始日志、改动前快照和验证脚本位于 `.aibot-scratch/verify-evidence/ready-bots-pruning-20261201/` 与 `.aibot-scratch/verify-tools/ready-bots-pruning-20261201/`。未运行约四万项全量测试；没有外部部署或安装包发布。

## Scout 研究员移除

2026-12-01，用户查看 Scout 的简介与角色规则后确认去掉。移除模板、角色选择入口、中英文说明与空的日常分类；不合并到其他角色。剩余五个模板保持原有配置，已有 Scout Bot 与历史数据不迁移。

当前：本地清理、72 项相关回归和 4 组隔离桌面验收完成；未提交、推送或发布。

- 移除 Scout 的模板、角色选择入口、三项中英文模板说明及空的日常分类；没有别名或职责合并。
- 与改动前逐字核对，Dev、Quill、Vera、Sigma、Lens 五项配置均未改变。
- 7 文件、72 项相关测试通过；前端 TypeScript、相关 Lint、语言校验、差异检查与正式前端构建通过。构建保留既有大分块提示。
- 独立临时工作区的中文模板库只显示五项；Scout、研究员、research 都搜不到模板；Dev 可通过键盘打开预览并返回。
- 英文深色 430×840 窄窗只显示五项，无空的日常分类及页面横向溢出。
- 预先在隔离数据中创建的 Scout，其资料、角色设定和研究记忆保持原样；未新增 Bot，renderer 页面异常为 0。没有接触用户数据或调用付费模型。
- Browser 插件不可用，使用已有 Playwright 连接本次临时 Electron CDP；独立启动采用上文相同的租约与执行权限边界，结束后关闭自有测试进程。

证据：[72 项回归](evidence/scout-template-removal-20261201/tests.json)、[隔离桌面](evidence/scout-template-removal-20261201/desktop-results.json)、[其余五项不变](evidence/scout-template-removal-20261201/catalog-diff.json)、[中文五项模板](evidence/scout-template-removal-20261201/gallery-five-zh.png)、[英文深色窄窗](evidence/scout-template-removal-20261201/gallery-five-en-dark-narrow.png)。

## Dev 编程搭档移除

2026-12-01，用户查看 Dev 的描述与角色规则后确认清理。移除模板、角色选择入口及中英文模板文案，不合并到其他角色。剩余 Quill、Vera、Sigma、Lens 四项保持原有配置；已有 Dev Bot、项目文件、历史对话、模型与 CLI 接入不迁移。

当前：本地清理、72 项相关回归及 4 组隔离桌面验收完成；未提交、推送或发布。

- 模板与默认角色选择统一剩下 Quill、Vera、Sigma、Lens；Dev 的三个中英文模板文案键同步移除，没有职责合并或旧别名。
- 与此前保留配置逐字核对，剩余四项没有改写。GitHub、本机 CLI、终端和项目文件能力不随模板移除而下线。
- 7 文件、72 项相关测试通过；前端 TypeScript、相关 Lint、语言校验、差异检查及正式前端构建通过，保留既有大分块提示。
- 中文桌面模板库为四项，Dev、编程搭档、Coding partner 搜索无结果；Quill 预览通过键盘打开并可返回。
- 英文深色 430×840 窄窗模板库为四项，无空分类或页面横向溢出。
- 合成的已有 Dev Bot 及其项目记忆保持原样；未新增 Bot，renderer 页面异常为 0。沿用前述临时服务、profile、HOME 与本地 Playwright/CDP 边界，结束后关闭自有测试进程；未触碰用户数据或调用付费模型。

证据：[72 项回归](evidence/dev-template-removal-20261201/tests.json)、[隔离桌面](evidence/dev-template-removal-20261201/desktop-results.json)、[其余四项不变](evidence/dev-template-removal-20261201/catalog-diff.json)、[中文四项模板](evidence/dev-template-removal-20261201/gallery-four-zh.png)、[英文深色窄窗](evidence/dev-template-removal-20261201/gallery-four-en-dark-narrow.png)。

## Quill 写作者移除

2026-12-01，用户查看合并后的 Quill 内容后确认删除。移除模板、角色选择入口、中英文模板文案，以及模板内的改写、纪要规则和语气记忆种子；不合并到其他角色。剩余 Vera、Sigma、Lens 三项不改写。已有 Quill、Echo、Minutes Bot 及其实际语气记忆、历史对话和任务不迁移。

当前：本地清理、72 项相关回归及 4 组隔离桌面验收完成；未提交、推送或发布。

- 模板与默认角色选择统一剩下 Vera、Sigma、Lens。Quill 的三项中英文说明、角色规则与预置 `memory/voice.md` 种子一起移除，不建立旧别名，不转移到其他角色。
- 与移除前逐字核对，剩余三项配置没有改写。通用记忆、写作工具、已有语气文件及用户配置的默认值不受模板清理影响。
- 7 文件、72 项相关测试通过；前端 TypeScript、相关 Lint、语言校验、差异检查及正式前端构建通过，保留既有大分块提示。
- 中文桌面模板库显示三项，Quill、写作者、Writer 搜索无结果；Sigma 预览可通过键盘打开并返回。
- 英文深色 430×840 窄窗显示三项，无空分类或页面横向溢出。
- 合成的已有 Quill Bot 及其 `memory/voice.md` 原文保持不变，Bot 数量未增加，renderer 页面异常为 0；没有接触用户实际数据或调用付费模型。隔离服务、HOME、profile、Playwright/CDP 与结束清理沿用前述边界。

证据：[72 项回归](evidence/quill-template-removal-20261201/tests.json)、[隔离桌面](evidence/quill-template-removal-20261201/desktop-results.json)、[其余三项不变](evidence/quill-template-removal-20261201/catalog-diff.json)、[中文三项模板](evidence/quill-template-removal-20261201/gallery-three-zh.png)、[英文深色窄窗](evidence/quill-template-removal-20261201/gallery-three-en-dark-narrow.png)。

## Vera 检查员移除

2026-12-01，用户查看 Vera 的定位后确认清理。移除模板、角色入口、中英文模板说明、专用跨 AI 默认模型选择及提示；不合并职责。Vera 是写作分类的最后一项，空分类同步移除。剩余 Sigma、Lens 配置逐字不变，通用的完成前检查功能和已有 Bot 配置保留。

当前：本地清理、69 项相关回归及 4 组隔离桌面验收完成；未提交、推送或发布。

- 模板与默认角色选择统一只剩 Sigma、Lens；中英文各六个专用语言键及来源指纹移除，无旧别名。工作、设计分类均有模板。
- 删除两项 Vera 角色／专用模型辅助测试和一项专用模型提示测试；保留模板默认模型用例及其余创建、预览、权限、记忆和任务覆盖。7 文件、69 项测试通过。
- TypeScript、相关 Lint、语言校验、差异检查与正式前端构建通过；保留既有构建大分块提示。
- 中文桌面显示两项，Vera、检查员、Checker 搜索无结果；Sigma 只读预览可通过键盘打开并返回，默认值请求使用标准 `/api/bot-defaults`，没有模板专用检查模型提示。
- 英文深色 430×840 窄窗显示两项，没有空的写作分类或页面横向溢出；两张留存截图已目视核对。
- 隔离服务中预建的 Vera 角色、`memory/review.md` 及另一 Bot 的检查员引用均保持不变，Bot 数量未增加，renderer 页面异常为 0。不触发模型回合、不宣称实际检查质量；未访问用户实际数据。临时 HOME、数据、profile 及服务清理沿用前述边界。

证据：[69 项回归](evidence/vera-template-removal-20261201/tests.json)、[隔离桌面](evidence/vera-template-removal-20261201/desktop-results.json)、[其余两项不变](evidence/vera-template-removal-20261201/catalog-diff.json)、[中文两项模板](evidence/vera-template-removal-20261201/gallery-two-zh.png)、[英文深色窄窗](evidence/vera-template-removal-20261201/gallery-two-en-dark-narrow.png)。

## Sigma Lens 及内置模板入口退役

2026-12-01，用户确认最后的 Sigma 数据分析师与 Lens 设计评审一并移除。13 项内置模板全部退役，内置模板数为 0，不再合并职责。已有同名 Bot、历史对话、实际记忆及用户配置继续保留。

当前：本地实现、70 项定向回归及 4 组隔离桌面验收完成；未提交、推送或发布。

- 删除内置模板定义、派生角色列表、专用卡片、分类、搜索、只读预览及四个专用测试文件。新建编辑器移除内置角色和预览分支，没有保存预设时隐藏空的选择器；用户保存预设与默认配置的通用逻辑保留。
- 中英文各移除 32 个相关键并新增“暂无模板”空状态。工作期间发现其他界面文案并行更新，差异报告仅核对本轮模板键，保留范围外改动。
- 移除旧 Ops 模板创建重试的 UI 流程，保留普通创建、MCP 权限与失败回滚的现有覆盖。8 个文件、70 项回归通过，涵盖新建编辑器、草稿、配置落盘、普通新建、导入预设、组织包及 store 读取门禁；没有执行约四万项全量测试。
- TypeScript、相关 Lint、语言校验与正式前端构建通过，构建保留既有大分块提示；本轮文件差异检查通过。
- 中文桌面模板页显示“暂无模板”，没有内置卡片、分类或专用搜索；Tab 留在弹窗，Escape 可关闭，打开与关闭不产生 Bot。英文深色 430×840 窄窗无横向溢出，两张空状态截图已目视核对。
- 隔离桌面 Ctrl+N 创建普通 Bot，默认角色说明和 `MEMORY.md` 均保留，Bot 默认与规则设置仍可打开；设置截图已目视核对。
- 隔离数据中预建 Sigma、Lens 的身份、角色说明与 `memory/user.md` 均未改变。导入的自定义预设仍能列出并通过真实接口创建 Bot，预设列表与默认配置保持不变。
- 组织共享模板展示使用明确的受控 `/api/org-library` 响应验证；不代表真实组织服务、安装或更新完成。全程使用临时 HOME、profile、数据目录及独立端口，无真实账号或付费模型回合，renderer 异常为 0；结束后清理本次拥有的桌面与服务进程。

证据：[70 项回归](evidence/builtin-bot-template-retirement-20261201/tests.json)、[隔离桌面](evidence/builtin-bot-template-retirement-20261201/desktop-results.json)、[清理范围](evidence/builtin-bot-template-retirement-20261201/cleanup-diff.json)、[中文空状态](evidence/builtin-bot-template-retirement-20261201/empty-gallery-zh.png)、[英文深色窄窗](evidence/builtin-bot-template-retirement-20261201/empty-gallery-en-dark-narrow.png)、[默认与规则设置](evidence/builtin-bot-template-retirement-20261201/bot-defaults-zh.png)。
