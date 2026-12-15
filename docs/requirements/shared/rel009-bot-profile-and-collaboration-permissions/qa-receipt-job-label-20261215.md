# 资料更新回执移除职务副标题 · 2026-12-15

用户针对角色设定修改回执中的「Codex 任务看守」确认去掉这一行。本项只隐藏资料更新回执对象区的职务副标题，保留头像、名称、实际资料、跨 Bot 来源、详情与撤销。创建 Bot 的介绍仍展示职务；实际修改职务时，原修改项与详情继续呈现真实变更，不删除字段。

## 实现与验证

- `OperationReceiptCard.tsx` 只为 Target 的职务副标题增加已创建条件。资料更新的单条和合并回执共用该处，不增加配置或改动存储。
- 两条新增回归验证身份区隐藏实际职务变更但详情保留前后值，以及创建回执保留职务。原自身页脚去重、同名跨 Bot、分组、详情、撤销和 OptionsCardRow 回归保留；三文件 27 项通过，见[定向回执](evidence/receipt-job-label-20261215/tests.json)。
- 最终四组独立 Chrome 真实组件流程通过：中文明亮宽窗、英文暗色390px、同名跨 Bot及合并自身修改。数据明确保留职务，身份区不展示；详情／Escape焦点及原requestId的模拟撤销正常，页面和控制台错误均为零。见[最终界面记录](evidence/receipt-job-label-20261215/third-ui.json)。已查看实际宽窄截图。
- 完整类型、范围Lint、预览类型与准确标准交接以[原始回执](evidence/receipt-job-label-20261215/handoff/receipt.json)为准；失败和未执行的必需检查不计开发就绪。

## 保留的失败与验证边界

原完整服务夹具因 `server/desktop-apps/peer-checkin-api.ts` 的 TypeScript 参数属性触发 Node 24.16.0 `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` 而启动失败，见[原日志](evidence/receipt-job-label-20261215/backend-start-initial.log)。未修改该文件；原启动器的失败处理负责终止子进程并清理临时数据。

随后独立前端启动尝试的两轮加载超时原件、启动代码和元数据均保留，没有计为通过。最终复用项目标准mountPreview配置，API在夹具中统一拒绝，不连接产品后端或用户数据；工具参数中的回环占位地址不代表实际后端启动。浏览器撤销由本地拦截返回成功，只验证控件、请求参数和状态，不代表真实服务端事务。最终前端通过不冲抵原服务启动失败。

此前已有 AttachmentPreview.tsx 大小和 LibraryTab.tsx 剪贴板三项公共守卫失败，本项不修改或放宽规则。准确文件／日志指纹、实际检查和清理结果见[最终状态](evidence/receipt-job-label-20261215/final-status.json)。完整Windows、真实安装与发行未请求、未执行，已安装应用未更新。

[运行入口](prototype/receipt-job-label-20261215/README.md)；[上一项执行者去重](qa-receipt-executor-20261215.md)保持独立历史回执，不覆盖其原件。
