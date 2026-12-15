# 资料库移除「主聊天」标签

用户确认当前每个 Bot 使用一条持续聊天。资料库中的「主聊天」为旧来源展示，本项直接移除该标签，不增加新的「默认对话」说明。文件集合、已有历史来源、消息上下文及下载／表格预览协议继续沿用原实现。

## 行为与范围

| 场景 | 原行为 | 本次预期 |
| --- | --- | --- |
| 持续聊天已有历史／后台记录 | 文件、页面及应用的来源显示「主聊天」 | 该来源为空，文件名自然使用原布局空间 |
| 历史记录 | 显示已保存的记录名称 | 保留 |
| 单一记录 | 不展示来源 | 保留 |
| 文件操作 | 原文件名下载及表格图标预览 | 保留准确线程、消息和路径请求 |

产品改动仅 `library-items.ts` 的来源返回值及失效说明注释；同步两份已有测试，不新增测试用例。未改文件组件、数据接口、权限、语言目录或打包配置。已有 CI 自动发现涉及的源码及修改用例，不新增依赖。

## 当前实测

修改现有预期后，原实现七项中五项通过、两项失败；修复后七项全部通过，原报告分别保留为 [before.json](evidence/library-main-label-20261215/before.json) 和 [after.json](evidence/library-main-label-20261215/after.json)。最初 pnpm 入口因执行环境不能联网获取自身版本而未启动测试；获得正常执行环境后，本机 pnpm 10.33.0 启动上述实际测试。该启动失败不计入测试结果。

隔离验证使用实际 `LibraryTab`、`AttachedFileChip`、`TableDialog` 及现有预览启动器，服务仅含临时数据和假模型。四份 CSV 来自合成持续聊天，另保留一条合成历史记录以复现原标签条件。使用方法见[可运行预览](prototype/library-main-label-20261215/README.md)。

Browser 插件在本会话未提供，沿用已获准的独立 Chrome、全新上下文和 Asia/Shanghai 时区。旧托管运行时模块路径已经失效，使用当前实际安装的 Playwright 模块后启动浏览器，未新增依赖。实际页面为 `http://127.0.0.1:5173/__library-main-label.html`，标题为「资料库标签隔离验证」。[原始浏览器结果](evidence/library-main-label-20261215/first-ui.json)记录实际 Chrome 版本。

| 语言与主题 | 视口 | 结果 |
| --- | --- | --- |
| 中文 Daylight | 1440×900 | 通过 |
| 英文 Midnight | 1440×900 | 通过 |
| 中文 Daylight | 390×844 | 通过 |
| 英文 Midnight | 390×844 | 通过 |

四组均核对：页面身份和实际内容、四份文件及四个表格入口、默认来源标签消失、无横向溢出、无框架错误覆盖；点击第一份文件名，真实下载同名 CSV 并逐字节比对内容；点击原表格图标，实际显示 claimed 与 unverified 两行；Escape 关闭原弹窗并将焦点还给表格入口。八次文件 POST 请求均为原消息文件读取，线程、消息和路径准确；无其他 API 写操作。未解释 console 警告／错误和 pageerror 均为零。

已查看[中文窄窗文件列表](evidence/library-main-label-20261215/first-zh-daylight-390-files.png)和[英文深色窄窗表格](evidence/library-main-label-20261215/first-en-midnight-390-table.png)：文件名获得原标签空间，下载及表格按钮对齐，没有遮挡或新留白。其余六张截图一并保留。未改变周边页面、字号、卡片尺寸或主题。

标准开发交接分别记录[三份源码／测试](evidence/library-main-label-20261215/handoff-source-v2/receipt.json)与[当前文档、原型及证据](evidence/library-main-label-20261215/handoff-docs-v3/receipt.json)，自动发现及必需检查沿用默认 schema 2。源码回执自动发现 183 个消费者，完整类型、范围 Lint、CI 契约、源码守卫及文件准备均由实际回执记录；运行中的关联回归不计作通过。最终回执、原始日志及当前文件指纹以[最终状态](evidence/library-main-label-20261215/final-status.json)为准；只有 ready 为 true 才表示本地开发交接就绪。

当前源码回执九项全部通过，包含所有 183 个自动发现消费者与关键契约。合并关联批次实际为 208 文件／2,756 项全部通过，未将七项定向或两项故障复验叠加计数。其原始命令、Node／架构／worker 配置、文件和日志摘要均由真实标准回执保留。当前文档另行核对，不用此前已过期的文档摘要代替。

首轮[文档回执](evidence/library-main-label-20261215/handoff-docs/receipt.json)四项检查通过，但仅共享需求总表在检查期间保存了新内容，最终指纹核对失败。原报告和日志未修改；[逐项漂移记录](evidence/library-main-label-20261215/doc-drift.json)保留原摘要及当前摘要。[第二份文档回执](evidence/library-main-label-20261215/handoff-docs-v2/receipt.json)四项全部通过，补充下述实际故障记录后使用新目录重验当前文档，不覆盖原件。

首轮[源码回执](evidence/library-main-label-20261215/handoff-source/receipt.json)前五项通过，关联批次实际为 206 文件／2,754 项通过、两文件各一项失败，整轮回执失败。两项是 `data-discovery.e2e` 的完整 Data 工作流及 `room-roots.e2e` 的 R6 已推送后恢复；[最小原状复验](evidence/library-main-label-20261215/background-failures-targeted.json)仍失败。核对到并行审批变更在 10:42 保存：新 Bot 显式采用 ask，而两条旧夹具继承默认权限，工具执行因此等待批准。这与本项界面标签无关，本项三份源码摘要始终未变。

共享工作区的两条既有服务端夹具于 11:02 维护为显式 full 权限后，[两项最小复验](evidence/library-main-label-20261215/background-fixed.json)通过。原工具执行、推送完成及恢复断言均保留；本聊天没有修改服务端源码或这两份夹具。源码及依赖摘要、保存时间和原回执绑定见[故障依据](evidence/library-main-label-20261215/background-failure-cause.json)。使用新目录重新执行全部默认必测及 183 个自动发现消费者，不缩减集合、不放宽断言、不以两项复验替代完整交接；初次失败不计作通过。

完整候选 Windows、真实安装、个人账号和发行未执行，本项未发布。
