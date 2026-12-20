# 聊天表格附件默认预览 · 2026-12-19

按[卡片主操作约定](proposal.md#聊天表格附件默认预览)，用隔离 ChatView 和模拟文件响应核对鼠标、键盘及下载事件。未访问用户文件，未安装或发布。

- 1400 × 900 浅色窗口点击[文件名](evidence/table-file-click-20261219/csv-card.png)，弹出 [1100 × 720 的 CSV 表格](evidence/table-file-click-20261219/csv-dialog.png)。480 × 690 深色窗口按 Enter 打开 [TSV 表格](evidence/table-file-click-20261219/tsv-dialog.png)。
- 两次均读取到表格单元格，预览下载次数为零。Esc 返回卡片，草稿仍在。分别点击右侧下载按钮，浏览器才收到对应原文件名的下载事件。见[检查数据](evidence/table-file-click-20261219/result.json)。
- FilePreviewPanel.dom.test.ts 在改动前复现 CSV 和 TSV 主操作触发保存。改动后八个测试文件共 128 项通过，覆盖预览、保存、焦点、权限失败和格式判断。XLS、XLSX、PDF 保持原保存操作。
