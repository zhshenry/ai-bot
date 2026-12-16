# Markdown 表格独立卡片与复制格式

归属 [REL005](../../proposal.md)。2026-12-16。正式组件已接入，详见[实现和验证记录](../../evidence/markdown-table-card-implementation-20261216/README.md)。下文保留设计阶段的范围。

原型阶段交付渲染分析、推荐方案、可点击高保真和原型检查。

## GrokBot 参考分析

用户提供两张截图：[默认状态](reference-grok-default.png)、[复制菜单](reference-grok-copy-menu.png)。截图中的内容只是演示数据。

| 可以观察到的行为 | 对应的渲染设计 |
| --- | --- |
| 正文和公式在灰色气泡内，表格在独立白色区域，之后继续出现正文／图示 | 按内容块分别选择容器，保留原文顺序 |
| 表头白底加粗、数值靠右，只有很浅的横向分隔线 | 语义化表格配合专属表面、对齐和留白 |
| 表格右上方有复制和下拉按钮 | 表格拥有自己的操作入口 |
| 菜单提供 HTML 和 Markdown | 同一份数据可序列化成不同输出格式 |

截图不能证明采用 React、某个 Markdown 库或某套组件，也不能证明这些内容在存储中是一条还是多条消息。用户补充：选择 GrokBot 的“复制为 HTML”后，粘贴到聊天中得到包含“项目／数值、示例甲／10、示例乙／20”的 Markdown 表格。聊天输入可能把 HTML 富文本自动转换为 Markdown，因此不能仅凭该结果确定原始剪贴板 MIME。

用户已确认按使用目的命名：只提供“复制为表格”和“复制为 Markdown”两种复制方式，去掉首版方案中的“复制 HTML 源码”；CSV 下载和展开继续保留。“复制为表格”负责适合粘贴的 HTML 富文本，同时提供制表符纯文本；“复制为 Markdown”输出可直接复用的 Markdown 表格语法。

可采用的实现方式是：Markdown 解析为内容块，正文由富文本渲染器绘制，表格节点交给表格组件；格式菜单读取同一份表头和行数据。无需要求模型额外输出 HTML 或组件代码。

## AI Bot 当前可复用部分

- [splitReplyBlocks](../../../../../../src/lib/formatted-reply.ts) 已区分正文与顶层表格，保留顺序，并避开代码围栏。
- [ReplyBlocks](../../../../../../src/components/ReplyBlocks.tsx) 当前把所有块放入同一个灰色回复气泡，这是与参考图最明显的布局差别。
- [ChatMarkdown / MarkdownTable](../../../../../../src/components/MarkdownTable.tsx) 将已处理的 Markdown 单元格转换为表头和行，再交给 RichTable；保留现有净化边界。
- [RichTable](../../../../../../src/components/RichTable.tsx) 已有排序、搜索、复制、CSV 下载、缩放、换行与展开弹窗。当前复制调用 `copyText(csv())`，写入的是 CSV 文本。
- [copyText](../../../../../../src/lib/copy-text.ts) 和桌面 `clipboard:write-text` 目前负责纯文本。真正的多 MIME 表格复制需要共享入口与桌面后备验证，不能仅增加菜单文案。

## 推荐方案

同一条回复以“正文气泡 → 独立表格卡片 → 后续正文气泡”的顺序呈现。消息 ID、引用、复制整条回复、重试、反应、朗读及历史记录仍属于原消息，不人为拆成多条聊天。

| 部分 | 设计 |
| --- | --- |
| 正文 | 保留当前灰色气泡、15px／22px 阅读字号及内容宽度 |
| 表格 | 主题对应的白色／深色表面，24px 圆角、细边框、极轻阴影；跟随聊天列可用宽度，保持与正文左侧对齐 |
| 表头和行 | 白底表头，600 字重；取消内嵌的灰色表头，使用细横线，数值右对齐；示例行高 54px，左右内边距 22px |
| 操作区域 | 右上角分体复制按钮；桌面悬停及键盘聚焦显示，触屏常显；预留约 35px 区域，避免遮住表头和排序入口 |
| 主复制 | 优先同时写入 `text/html` 表格与 `text/plain` 制表符文本，便于目标应用选择可接收格式 |
| 格式菜单 | 仅两种复制方式：复制为表格、复制为 Markdown；分隔后为下载 CSV、展开表格 |
| 展开 | 复用已确认的固定弹窗：最大 1100×720px，小窗自适应；沿用搜索、排序、缩放和换行，不默认打开右侧面板 |
| 宽表 | 表格内部横向滚动，不撑宽聊天列或整个窗口 |
| 长表 | 沿用 RichTable 的数据处理与虚拟列表，不另建表格引擎 |

复制成功只在预留操作区短暂反馈，不改变卡片尺寸。富文本写入不可用时退回制表符文本，并明确显示实际复制的格式；失败显示失败。菜单的 Escape 返回触发按钮；展开弹窗关闭后也返回原入口。

不增加 HTML 源码复制入口。表格导出使用真实结构及当前可见行顺序，保留管道、换行、链接和对齐等必要转义；继续沿用 CSV 的公式保护。不得将模型给出的任意 HTML 直接写入页面。

## 实施顺序与验收

1. 先改 ReplyBlocks 的表格容器和 RichTable 的聊天卡片表面，保留现有解析、语义和展开功能。验收：纯表格、前后有正文、多表格、代码围栏、长内容及窄窗。
2. 再增加表格导出与共享复制能力，接入分体按钮。验收：富文本／制表符、Markdown、CSV、复制失败与降级、菜单仅有两种复制方式、菜单键盘及焦点返回。
3. 最后检查流式稳定、消息级操作和 Electron 原生后备。验收：有效表头及分隔符形成后建立稳定表格块，后续行增长不反复重建前文；保留引用、历史和整条回复行为。

实际实施应优先复用现有模块，不更换 Markdown 解析器、不要求模型增加格式说明、不引入 HTML 执行能力。对现有分块规则发现的不一致，用真实 Markdown 场景校正；本原型不替代产品解析或流式测试。

## 本轮原型与边界

[启动说明](../../prototype/markdown-table-card-20261216/README.md) · [视觉与交互核对](design-qa.md)。原型复用现有头像、ChatMarkdown 和展开表格组件；独立卡片及多格式菜单为设计示范。所有内容为固定示例，业务 API 拦截，自动检查使用剪贴板替身。

浏览器原型通过不等于已验证 Windows Excel／Word、Electron 原生剪贴板、所有单元格富文本、Markdown 流式解析、引用或聊天存储。这些属于用户确认方案后的实现验收。

当前高保真：[默认状态](../../evidence/markdown-table-card-design-20261216/copy-format-confirmed/desktop-default.png)、[复制菜单](../../evidence/markdown-table-card-design-20261216/copy-format-confirmed/desktop-copy-menu.png)、[窄窗菜单](../../evidence/markdown-table-card-design-20261216/copy-format-confirmed/phone-copy-menu.png)、[展开弹窗](../../evidence/markdown-table-card-design-20261216/copy-format-confirmed/desktop-expanded.png)。检查记录见[当前原型回执](../../evidence/markdown-table-card-design-20261216/copy-format-confirmed/verification.json)。[首版原型回执](../../evidence/markdown-table-card-design-20261216/verification.json)及截图保留历史范围。
