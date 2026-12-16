# 高保真原型核对

范围：[表格独立卡片与复制格式](README.md)。本结果只证明设计原型，未接入生产聊天。

final result: passed

## 参考与取舍

对照用户的[默认截图](reference-grok-default.png)和[菜单截图](reference-grok-copy-menu.png)，按用户确认的两种复制方式更新[默认原型](../../evidence/markdown-table-card-design-20261216/copy-format-confirmed/desktop-default.png)与[菜单原型](../../evidence/markdown-table-card-design-20261216/copy-format-confirmed/desktop-copy-menu.png)。这是采用 AI Bot 现有主题和字号的设计适配，不是截图逐像素复制，也不推断 GrokBot 的内部库或剪贴板协议。

| 视觉点 | 结论 |
| --- | --- |
| 正文气泡与独立表格卡片有明确间隔，左右对齐，按原文顺序出现 | 通过 |
| 白色卡片、浅边框、圆角、白底加粗表头与细横线 | 通过 |
| 数字右对齐、15px 阅读字号，宽度适应聊天列 | 通过 |
| 分体复制入口位于预留区域，不遮住表头 | 通过 |
| 复制菜单具有清晰的格式和操作分隔 | 通过；复制方式仅有表格富文本与 Markdown，无 HTML 源码复制 |
| 390px 菜单保持在视口内，宽表仅内部滚动 | 通过 |

示例采用四列展示业务阅读密度，菜单保留 AI Bot 已有 CSV 与展开入口；采用现有头像与主题。原型使用固定示例表头，不替代正式 RichTable 的内联排序、流式更新或单元格富文本验收。

## 实际检查

[当前回执](../../evidence/markdown-table-card-design-20261216/copy-format-confirmed/verification.json)记录以下七项原型检查；[首版核对原文](../../evidence/markdown-table-card-design-20261216/copy-format-confirmed/initial-design-qa.md.txt)与[首版回执](../../evidence/markdown-table-card-design-20261216/verification.json)保留原范围，不作为当前菜单内容：

1. 菜单方向键和 Escape 后焦点返回。
2. 主复制向替身剪贴板提交 HTML 与制表符文本。
3. Markdown 导出含表头、对齐分隔符与三行数据。
4. 菜单仅有两种复制方式，并保留 CSV 与展开。
5. CSV 实际下载内容。
6. 现有固定表格弹窗、搜索和 Escape 关闭。
7. 窄窗内部滚动及菜单边界。

环境：独立无登录资料 Chrome，1440×960 与 390×844 视口。展开弹窗实测 1100×720px；窄窗 document.scrollWidth 为 390px，表格容器 338px、内容 480px。页面错误 0，业务／外部请求 0；自动检查未写入系统剪贴板。

新增 preview.tsx 与 serve.mjs 使用项目实际配置的 `pnpm exec oxlint --deny-warnings` 检查，退出码 0。没有运行产品全量回归，也不将原型结果当成发行门禁。

## 未覆盖项

Windows Excel／Word 实际粘贴、Electron 多 MIME 后备、复杂 Markdown 单元格、多表格、流式更新及消息级引用／反应需要在正式实现后单独验证。日间主题为本轮高保真状态；深色主题未作验收结论。当前无原型范围内的 P0／P1／P2 遗留。
