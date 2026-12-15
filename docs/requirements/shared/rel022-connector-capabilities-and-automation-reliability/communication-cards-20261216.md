# WeLink 通信卡片：选定样式实施与验收

归属 [REL022](proposal.md)。2026-12-16 用户选择通信卡片四场景高保真，要求先实施样式，再整理内网需补充的信息。不发布、不操作真实 WeLink／邮箱、不开放未核验的发送或下载能力。

## 本轮范围

消息草稿、收到消息、邮件草稿、收到邮件复用同一卡片：主题表面、圆角、灰色线性图标、来源、复制、正文、等宽取消／发送按钮。邮件保留实际发件人、To／CC／BCC、主题和附件元数据。沿用产品 560px 上限、主题与文字尺度；窄窗自然收缩，长内容换行及卡内滚动。

确认仍由 `PendingApprovalActions` 提交原 requestId，不增加直接发送接口或第二套授权。新增能力查询只读取当前宿主绑定和既有核验结论，不发起邮件命令。能力未核验／读取失败时发送邮件保持禁用；附件下载保持当前未开放状态。人工确认仅显示“已允许发送”，不表示服务受理、发送副本或送达。

收取内容使用原工具的结构化记录；历史工具输出被截断时，复用消息范围内的已保存工具结果接口读取原记录，不因此查询真实邮箱。已读片段明确标注，展开不冒充未取得的全文。外部正文按纯文本展示，不能执行 HTML、脚本或远程图片。

## 行为与回归

| 原行为 | 新预期 | 保留行为与实际验证 |
| --- | --- | --- |
| WeLink 发送使用通用工具授权外观 | 可识别的消息／邮件输入显示通信草稿，完整展示最终收件人 | 原确认、拒绝、取消本轮、错误恢复、锁定重复点击和原始请求 |
| 收到内容主要在工具记录中 | 可识别的结构化内容以通信卡片显示，不被普通工具步骤折叠 | 原历史来源、权限、完整结果读取；未知结构回退原工具记录 |
| 邮件有模拟能力，生产缺核验 | UI 使用宿主既有能力结论，未核验保持禁用 | 不增加生产核验配置或绕过运行时检查；真实开放另验 |
| 草稿批准容易被当成发送成功 | 明确批准与实际结果的区别 | 原业务回执及未知结果不自动重发 |

## 进展与资料

- 本地源码已完成：12 文件／119 项关联回归通过，补充运行时命名与邮箱身份案例后，最终通信专项 20 项通过；完整类型、预览类型、文案和范围 Lint 通过。独立 UI 构建成功，实际通信组件已进入生产资源。
- 最终八组隔离浏览器与[设计对照](design/communication-cards-20261216/design-qa.md)通过。实际截图和逐组请求／动作见[浏览器报告](evidence/communication-cards-20261216/browser-final.json)；全部数据为夹具，没有访问真实账号、修改系统剪贴板或执行发送／下载。
- 标准源码交接[原始回执](evidence/communication-cards-20261216/handoff-core-attempt-1)未通过：CI 契约 259 项通过；源码守卫 98 项通过、3 项失败、3 项 todo。失败来自本轮未修改的 `AttachmentPreview.tsx` 行数超限与 `LibraryTab.tsx` 的两项公共复制守卫。后续必需关联集合未执行，不将定向通过等同于完整交接。
- 最终全局 Lint 另有 REL007 两个既存登录原型的未使用 `existsSync` 导入；本轮范围 Lint 已通过，没有代改其文件。详情见[最终检查](evidence/communication-cards-20261216/final-checks.json)。源码 22 份指纹复核一致；实际范围、遗留和浏览器入口见[验证汇总](evidence/communication-cards-20261216/verification-summary.json)。未更新安装版或发布。
- [选定参考](design/communication-cards-20261216/reference.png)；[原型入口](prototype/communication-cards-20261216/preview.tsx)。启动：`node --experimental-strip-types docs/requirements/shared/rel022-connector-capabilities-and-automation-reliability/prototype/communication-cards-20261216/serve.mjs`。仅本机夹具，所有业务数据为示例。
- 内网需回传的内容见 [可直接转发的五项清单](welink-mail-evidence-request-20261216.md)；原始核查依据见 [正式开放前核查](welink-mail-intranet-check-20261215.md)。
- 样式与交互实现完成，整合就绪仍被上述公共检查阻断；完整 Windows、真实邮箱、生产开放和发布分别另验，旧失败原件保留。
