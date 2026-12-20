# REL003 · 正式反馈弹窗验证记录

2026-12-20 · [实现说明](../../feedback-product-20261220.md) · [渲染检查](checks.json)

**结论**　正式组件已改，专项通过。开发交接仍受共享工作区启动加载断言阻塞。未安装或发布。

- [组件测试](dom.json) 21 项通过。[中英文及选择控件检查](locale.json) 42 项通过，3 项原有待办。[反馈接口检查](feedback-contracts.log) 58 项通过。TypeScript 构建与修改范围的 Oxlint 检查通过。
- Chrome 隔离页加载正式组件，使用模拟桌面接口。13 个画面检查通过。额外操作验证隐私展开、模拟粘贴、拖入、移除、下拉命中、键盘选择、扫码状态切换、独立确认、返回修改和关闭保护。未读取真实剪贴板，未使用真实企业账号或发送反馈。

## 交接与复验

1. [首次排队记录](handoff/receipt.json)因共享需求表改变而撤销，文件中的 running 为中止前的快照。未产生通过凭据。随后排队的串行快照在启动前撤销，改用独立临时工作树。
2. [仅按清单的快照](isolated/check-2.log)带入共享语言包，没有联系人代码，5 个联系人键缺少使用方。自动审批拒绝在临时工作树中筛除其他任务的语言键，未执行筛选。
3. [完整应用源码整合](integrated/receipt.json)使用未删减的共享语言包。[语言等检查](integrated/check-2.log)通过。[关联回归](integrated/check-4.log) 14,116 项通过，6 项失败，93 项跳过。5 项审批卡片标题断言和 1 项启动加载断言在[当前工作区单独复测](retry.log)中仍失败。审批卡片将工具来源一并写入标题。启动加载路径为 App → ChatView → SignInRequestCard → LoginForm → shared/logins，未经过反馈弹窗。
4. [联系人依赖复验](dependency/receipt.json)中审批卡片 48 项和启动加载 22 项通过，测试服务缺少 LOGIN_NAME_MAX，另有 Copilot 超时。[补齐登录模块后](complete/receipt.json)服务启动、Copilot、审批及启动加载通过。旧保险库用例与新文案不匹配，消息接口出现 bad port。两者均已在上述工作区复测通过。
5. [项目原生分开交接](separate/receipt.json.parts/1/receipt.json)中，[首组关联回归](separate/receipt.json.parts/1/check-4.log) 1,792 项通过，唯一失败为 lazy-screens.test.ts 的启动加载断言。交接按规则中止，后续组和共享资源回执未完成。保留全部原始失败，未修改其他任务的源码或断言，临时验证工作树已移除。

后续需在对应模块整合后重新完成交接。完整 Windows、真实网络与 WeLink、安装和发布另验。
