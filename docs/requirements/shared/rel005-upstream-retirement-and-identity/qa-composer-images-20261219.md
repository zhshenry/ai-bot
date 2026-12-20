# 待发送图片内嵌输入框 · 2026-12-19

使用独立数据目录的 ChatView 和模拟图片验证[本次布局](proposal.md#待发送图片内嵌输入框)。未读取真实聊天或发送消息，未进行安装和发版。

- 820 px 宽浅色桌面下，[单图](evidence/composer-images-20261219/desktop-single.png)和[六图](evidence/composer-images-20261219/desktop-hover.png)输入框均高 136 px。悬浮第二张只有当前图片显示叉号，[移入按钮](evidence/composer-images-20261219/desktop-remove.png)后背景加深。移除第二张后第三张顺移，点击第一张可放大，Esc 可关闭。
- 620 px 宽[深色](evidence/composer-images-20261219/dark-hover.png)与 390 px 宽[英文窄窗](evidence/composer-images-20261219/phone-hover.png)从一张增加到六张和十张，外框高度均保持 144 px。操作区和正文不重叠。三种宽度下移除最后一张后都保留已有文字，[桌面恢复单行](evidence/composer-images-20261219/desktop-restored.png)。见[尺寸与悬浮检查](evidence/composer-images-20261219/result.json)。
- Composer.simple.test.ts 验证删除单张后仅剩余图片进入发送请求，移除最后一张保留草稿和普通文件。模型支持检查及上传路径保持原样。
