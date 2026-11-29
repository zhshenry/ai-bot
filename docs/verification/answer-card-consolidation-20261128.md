# 答复卡片归并 · 2026-11-28

## 当前类型

这次讨论的十类控件统一为两类普通答复卡：

| 卡片类型 | 内容 | 当前实现 |
|---|---|---|
| 选择卡 | 单选、多选；答案按钮与旧下拉并入单选，详细列表是丰富选项，星期是紧凑多选 | QuestionCard、InboxQuestionAnswer、WidgetRadioGroup、WidgetCheckbox、WidgetDayPicker、WidgetBody |
| 填写卡 | 同一个自动增高文字框承接短答、长答和其他回答；日期、时间及多字段表单是填写卡内容 | AnswerTextInput、InboxQuestionAnswer、WidgetTextInput、WidgetDatePicker、WidgetTimePicker |

密码、密钥与登录收集保留专用安全流程，由 SecretRequestCard、SignInRequestCard 承接，不经过普通文字答复。

应用中还保留业务功能卡：权限审批（ApprovalCard）、服务连接（ConnectorCard）、设置及配置建议（SettingsCard、HelperKeySuggestion）、模板与引导（TemplateChatCard、HelperIntro、OptionCard）、例行与目标工作状态（RoutineRunRow、GoalRunRow、BurstCard）、网页与应用产物（AppMessage）。表格、图表、图片与进度仍可作为 Widget 展示内容；这些不是新增加的普通答复类型。入口核对自 ChatView、GroupView、OptionsCardRow 和 RichMessageRow。

## 行为

- 普通选择先选后确认，含旧单题提问。文字 Enter 换行，底部操作提交，保留多题返回、跳过、错误重试和答后回看。
- 旧按钮答案保留原 action ref 与 payload；共享协议将这类确认归为 submit，服务端按既有完成机制保存答复并拒绝第二次改答。
- 旧 Select、DayPicker、Input、Textarea 节点保持可读取，字段名和值不变；星期继续使用有序 CSV，日期与时间继续使用原日期及 HH:MM 值。
- 普通文本共用 AnswerTextInput；带邮件、数值类型或 pattern 的字段保留原生校验。敏感内容不放入普通文本。
- 根确认／取消、独立表单、打开链接、跳转、危险按钮以及混合内容的操作结构不转换为答案按钮组。
- show_widget 的生成说明同步为两类布局；工具名、输入 schema 和已有字段协议保留兼容。
- 收件箱复用相同字母选项、输入框和底部确认，保留推荐、说明、数字快捷键及选项附加备注；阅读区已有的问题标题不在卡片中重复。发送锁定、重复点击防重和失败重试均有回归验证。
- 答后的纯文字页也按内容定高，多题回看切到选择页时仍保留选择卡的高度和原字母。

## 隔离验收

夹具位于 `.aibot-scratch/card-type-consolidation-20261128/`。直接导入实际产品组件和 CSS，经 Vite 生产构建，在独立 Electron 配置目录运行；Store 和 `/api/` 返回均为虚构数据。真实 API 请求为 0，未读写用户的对话或凭据。

实际渲染与交互 36/36：含旧按钮确认、原 action ref、无下拉残留、短长文字同组件与实际增高、字段提交值、只读回看、星期原值、中文／英文、Daylight／Midnight、390px 窄窗及密文空态。概览额外确认文字、日期和时间可放在同一填写卡中。截图与 `result.json` 位于夹具 `evidence/`，两类卡片概览为 `two-card-types.png`。

初轮检查中的旧页面打开断言、目录快照漂移及 Claude 旧聊天夹具问题，已在下方收尾验收中解决。旧的 `tests-final.json`、`tests-last-changes.json`、`e2e.json` 和 `e2e-baseline.json` 仅记录当时结果，不代表当前状态。

## 填写卡空白收紧

根据用户对三行文字示例的反馈，填写中的文字、日期／时间及组合卡片改为内容决定高度。纯文字提问采用相同规则。

实际组件测量：三行示例高度从 262px 降为 194px，输入框至按钮的空白从 92.4px 降为 24px；文字增加至五行时卡片增高为 234px。纯文字提问空态为 148px，日期／时间组合为 234px，选择卡验收高度为 262px。

隔离 Electron 布局、自动增高、原字段提交、深色与窄窗检查 10/10，问题导航回归 9/9，改动组件 oxlint 与夹具构建通过。未发起真实 API 请求；结果和截图位于 `.aibot-scratch/card-input-spacing-20261128/evidence/`。

## 收尾验收

夹具和报告位于 `.aibot-scratch/card-followthrough-20261128/`。按用户要求仅完成本地代码、验证和记录，不提交、不推送、不打包或发布。

收件箱中的单选、多选和纯文字答复统一到共享卡片；可选备注仍是对所选答案的补充，原响应内容保持兼容。答后的纯文字卡移除 222px 最小高度：三行答复实际为 124px；多题回看的文字页为 176px，选择页仍为 222px。收件箱空文字卡为 116px，五行文字增高为 195px，按钮区与内容区之间无固定空白。

原生 Electron 真实组件检查 21/21：包括推荐和说明、数字快捷键、Enter 换行、单选及多选原值、防重复确认、发送锁定、失败保留与重试、跳过、答后只读翻页、深色和 390px 窄窗。无渲染错误，真实 API 请求为 0。结果见 `evidence/result.json`，截图见 `evidence/inbox-single.png`、`inbox-free.png`、`settled-free.png`、`inbox-dark.png` 和 `inbox-narrow.png`。

自动化回归 348/348：

- 组件、收件箱与导航：100/100（`ui-tests-fixed.json`）。
- Widget 共享协议与工具目录：99/99（`protocol-tests.json`）。目录在不启用快照更新的情况下通过；同步当前生成模块的图像 schema、品牌文案和 profile 摘要，不改变预算。
- 问题格式、路由、服务、图表与文本：148/148（`additional-tests.json`）。
- Pi 完整会话：1/1（`pi-e2e.json`）。

完整会话使用真实 Pi SDK、临时数据目录和本机假模型，通过实际 HTTP 接口生成及更新卡片、引用卡片打字、确认表单、归并后的按钮选项作答、持久化和重试。验证非法节点和密文字段拒绝、版本冲突、必填校验、失效 ref、同 sendId 幂等、再次作答拒绝、已答卡片禁止覆盖、CLI 读取及导出。模型收到原 action ref／payload，纯文字引用不伪装成按键，卡片内容保留不可信内容边界。未使用真实模型服务或用户数据；交互记录和日志见 `evidence/pi-chat-widgets.json`、`evidence/pi-server.log`。

前端与服务端 TypeScript、改动文件 oxlint、主入口 Vite 构建及隔离组件构建均通过。类型检查结果为本次实时执行，前一轮语音相关阻塞已不再出现。以上是本地验收结果，未声称已安装版本或真实模型服务的验收。
