# REL003 · 问题反馈弹窗实施与隔离验证

2026-12-20 · [需求](proposal.md) · [任务](tasks.md) · [确认的设计](design/feedback-20261220.md) · [界面检查数据](evidence/feedback-product-20261220/checks.json)

正式 FeedbackDialog 已接入，使用应用主题和设置弹窗。标题栏增加可选操作位，其他弹窗继续使用原有标题。未变更网络探测、投递优先级、接收服务、CLI 扫描或登录协议。

## 交互

- [空白窗口](evidence/feedback-product-20261220/01-empty.png) 544 × 340，[两张图片](evidence/feedback-product-20261220/02-write.png) 544 × 362。编辑框支持选图、粘贴、拖入、预览和删除。字数上限 4000，图片最多 5 张，单张 5 MB。点击隐私说明查看自动诊断范围。
- [确认反馈](evidence/feedback-product-20261220/03-confirm.png)展示保存后的描述和图片。发送方式在此切换，检测中隐藏旧结论并禁用发送，重检失败或所选在线服务[不可用](evidence/feedback-product-20261220/05-offline.png)时可保留本机草稿。发送前再次核对，去向变化须重新确认。
- [转交维护人](evidence/feedback-product-20261220/04-transfer.png)仅发送 WeLink 摘要，完整诊断 JSON 或含图 ZIP 需另行交付。[需要登录](evidence/feedback-product-20261220/08-login.png)时主操作变为扫码，登录成功后单独确认。保留手动转交，即使没有检测到可用连接也能手选、复制与导出。工具异常展开修复入口，其余低频操作收在反馈详情中。
- [反馈记录](evidence/feedback-product-20261220/06-history.png)由标题栏进入，显示摘要、状态、时间和图片数。切换到历史草稿前提醒保存未完成内容。回执、图片补传和导出沿用原逻辑。

## 界面验证

隔离 Vite 构建加载正式组件、应用样式和语言资源。Chrome 使用本地图片、内存记录和模拟桌面接口。首轮验证页缺少 Tailwind 公共布局样式，补齐构建的应用源码扫描后复测。13 个画面未发现横向溢出、底部主按钮越界或网络分类文案。已核对大图按 Esc 后焦点回到缩略图。

[深色](evidence/feedback-product-20261220/07-dark.png) · [窄窗填写](evidence/feedback-product-20261220/09-narrow.png) · [窄窗确认](evidence/feedback-product-20261220/10-narrow-review.png) · [矮窗滚动](evidence/feedback-product-20261220/11-short.png) · [英文填写](evidence/feedback-product-20261220/12-en.png) · [英文转交](evidence/feedback-product-20261220/13-en-review.png)

FeedbackDialog 的 21 项 DOM 测试通过。语言包与 Select 守卫 42 项通过，原有 3 项待办。实际 WeLink 账号、公司网络及 VPN 切换、发送与接收、完整 Windows 回归、安装与发版未在本次隔离验证中执行。
